<?php
declare(strict_types=1);

namespace OpenGridAI\Core;

require_once __DIR__ . '/FormulaEngine.php';

/**
 * Dependency-free grid helpers: filter/sort/page, formula evaluation and
 * pivot aggregation, shared by the standalone PHP example and Laravel package.
 */
final class Grid
{
    private FormulaEngine $formulas;

    public function __construct(?FormulaEngine $formulas = null)
    {
        $this->formulas = $formulas ?? new FormulaEngine();
    }

    public function process(array $rows, array $options = []): array
    {
        $fields = $options['fields'] ?? [];
        $query = mb_strtolower(trim((string) ($options['filter'] ?? '')));
        if ($query !== '') {
            $rows = array_values(array_filter($rows, static function (array $row) use ($fields, $query): bool {
                foreach ($fields as $field) {
                    if (str_contains(mb_strtolower((string) ($row[$field] ?? '')), $query)) {
                        return true;
                    }
                }
                return false;
            }));
        }

        $filters = self::normalizeFilters($options['filters'] ?? []);
        $logic = strtolower((string) ($options['logic'] ?? $options['logicOperator'] ?? $filters['logicOperator'])) === 'or'
            ? 'or'
            : 'and';
        if ($filters['items'] !== []) {
            $rows = array_values(array_filter($rows, static function (array $row) use ($filters, $logic): bool {
                if ($logic === 'or') {
                    foreach ($filters['items'] as $item) {
                        if (self::matchesFilter($row, $item)) {
                            return true;
                        }
                    }
                    return false;
                }
                foreach ($filters['items'] as $item) {
                    if (!self::matchesFilter($row, $item)) {
                        return false;
                    }
                }
                return true;
            }));
        }

        $sort = $options['sort'] ?? null;
        if (is_string($sort) && $sort !== '') {
            $direction = ($options['direction'] ?? 'asc') === 'desc' ? -1 : 1;
            usort($rows, static function (array $a, array $b) use ($sort, $direction): int {
                $x = $a[$sort] ?? null;
                $y = $b[$sort] ?? null;
                if ($x === $y) {
                    return 0;
                }
                if ($x === null) {
                    return -$direction;
                }
                if ($y === null) {
                    return $direction;
                }
                $order = is_numeric($x) && is_numeric($y)
                    ? ($x <=> $y)
                    : strnatcasecmp((string) $x, (string) $y);
                return $order * $direction;
            });
        }

        $total = count($rows);
        $page = max(0, (int) ($options['page'] ?? 0));
        $size = max(1, min(1000, (int) ($options['pageSize'] ?? 25)));
        return [
            'rows' => array_slice($rows, $page * $size, $size),
            'total' => $total,
            'page' => $page,
            'pageSize' => $size,
            'pageCount' => (int) ceil($total / $size),
        ];
    }

    /** Evaluate one formula. Pass $rows to aggregate `[column]` across all rows. */
    public function formula(string $formula, array $row, array $rows = []): mixed
    {
        return $this->formulas->evaluate($formula, $row, $rows === [] ? null : $rows);
    }

