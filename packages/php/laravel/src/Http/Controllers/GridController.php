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

        $query = $model->newQuery()->select($columns);
        $this->applySearch($query, $model, $search);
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
        ]);

        $tenant = $this->tenant();
        $model = $this->model();
        $columns = $this->columns($model);
        $sort = in_array($data['sort'] ?? '', $columns, true)
            ? $data['sort']
            : (string) config('opengrid-ai.default_sort', $model->getKeyName());
        $direction = ($data['direction'] ?? 'asc') === 'desc' ? 'desc' : 'asc';

        $query = $model->newQuery()->select($columns)->orderBy($sort, $direction);
        if ($sort !== $model->getKeyName()) {
            $query->orderBy($model->getKeyName());
        }
        $this->applySearch($query, $model, trim((string) ($data['search'] ?? '')));

        $count = (clone $query)->count();
        $this->audit->record('grid.export', [
            'search' => $data['search'] ?? '',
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
