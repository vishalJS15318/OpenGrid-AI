<?php
declare(strict_types=1);

/**
 * Dependency-free test runner for the standalone PHP core.
 * Run with: php packages/php/core/tests/run.php
 */

require_once __DIR__ . '/../src/Grid.php';
require_once __DIR__ . '/../src/AccessPolicy.php';
require_once __DIR__ . '/../src/AuditLogger.php';
require_once __DIR__ . '/../src/SqlGridRepository.php';

use OpenGridAI\Core\AccessPolicy;
use OpenGridAI\Core\AuditLogger;
use OpenGridAI\Core\Grid;
use OpenGridAI\Core\SqlGridRepository;

$passed = 0;
$failed = 0;

function check(string $name, bool $ok, string $detail = ''): void
{
    global $passed, $failed;
    if ($ok) {
        $passed++;
        echo "  ok  {$name}\n";
        return;
    }
    $failed++;
    echo "FAIL  {$name}" . ($detail !== '' ? " — {$detail}" : '') . "\n";
}

function throws(string $name, callable $fn, string $needle): void
{
    try {
        $fn();
        check($name, false, 'no exception thrown');
    } catch (Throwable $error) {
        check($name, str_contains($error->getMessage(), $needle), $error->getMessage());
    }
}

$grid = new Grid();
$rows = [
    ['id' => 1, 'name' => 'Corrugated Box', 'qty' => 10],
    ['id' => 2, 'name' => 'Packing Tape', 'qty' => 4],
    ['id' => 3, 'name' => 'Stretch Wrap', 'qty' => 40],
    ['id' => 4, 'name' => 'Label Roll', 'qty' => null],
    ['id' => 5, 'name' => 'Safety Gloves', 'qty' => 25],
];

echo "Grid::process\n";
$filtered = $grid->process($rows, ['fields' => ['name'], 'filter' => 'PACK', 'page' => 0, 'pageSize' => 10]);
check('filters case-insensitively', $filtered['total'] === 1 && $filtered['rows'][0]['name'] === 'Packing Tape');
$sorted = $grid->process($rows, ['sort' => 'qty', 'direction' => 'desc', 'pageSize' => 10]);
check('sorts numerically descending', $sorted['rows'][0]['qty'] === 40);
$nulls = $grid->process($rows, ['sort' => 'qty', 'direction' => 'asc', 'pageSize' => 10]);
check('places nulls first when ascending', $nulls['rows'][0]['qty'] === null);
$page = $grid->process($rows, ['page' => 1, 'pageSize' => 2]);
check('paginates with total and page count', $page['total'] === 5 && $page['pageCount'] === 3 && count($page['rows']) === 2 && $page['rows'][0]['id'] === 3);
$clamped = $grid->process($rows, ['page' => -3, 'pageSize' => 9999]);
check('clamps page and page size', $clamped['page'] === 0 && $clamped['pageSize'] === 1000);
$empty = $grid->process($rows, ['filter' => 'no-such-row', 'fields' => ['name']]);
check('returns an empty page safely', $empty['total'] === 0 && $empty['pageCount'] === 0 && $empty['rows'] === []);

echo "\nGrid::filters\n";
$matching = $grid->process($rows, [
    'filters' => [['field' => 'name', 'operator' => 'contains', 'value' => 'PACK']],
    'pageSize' => 10,
]);
check('filters a structured contains item', $matching['total'] === 1 && $matching['rows'][0]['name'] === 'Packing Tape');
$jsonFilters = json_encode([
    'items' => [['field' => 'qty', 'operator' => '>', 'value' => 10]],
    'logicOperator' => 'and',
]);
$numeric = $grid->process($rows, ['filters' => $jsonFilters, 'pageSize' => 10]);
check('accepts JSON and operator aliases', $numeric['total'] === 2 && $numeric['rows'][0]['name'] === 'Stretch Wrap');
$between = $grid->process($rows, [
    'filters' => [['field' => 'qty', 'operator' => 'between', 'value' => [4, 25]]],
    'pageSize' => 10,
]);
check('supports between', $between['total'] === 3);
$anyOf = $grid->process($rows, [
    'filters' => [['field' => 'name', 'operator' => 'isAnyOf', 'value' => 'Packing Tape, Safety Gloves']],
    'pageSize' => 10,
]);
check('supports isAnyOf', $anyOf['total'] === 2);
$orLogic = $grid->process($rows, [
    'filters' => [
        'items' => [
            ['field' => 'name', 'operator' => 'contains', 'value' => 'wrap'],
            ['field' => 'qty', 'operator' => 'isEmpty', 'value' => ''],
        ],
        'logicOperator' => 'or',
    ],
    'pageSize' => 10,
]);
check('combines filters with OR', $orLogic['total'] === 2);
$inactive = $grid->process($rows, [
    'filters' => [['field' => 'name', 'operator' => 'contains', 'value' => '']],
    'pageSize' => 10,
]);
check('ignores a half-built filter row', $inactive['total'] === 5);

