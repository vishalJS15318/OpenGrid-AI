import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampCell,
  columnLabel,
  escapeClipboardCell,
  moveCell,
  parseTsv,
  pasteIntoRows,
  rangeLabel,
  rangeToTsv,
  selectionRange,
  unescapeClipboardCell,
} from '../src/interaction.js';

const bounds = { rowCount: 5, colCount: 4, pageSize: 2 };

test('clamps cells to the grid', () => {
  assert.deepEqual(clampCell({ row: -5, col: -2 }, 3, 3), { row: 0, col: 0 });
  assert.deepEqual(clampCell({ row: 99, col: 99 }, 3, 3), { row: 2, col: 2 });
  assert.deepEqual(clampCell({ row: 'x', col: null }, 3, 3), { row: 0, col: 0 });
});

test('moves with arrows, paging and corner jumps', () => {
  const start = { row: 2, col: 2 };
  assert.deepEqual(moveCell(start, 'ArrowUp', bounds), { row: 1, col: 2 });
  assert.deepEqual(moveCell(start, 'ArrowDown', bounds), { row: 3, col: 2 });
  assert.deepEqual(moveCell(start, 'ArrowLeft', bounds), { row: 2, col: 1 });
  assert.deepEqual(moveCell(start, 'ArrowRight', bounds), { row: 2, col: 3 });
  assert.deepEqual(moveCell(start, 'PageDown', bounds), { row: 4, col: 2 });
  assert.deepEqual(moveCell(start, 'PageUp', bounds), { row: 0, col: 2 });
  assert.deepEqual(moveCell(start, 'Home', bounds), { row: 2, col: 0 });
  assert.deepEqual(moveCell(start, 'End', bounds), { row: 2, col: 3 });
  assert.deepEqual(moveCell(start, 'Home', { ...bounds, ctrlKey: true }), { row: 0, col: 0 });
  assert.deepEqual(moveCell(start, 'End', { ...bounds, metaKey: true }), { row: 4, col: 3 });
  assert.equal(moveCell(start, 'a', bounds), null);
  assert.equal(moveCell(start, 'ArrowDown', { rowCount: 0, colCount: 0 }), null);
});

test('wraps Tab and moves with Enter in both directions', () => {
  assert.deepEqual(moveCell({ row: 0, col: 3 }, 'Tab', bounds), { row: 1, col: 0 });
  assert.deepEqual(moveCell({ row: 1, col: 0 }, 'Tab', { ...bounds, shiftKey: true }), { row: 0, col: 3 });
  assert.deepEqual(moveCell({ row: 0, col: 0 }, 'Tab', { ...bounds, shiftKey: true }), { row: 0, col: 0 });
  assert.deepEqual(moveCell({ row: 1, col: 1 }, 'Enter', bounds), { row: 2, col: 1 });
  assert.deepEqual(moveCell({ row: 1, col: 1 }, 'Enter', { ...bounds, shiftKey: true }), { row: 0, col: 1 });
  assert.deepEqual(moveCell({ row: 4, col: 1 }, 'Enter', bounds), { row: 4, col: 1 });
});

test('builds selection ranges and spreadsheet labels', () => {
  assert.deepEqual(selectionRange({ row: 3, col: 2 }, { row: 1, col: 0 }), {
    startRow: 1,
    endRow: 3,
    startCol: 0,
    endCol: 2,
  });
  assert.deepEqual(selectionRange({ row: 2, col: 2 }), {
    startRow: 2,
    endRow: 2,
    startCol: 2,
    endCol: 2,
  });
  assert.equal(columnLabel(0), 'A');
  assert.equal(columnLabel(25), 'Z');
  assert.equal(columnLabel(26), 'AA');
  assert.equal(columnLabel(701), 'ZZ');
  assert.equal(columnLabel(702), 'AAA');
  assert.equal(rangeLabel({ startRow: 0, startCol: 0, endRow: 0, endCol: 0 }), 'A1');
  assert.equal(rangeLabel({ startRow: 0, startCol: 0, endRow: 9, endCol: 2 }), 'A1:C10');
});

