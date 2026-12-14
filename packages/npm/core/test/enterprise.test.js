import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compileFormulaColumns,
  createGridStore,
  createXlsxAdapter,
  groupRows,
  normalizeColumns,
  pivotRows,
  virtualWindow,
} from '../src/index.js';

test('calculates dependent formulas and detects cycles', () => {
  const [row] = compileFormulaColumns([{ qty: 2, price: 5 }], { total: '=[qty]*[price]', tax: '=[total]*0.1' });
  assert.equal(row.total, 10);
  assert.equal(row.tax, 1);
  assert.throws(() => compileFormulaColumns([{}], { a: '=[b]', b: '=[a]' }), /Circular/);
  assert.throws(() => compileFormulaColumns([{}], { a: '=[a]+1' }), /Circular/);
});

test('resolves formulas regardless of definition order and skips non-dependent columns', () => {
  const [row] = compileFormulaColumns([{ qty: 2, price: 5 }], {
    total: '=[net]*2',
    net: '=[qty]*[price]',
    note: '[qty]+1',
  });
  assert.equal(row.net, 10);
  assert.equal(row.total, 20);
  assert.equal(row.note, 3);
});

test('groups with sum, average, min, max and count aggregates', () => {
  const rows = [
    { team: 'A', month: 'Jan', v: 2 },
    { team: 'A', month: 'Feb', v: 4 },
    { team: 'B', month: 'Jan', v: 10 },
  ];
  const groups = groupRows(rows, 'team', {
    sum: { field: 'v', op: 'sum' },
    avg: { field: 'v', op: 'avg' },
    min: { field: 'v', op: 'min' },
    max: { field: 'v', op: 'max' },
    count: { field: 'v', op: 'count' },
  });
  assert.deepEqual(
    groups.map((group) => group.key),
    ['A', 'B'],
  );
  assert.deepEqual(groups[0].aggregates, { sum: 6, avg: 3, min: 2, max: 4, count: 2 });
});

test('groups null and missing keys together and handles empty aggregates', () => {
  const groups = groupRows([{ v: 1 }, { team: null, v: 2 }, { team: '', v: 3 }], 'team', {
    avg: { field: 'missing', op: 'avg' },
    sum: { field: 'v', op: 'sum' },
  });
  assert.equal(groups.length, 2);
  const nullGroup = groups.find((group) => group.key === null);
  assert.equal(nullGroup.count, 2);
  assert.equal(nullGroup.aggregates.avg, null);
});

test('pivots rows and computes sum, average, min, max and count', () => {
  const rows = [
    { team: 'A', month: 'Jan', v: 2 },
    { team: 'A', month: 'Feb', v: 4 },
    { team: 'A', month: 'Feb', v: 6 },
    { team: 'B', month: 'Jan', v: 3 },
  ];
  const sum = pivotRows(rows, { rowField: 'team', columnField: 'month', valueField: 'v' });
  assert.deepEqual(sum.columns, ['team', 'Feb', 'Jan']);
  assert.equal(sum.rows[0].Feb, 10);
  assert.equal(sum.rows[1].Jan, 3);

  const avg = pivotRows(rows, { rowField: 'team', columnField: 'month', valueField: 'v', aggregate: 'avg' });
  assert.equal(avg.rows[0].Feb, 5);

  const min = pivotRows(rows, { rowField: 'team', columnField: 'month', valueField: 'v', aggregate: 'min' });
  assert.equal(min.rows[0].Feb, 4);

  const max = pivotRows(rows, { rowField: 'team', columnField: 'month', valueField: 'v', aggregate: 'max' });
  assert.equal(max.rows[0].Feb, 6);

  const count = pivotRows(rows, { rowField: 'team', columnField: 'month', valueField: 'v', aggregate: 'count' });
  assert.equal(count.rows[0].Feb, 2);
});

test('pivot ignores non-numeric values and deletes helper keys', () => {
  const pivot = pivotRows(
    [
      { team: 'A', month: 'Jan', v: 'n/a' },
      { team: 'A', month: 'Jan', v: 5 },
      { team: 'B', month: 'Jan', v: '' },
    ],
    { rowField: 'team', columnField: 'month', valueField: 'v', aggregate: 'avg' },
  );
  assert.equal(pivot.rows[0].Jan, 5);
  assert.equal(pivot.rows[1].Jan, null);
  assert.ok(!Object.keys(pivot.rows[0]).some((key) => key.includes('__')));
  assert.deepEqual(pivot.totals, { Jan: 5 });
});

