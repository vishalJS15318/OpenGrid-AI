import test from 'node:test';
import assert from 'node:assert/strict';
import { openSqliteRepository, orderRowColumns } from '../src/rows.js';

let sqlite = true;
try {
  await import('node:sqlite');
} catch {
  sqlite = false;
}
const skip = sqlite ? false : 'node:sqlite is unavailable in this Node version';

const orders = [
  { id: 1, orderNo: 'ORD-1', status: 'Delivered', units: 10, revenue: 1000, orderedAt: '2025-01-01', product: 'Box' },
  { id: 2, orderNo: 'ORD-2', status: 'In transit', units: 4, revenue: 400, orderedAt: '2025-01-02', product: 'Tape' },
  { id: 3, orderNo: 'ORD-3', status: 'Delivered', units: 30, revenue: 3000, orderedAt: '2025-01-03', product: '100% cotton' },
  { id: 4, orderNo: 'ORD-4', status: 'Processing', units: 2, revenue: 200, orderedAt: '2025-01-04', product: 'Wrap' },
  { id: 5, orderNo: 'ORD-5', status: 'Returned', units: 8, revenue: 800, orderedAt: '2025-01-05', product: 'Gloves' },
];

const base = {
  file: ':memory:',
  table: 'orders',
  columns: orderRowColumns,
  seed: orders,
};

test('creates the schema, seeds once and reports totals', { skip }, async () => {
  const repo = await openSqliteRepository(base);
  try {
    const page = repo.list({ limit: 2, sort: 'orderedAt', direction: 'asc' });
    assert.equal(page.total, 5);
    assert.equal(page.rows.length, 2);
    assert.equal(page.hasMore, true);
    assert.equal(page.page, 0);
    assert.equal(page.pageCount, 3);
    assert.deepEqual(page.rows.map((row) => row.id), [1, 2]);
    assert.equal(repo.get(3).product, '100% cotton');
    assert.equal(repo.get(999), null);
    repo.ensureSchema(orders);
    assert.equal(repo.count(''), 5);
  } finally {
    repo.close();
  }
});

test('walks the whole table with a keyset cursor without duplicates', { skip }, async () => {
  const repo = await openSqliteRepository(base);
  try {
    for (const direction of ['asc', 'desc']) {
      const seen = [];
      let cursor = null;
      let guard = 0;
      do {
        const page = repo.list({ limit: 2, sort: 'revenue', direction, cursor });
        seen.push(...page.rows.map((row) => row.id));
        cursor = page.nextCursor;
        assert.ok(guard++ < 20);
      } while (cursor);
      assert.equal(seen.length, orders.length, direction);
      assert.equal(new Set(seen).size, orders.length, direction);
      const expected = direction === 'asc' ? [4, 2, 5, 1, 3] : [3, 1, 5, 2, 4];
      assert.deepEqual(seen, expected, direction);
    }
  } finally {
    repo.close();
  }
});

test('sorts nulls last in both directions and paginates across the null bucket', { skip }, async () => {
  const repo = await openSqliteRepository({
    file: ':memory:',
    table: 'ranks',
    columns: [
      { field: 'id', type: 'INTEGER' },
      { field: 'rank', type: 'REAL', sortable: true, searchable: false },
    ],
    seed: [
      { id: 1, rank: 2 },
      { id: 2, rank: null },
      { id: 3, rank: 1 },
      { id: 4, rank: null },
      { id: 5, rank: 3 },
    ],
  });
  try {
    const asc = repo.list({ sort: 'rank', direction: 'asc', limit: 10 });
    assert.deepEqual(asc.rows.map((row) => row.id), [3, 1, 5, 2, 4]);
    const desc = repo.list({ sort: 'rank', direction: 'desc', limit: 10 });
    assert.deepEqual(desc.rows.map((row) => row.id), [5, 1, 3, 4, 2]);
    const paged = repo.list({ sort: 'rank', direction: 'asc', limit: 2 });
    assert.deepEqual(paged.rows.map((row) => row.id), [3, 1]);
    const next = repo.list({ sort: 'rank', direction: 'asc', limit: 2, cursor: paged.nextCursor });
    const last = repo.list({ sort: 'rank', direction: 'asc', limit: 2, cursor: next.nextCursor });
    assert.deepEqual([...paged.rows, ...next.rows, ...last.rows].map((row) => row.id), [3, 1, 5, 2, 4]);
  } finally {
    repo.close();
  }
});

test('filters safely with parameters and escaped wildcards', { skip }, async () => {
  const repo = await openSqliteRepository(base);
  try {
    assert.equal(repo.list({ search: 'delivered' }).total, 2);
    assert.equal(repo.list({ search: '100%' }).total, 1);
    assert.equal(repo.list({ search: '%' }).total, 1);
    assert.equal(repo.list({ search: '%\' OR 1=1 --' }).total, 0);
    assert.equal(repo.list({ search: 'zzz' }).total, 0);
    assert.equal(repo.list({ search: "' OR 1=1; DROP TABLE orders; --" }).total, 0);
    assert.equal(repo.count(''), 5, 'the table must still exist after an injection attempt');
  } finally {
    repo.close();
  }
});

