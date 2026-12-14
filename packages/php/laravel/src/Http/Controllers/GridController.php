<?php
declare(strict_types=1);

namespace OpenGridAI\Laravel\Http\Controllers;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\Gate;
use OpenGridAI\Core\AccessPolicy;
use OpenGridAI\Core\Grid;
use OpenGridAI\Laravel\Audit\DatabaseAuditLog;
use OpenGridAI\Laravel\Support\Principal;
use RuntimeException;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * Tenant-scoped, policy-protected grid API.
 *
 * The browser may only choose a search string, an allow-listed sort field, a
 * direction and a page. Table names, column names and the tenant come from the
 * server, and every row is filtered by the `BelongsToTenant` global scope.
 */
final class GridController extends Controller
{
    public function __construct(
        private Grid $grid,
        private AccessPolicy $policy,
        private DatabaseAuditLog $audit,
    ) {
    }

    public function rows(Request $request): JsonResponse
    {
        Gate::authorize('opengrid.read');

        $data = $request->validate([
            'page' => ['sometimes', 'integer', 'min:0'],
            'pageSize' => ['sometimes', 'integer', 'min:1', 'max:' . (int) config('opengrid-ai.max_page_size', 200)],
            'search' => ['sometimes', 'string', 'max:200'],
            'sort' => ['sometimes', 'string', 'max:64'],
            'direction' => ['sometimes', 'in:asc,desc'],
            'cursor' => ['sometimes', 'string', 'max:2048'],
            'filters' => ['sometimes'],
            'logic' => ['sometimes', 'in:and,or'],
            'logicOperator' => ['sometimes', 'in:and,or'],
        ]);

        $tenant = $this->tenant();
        $model = $this->model();
        $columns = $this->columns($model);
        $size = (int) ($data['pageSize'] ?? config('opengrid-ai.page_size', 50));
        $sort = in_array($data['sort'] ?? '', $columns, true)
            ? $data['sort']
            : (string) config('opengrid-ai.default_sort', $model->getKeyName());
        $direction = ($data['direction'] ?? 'asc') === 'desc' ? 'desc' : 'asc';
        $search = trim((string) ($data['search'] ?? ''));
        $filters = Grid::normalizeFilters($data['filters'] ?? []);
        $logic = strtolower((string) ($data['logic'] ?? $data['logicOperator'] ?? $filters['logicOperator'])) === 'or'
            ? 'or'
            : 'and';

        $query = $model->newQuery()->select($columns);
        $this->applySearch($query, $model, $search);
        $this->applyFilters($query, $model, $filters['items'], $logic, $columns);
        $query->orderBy($sort, $direction);
        if ($sort !== $model->getKeyName()) {
            $query->orderBy($model->getKeyName());
        }

        if (!empty($data['cursor'])) {
            $paginator = $query->cursorPaginate($size, ['*'], 'cursor', $data['cursor']);
            $rows = $paginator->items();
            $payload = [
                'rows' => $rows,
                'total' => null,
                'mode' => 'keyset',
                'nextCursor' => $paginator->nextCursor()?->encode(),
                'hasMore' => $paginator->hasMorePages(),
                'pageSize' => $size,
            ];
        } else {
            $paginator = $query->paginate($size, ['*'], 'page', (int) ($data['page'] ?? 0) + 1);
            $payload = [
                'rows' => $paginator->items(),
                'total' => $paginator->total(),
                'mode' => 'offset',
                'page' => $paginator->currentPage() - 1,
                'pageCount' => $paginator->lastPage(),
                'pageSize' => $size,
                'nextCursor' => null,
                'hasMore' => $paginator->hasMorePages(),
            ];
        }

        $this->audit->record('grid.read', [
            'search' => $search,
            'filters' => count($filters['items']),
            'logic' => $logic,
            'sort' => $sort,
            'direction' => $direction,
            'mode' => $payload['mode'],
            'returned' => count($payload['rows']),
            'total' => $payload['total'],
        ], $tenant, Principal::id($request->user()));

        return response()->json($payload);
    }

