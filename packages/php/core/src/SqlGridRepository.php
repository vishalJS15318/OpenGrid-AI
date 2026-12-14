<?php
declare(strict_types=1);

namespace OpenGridAI\Core;

/**
 * PDO-backed, read-only row source with server-side search, sorting and paging.
 *
 * Everything the browser can influence is allow-listed and bound as a
 * parameter: the table, the sortable columns and the searchable columns come
 * from the server, never from the request. Sorting is deterministic (the id
 * column is always the final tiebreaker), which also makes keyset cursors
 * stable when rows are inserted between pages.
 *
 * ```php
 * $repo = new SqlGridRepository($pdo, 'order_lines', $columns, ['product', 'owner']);
 * $page = $repo->page(['search' => 'pallet', 'sort' => 'revenue', 'limit' => 50]);
 * $next = $repo->page(['limit' => 50, 'cursor' => $page['nextCursor']]);
 * ```
 */
final class SqlGridRepository
{
    private const IDENTIFIER = '/^[A-Za-z_][A-Za-z0-9_]*$/';

    /** @var list<string> */
    private array $columns;

    /** @var list<string> */
    private array $searchFields;

    public function __construct(
        private \PDO $pdo,
        private string $table,
        array $columns,
        array $searchFields = [],
        private string $idField = 'id',
    ) {
        if (preg_match(self::IDENTIFIER, $table) !== 1) {
            throw new \InvalidArgumentException('Invalid table identifier: ' . $table);
        }
        $this->columns = [];
        foreach ($columns as $column) {
            $field = is_array($column) ? ($column['field'] ?? '') : (string) $column;
            if (preg_match(self::IDENTIFIER, (string) $field) !== 1) {
                throw new \InvalidArgumentException('Invalid column identifier: ' . $field);
            }
            $this->columns[] = (string) $field;
        }
        if ($this->columns === []) {
            throw new \InvalidArgumentException('At least one column is required');
        }
        if (!in_array($idField, $this->columns, true)) {
            throw new \InvalidArgumentException('The id field must be one of the columns');
        }
        $this->searchFields = [];
        foreach ($searchFields as $field) {
            if (!in_array((string) $field, $this->columns, true)) {
                throw new \InvalidArgumentException('Search fields must be selectable columns');
            }
            $this->searchFields[] = (string) $field;
        }
        if ($this->searchFields === []) {
            $this->searchFields = $this->columns;
        }
    }

    /** @return list<string> */
    public function columns(): array
    {
        return $this->columns;
    }