echo "\nGrid::formula\n";
check('evaluates precedence', abs($grid->formula('=2+3*4', []) - 14.0) < 1e-9);
check('evaluates parentheses and unary minus', abs($grid->formula('=- (2+3) * 2', []) + 10.0) < 1e-9);
check('reads numeric cells', abs($grid->formula('=[qty]*[price]', ['qty' => 3, 'price' => 4.5]) - 13.5) < 1e-9);
check('accepts numeric strings', abs($grid->formula('=[qty]+1', ['qty' => '4']) - 5.0) < 1e-9);
check('supports exponentiation', abs($grid->formula('=2^10', []) - 1024.0) < 1e-9);
check('supports postfix percent', abs($grid->formula('=50%', []) - 0.5) < 1e-9);
check('rounds with ROUND', abs($grid->formula('=ROUND([net] * 0.18, 2)', ['net' => 1234.567]) - 222.22) < 1e-9);
check('supports CEILING and FLOOR', abs($grid->formula('=CEILING(4.1)', []) - 5.0) < 1e-9 && abs($grid->formula('=FLOOR(4.9)', []) - 4.0) < 1e-9);
check('IF picks a branch lazily', $grid->formula('=IF([units] > 10, "Bulk", "Std")', ['units' => 11]) === 'Bulk');
check('IF does not evaluate the unused branch', $grid->formula('=IF(TRUE, 1, 1/0)', []) == 1.0);
check('IFERROR returns the fallback', abs($grid->formula('=IFERROR(1/0, 7)', []) - 7.0) < 1e-9);
check('SUM aggregates a whole column', abs($grid->formula('=SUM([amount])', ['amount' => 5], [['amount' => 5], ['amount' => 7], ['amount' => 9]]) - 21.0) < 1e-9);
check('AVERAGE ignores blanks and text', abs($grid->formula('=AVERAGE([amount])', [], [['amount' => 4], ['amount' => 'x'], ['amount' => 8]]) - 6.0) < 1e-9);
check('COUNT counts numeric cells', $grid->formula('=COUNT([amount])', [], [['amount' => 4], ['amount' => 'x'], ['amount' => 8]]) === 2);
check('MIN and MAX work across rows', abs($grid->formula('=MAX([amount]) - MIN([amount])', [], [['amount' => 4], ['amount' => 8]]) - 4.0) < 1e-9);
check('compares text', $grid->formula('=IF([status] = "Open", 1, 0)', ['status' => 'Open']) == 1.0);
check('supports AND/OR/NOT', $grid->formula('=AND(TRUE, NOT(FALSE))', []) === true && $grid->formula('=OR(FALSE, FALSE)', []) === false);
check('concatenates with &', $grid->formula('=[sku] & "-" & [region]', ['sku' => 'A1', 'region' => 'North']) === 'A1-North');
check('supports CONCAT and text functions', $grid->formula('=UPPER(LEFT(CONCAT([a], [b]), 3))', ['a' => 'no', 'b' => 'rth']) === 'NOR');
throws('rejects division by zero', static fn () => $grid->formula('=1/0', []), 'Division by zero');
throws('rejects unknown functions', static fn () => $grid->formula('=EVIL([qty])', ['qty' => 1]), 'Unknown function');
throws('rejects empty cells', static fn () => $grid->formula('=[qty]+1', ['qty' => '']), 'Invalid cell');
throws('rejects trailing tokens', static fn () => $grid->formula('=(1+2))', []), 'Invalid formula');
throws('rejects bare identifiers', static fn () => $grid->formula('=qty', []), 'Unsupported formula');

