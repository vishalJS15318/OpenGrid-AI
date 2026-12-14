<?php
declare(strict_types=1);

require_once __DIR__ . '/../../packages/php/core/src/Grid.php';
require_once __DIR__ . '/../../packages/php/core/src/AuditLogger.php';
require_once __DIR__ . '/../data/orders.php';

use OpenGridAI\Core\AuditLogger;
use OpenGridAI\Core\Grid;

$grid = new Grid();
$allRows = opengrid_demo_orders();
$columns = opengrid_demo_columns();
$summary = opengrid_demo_summary($allRows);

$sortable = ['id', 'orderNo', 'product', 'category', 'warehouse', 'region', 'status', 'units', 'unitPrice', 'discountPct', 'revenue', 'weightKg', 'orderedAt', 'owner'];
$searchFields = ['orderNo', 'product', 'category', 'warehouse', 'region', 'status', 'owner', 'sku'];

$requestedSort = (string) ($_GET['sort'] ?? 'orderedAt');
$sort = in_array($requestedSort, $sortable, true) ? $requestedSort : 'orderedAt';
$direction = ($_GET['direction'] ?? 'desc') === 'asc' ? 'asc' : 'desc';
$page = max(0, (int) ($_GET['page'] ?? 0));
$pageSize = min(50, max(5, (int) ($_GET['pageSize'] ?? 12)));
$filter = mb_substr(trim((string) ($_GET['q'] ?? '')), 0, 100);

$options = [
    'fields' => $searchFields,
    'filter' => $filter,
    'sort' => $sort,
    'direction' => $direction,
    'page' => $page,
    'pageSize' => $pageSize,
];
$result = $grid->process($allRows, $options);

$auditFile = __DIR__ . '/audit.log';
$audit = AuditLogger::toFile($auditFile);
$actor = 'demo@opengrid.local';

if (isset($_GET['csv'])) {
    $export = $grid->process($allRows, ['fields' => $searchFields, 'filter' => $filter, 'sort' => $sort, 'direction' => $direction, 'page' => 0, 'pageSize' => 1000]);
    $audit->record('grid.export', ['filter' => $filter, 'sort' => $sort, 'direction' => $direction, 'rows' => $export['total']], $actor);
    header('Content-Type: text/csv; charset=utf-8');
    header('Content-Disposition: attachment; filename="opengrid-orders.csv"');
    echo "\u{FEFF}" . $grid->csv($export['rows'], $columns);
    exit;
}

$audit->record('grid.read', ['filter' => $filter, 'sort' => $sort, 'direction' => $direction, 'page' => $page, 'pageSize' => $pageSize], $actor);
$verification = $audit->verify();
$recentAudit = $audit->recent(6);

if (isset($_GET['api'])) {
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode([
        'rows' => $result['rows'],
        'total' => $result['total'],
        'page' => $result['page'],
        'pageCount' => $result['pageCount'],
        'pageSize' => $result['pageSize'],
        'summary' => $summary,
        'audit' => $recentAudit,
        'auditChain' => $verification,
    ], JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE);
    exit;
}