    /**
     * @param array{
     *   search?: string,
     *   sort?: string,
     *   direction?: string,
     *   limit?: int,
     *   offset?: int|null,
     *   cursor?: string|null
     * } $options
     * @return array{rows: list<array<string, mixed>>, total: int, limit: int, mode: string, nextCursor: string|null, hasMore: bool, offset: int}
     */
    public function page(array $options = []): array
    {
        $search = mb_substr(trim((string) ($options['search'] ?? '')), 0, 200);
        $sort = (string) ($options['sort'] ?? $this->idField);
        if (!in_array($sort, $this->columns, true)) {
            $sort = $this->idField;
        }
        $direction = ($options['direction'] ?? 'asc') === 'desc' ? 'DESC' : 'ASC';
        $limit = max(1, min(200, (int) ($options['limit'] ?? 50)));
        $cursor = isset($options['cursor']) && $options['cursor'] !== '' ? (string) $options['cursor'] : null;

        [$where, $params] = $this->searchClause($search);
        $filters = Grid::normalizeFilters($options['filters'] ?? []);
        $logic = strtolower((string) ($options['logic'] ?? $options['logicOperator'] ?? $filters['logicOperator'])) === 'or'
            ? 'or'
            : 'and';
        [$filterWhere, $filterParams] = $this->filterClause($filters['items'], $logic);
        if ($filterWhere !== '') {
            $where = $where === '' ? $filterWhere : '(' . $where . ') AND ' . $filterWhere;
            $params = array_merge($params, $filterParams);
        }
        $total = $this->count($where, $params);

        if ($cursor !== null) {
            $mode = 'keyset';
            $decoded = self::decodeCursor($cursor);
            [$keyset, $keysetParams] = $this->keysetClause($sort, $direction, $decoded);
            $where = $where === '' ? $keyset : '(' . $where . ') AND ' . $keyset;
            $params = array_merge($params, $keysetParams);
            $offset = 0;
        } else {
            $mode = 'offset';
            $offset = max(0, (int) ($options['offset'] ?? 0));
        }

        $sql = 'SELECT ' . $this->selectList()
            . ' FROM ' . $this->quote($this->table)
            . ($where === '' ? '' : ' WHERE ' . $where)
            . ' ORDER BY ' . $this->orderBy($sort, $direction)
            . ' LIMIT ' . ($limit + 1)
            . ($mode === 'offset' ? ' OFFSET ' . $offset : '');

        $statement = $this->pdo->prepare($sql);
        foreach ($params as $name => $value) {
            $this->bind($statement, (string) $name, $value);
        }
        $statement->execute();
        $fetched = $statement->fetchAll(\PDO::FETCH_ASSOC) ?: [];
        $hasMore = count($fetched) > $limit;
        $rows = $hasMore ? array_slice($fetched, 0, $limit) : $fetched;
        $nextCursor = null;
        if ($hasMore && $rows !== []) {
            $last = $rows[count($rows) - 1];
            $nextCursor = self::encodeCursor([
                's' => $last[$sort] ?? null,
                'i' => $last[$this->idField] ?? null,
            ]);
        }

        return [
            'rows' => $rows,
            'total' => $total,
            'limit' => $limit,
            'mode' => $mode,
            'nextCursor' => $nextCursor,
            'hasMore' => $hasMore,
            'offset' => $offset,
        ];
    }

    public static function encodeCursor(array $payload): string
    {
        return rtrim(strtr(base64_encode((string) json_encode($payload, JSON_UNESCAPED_UNICODE)), '+/', '-_'), '=');
    }

    /** @return array{s: mixed, i: mixed} */
    public static function decodeCursor(string $cursor): array
    {
        if (strlen($cursor) > 2048) {
            throw new \InvalidArgumentException('Invalid cursor');
        }
        $padded = strtr($cursor, '-_', '+/');
        $padded .= str_repeat('=', (4 - strlen($padded) % 4) % 4);
        $json = base64_decode($padded, true);
        $decoded = $json === false ? null : json_decode($json, true);
        if (!is_array($decoded) || !array_key_exists('s', $decoded) || !array_key_exists('i', $decoded)) {
            throw new \InvalidArgumentException('Invalid cursor');
        }
        return ['s' => $decoded['s'], 'i' => $decoded['i']];
    }

    private function selectList(): string
    {
        return implode(', ', array_map(fn (string $column): string => $this->quote($column), $this->columns));
    }

    /** @return array{0: string, 1: array<string, mixed>} */
    private function searchClause(string $search): array
    {
        if ($search === '') {
            return ['', []];
        }
        $conditions = [];
        foreach ($this->searchFields as $index => $field) {
            $conditions[] = 'LOWER(' . $this->quote($field) . ') LIKE :search' . $index;
        }
        $params = [];
        foreach ($this->searchFields as $index => $field) {
            $params[':search' . $index] = '%' . mb_strtolower($search) . '%';
        }
        return ['(' . implode(' OR ', $conditions) . ')', $params];
    }