echo "\nGrid::pivot\n";
$sales = [
    ['team' => 'North', 'month' => 'Jan', 'amount' => 10],
    ['team' => 'North', 'month' => 'Feb', 'amount' => 5],
    ['team' => 'South', 'month' => 'Jan', 'amount' => 7],
    ['team' => 'South', 'month' => 'Feb', 'amount' => 3],
];
$basic = $grid->pivot($sales, ['rowField' => 'team', 'columnField' => 'month', 'valueField' => 'amount']);
check('keeps the single-field API', $basic['columns'] === ['team', 'Feb', 'Jan'] && count($basic['rows']) === 2);
check('totals each column', $basic['totals']['Jan'] == 17.0 && $basic['totals']['Feb'] == 8.0);
check('fills each row', $basic['rows'][0]['Jan'] == 10.0 && $basic['rows'][1]['Feb'] == 3.0);
$multi = $grid->pivot($sales, [
    'rowFields' => ['team'],
    'columnFields' => ['month'],
    'valueFields' => [
        ['field' => 'amount', 'aggregate' => 'sum'],
        ['field' => 'amount', 'aggregate' => 'avg', 'label' => 'avg'],
    ],
]);
check('supports multiple measures', count($multi['valueColumns']) === 4 && isset($multi['rows'][0]['Jan (avg)']));
$double = $grid->pivot(
    [...$sales, ['team' => 'North', 'month' => 'Jan', 'amount' => 20]],
    [
        'rowFields' => ['team'],
        'columnFields' => ['month'],
        'valueFields' => [
            ['field' => 'amount', 'aggregate' => 'sum'],
            ['field' => 'amount', 'aggregate' => 'avg', 'label' => 'avg'],
        ],
    ],
);
check('applies each aggregate separately', abs($double['rows'][0]['Jan (amount)'] - 30.0) < 1e-9 && abs($double['rows'][0]['Jan (avg)'] - 15.0) < 1e-9);
$grouped = $grid->pivot($sales, [
    'rowFields' => ['team', 'month'],
    'columnFields' => ['month'],
    'valueFields' => [['field' => 'amount', 'aggregate' => 'count']],
    'includeSubtotals' => true,
]);
$subtotals = array_values(array_filter($grouped['rows'], static fn (array $row): bool => !empty($row['__subtotal'])));
check('emits one subtotal per group', count($subtotals) === 2 && $subtotals[0]['team'] === 'North');
check('counts instead of summing', $subtotals[0]['Feb'] === 1 && $grouped['totals']['Jan'] === 2);
throws('requires a row field', static fn () => $grid->pivot($sales, ['columnField' => 'month', 'valueField' => 'amount']), 'row field');
throws('requires a value field', static fn () => $grid->pivot($sales, ['rowField' => 'team', 'columnField' => 'month']), 'value field');

echo "\nGrid::csv\n";
$csv = $grid->csv(
    [
        ['name' => 'Pallet wrap, 500mm "heavy"', 'note' => '=HYPERLINK("https://evil","x")'],
        ['name' => 'Safe', 'note' => '+1'],
    ],
    [['field' => 'name', 'header' => 'Product'], ['field' => 'note', 'header' => 'Note']],
);
check('writes the header row', str_starts_with($csv, "Product,Note\n"));
check('quotes commas and embedded quotes', str_contains($csv, '"Pallet wrap, 500mm ""heavy"""'));
check('prefixes formula injection', str_contains($csv, '"\'=HYPERLINK'));
check('prefixes plus-based injection', str_contains($csv, "'+1"));
check('does not write a UTF-8 BOM itself', !str_starts_with($csv, "\u{FEFF}"));

echo "\nAccessPolicy\n";
$policy = new AccessPolicy();
check('admin can delete', $policy->allows(['role' => 'admin'], 'delete'));
check('viewer cannot delete', !$policy->allows(['role' => 'viewer'], 'delete'));
check('explicit permission grants export', $policy->allows(['role' => 'viewer', 'permissions' => ['grid' => ['export']]], 'export'));
check('wildcard resource grants audit', $policy->allows(['role' => 'viewer', 'permissions' => ['*' => ['audit']]], 'audit'));
check('unknown role is denied', !$policy->allows(['role' => 'nobody'], 'read'));
check('missing principal is denied', !$policy->allows([], 'read'));
throws('authorize throws for a denied action', static fn () => $policy->authorize(['role' => 'viewer'], 'delete'), 'Forbidden');

