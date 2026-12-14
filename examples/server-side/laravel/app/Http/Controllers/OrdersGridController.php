<?php
declare(strict_types=1);

namespace App\Http\Controllers;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use OpenGridAI\Core\Grid;
use OpenGridAI\Laravel\Models\OrderLine;

/**
 * Hand-written Laravel integration example.
 *
 * The packaged `OpenGridAI\Laravel\Http\Controllers\GridController` already
 * accepts `filters` and `logic`; this controller shows the same pattern when
 * you need a custom route, response shape or model.
 */
final class OrdersGridController extends Controller
{
    private const COLUMNS = ['id', 'order_no', 'product', 'status', 'units', 'revenue', 'ordered_at', 'owner'];
    private const SEARCH_FIELDS = ['order_no', 'product', 'owner'];

    public function __invoke(Request $request): JsonResponse
    {
        $data = $request->validate([
            'page' => ['sometimes', 'integer', 'min:0'],
            'pageSize' => ['sometimes', 'integer', 'min:1', 'max:200'],
            'search' => ['sometimes', 'string', 'max:200'],
            'sort' => ['sometimes', 'string', 'max:64'],
            'direction' => ['sometimes', 'in:asc,desc'],
            'filters' => ['sometimes'],
            'logic' => ['sometimes', 'in:and,or'],
            'logicOperator' => ['sometimes', 'in:and,or'],
        ]);

        $size = (int) ($data['pageSize'] ?? 50);
        $sort = in_array($data['sort'] ?? '', self::COLUMNS, true) ? $data['sort'] : 'id';
        $direction = ($data['direction'] ?? 'asc') === 'desc' ? 'desc' : 'asc';

        $filters = Grid::normalizeFilters($data['filters'] ?? []);
        $logic = strtolower((string) ($data['logic'] ?? $data['logicOperator'] ?? $filters['logicOperator'])) === 'or'
            ? 'or'
            : 'and';

        $query = OrderLine::query()->select(self::COLUMNS);

        $search = trim((string) ($data['search'] ?? ''));
        if ($search !== '') {
            $needle = '%' . mb_strtolower($search) . '%';
            $query->where(static function ($nested) use ($needle): void {
                foreach (self::SEARCH_FIELDS as $field) {
                    $nested->orWhereRaw('LOWER(' . $field . ') LIKE ?', [$needle]);
                }
            });
        }

        $this->applyFilters($query, $filters['items'], $logic);

        $paginator = $query
            ->orderBy($sort, $direction)
            ->paginate($size, ['*'], 'page', (int) ($data['page'] ?? 0) + 1);

        return response()->json([
            'rows' => $paginator->items(),
            'total' => $paginator->total(),
            'page' => $paginator->currentPage() - 1,
            'pageCount' => $paginator->lastPage(),
            'pageSize' => $size,
            'filters' => $filters['items'],
            'logicOperator' => $logic,
        ]);
    }

    /**
     * @param list<array{field: string, operator: string, value: mixed}> $items
     */
    private function applyFilters($query, array $items, string $logic): void
    {
        if ($items === []) {
            return;
        }

        $query->where(function ($outer) use ($items, $logic): void {
            $applied = 0;
            foreach ($items as $item) {
                $field = (string) ($item['field'] ?? '');
                $operator = (string) ($item['operator'] ?? '');
                if ($field === '' || !in_array($field, self::COLUMNS, true)) {
                    abort(400, 'Unsupported filter field: ' . $field);
                }

                $value = $item['value'] ?? '';
                $unary = $operator === 'isEmpty' || $operator === 'isNotEmpty';
                if (!$unary && !$this->isActive($operator, $value, $item)) {
                    continue;
                }

                $column = 'order_lines.' . $field;
                $condition = static function ($inner) use ($column, $operator, $value, $item): void {
                    switch ($operator) {
                        case 'contains':
                        case 'doesNotContain':
                        case 'startsWith':
                        case 'endsWith':
                            $needle = mb_strtolower((string) $value);
                            $pattern = match ($operator) {
                                'startsWith' => $needle . '%',
                                'endsWith' => '%' . $needle,
                                default => '%' . $needle . '%',
                            };
                            if ($operator === 'doesNotContain') {
                                $inner->whereRaw('(' . $column . ' IS NULL OR LOWER(' . $column . ') NOT LIKE ?)', [$pattern]);
                            } else {
                                $inner->whereRaw('LOWER(' . $column . ') LIKE ?', [$pattern]);
                            }
                            break;
                        case 'equals':
                            $inner->whereRaw('LOWER(' . $column . ') = ?', [mb_strtolower((string) $value)]);
                            break;
                        case 'doesNotEqual':
                            $inner->whereRaw('(' . $column . ' IS NULL OR LOWER(' . $column . ') <> ?)', [mb_strtolower((string) $value)]);
                            break;
                        case 'isEmpty':
                            $inner->where(static function ($nested) use ($column): void {
                                $nested->whereNull($column)->orWhere($column, '=', '');
                            });
                            break;
                        case 'isNotEmpty':
                            $inner->whereNotNull($column)->where($column, '<>', '');
                            break;
                        case 'between':
                            $pair = is_array($value) ? $value : [$value, $item['valueTo'] ?? ''];
                            $inner->whereBetween($column, [$pair[0], $pair[1]]);
                            break;
                        case 'isAnyOf':
                            $list = is_array($value) ? $value : explode(',', (string) $value);
                            $inner->whereIn($column, array_values(array_filter(array_map(
                                static fn ($entry): string => trim((string) $entry),
                                $list,
                            ), static fn (string $entry): bool => $entry !== '')));
                            break;
                        case 'greaterThan':
                        case 'greaterThanOrEqual':
                        case 'lessThan':
                        case 'lessThanOrEqual':
                            $symbol = match ($operator) {
                                'greaterThan' => '>',
                                'greaterThanOrEqual' => '>=',
                                'lessThan' => '<',
                                default => '<=',
                            };
                            $inner->whereRaw($column . ' ' . $symbol . ' ?', [$value]);
                            break;
                        default:
                            abort(400, 'Unsupported filter operator: ' . $operator);
                    }
                };

                if ($logic === 'or' && $applied > 0) {
                    $outer->orWhere($condition);
                } else {
                    $outer->where($condition);
                }
                $applied++;
            }
        });
    }

    private function isActive(string $operator, mixed $value, array $item): bool
    {
        if ($operator === 'between') {
            $pair = is_array($value) ? $value : [$value, $item['valueTo'] ?? ''];
            return count($pair) >= 2 && (string) $pair[0] !== '' && (string) $pair[1] !== '';
        }
        if ($operator === 'isAnyOf') {
            $list = is_array($value) ? $value : explode(',', (string) $value);
            return array_filter($list, static fn ($entry): bool => trim((string) $entry) !== '') !== [];
        }
        return $value !== '' && $value !== null;
    }
}