    /**
     * Translate the filter panel payload into a bound SQL predicate. Fields
     * must be selectable columns and operators come from a fixed allow-list.
     *
     * @param list<array{field: string, operator: string, value: mixed}> $items
     * @return array{0: string, 1: array<string, mixed>}
     */
    private function filterClause(array $items, string $logic): array
    {
        $supported = [
            'contains', 'doesNotContain', 'equals', 'doesNotEqual', 'startsWith', 'endsWith',
            'isEmpty', 'isNotEmpty', 'greaterThan', 'greaterThanOrEqual', 'lessThan',
            'lessThanOrEqual', 'between', 'isAnyOf',
        ];
        $clauses = [];
        $params = [];
        $counter = 0;

        foreach ($items as $item) {
            $field = (string) ($item['field'] ?? '');
            $operator = (string) ($item['operator'] ?? '');
            if ($field === '' || $operator === '') {
                continue;
            }
            if (!in_array($field, $this->columns, true)) {
                throw new \InvalidArgumentException('Unsupported filter field: ' . $field);
            }
            if (!in_array($operator, $supported, true)) {
                throw new \InvalidArgumentException('Unsupported filter operator: ' . $operator);
            }
            $column = $this->quote($field);
            $value = $item['value'] ?? '';

            if ($operator === 'isEmpty') {
                $clauses[] = '(' . $column . ' IS NULL OR ' . $column . " = '')";
                continue;
            }
            if ($operator === 'isNotEmpty') {
                $clauses[] = '(' . $column . ' IS NOT NULL AND ' . $column . " <> '')";
                continue;
            }

            if ($operator === 'between') {
                $pair = is_array($value) ? $value : [$value, $item['valueTo'] ?? ''];
                if (count($pair) < 2 || (string) $pair[0] === '' || (string) $pair[1] === '') {
                    continue;
                }
                $from = ':f' . $counter++;
                $to = ':f' . $counter++;
                $params[$from] = $pair[0];
                $params[$to] = $pair[1];
                $clauses[] = $column . ' BETWEEN ' . $from . ' AND ' . $to;
                continue;
            }

            if ($operator === 'isAnyOf') {
                $list = is_array($value) ? $value : explode(',', (string) $value);
                $list = array_values(array_filter(array_map(
                    static fn (mixed $entry): string => trim((string) $entry),
                    $list,
                ), static fn (string $entry): bool => $entry !== ''));
                if ($list === []) {
                    continue;
                }
                $names = [];
                foreach (array_slice($list, 0, 50) as $entry) {
                    $name = ':f' . $counter++;
                    $names[] = $name;
                    $params[$name] = mb_strtolower($entry);
                }
                $clauses[] = 'LOWER(' . $column . ') IN (' . implode(', ', $names) . ')';
                continue;
            }

            if ((string) $value === '') {
                continue;
            }

            if (in_array($operator, ['contains', 'doesNotContain', 'startsWith', 'endsWith'], true)) {
                $escaped = str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], mb_strtolower((string) $value));
                $pattern = match ($operator) {
                    'startsWith' => $escaped . '%',
                    'endsWith' => '%' . $escaped,
                    default => '%' . $escaped . '%',
                };
                $name = ':f' . $counter++;
                $params[$name] = $pattern;
                $like = 'LOWER(' . $column . ') LIKE ' . $name . " ESCAPE '\\'";
                $clauses[] = $operator === 'doesNotContain'
                    ? '(' . $column . ' IS NULL OR ' . $like . ')'
                    : $like;
                continue;
            }

            $name = ':f' . $counter++;
            if ($operator === 'equals' || $operator === 'doesNotEqual') {
                $params[$name] = mb_strtolower((string) $value);
                $equality = 'LOWER(' . $column . ') = ' . $name;
                $clauses[] = $operator === 'equals'
                    ? $equality
                    : '(' . $column . ' IS NULL OR LOWER(' . $column . ') <> ' . $name . ')';
                continue;
            }

