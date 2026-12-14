import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aiFormulaColumns,
  makeOrderLines,
  money,
  orderColumns,
  orders,
  principals,
  summarise,
} from '../data/orders.js';

test('shared demo dataset is deterministic and reproducible', () => {
  assert.equal(orders.length, 322);
  assert.deepEqual(makeOrderLines(), orders);
  assert.notDeepEqual(makeOrderLines({ count: 5, seed: 1 }), makeOrderLines({ count: 5, seed: 2 }));
  assert.equal(makeOrderLines({ count: 5, edgeCases: false }).length, 5);
  assert.equal(makeOrderLines({ count: 5 }).length, 7);
});

test('every order line has a complete, typed schema', () => {
  const required = [
    'id',
    'orderNo',
    'sku',
    'product',
    'category',
    'warehouse',
    'region',
    'carrier',
    'status',
    'units',
    'unitPrice',
    'discountPct',
    'revenue',
    'weightKg',
    'orderedAt',
    'owner',
    'note',
  ];
  const ids = new Set();
  for (const row of orders) {
    for (const field of required) assert.ok(field in row, `missing ${field} on row ${row.id}`);
    assert.equal(typeof row.id, 'number');
    assert.ok(Number.isInteger(row.id));
    assert.ok(!ids.has(row.id), `duplicate id ${row.id}`);
    ids.add(row.id);
    assert.equal(typeof row.revenue, 'number');
    assert.ok(Number.isFinite(row.revenue));
    assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(row.orderedAt));
    assert.ok(!Number.isNaN(Date.parse(row.orderedAt)));
    assert.ok(['Delivered', 'In transit', 'Processing', 'Returned', 'Cancelled'].includes(row.status));
    assert.ok(row.units > 0);
    assert.ok(row.unitPrice > 0);
  }
  assert.equal(ids.size, orders.length);
});

test('column metadata points at real fields and exposes AI-safe columns', () => {
  const fields = new Set(orders.flatMap((row) => Object.keys(row)));
  for (const column of orderColumns) {
    assert.ok(fields.has(column.field), `column ${column.field} is not present in the dataset`);
    assert.ok(column.headerName);
    assert.ok(column.width >= 60);
  }
  for (const field of aiFormulaColumns) assert.ok(fields.has(field), `AI column ${field} is unknown`);
  assert.ok(!aiFormulaColumns.includes('owner'));
  assert.ok(!aiFormulaColumns.includes('note'));
  assert.ok(!aiFormulaColumns.includes('sku'));
});

test('edge rows exercise CSV quoting and spreadsheet injection', () => {
  const quoted = orders.find((row) => row.product.includes('"'));
  assert.ok(quoted, 'expected a product containing quotes');
  assert.ok(quoted.product.includes(','));
  const hostileOwner = orders.find((row) => String(row.owner).startsWith('=HYPERLINK'));
  assert.ok(hostileOwner, 'expected an owner starting with =HYPERLINK');
  const hostileNote = orders.find((row) => String(row.note).startsWith('=1+1'));
  assert.ok(hostileNote, 'expected a note starting with =1+1');
});

test('summary totals match a manual aggregation', () => {
  const summary = summarise(orders);
  assert.equal(summary.lines, orders.length);
  assert.equal(summary.orderCount, new Set(orders.map((row) => row.orderNo)).size);
  assert.equal(summary.units, orders.reduce((sum, row) => sum + row.units, 0));
  assert.equal(
    summary.revenue,
    Math.round(orders.reduce((sum, row) => sum + row.revenue, 0) * 100) / 100,
  );
  assert.deepEqual(summarise([]), { lines: 0, orderCount: 0, units: 0, revenue: 0 });
});

test('RBAC principals carry a role, tenant and explicit permissions', () => {
  assert.equal(principals.length, 4);
  for (const principal of principals) {
    assert.ok(principal.id);
    assert.ok(principal.name);
    assert.ok(principal.role);
    assert.ok(principal.tenantId.startsWith('tenant-'));
    assert.ok(Array.isArray(principal.permissions.grid));
  }
  const admin = principals.find((principal) => principal.role === 'admin');
  assert.ok(admin.permissions.grid.includes('audit'));
  const viewer = principals.find((principal) => principal.role === 'viewer');
  assert.deepEqual(viewer.permissions.grid, ['read']);
});

test('currency formatter produces INR output', () => {
  assert.match(money(1234), /₹/);
  assert.match(money(0), /₹/);
});
