<?php
declare(strict_types=1);

/**
 * Core PHP server-side filtering example.
 *
 * Run from the repository root:
 *   php -S 127.0.0.1:8081 -t examples/server-side/php-core
 *
 * Then:
 *   curl "http://127.0.0.1:8081/?filters=%5B%7B%22field%22%3A%22status%22%2C%22operator%22%3A%22equals%22%2C%22value%22%3A%22Delivered%22%7D%5D&limit=10"
 *
 * The endpoint creates a disposable SQLite database from the shared demo
 * dataset and delegates to `SqlGridRepository`, so the SQL predicate is built
 * from the same allow-lists and bound parameters used in production.
 */

require_once __DIR__ . '/../../../packages/php/core/src/Grid.php';
require_once __DIR__ . '/../../../packages/php/core/src/SqlGridRepository.php';
require_once __DIR__ . '/../../data/orders.php';

use OpenGridAI\Core\Grid;
use OpenGridAI\Core\SqlGridRepository;

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

$columns = [
    'id', 'orderNo', 'sku', 'product', 'category', 'warehouse', 'region', 'carrier',
    'status', 'units', 'unitPrice', 'discountPct', 'revenue', 'weightKg', 'orderedAt',
    'owner', 'note',
];
$searchFields = ['orderNo', 'sku', 'product', 'category', 'warehouse', 'region', 'status', 'owner', 'note'];

try {
    $pdo = new PDO('sqlite::memory:');
    $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
    $pdo->exec(
        'CREATE TABLE orders (' . implode(', ', array_map(
            static fn (string $column): string => $column === 'id'
                ? '"id" INTEGER PRIMARY KEY'
                : '"' . $column . '" ' . (in_array($column, ['units', 'discountPct'], true)
                    ? 'INTEGER'
                    : (in_array($column, ['unitPrice', 'revenue', 'weightKg'], true) ? 'REAL' : 'TEXT')),
            $columns,
        )) . ')'
    );

    $placeholders = implode(', ', array_fill(0, count($columns), '?'));
    $insert = $pdo->prepare('INSERT INTO orders (' . implode(', ', array_map(
        static fn (string $column): string => '"' . $column . '"',
        $columns,
    )) . ') VALUES (' . $placeholders . ')');
    $pdo->beginTransaction();
    foreach (opengrid_demo_orders() as $row) {
        $insert->execute(array_map(static fn (string $column) => $row[$column] ?? null, $columns));
    }
    $pdo->commit();

    $repository = new SqlGridRepository($pdo, 'orders', $columns, $searchFields, 'id');

    $filters = Grid::normalizeFilters($_GET['filters'] ?? []);
    $logic = strtolower((string) ($_GET['logic'] ?? $_GET['logicOperator'] ?? $filters['logicOperator'])) === 'or'
        ? 'or'
        : 'and';

    $sort = (string) ($_GET['sort'] ?? 'orderedAt');
    if (!in_array($sort, $columns, true)) {
        $sort = 'orderedAt';
    }
    $direction = ($_GET['direction'] ?? 'desc') === 'asc' ? 'asc' : 'desc';
    $limit = max(1, min(200, (int) ($_GET['limit'] ?? $_GET['pageSize'] ?? 25)));
    $page = max(0, (int) ($_GET['page'] ?? 0));

    $result = $repository->page([
        'search' => (string) ($_GET['search'] ?? $_GET['q'] ?? ''),
        'sort' => $sort,
        'direction' => $direction,
        'limit' => $limit,
        'offset' => $page * $limit,
        'cursor' => (string) ($_GET['cursor'] ?? '') ?: null,
        'filters' => $filters['items'],
        'logic' => $logic,
    ]);

    echo json_encode([
        'rows' => $result['rows'],
        'total' => $result['total'],
        'limit' => $result['limit'],
        'mode' => $result['mode'],
        'nextCursor' => $result['nextCursor'],
        'hasMore' => $result['hasMore'],
        'page' => $page,
        'pageCount' => (int) ceil($result['total'] / $result['limit']),
        'sort' => $sort,
        'direction' => $direction,
        'filters' => $filters['items'],
        'logicOperator' => $logic,
    ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
} catch (Throwable $error) {
    http_response_code(400);
    echo json_encode(['error' => $error->getMessage()], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
}