echo "\nAuditLogger\n";
$events = [];
$logger = new AuditLogger(static function (array $event) use (&$events): void {
    $events[] = $event;
});
$logger->record('grid.update', ['tenant' => 't-1', 'row' => 7]);
check('forwards a structured audit event', count($events) === 1 && $events[0]['action'] === 'grid.update' && $events[0]['context']['row'] === 7);
check('adds an occurred_at timestamp', isset($events[0]['occurred_at']) && strtotime((string) $events[0]['occurred_at']) !== false);
throws('rejects a writer-less logger', static fn () => new AuditLogger(), 'callable');
throws('rejects a non-callable writer', static fn () => new AuditLogger('nope'), 'callable');

$auditFile = sys_get_temp_dir() . '/opengrid-audit-' . bin2hex(random_bytes(4)) . '/audit.jsonl';
$chain = AuditLogger::toFile($auditFile);
check('creates the audit directory on demand', is_file($auditFile) === false);
$chain->record('grid.read', ['rows' => 12], 'asha@example.com');
$chain->record('grid.export', ['rows' => 322], 'asha@example.com');
$chain->record('grid.delete', ['row' => 'ORD-1'], 'ravi@example.com');
check('appends one record per event', $chain->count() === 3);
$entries = $chain->recent(10);
check('recent() returns the tail oldest-first', count($entries) === 3 && $entries[0]['action'] === 'grid.read');
check('records the actor', $entries[2]['actor'] === 'ravi@example.com');
check('links the chain from genesis', $entries[0]['prevHash'] === AuditLogger::GENESIS_HASH && $entries[1]['prevHash'] === $entries[0]['hash']);
check('verifies an intact chain', $chain->verify() === ['ok' => true, 'checked' => 3, 'brokenAt' => null]);