test('pivots multiple row levels, columns and measures with subtotals', () => {
  const rows = [
    { region: 'West', category: 'A', status: 'open', revenue: 10, units: 1 },
    { region: 'West', category: 'A', status: 'closed', revenue: 20, units: 3 },
    { region: 'West', category: 'B', status: 'open', revenue: 30, units: 5 },
    { region: 'East', category: 'A', status: 'open', revenue: 40, units: 7 },
  ];
  const pivot = pivotRows(rows, {
    rowFields: ['region', 'category'],
    columnFields: ['status'],
    valueFields: [
      { field: 'revenue', label: 'Revenue' },
      { field: 'units', aggregate: 'avg', label: 'Avg units' },
    ],
    includeSubtotals: true,
  });

  assert.deepEqual(pivot.columns, [
    'region',
    'category',
    'closed (Revenue)',
    'closed (Avg units)',
    'open (Revenue)',
    'open (Avg units)',
  ]);
  assert.equal(pivot.valueColumns.length, 4);
  assert.equal(pivot.columnKeys.length, 2);
  assert.deepEqual(pivot.totals, {
    'closed (Revenue)': 20,
    'closed (Avg units)': 3,
    'open (Revenue)': 80,
    'open (Avg units)': 13 / 3,
  });

  const subtotal = pivot.rows.find((row) => row.__subtotal && row.region === 'West');
  assert.ok(subtotal);
  assert.equal(subtotal.__depth, 1);
  assert.equal(subtotal.category, undefined);
  assert.equal(subtotal['open (Revenue)'], 40);
  assert.equal(subtotal['closed (Revenue)'], 20);
  assert.equal(subtotal['open (Avg units)'], 3, 'subtotal average is computed from raw rows');
  assert.equal(subtotal['closed (Avg units)'], 3);

  const base = pivot.rows.find((row) => row.__subtotal === false && row.category === 'A' && row.region === 'West');
  assert.equal(base['open (Revenue)'], 10);
  assert.equal(base['closed (Revenue)'], 20);

  const order = pivot.rows.map((row) => (row.__subtotal ? 'subtotal:' + row.region : row.region + '/' + row.category));
  assert.deepEqual(order, [
    'subtotal:East',
    'East/A',
    'subtotal:West',
    'West/A',
    'West/B',
  ]);
});

test('pivot handles empty input and rejects incomplete configuration', () => {
  const empty = pivotRows([], { rowField: 'team', columnField: 'month', valueField: 'v' });
  assert.deepEqual(empty.rows, []);
  assert.deepEqual(empty.columns, ['team']);
  assert.deepEqual(empty.totals, {});
  assert.throws(() => pivotRows([], { columnField: 'month', valueField: 'v' }), /row field/);
  assert.throws(() => pivotRows([], { rowField: 'team', valueField: 'v' }), /column field/);
  assert.throws(() => pivotRows([], { rowField: 'team', columnField: 'month' }), /value field/);
});

test('edit store tracks history and bounded audit events', () => {
  const audit = [];
  const store = createGridStore(
    [
      { id: 1, v: 2 },
      { id: 2, v: 5 },
    ],
    { maxHistory: 2, onAudit: (entry) => audit.push(entry) },
  );
  assert.equal(store.canUndo(), false);
  store.updateCell(1, 'v', 3);
  store.updateCell(1, 'v', 4);
  store.updateCell(2, 'v', 9);
  assert.equal(store.getRows()[0].v, 4);
  store.undo();
  store.undo();
  store.undo();
  assert.equal(store.getRows()[0].v, 3);
  assert.equal(store.canUndo(), false);
  assert.equal(audit.length, 5);
  assert.ok(audit.every((entry) => typeof entry.at === 'string' && entry.action));

  store.redo();
  assert.equal(store.getRows()[0].v, 4);
  assert.throws(() => store.updateCell(999, 'v', 1), /not found/);
});

test('row replacement resets redo history', () => {
  const store = createGridStore([{ id: 1, v: 1 }]);
  store.updateCell(1, 'v', 2);
  store.undo();
  assert.equal(store.canRedo(), true);
  store.replaceRows([{ id: 1, v: 7 }]);
  assert.equal(store.canRedo(), false);
  assert.equal(store.getRows()[0].v, 7);
});

