import test from 'node:test';
import assert from 'node:assert/strict';
import { filterRows, paginateRows, sortRows, toSafeCsv } from '../src/index.js';

test('sorts numbers and numeric-aware strings without mutating input', () => {
  const rows = [{ n: 'item10' }, { n: 'item2' }, { n: 'item1' }];
  const sorted = sortRows(rows, 'n');
  assert.deepEqual(
    sorted.map((row) => row.n),
    ['item1', 'item2', 'item10'],
  );
  assert.deepEqual(
    rows.map((row) => row.n),
    ['item10', 'item2', 'item1'],
  );
  assert.equal(sortRows([{ n: 10 }, { n: 9 }, { n: 100 }], 'n')[0].n, 9);
  assert.equal(sortRows([{ n: 10 }, { n: 9 }, { n: 100 }], 'n', 'desc')[0].n, 100);
});

test('places null and missing values consistently at both directions', () => {
  const rows = [{ n: 2 }, { n: null }, {}, { n: 1 }];
  assert.deepEqual(
    sortRows(rows, 'n').map((row) => row.n ?? null),
    [null, null, 1, 2],
  );
  assert.deepEqual(
    sortRows(rows, 'n', 'desc').map((row) => row.n ?? null),
    [2, 1, null, null],
  );
});

test('filters case-insensitively across the requested fields', () => {
  const rows = [
    { sku: 'BX-1', product: 'Corrugated Box', owner: 'Mira' },
    { sku: 'BX-2', product: 'Packing Tape', owner: 'Kabir' },
  ];
  assert.deepEqual(filterRows(rows, '  box ', ['product']).map((row) => row.sku), ['BX-1']);
  assert.deepEqual(filterRows(rows, 'kabir', ['owner']).map((row) => row.sku), ['BX-2']);
  assert.equal(filterRows(rows, 'missing', ['sku', 'product']).length, 0);
  assert.equal(filterRows(rows, '', ['sku']).length, 2);
  assert.equal(filterRows(rows, null, ['sku']).length, 2);
  assert.equal(filterRows(rows, 'x', ['unknown']).length, 0);
});

test('paginates with clamped page and page size', () => {
  const rows = Array.from({ length: 26 }, (_, index) => index);
  assert.deepEqual(paginateRows(rows, 0, 10), {
    rows: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
    total: 26,
    page: 0,
    pageSize: 10,
    pageCount: 3,
  });
  assert.deepEqual(paginateRows(rows, 2, 10).rows, [20, 21, 22, 23, 24, 25]);
  assert.deepEqual(paginateRows(rows, 99, 10).rows, []);
  assert.equal(paginateRows(rows, -4, 0).page, 0);
  assert.equal(paginateRows(rows, -4, 0).pageSize, 1);
  assert.equal(paginateRows(rows, 0, 99999).pageSize, 1000);
  assert.equal(paginateRows([], 0, 10).pageCount, 0);
});

test('serializes safe CSV with Excel formula-injection protection', () => {
  const columns = [
    { field: 'name', headerName: 'Product' },
    { field: 'note' },
  ];
  const csv = toSafeCsv(
    [
      { name: 'Pallet wrap, 500mm "heavy"', note: '=HYPERLINK("https://evil","x")' },
      { name: '+SUM(1,2)', note: ' @cmd' },
      { name: '-5', note: '\t=1+1' },
      { name: 'line\nbreak', note: null },
    ],
    columns,
  );
  const lines = csv.split('\r\n');
  assert.equal(lines[0], '"Product","note"');
  assert.ok(lines[1].includes('"Pallet wrap, 500mm ""heavy"""'));
  assert.ok(lines[1].includes('"\'=HYPERLINK(""https://evil"",""x"")"'));
  assert.ok(lines[2].includes('"\'+SUM(1,2)"'));
  assert.ok(lines[2].includes('"\' @cmd"'));
  assert.ok(lines[3].includes('"\'-5"'));
  assert.ok(lines[3].includes('"\'\t=1+1"'));
  assert.ok(lines[4].includes('"line\nbreak"'));
  assert.ok(lines[4].endsWith(',""'));
});

test('CSV keeps headers in column order and falls back to field names', () => {
  const csv = toSafeCsv([{ b: 2, a: 1 }], [{ field: 'a' }, { field: 'b', headerName: 'Bee' }]);
  assert.equal(csv, '"a","Bee"\r\n"1","2"');
});