test('neutralises formula cells but keeps ordinary text intact', () => {
  assert.equal(escapeClipboardCell('=1+1'), "'=1+1");
  assert.equal(escapeClipboardCell('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"');
  assert.equal(escapeClipboardCell('+1'), "'+1");
  assert.equal(escapeClipboardCell('-2'), "'-2");
  assert.equal(escapeClipboardCell('@cmd'), "'@cmd");
  assert.equal(escapeClipboardCell('plain'), 'plain');
  assert.equal(escapeClipboardCell('with\ttab'), '"with\ttab"');
  assert.equal(unescapeClipboardCell("'=1+1"), '=1+1');
  assert.equal(unescapeClipboardCell("'quoted"), "'quoted");
  assert.equal(unescapeClipboardCell('plain'), 'plain');
});

test('serialises a range with safe, quoted cells', () => {
  const rows = [
    { a: 'plain', b: 5, c: '=1+1' },
    { a: 'has, comma', b: null, c: 'quote " inside' },
  ];
  const fields = [
    { field: 'a', headerName: 'Alpha' },
    { field: 'b', headerName: 'Beta' },
    { field: 'c', headerName: 'Gamma' },
  ];
  const tsv = rangeToTsv(rows, fields, { startRow: 0, endRow: 1, startCol: 0, endCol: 2 }, { header: true });
  assert.equal(
    tsv,
    'Alpha\tBeta\tGamma\r\nplain\t5\t\'=1+1\r\nhas, comma\t\t"quote "" inside"',
  );
  const plain = rangeToTsv(rows, fields, { startRow: 1, endRow: 1, startCol: 0, endCol: 1 }, { sanitize: false });
  assert.equal(plain, 'has, comma\t');
  const sub = rangeToTsv(rows, ['c'], { startRow: 0, endRow: 1, startCol: 0, endCol: 0 });
  assert.equal(sub, "'=1+1\r\n\"quote \"\" inside\"");
});

test('parses quoted TSV including CRLF and trailing newlines', () => {
  assert.deepEqual(parseTsv('a\tb\r\nc\td\r\n'), [
    ['a', 'b'],
    ['c', 'd'],
  ]);
  assert.deepEqual(parseTsv('"x\ty"\t"say ""hi"""\r\n'), [['x\ty', 'say "hi"']]);
  assert.deepEqual(parseTsv(''), []);
  assert.deepEqual(parseTsv('one'), [['one']]);
  assert.deepEqual(parseTsv('a\t\r\n'), [['a', '']]);
});

test('pastes coerced values without mutating the input rows', () => {
  const rows = [
    { id: 1, units: 1, product: 'A', active: false },
    { id: 2, units: 2, product: 'B', active: true },
    { id: 3, units: 3, product: 'C', active: false },
    { id: 4, units: 4, product: 'D', active: true },
  ];
  const columns = [
    { field: 'units', type: 'number' },
    { field: 'product' },
    { field: 'active', type: 'boolean' },
  ];
  const text = '10\t"=HYPERLINK(""x"")"\ttrue\r\n\tPartial\tno\r\n99\tOutside\tmaybe';
  const result = pasteIntoRows(rows, columns, { row: 0, col: 0 }, text);
  assert.equal(result.applied, 9);
  assert.equal(result.skipped, 0);
  assert.equal(result.cells, 9);
  assert.deepEqual(result.rows[0], { id: 1, units: 10, product: '=HYPERLINK("x")', active: true });
  assert.deepEqual(result.rows[1], { id: 2, units: null, product: 'Partial', active: false });
  assert.deepEqual(result.rows[2], { id: 3, units: 99, product: 'Outside', active: 'maybe' });
  assert.equal(result.rows[3], rows[3], 'untouched rows keep their identity');
  assert.deepEqual(rows[0], { id: 1, units: 1, product: 'A', active: false });
});

test('pasting past the right and bottom edges is counted, not thrown', () => {
  const rows = [{ id: 1, a: 'x' }];
  const result = pasteIntoRows(rows, [{ field: 'a' }], { row: 0, col: 0 }, '1\t2\r\n3\t4');
  assert.equal(result.applied, 1);
  assert.equal(result.skipped, 3);
  assert.deepEqual(result.rows[0], { id: 1, a: '1' });
});