test('rejects unknown sorts and malformed cursors', { skip }, async () => {
  const repo = await openSqliteRepository(base);
  try {
    assert.throws(() => repo.list({ sort: 'note', direction: 'asc' }), /Unsupported sort field/);
    assert.throws(() => repo.list({ sort: 'id; DROP TABLE orders', direction: 'asc' }), /Unsupported sort field/);
    assert.throws(() => repo.list({ cursor: 'not-a-cursor' }), /Invalid cursor/);
    assert.throws(() => repo.list({ cursor: Buffer.from('{"id":"x"}').toString('base64url') }), /Invalid cursor/);
  } finally {
    repo.close();
  }
});

test('supports offset pagination and clamps the page size', { skip }, async () => {
  const repo = await openSqliteRepository(base);
  try {
    const page = repo.list({ page: 1, limit: 2, sort: 'id', direction: 'asc' });
    assert.deepEqual(page.rows.map((row) => row.id), [3, 4]);
    assert.equal(page.page, 1);
    assert.equal(page.pageCount, 3);
    assert.equal(repo.list({ limit: 9999 }).rows.length, 5);
  } finally {
    repo.close();
  }
});

test('applies MUI-style filter items before paging and counting', { skip }, async () => {
  const repo = await openSqliteRepository(base);
  try {
    const delivered = repo.list({ filters: [{ field: 'status', operator: 'equals', value: 'delivered' }] });
    assert.equal(delivered.total, 2);
    assert.deepEqual(delivered.rows.map((row) => row.id), [1, 3]);
    assert.equal(delivered.filterCount, 1);

    const text = repo.list({ filters: [{ field: 'product', operator: 'contains', value: 'box' }] });
    assert.deepEqual(text.rows.map((row) => row.id), [1]);

    const notContains = repo.list({ filters: [{ field: 'product', operator: 'doesNotContain', value: 'box' }] });
    assert.deepEqual(notContains.rows.map((row) => row.id), [2, 3, 4, 5]);

    const range = repo.list({ filters: [{ field: 'units', operator: 'between', value: [4, 10] }] });
    assert.deepEqual(range.rows.map((row) => row.id), [1, 2, 5]);

    const anyOf = repo.list({ filters: [{ field: 'status', operator: 'isAnyOf', value: ['Delivered', 'Returned'] }] });
    assert.deepEqual(anyOf.rows.map((row) => row.id), [1, 3, 5]);

    const greater = repo.list({ filters: [{ field: 'units', operator: 'greaterThan', value: 10 }] });
    assert.deepEqual(greater.rows.map((row) => row.id), [3]);

    const empty = repo.list({ filters: [{ field: 'note', operator: 'isEmpty' }] });
    assert.equal(empty.total, 5);

    const andFilters = repo.list({
      filters: [
        { field: 'status', operator: 'equals', value: 'Delivered' },
        { field: 'units', operator: 'greaterThan', value: 20 },
      ],
      logicOperator: 'and',
    });
    assert.deepEqual(andFilters.rows.map((row) => row.id), [3]);

    const orFilters = repo.list({
      filters: [
        { field: 'status', operator: 'equals', value: 'Returned' },
        { field: 'units', operator: 'lessThan', value: 3 },
      ],
      logicOperator: 'or',
    });
    assert.deepEqual(orFilters.rows.map((row) => row.id), [4, 5]);

    // The object form carries its own logic when no query-level override exists.
    const embeddedLogic = repo.list({
      filters: {
        items: [
          { field: 'status', operator: 'equals', value: 'Returned' },
          { field: 'units', operator: 'lessThan', value: 3 },
        ],
        logicOperator: 'or',
      },
    });
    assert.deepEqual(embeddedLogic.rows.map((row) => row.id), [4, 5]);
    assert.equal(embeddedLogic.logicOperator, 'or');

    const combined = repo.list({
      search: 'tape',
      filters: [{ field: 'units', operator: 'lessThan', value: 5 }],
    });
    assert.deepEqual(combined.rows.map((row) => row.id), [2]);

    const wildcard = repo.list({ filters: [{ field: 'product', operator: 'contains', value: '%' }] });
    assert.deepEqual(wildcard.rows.map((row) => row.id), [3], 'percent is treated as text, not a wildcard');

    const injection = repo.list({
      filters: [{ field: 'status', operator: 'equals', value: "' OR 1=1; DROP TABLE orders; --" }],
    });
    assert.equal(injection.total, 0);
    assert.equal(repo.count(''), 5);

    assert.throws(() => repo.list({ filters: [{ field: 'nope', operator: 'equals', value: 'x' }] }), /Unsupported filter field/);
    assert.throws(() => repo.list({ filters: [{ field: 'status', operator: 'evil', value: 'x' }] }), /Unsupported filter operator/);
  } finally {
    repo.close();
  }
});