test('batch updates record one history entry and skip no-ops', () => {
  const audit = [];
  const store = createGridStore(
    [
      { id: 1, a: 1, b: 2 },
      { id: 2, a: 3, b: 4 },
    ],
    { onAudit: (entry) => audit.push(entry) },
  );
  const next = store.updateCells([
    { id: 1, field: 'a', value: 10 },
    { id: 1, field: 'a', value: 10 },
    { id: 1, field: 'b', value: null },
    { id: 2, field: 'a', value: 30 },
    { id: 999, field: 'a', value: 1 },
  ]);
  assert.deepEqual(
    next.map((row) => [row.a, row.b]),
    [
      [10, null],
      [30, 4],
    ],
  );
  assert.equal(audit.length, 1);
  assert.equal(audit[0].action, 'cells.update');
  assert.equal(audit[0].meta.edits.length, 3);

  store.updateCells([{ id: 1, field: 'a', value: 10 }]);
  assert.equal(audit.length, 1, 'no-op batches do not create history');

  store.undo();
  assert.deepEqual(
    store.getRows().map((row) => [row.a, row.b]),
    [
      [1, 2],
      [3, 4],
    ],
  );
  assert.equal(store.canUndo(), false);
});

test('virtual window clamps at both boundaries', () => {
  assert.deepEqual(virtualWindow({ count: 1000, scrollTop: 360, rowHeight: 36, overscan: 2 }), {
    start: 8,
    end: 26,
    offsetTop: 288,
    totalHeight: 36000,
  });
  assert.deepEqual(virtualWindow({ count: 0, scrollTop: 50, rowHeight: 20, viewportHeight: 100 }), {
    start: 0,
    end: 0,
    offsetTop: 0,
    totalHeight: 0,
  });
  assert.deepEqual(virtualWindow({ count: 10, scrollTop: 100000, rowHeight: 30, overscan: 4 }), {
    start: 10,
    end: 10,
    offsetTop: 300,
    totalHeight: 300,
  });
  assert.deepEqual(virtualWindow({ count: 5, scrollTop: -50, rowHeight: 0, viewportHeight: 10, overscan: -2 }), {
    start: 0,
    end: 5,
    offsetTop: 0,
    totalHeight: 5,
  });
});

test('normalizes column metadata', () => {
  const columns = normalizeColumns([
    { field: 'b', width: 10, pinned: 'left' },
    { field: 'a', order: -1, hidden: 1, pinned: 'side' },
    { field: 'c', width: 5000, order: 1 },
  ]);
  assert.deepEqual(
    columns.map((column) => column.field),
    ['a', 'b', 'c'],
  );
  assert.equal(columns[1].width, 60);
  assert.equal(columns[2].width, 1200);
  assert.equal(columns[1].pinned, 'left');
  assert.equal(columns[0].pinned, null);
  assert.equal(columns[0].hidden, true);
});

test('xlsx adapter exports columns and imports the first sheet', () => {
  const calls = [];
  const fakeXlsx = {
    utils: {
      book_new: () => ({ sheets: [] }),
      book_append_sheet: (workbook, worksheet, name) => workbook.sheets.push({ name, worksheet }),
      aoa_to_sheet: (data) => ({ data }),
      sheet_to_json: (worksheet) => worksheet.rows,
    },
    write: (workbook) => {
      calls.push(workbook);
      return { bytes: workbook };
    },
    read: () => ({ SheetNames: ['Data'], Sheets: { Data: { rows: [{ a: 1, b: 2 }] } } }),
  };
  const adapter = createXlsxAdapter(fakeXlsx);
  const exported = adapter.export([{ a: 1, b: 2 }], [{ field: 'a', headerName: 'Alpha' }, { field: 'b' }], {
    sheetName: 'Lines',
  });
  assert.equal(calls.length, 1);
  assert.deepEqual(exported.bytes.sheets[0].worksheet.data, [
    ['Alpha', 'b'],
    [1, 2],
  ]);
  assert.equal(exported.bytes.sheets[0].name, 'Lines');
  assert.deepEqual(adapter.import(new ArrayBuffer(0)), [{ a: 1, b: 2 }]);
});

test('xlsx adapter rejects modules that are not SheetJS-compatible', () => {
  assert.throws(() => createXlsxAdapter(null), /SheetJS/);
  assert.throws(() => createXlsxAdapter({ utils: {} }), /SheetJS/);
});