    /**
     * Pivot with one or more row fields, column fields and value measures.
     *
     * Backwards compatible with
     * `pivot($rows, ['rowField' => 'team', 'columnField' => 'month', 'valueField' => 'amount'])`.
     * Advanced options mirror the JavaScript `pivotRows` helper:
     *   rowFields, columnFields, valueFields, aggregate, includeSubtotals.
     */
    public function pivot(array $rows, array $options = []): array
    {
        $rowFields = $options['rowFields'] ?? (isset($options['rowField']) ? [$options['rowField']] : []);
        $columnFields = $options['columnFields'] ?? (isset($options['columnField']) ? [$options['columnField']] : []);
        if ($rowFields === [] || $columnFields === []) {
            throw new \InvalidArgumentException('pivot requires at least one row field and one column field');
        }
        $aggregate = in_array($options['aggregate'] ?? 'sum', ['sum', 'avg', 'count', 'min', 'max'], true)
            ? ($options['aggregate'] ?? 'sum')
            : 'sum';
        $rawValues = $options['valueFields'] ?? (isset($options['valueField']) ? [$options['valueField']] : []);
        if ($rawValues === []) {
            throw new \InvalidArgumentException('pivot requires at least one value field');
        }

        $valueSpecs = [];
        foreach ($rawValues as $value) {
            if (is_string($value)) {
                $valueSpecs[] = ['field' => $value, 'aggregate' => $aggregate, 'label' => $value];
                continue;
            }
            $valueSpecs[] = [
                'field' => $value['field'],
                'aggregate' => in_array($value['aggregate'] ?? $aggregate, ['sum', 'avg', 'count', 'min', 'max'], true)
                    ? ($value['aggregate'] ?? $aggregate)
                    : $aggregate,
                'label' => $value['label'] ?? $value['field'],
            ];
        }

        $single = count($rawValues) === 1;
        $separator = $options['separator'] ?? ' / ';
        $valueKey = static fn (string $columnKey, array $spec): string => $single
            ? $columnKey
            : $columnKey . ' (' . $spec['label'] . ')';
        $labelsOf = static function (array $row, array $fields): array {
            $labels = [];
            foreach ($fields as $field) {
                $labels[] = (string) ($row[$field] ?? '');
            }
            return $labels;
        };

        $columnKeys = [];
        $buckets = [];
        $prefixBuckets = [];
        $grand = [];

        foreach ($rows as $row) {
            $labels = $labelsOf($row, $rowFields);
            $rowKey = json_encode($labels, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
            if (!isset($buckets[$rowKey])) {
                $buckets[$rowKey] = ['labels' => $labels, 'cells' => []];
            }
            $columnKey = implode($separator, $labelsOf($row, $columnFields));
            $columnKeys[$columnKey] = true;

            $targets = [&$buckets[$rowKey]];
            for ($depth = 1; $depth < count($rowFields); $depth++) {
                $prefixKey = $depth . '|' . json_encode(array_slice($labels, 0, $depth), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
                if (!isset($prefixBuckets[$prefixKey])) {
                    $prefixBuckets[$prefixKey] = ['depth' => $depth, 'labels' => array_slice($labels, 0, $depth), 'cells' => []];
                }
                $targets[] = &$prefixBuckets[$prefixKey];
            }

            foreach ($valueSpecs as $spec) {
                $number = self::numericValue($row[$spec['field']] ?? null);
                if ($number === null) {
                    continue;
                }
                $key = $valueKey($columnKey, $spec);
                foreach ($targets as &$target) {
                    self::addMetric($target['cells'], $key, $number);
                }
                unset($target);
                self::addMetric($grand, $key, $number);
            }
            unset($target);
        }

        $sortedColumns = array_keys($columnKeys);
        usort($sortedColumns, 'strnatcasecmp');

        $valueColumns = [];
        foreach ($sortedColumns as $columnKey) {
            foreach ($valueSpecs as $spec) {
                $valueColumns[] = [
                    'key' => $valueKey($columnKey, $spec),
                    'columnKey' => $columnKey,
                    'field' => $spec['field'],
                    'aggregate' => $spec['aggregate'],
                    'label' => $spec['label'],
                ];
            }
        }

        $measureColumns = array_column($valueColumns, 'key');
        $columns = $single && count($rowFields) === 1
            ? array_merge([$rowFields[0]], $sortedColumns)
            : array_merge($rowFields, $measureColumns);

        $cellsFor = static function (array $cells) use ($valueColumns): array {
            $out = [];
            foreach ($valueColumns as $column) {
                $out[$column['key']] = self::metricValue($cells[$column['key']] ?? null, $column['aggregate']);
            }
            return $out;
        };

        $labelsFor = static function (array $a, array $b): int {
            $length = max(count($a), count($b));
            for ($index = 0; $index < $length; $index++) {
                $order = strnatcasecmp((string) ($a[$index] ?? ''), (string) ($b[$index] ?? ''));
                if ($order !== 0) {
                    return $order;
                }
            }
            return 0;
        };

        uasort($buckets, static fn (array $a, array $b): int => $labelsFor($a['labels'], $b['labels']));

        $result = [];
        $emittedPrefixes = [];
        foreach ($buckets as $bucket) {
            if (!empty($options['includeSubtotals'])) {
                for ($depth = 1; $depth < count($rowFields); $depth++) {
                    $prefixKey = $depth . '|' . json_encode(array_slice($bucket['labels'], 0, $depth), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
                    if (!isset($prefixBuckets[$prefixKey]) || isset($emittedPrefixes[$prefixKey])) {
                        continue;
                    }
                    $emittedPrefixes[$prefixKey] = true;
                    $prefix = $prefixBuckets[$prefixKey];
                    $subtotal = [];
                    foreach ($rowFields as $index => $field) {
                        if ($index < $depth) {
                            $subtotal[$field] = $prefix['labels'][$index];
                        }
                    }
                    $subtotal['__subtotal'] = true;
                    $subtotal['__depth'] = $depth;
                    $result[] = array_merge($subtotal, $cellsFor($prefix['cells']));
                }
            }
            $out = [];
            foreach ($rowFields as $index => $field) {
                $out[$field] = $bucket['labels'][$index];
            }
            if (!empty($options['includeSubtotals']) && count($rowFields) > 1) {
                $out['__subtotal'] = false;
                $out['__depth'] = count($rowFields);
            }
            $result[] = array_merge($out, $cellsFor($bucket['cells']));
        }

        $totals = [];
        foreach ($valueColumns as $column) {
            $totals[$column['key']] = self::metricValue($grand[$column['key']] ?? null, $column['aggregate']);
        }

        return [
            'columns' => $columns,
            'rows' => $result,
            'totals' => $totals,
            'valueColumns' => $valueColumns,
            'rowFields' => $rowFields,
            'columnFields' => $columnFields,
            'columnKeys' => $sortedColumns,
            'valueFields' => $valueSpecs,
            'rowField' => $rowFields[0],
            'columnField' => $columnFields[0],
        ];
    }

    public function csv(array $rows, array $columns): string
    {
        $handle = fopen('php://temp', 'r+');
        fputcsv($handle, array_map(static fn (array $column): string => $column['header'] ?? $column['field'], $columns));
        foreach ($rows as $row) {
            $line = [];
            foreach ($columns as $column) {
                $value = (string) ($row[$column['field']] ?? '');
                // Excel treats these leading characters as formulas.
                if (preg_match('/^\s*[=+\-@]/', $value) === 1) {
                    $value = "'" . $value;
                }
                $line[] = $value;
            }
            fputcsv($handle, $line);
        }
        rewind($handle);
        $csv = stream_get_contents($handle);
        fclose($handle);
        return $csv;
    }

    private static function numericValue(mixed $value): ?float
    {
        if ($value === null || $value === '' || is_bool($value) || !is_numeric($value)) {
            return null;
        }
        $number = (float) $value;
        return is_finite($number) ? $number : null;
    }

    /**
     * Normalise a filter panel payload from an array or a JSON query value.
     * Mirrors `normalizeFilters` in `@opengrid-ai/core`.
     *
     * @return array{items: list<array{field: string, operator: string, value: mixed}>, logicOperator: string}
     */
    public static function normalizeFilters(mixed $input): array
    {
        $source = $input;
        if (is_string($source)) {
            $trimmed = trim($source);
            $decoded = $trimmed === '' ? null : json_decode($trimmed, true);
            $source = is_array($decoded) ? $decoded : [];
        }
        if (!is_array($source)) {
            $source = [];
        }

        $items = array_is_list($source) ? $source : ($source['items'] ?? $source['filters'] ?? []);
        if (!is_array($items)) {
            $items = [];
        }
        $logic = strtolower((string) ($source['logicOperator'] ?? $source['logic'] ?? 'and')) === 'or' ? 'or' : 'and';

        $aliases = [
            '=' => 'equals', '==' => 'equals', 'is' => 'equals',
            '!=' => 'doesNotEqual', '<>' => 'doesNotEqual', 'not' => 'doesNotEqual',
            'notContains' => 'doesNotContain',
            '>' => 'greaterThan', 'after' => 'greaterThan',
            '>=' => 'greaterThanOrEqual',
            '<' => 'lessThan', 'before' => 'lessThan',
            '<=' => 'lessThanOrEqual',
            'in' => 'isAnyOf',
        ];

        $normalised = [];
        foreach (array_slice($items, 0, 50) as $item) {
            if (!is_array($item) || !isset($item['field'])) {
                continue;
            }
            $operator = (string) ($item['operator'] ?? 'contains');
            $operator = $aliases[$operator] ?? $operator;
            $value = self::limitFilterValue($item['value'] ?? '');
            if ($operator === 'between' && !is_array($value)) {
                $value = [$value, self::limitFilterValue($item['valueTo'] ?? '')];
            }
            $normalised[] = [
                'field' => (string) $item['field'],
                'operator' => $operator,
                'value' => $value,
            ];
        }

        return ['items' => $normalised, 'logicOperator' => $logic];
    }

    /**
     * Bound the filter payload the same way the JavaScript core does: at most
     * 50 values per item and 200 characters per value.
     */
    private static function limitFilterValue(mixed $value): mixed
    {
        if (is_array($value)) {
            return array_map(
                static fn (mixed $entry): mixed => self::limitFilterValue($entry),
                array_slice($value, 0, 50),
            );
        }
        if (is_string($value)) {
            return mb_substr($value, 0, 200);
        }
        return $value;
    }

    private static function isActiveFilter(array $item): bool
    {
        if (in_array($item['operator'] ?? '', ['isEmpty', 'isNotEmpty'], true)) {
            return true;
        }
        $value = $item['value'] ?? '';
        if (is_array($value)) {
            foreach ($value as $entry) {
                if ($entry !== '' && $entry !== null) {
                    return true;
                }
            }
            return false;
        }
        return $value !== '' && $value !== null;
    }

    private static function matchesFilter(array $row, array $item): bool
    {
        $field = (string) ($item['field'] ?? '');
        if ($field === '') {
            return true;
        }
        $operator = (string) ($item['operator'] ?? 'contains');
        $raw = $row[$field] ?? null;
        if ($operator === 'isEmpty') {
            return $raw === null || $raw === '';
        }
        if ($operator === 'isNotEmpty') {
            return !($raw === null || $raw === '');
        }
        if (!self::isActiveFilter($item)) {
            return true;
        }
        if (
            $raw === null
            && in_array($operator, ['greaterThan', 'greaterThanOrEqual', 'lessThan', 'lessThanOrEqual', 'between'], true)
        ) {
            return false;
        }
        $value = $item['value'] ?? '';
        $text = $raw === null ? '' : (string) $raw;

        return match ($operator) {
            'contains' => str_contains(mb_strtolower($text), mb_strtolower((string) $value)),
            'doesNotContain' => !str_contains(mb_strtolower($text), mb_strtolower((string) $value)),
            'equals' => self::valuesEqual($raw, $value),
            'doesNotEqual' => !self::valuesEqual($raw, $value),
            'startsWith' => str_starts_with(mb_strtolower($text), mb_strtolower((string) $value)),
            'endsWith' => str_ends_with(mb_strtolower($text), mb_strtolower((string) $value)),
            'greaterThan' => self::compareValues($raw, $value) > 0,
            'greaterThanOrEqual' => self::compareValues($raw, $value) >= 0,
            'lessThan' => self::compareValues($raw, $value) < 0,
            'lessThanOrEqual' => self::compareValues($raw, $value) <= 0,
            'between' => (static function () use ($raw, $value, $item): bool {
                $pair = is_array($value) ? $value : [$value, $item['valueTo'] ?? ''];
                if (count($pair) < 2 || (string) $pair[0] === '' || (string) $pair[1] === '') {
                    return true;
                }
                return self::compareValues($raw, $pair[0]) >= 0 && self::compareValues($raw, $pair[1]) <= 0;
            })(),
            'isAnyOf' => (static function () use ($raw, $value): bool {
                $list = is_array($value) ? $value : explode(',', (string) $value);
                foreach ($list as $entry) {
                    $entry = trim((string) $entry);
                    if ($entry !== '' && self::valuesEqual($raw, $entry)) {
                        return true;
                    }
                }
                return false;
            })(),
            default => true,
        };
    }

    private static function valuesEqual(mixed $left, mixed $right): bool
    {
        $a = self::numericValue($left);
        $b = self::numericValue($right);
        if ($a !== null && $b !== null) {
            return abs($a - $b) < 1e-12;
        }
        return mb_strtolower(trim((string) $left)) === mb_strtolower(trim((string) $right));
    }

    private static function compareValues(mixed $left, mixed $right): int
    {
        $a = self::numericValue($left);
        $b = self::numericValue($right);
        if ($a !== null && $b !== null) {
            return $a <=> $b;
        }
        return strnatcasecmp((string) $left, (string) $right);
    }

    private static function addMetric(array &$cells, string $key, float $value): void
    {
        if (!isset($cells[$key])) {
            $cells[$key] = ['sum' => 0.0, 'count' => 0, 'min' => INF, 'max' => -INF];
        }
        $cells[$key]['sum'] += $value;
        $cells[$key]['count']++;
        $cells[$key]['min'] = min($cells[$key]['min'], $value);
        $cells[$key]['max'] = max($cells[$key]['max'], $value);
    }

    private static function metricValue(?array $metric, string $aggregate): int|float|null
    {
        if ($metric === null || $metric['count'] === 0) {
            return null;
        }
        return match ($aggregate) {
            'count' => $metric['count'],
            'min' => $metric['min'],
            'max' => $metric['max'],
            'avg' => $metric['sum'] / $metric['count'],
            default => $metric['sum'],
        };
    }
}