            $symbol = match ($operator) {
                'greaterThan' => '>',
                'greaterThanOrEqual' => '>=',
                'lessThan' => '<',
                'lessThanOrEqual' => '<=',
                default => null,
            };
            if ($symbol === null) {
                continue;
            }
            $params[$name] = $value;
            $clauses[] = $column . ' ' . $symbol . ' ' . $name;
        }

        return [
            $clauses === [] ? '' : '(' . implode($logic === 'or' ? ' OR ' : ' AND ', $clauses) . ')',
            $params,
        ];
    }

    /**
     * Keyset predicate. Nulls always sort last, regardless of direction, so
     * the comparison never depends on a database's NULLS FIRST/LAST default.
     *
     * Numeric values are inlined after a strict type check (PDO would bind
     * them as text, and SQLite orders every text value after every number),
     * while strings stay bound parameters.
     *
     * @param array{s: mixed, i: mixed} $cursor
     * @return array{0: string, 1: array<string, mixed>}
     */
    private function keysetClause(string $sort, string $direction, array $cursor): array
    {
        $column = $this->quote($sort);
        $id = $this->quote($this->idField);
        $comparison = $direction === 'DESC' ? '<' : '>';

        if ($cursor['s'] === null) {
            return ['(' . $column . ' IS NULL) AND ' . $id . ' > :cursorId', [':cursorId' => $cursor['i']]];
        }

        if (is_int($cursor['s']) || is_float($cursor['s'])) {
            if (!is_finite((float) $cursor['s'])) {
                throw new \InvalidArgumentException('Invalid cursor');
            }
            $literal = is_int($cursor['s']) ? (string) $cursor['s'] : sprintf('%.17G', (float) $cursor['s']);
            $sql = '((' . $column . ' IS NULL) OR ('
                . $column . ' IS NOT NULL AND ('
                . $column . ' ' . $comparison . ' ' . $literal . ' OR ('
                . $column . ' = ' . $literal . ' AND ' . $id . ' > :cursorId))))';
            return [$sql, [':cursorId' => $cursor['i']]];
        }

        $sql = '((' . $column . ' IS NULL) OR ('
            . $column . ' IS NOT NULL AND ('
            . $column . ' ' . $comparison . ' :cursorValue OR ('
            . $column . ' = :cursorValue AND ' . $id . ' > :cursorId))))';
        return [$sql, [':cursorValue' => (string) $cursor['s'], ':cursorId' => $cursor['i']]];
    }

    private function bind(\PDOStatement $statement, string $name, mixed $value): void
    {
        if ($value === null) {
            $statement->bindValue($name, null, \PDO::PARAM_NULL);
            return;
        }
        if (is_bool($value)) {
            $statement->bindValue($name, $value ? 1 : 0, \PDO::PARAM_INT);
            return;
        }
        if (is_int($value)) {
            $statement->bindValue($name, $value, \PDO::PARAM_INT);
            return;
        }
        $statement->bindValue($name, is_float($value) ? sprintf('%.17G', $value) : (string) $value, \PDO::PARAM_STR);
    }

    private function orderBy(string $sort, string $direction): string
    {
        $column = $this->quote($sort);
        $id = $this->quote($this->idField);
        $order = $column === $id ? '' : $column . ' ' . $direction . ', ';
        return '(' . $column . ' IS NULL) ASC, ' . $order . $id . ' ASC';
    }

    private function count(string $where, array $params): int
    {
        $sql = 'SELECT COUNT(*) FROM ' . $this->quote($this->table) . ($where === '' ? '' : ' WHERE ' . $where);
        $statement = $this->pdo->prepare($sql);
        foreach ($params as $name => $value) {
            $this->bind($statement, (string) $name, $value);
        }
        $statement->execute();
        return (int) $statement->fetchColumn();
    }

    private function quote(string $identifier): string
    {
        $driver = (string) $this->pdo->getAttribute(\PDO::ATTR_DRIVER_NAME);
        return $driver === 'mysql' ? '`' . $identifier . '`' : '"' . $identifier . '"';
    }
}