    public function export(Request $request): StreamedResponse
    {
        Gate::authorize('opengrid.export');

        $data = $request->validate([
            'search' => ['sometimes', 'string', 'max:200'],
            'sort' => ['sometimes', 'string', 'max:64'],
            'direction' => ['sometimes', 'in:asc,desc'],
            'filters' => ['sometimes'],
            'logic' => ['sometimes', 'in:and,or'],
            'logicOperator' => ['sometimes', 'in:and,or'],
        ]);

        $tenant = $this->tenant();
        $model = $this->model();
        $columns = $this->columns($model);
        $sort = in_array($data['sort'] ?? '', $columns, true)
            ? $data['sort']
            : (string) config('opengrid-ai.default_sort', $model->getKeyName());
        $direction = ($data['direction'] ?? 'asc') === 'desc' ? 'desc' : 'asc';
        $filters = Grid::normalizeFilters($data['filters'] ?? []);
        $logic = strtolower((string) ($data['logic'] ?? $data['logicOperator'] ?? $filters['logicOperator'])) === 'or'
            ? 'or'
            : 'and';

        $query = $model->newQuery()->select($columns)->orderBy($sort, $direction);
        if ($sort !== $model->getKeyName()) {
            $query->orderBy($model->getKeyName());
        }
        $this->applySearch($query, $model, trim((string) ($data['search'] ?? '')));
        $this->applyFilters($query, $model, $filters['items'], $logic, $columns);

        $count = (clone $query)->count();
        $this->audit->record('grid.export', [
            'search' => $data['search'] ?? '',
            'filters' => count($filters['items']),
            'logic' => $logic,
            'sort' => $sort,
            'direction' => $direction,
            'rows' => $count,
        ], $tenant, Principal::id($request->user()));

        return response()->streamDownload(function () use ($query, $columns): void {
            $output = fopen('php://output', 'w');
            if ($output === false) {
                throw new RuntimeException('Unable to open the export stream');
            }
            echo "\u{FEFF}";
            fputcsv($output, $columns);
            $query->chunk(500, static function ($rows) use ($output, $columns): void {
                foreach ($rows as $row) {
                    $line = [];
                    foreach ($columns as $column) {
                        $value = (string) ($row->{$column} ?? '');
                        // Neutralise spreadsheet formula injection.
                        if (preg_match('/^\s*[=+\-@]/', $value) === 1) {
                            $value = "'" . $value;
                        }
                        $line[] = $value;
                    }
                    fputcsv($output, $line);
                }
            });
            fclose($output);
        }, 'opengrid-export.csv', ['Content-Type' => 'text/csv; charset=UTF-8']);
    }

    public function audit(Request $request): JsonResponse
    {
        Gate::authorize('opengrid.audit');

        $tenant = $this->tenant();
        $limit = min(500, max(1, (int) $request->query('limit', 50)));

        return response()->json([
            'entries' => $this->audit->recent($tenant, $limit),
            'chain' => $this->audit->verify($tenant),
        ]);
    }

    public function permissions(Request $request): JsonResponse
    {
        $principal = Principal::from($request->user());
        $abilities = [];
        foreach ((array) config('opengrid-ai.abilities', ['read', 'create', 'update', 'delete', 'export', 'audit']) as $ability) {
            $abilities[$ability] = $this->policy->allows($principal, $ability, 'grid');
        }

        return response()->json([
            'principal' => ['id' => $principal['id'], 'roles' => $principal['roles']],
            'abilities' => $abilities,
        ]);
    }

    /** @return list<string> */
    private function columns(Model $model): array
    {
        $configured = (array) config('opengrid-ai.columns', []);
        if ($configured !== []) {
            return array_values(array_map('strval', $configured));
        }

        return array_values(array_filter(
            $model->getConnection()->getSchemaBuilder()->getColumnListing($model->getTable()),
            static fn (string $column): bool => !str_contains($column, '.'),
        ));
    }

    private function applySearch(Builder $query, Model $model, string $search): void
    {
        if ($search === '') {
            return;
        }

        $fields = (array) config('opengrid-ai.search_fields', []);
        if ($fields === []) {
            return;
        }

        $grammar = $query->getQuery()->getGrammar();
        $needle = '%' . mb_strtolower($search) . '%';
        $query->where(static function (Builder $nested) use ($fields, $model, $grammar, $needle): void {
            foreach ($fields as $field) {
                $nested->orWhereRaw(
                    'LOWER(' . $grammar->wrap($model->getTable() . '.' . $field) . ') LIKE ?',
                    [$needle],
                );
            }
        });
    }