$money = static fn (float|int $value): string => '₹' . number_format((float) $value, 0);
$e = static fn (mixed $value): string => htmlspecialchars((string) $value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
?><!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>OpenGrid PHP Demo</title>
  <link rel="stylesheet" href="../html/style.css">
</head>
<body>
  <header>
    <a class="back" href="../html/index.html">← JavaScript examples</a>
    <h1>OpenGrid-AI · Core PHP</h1>
    <p>Server-rendered page backed by the standalone PHP <code>Grid</code> class and the shared 322-line demo dataset (<code>examples/data/orders.php</code>). Every read and export is appended to a SHA-256 hash-chained audit log.</p>
  </header>
  <main>
    <section class="panel">
      <div class="stats">
        <div class="stat"><span class="stat-label">Order lines</span><b><?= $e((string) $summary['lines']) ?></b></div>
        <div class="stat"><span class="stat-label">Orders</span><b><?= $e((string) $summary['orders']) ?></b></div>
        <div class="stat"><span class="stat-label">Units</span><b><?= $e(number_format($summary['units'])) ?></b></div>
        <div class="stat"><span class="stat-label">Revenue</span><b><?= $e($money($summary['revenue'])) ?></b></div>
      </div>

      <div class="toolbar">
        <input id="q" type="search" placeholder="Search order, product, owner…" value="<?= $e($filter) ?>" aria-label="Search rows">
        <select id="page-size" aria-label="Rows per page">
          <?php foreach ([10, 12, 25, 50] as $size): ?>
            <option value="<?= $size ?>"<?= $size === $pageSize ? ' selected' : '' ?>><?= $size ?> per page</option>
          <?php endforeach; ?>
        </select>
        <a class="chip" id="csv" href="?csv=1&amp;q=<?= rawurlencode($filter) ?>&amp;sort=<?= $e($sort) ?>&amp;direction=<?= $e($direction) ?>">Download CSV</a>
        <span id="meta" class="muted" role="status"></span>
      </div>

      <div class="grid-wrap">
        <table>
          <thead>
            <tr>
              <th scope="col">Order</th>
              <th scope="col">Product</th>
              <th scope="col">Category</th>
              <th scope="col">Warehouse</th>
              <th scope="col">Status</th>
              <th scope="col" class="num">Units</th>
              <th scope="col" class="num">Revenue</th>
              <th scope="col">Ordered</th>
            </tr>
          </thead>
          <tbody id="rows">
            <?php foreach ($result['rows'] as $row): ?>
              <tr>
                <td><?= $e($row['orderNo']) ?></td>
                <td><?= $e($row['product']) ?></td>
                <td><?= $e($row['category']) ?></td>
                <td><?= $e($row['warehouse']) ?></td>
                <td><?= $e($row['status']) ?></td>
                <td class="num"><?= $e(number_format((float) $row['units'])) ?></td>
                <td class="num"><?= $e($money((float) $row['revenue'])) ?></td>
                <td><?= $e($row['orderedAt']) ?></td>
              </tr>
            <?php endforeach; ?>
          </tbody>
        </table>
      </div>

      <div class="pager">
        <button id="prev" type="button"<?= $page <= 0 ? ' disabled' : '' ?>>Previous</button>
        <span id="page" class="muted">Page <?= $result['pageCount'] ? $result['page'] + 1 : 0 ?> / <?= $result['pageCount'] ?> · <?= $e(number_format($result['total'])) ?> matching rows</span>
        <button id="next" type="button"<?= $result['page'] + 1 >= $result['pageCount'] ? ' disabled' : '' ?>>Next</button>
      </div>

      <h2>Audit log
        <span class="chip <?= $verification['ok'] ? 'ok' : 'bad' ?>"><?= $verification['ok'] ? 'hash chain verified' : 'chain broken at #' . $e((string) $verification['brokenAt']) ?></span>
      </h2>
      <pre id="audit" class="result"><?php
        echo $e($recentAudit === [] ? 'No events yet.' : implode("\n", array_map(
            static fn (array $event): string => json_encode($event, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
            $recentAudit,
        )));
      ?></pre>
      <p class="hint">Every read and export appends a SHA-256 hash-chained record signed with the previous entry, so edited or reordered lines fail verification (<code><?= $e((string) $auditFile) ?></code>). Column sorting by the server is limited to an allow-list; unknown fields are replaced with <code>orderedAt</code>. The JSON endpoint is at <code>?api=1</code>.</p>
    </section>
  </main>
  <script>
    const state = {
      q: <?= json_encode($filter, JSON_UNESCAPED_UNICODE) ?>,
      sort: <?= json_encode($sort) ?>,
      direction: <?= json_encode($direction) ?>,
      page: <?= (int) $page ?>,
      pageSize: <?= (int) $pageSize ?>,
    };
    const $ = (id) => document.getElementById(id);
    const money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });

    function cell(text, className) {
      const td = document.createElement('td');
      td.textContent = text == null ? '' : String(text);
      if (className) td.className = className;
      return td;
    }

    function render(data) {
      const body = $('rows');
      body.replaceChildren();
      for (const row of data.rows) {
        const tr = document.createElement('tr');
        tr.append(
          cell(row.orderNo),
          cell(row.product),
          cell(row.category),
          cell(row.warehouse),
          cell(row.status),
          cell(Number(row.units).toLocaleString('en-IN'), 'num'),
          cell(money.format(row.revenue), 'num'),
          cell(row.orderedAt),
        );
        body.append(tr);
      }
      if (!data.rows.length) {
        const tr = document.createElement('tr');
        const td = cell('No rows match the current filters.');
        td.colSpan = 8;
        td.className = 'empty';
        tr.append(td);
        body.append(tr);
      }
      $('page').textContent = `Page ${data.pageCount ? data.page + 1 : 0} / ${data.pageCount} · ${data.total.toLocaleString('en-IN')} matching rows`;
      $('prev').disabled = data.page === 0;
      $('next').disabled = data.page + 1 >= data.pageCount;
      $('meta').textContent = `${data.total.toLocaleString('en-IN')} rows · audited server-side`;
      if (data.audit) $('audit').textContent = data.audit.map((event) => JSON.stringify(event)).join('\n');
      $('csv').href = `?csv=1&q=${encodeURIComponent(state.q)}&sort=${state.sort}&direction=${state.direction}`;
    }

    async function load() {
      const params = new URLSearchParams({ api: '1', q: state.q, sort: state.sort, direction: state.direction, page: String(state.page), pageSize: String(state.pageSize) });
      const response = await fetch('?' + params, { headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error('Request failed: HTTP ' + response.status);
      render(await response.json());
    }

    let timer;
    $('q').addEventListener('input', (event) => {
      state.q = event.target.value;
      state.page = 0;
      clearTimeout(timer);
      timer = setTimeout(load, 180);
    });
    $('page-size').addEventListener('change', (event) => {
      state.pageSize = Number(event.target.value);
      state.page = 0;
      load();
    });
    $('prev').addEventListener('click', () => {
      state.page = Math.max(0, state.page - 1);
      load();
    });
    $('next').addEventListener('click', () => {
      state.page += 1;
      load();
    });
  </script>
</body>
</html>