$tampered = file_get_contents($auditFile);
$lines = array_values(array_filter(explode("\n", (string) $tampered)));
$second = json_decode($lines[1], true);
$second['action'] = 'grid.read';
$lines[1] = json_encode($second, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
file_put_contents($auditFile, implode("\n", $lines) . "\n");
$verification = $chain->verify();
check('detects an edited record', $verification['ok'] === false && $verification['brokenAt'] === 2);
check('keeps hashing deterministic', AuditLogger::hashEntry(['b' => 1, 'a' => 2]) === AuditLogger::hashEntry(['a' => 2, 'b' => 1]));

echo "\nSqlGridRepository\n";
$pdo = new PDO('sqlite::memory:');
$pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
$pdo->exec('CREATE TABLE orders (id INTEGER PRIMARY KEY, orderNo TEXT NOT NULL, product TEXT NOT NULL, units INTEGER, revenue REAL)');
$insert = $pdo->prepare('INSERT INTO orders (orderNo, product, units, revenue) VALUES (?, ?, ?, ?)');
foreach ([
    ['ORD-1', 'Pallet wrap', 10, 1200.0],
    ['ORD-2', 'Stretch film', 4, 500.0],
    ['ORD-3', 'Pallet corner', null, 900.0],
    ['ORD-4', 'Labels', 25, 300.0],
    ['ORD-5', 'Tape', 7, 150.0],
] as $line) {
    $insert->execute($line);
}
$repo = new SqlGridRepository($pdo, 'orders', ['id', 'orderNo', 'product', 'units', 'revenue'], ['orderNo', 'product']);
$firstPage = $repo->page(['limit' => 2]);
check('returns a page with a total', count($firstPage['rows']) === 2 && $firstPage['total'] === 5 && $firstPage['hasMore'] === true);
check('sorts by the id tiebreaker', $firstPage['rows'][0]['orderNo'] === 'ORD-1' && $firstPage['rows'][1]['orderNo'] === 'ORD-2');
check('emits an opaque keyset cursor', is_string($firstPage['nextCursor']) && !str_contains($firstPage['nextCursor'], 'ORD-'));
$secondPage = $repo->page(['limit' => 2, 'cursor' => $firstPage['nextCursor']]);
check('pages without overlap', $secondPage['rows'][0]['orderNo'] === 'ORD-3' && $secondPage['mode'] === 'keyset');
$search = $repo->page(['search' => 'PALLET', 'limit' => 10]);
check('searches case-insensitively', $search['total'] === 2);
$descending = $repo->page(['sort' => 'revenue', 'direction' => 'desc', 'limit' => 2]);
check('sorts numerically descending', $descending['rows'][0]['revenue'] == 1200.0);
$unknownSort = $repo->page(['sort' => 'revenue; DROP TABLE orders', 'limit' => 1]);
check('ignores a non-allow-listed sort', $unknownSort['rows'][0]['orderNo'] === 'ORD-1');
$nullSort = $repo->page(['sort' => 'units', 'limit' => 10]);
check('orders nulls last', $nullSort['rows'][4]['units'] === null);
$nullCursor = $repo->page(['sort' => 'units', 'limit' => 4])['nextCursor'];
$afterNull = $repo->page(['sort' => 'units', 'limit' => 4, 'cursor' => $nullCursor]);
check('pages across a null sort value', count($afterNull['rows']) === 1 && $afterNull['rows'][0]['units'] === null);
$offset = $repo->page(['offset' => 3, 'limit' => 10]);
check('supports offset paging', count($offset['rows']) === 2 && $offset['rows'][0]['orderNo'] === 'ORD-4' && $offset['mode'] === 'offset');
$filtered = $repo->page([
    'filters' => [['field' => 'product', 'operator' => 'contains', 'value' => 'PALLET']],
    'limit' => 10,
]);
check('filters with a bound contains clause', $filtered['total'] === 2);
$numericFilter = $repo->page([
    'filters' => [['field' => 'units', 'operator' => 'greaterThan', 'value' => 10]],
    'limit' => 10,
]);
check('filters numerically', $numericFilter['total'] === 1 && $numericFilter['rows'][0]['orderNo'] === 'ORD-4');
$rangeFilter = $repo->page([
    'filters' => [['field' => 'units', 'operator' => 'between', 'value' => [4, 10]]],
    'limit' => 10,
]);
check('filters between two values', $rangeFilter['total'] === 3);
$anyFilter = $repo->page([
    'filters' => [['field' => 'product', 'operator' => 'isAnyOf', 'value' => ['Tape', 'Labels']]],
    'limit' => 10,
]);
check('filters any-of values', $anyFilter['total'] === 2);
$emptyFilter = $repo->page([
    'filters' => [['field' => 'units', 'operator' => 'isEmpty']],
    'limit' => 10,
]);
check('filters empty cells', $emptyFilter['total'] === 1 && $emptyFilter['rows'][0]['orderNo'] === 'ORD-3');
$orFilter = $repo->page([
    'filters' => [
        'items' => [
            ['field' => 'product', 'operator' => 'contains', 'value' => 'tape'],
            ['field' => 'revenue', 'operator' => 'greaterThan', 'value' => 1000],
        ],
        'logicOperator' => 'or',
    ],
    'limit' => 10,
]);
check('combines filters with OR', $orFilter['total'] === 2);
$safeFilter = $repo->page([
    'filters' => [['field' => 'product', 'operator' => 'equals', 'value' => "' OR 1=1 --"]],
    'limit' => 10,
]);
check('binds hostile filter values', $safeFilter['total'] === 0 && $repo->page(['limit' => 10])['total'] === 5);
throws('rejects an unknown filter field', static fn () => $repo->page([
    'filters' => [['field' => 'secret', 'operator' => 'equals', 'value' => 'x']],
]), 'Unsupported filter field');
throws('rejects an unknown filter operator', static fn () => $repo->page([
    'filters' => [['field' => 'product', 'operator' => 'evil', 'value' => 'x']],
]), 'Unsupported filter operator');
$clamped = $repo->page(['limit' => 9999]);
check('clamps the page size', $clamped['limit'] === 200);
throws('rejects a tampered cursor', static fn () => $repo->page(['cursor' => 'not-a-cursor']), 'Invalid cursor');
throws('rejects an unsafe table name', static fn () => new SqlGridRepository($pdo, 'orders; DROP TABLE orders', ['id']), 'Invalid table');
throws('rejects an unsafe column name', static fn () => new SqlGridRepository($pdo, 'orders', ['id', 'id) --']), 'Invalid column');
throws('rejects a search field outside the allow-list', static fn () => new SqlGridRepository($pdo, 'orders', ['id'], ['secret']), 'Search fields');

echo "\n" . ($failed === 0 ? "PASS" : 'FAIL') . " — {$passed} passed, {$failed} failed\n";
exit($failed === 0 ? 0 : 1);