    /**
     * Apply the MUI-style filter panel payload to an Eloquent query.
     *
     * @param list<array{field: string, operator: string, value: mixed}> $items
     * @param list<string> $columns
     */
    private function applyFilters(Builder $query, Model $model, array $items, string $logic, array $columns): void
    {
        if ($items === []) {
            return;
        }

        $grammar = $query->getQuery()->getGrammar();
        $table = $model->getTable();
        $wrap = static fn (string $field): string => $grammar->wrap($table . '.' . $field);

        $query->where(function (Builder $outer) use ($items, $logic, $columns, $wrap): void {
            $applied = 0;
            foreach ($items as $item) {
                $field = (string) ($item['field'] ?? '');
                $operator = (string) ($item['operator'] ?? '');
                if ($field === '' || !in_array($field, $columns, true)) {
                    throw new RuntimeException('Unsupported filter field: ' . $field);
                }
                if (!in_array($operator, [
                    'contains', 'doesNotContain', 'equals', 'doesNotEqual', 'startsWith', 'endsWith',
                    'isEmpty', 'isNotEmpty', 'greaterThan', 'greaterThanOrEqual', 'lessThan',
                    'lessThanOrEqual', 'between', 'isAnyOf',
                ], true)) {
                    throw new RuntimeException('Unsupported filter operator: ' . $operator);
                }

                $value = $item['value'] ?? '';
                $unary = in_array($operator, ['isEmpty', 'isNotEmpty'], true);
                if (!$unary) {
                    if ($operator === 'between') {
                        $pair = is_array($value) ? $value : [$value, $item['valueTo'] ?? ''];
                        if (count($pair) < 2 || (string) $pair[0] === '' || (string) $pair[1] === '') {
                            continue;
                        }
                    } elseif ($operator === 'isAnyOf') {
                        $list = is_array($value) ? $value : explode(',', (string) $value);
                        $list = array_values(array_filter(array_map(static fn ($entry): string => trim((string) $entry), $list), static fn (string $entry): bool => $entry !== ''));
                        if ($list === []) {
                            continue;
                        }
                        $value = array_slice($list, 0, 50);
                    } elseif ((string) $value === '' || $value === null) {
                        continue;
                    }
                }

                $column = $wrap($field);
                $apply = static function (Builder $inner) use ($field, $column, $operator, $value, $item): void {
                    if ($operator === 'isEmpty') {
                        $inner->where(static function (Builder $nested) use ($field): void {
                            $nested->whereNull($field)->orWhere($field, '=', '');
                        });
                        return;
                    }
                    if ($operator === 'isNotEmpty') {
                        $inner->whereNotNull($field)->where($field, '<>', '');
                        return;
                    }

                    if (in_array($operator, ['contains', 'doesNotContain', 'startsWith', 'endsWith'], true)) {
                        $needle = mb_strtolower((string) $value);
                        $pattern = match ($operator) {
                            'startsWith' => $needle . '%',
                            'endsWith' => '%' . $needle,
                            'doesNotContain' => '%' . $needle . '%',
                            default => '%' . $needle . '%',
                        };
                        if ($operator === 'doesNotContain') {
                            $inner->whereRaw('(' . $column . ' IS NULL OR LOWER(' . $column . ') NOT LIKE ?)', [$pattern]);
                        } else {
                            $inner->whereRaw('LOWER(' . $column . ') LIKE ?', [$pattern]);
                        }
                        return;
                    }

                    if ($operator === 'equals' || $operator === 'doesNotEqual') {
                        $needle = mb_strtolower((string) $value);
                        if ($operator === 'equals') {
                            $inner->whereRaw('LOWER(' . $column . ') = ?', [$needle]);
                        } else {
                            $inner->whereRaw('(' . $column . ' IS NULL OR LOWER(' . $column . ') <> ?)', [$needle]);
                        }
                        return;
                    }

                    if ($operator === 'between') {
                        $pair = is_array($value) ? $value : [$value, $item['valueTo'] ?? ''];
                        $inner->whereBetween($field, [$pair[0], $pair[1]]);
                        return;
                    }

                    if ($operator === 'isAnyOf') {
                        $list = is_array($value) ? $value : explode(',', (string) $value);
                        $inner->whereIn($field, array_values(array_filter(array_map(
                            static fn ($entry): string => trim((string) $entry),
                            $list,
                        ), static fn (string $entry): bool => $entry !== '')));
                        return;
                    }

                    $symbol = match ($operator) {
                        'greaterThan' => '>',
                        'greaterThanOrEqual' => '>=',
                        'lessThan' => '<',
                        'lessThanOrEqual' => '<=',
                        default => null,
                    };
                    if ($symbol !== null) {
                        $inner->whereRaw($column . ' ' . $symbol . ' ?', [$value]);
                    }
                };

                if ($logic === 'or' && $applied > 0) {
                    $outer->orWhere($apply);
                } else {
                    $outer->where($apply);
                }
                $applied++;
            }
        });
    }

    private function model(): Model
    {
        $class = (string) config('opengrid-ai.model');
        if (!class_exists($class) || !is_subclass_of($class, Model::class)) {
            throw new RuntimeException('opengrid-ai.model must be an Eloquent model class');
        }

        return new $class();
    }

    private function tenant(): int|string
    {
        $tenant = app()->bound('opengrid.tenant') ? app('opengrid.tenant') : null;
        if ($tenant === null) {
            abort(403, 'A tenant must be resolved for this request');
        }

        return is_object($tenant) && method_exists($tenant, 'getKey') ? $tenant->getKey() : $tenant;
    }
}
