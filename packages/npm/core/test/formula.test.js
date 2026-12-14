import test from 'node:test';
import assert from 'node:assert/strict';
import { compileFormulaCells, compileFormulaColumns, evaluateFormula } from '../src/index.js';

test('evaluates arithmetic with precedence, unary minus and parentheses', () => {
  assert.equal(evaluateFormula('=2+3*4'), 14);
  assert.equal(evaluateFormula('=(2+3)*4'), 20);
  assert.equal(evaluateFormula('=- (2+3) * 2'), -10);
  assert.equal(evaluateFormula('=10/4'), 2.5);
  assert.equal(evaluateFormula('=0.5+0.25'), 0.75);
  assert.equal(evaluateFormula(' = [qty] * [price] + 1 ', { qty: 2, price: 5 }), 11);
});

test('reads numeric strings and rejects empty or non-numeric cells', () => {
  assert.equal(evaluateFormula('=[a]+[b]', { a: '4', b: 2 }), 6);
  assert.throws(() => evaluateFormula('=[a]+1', { a: '' }), /Invalid cell value/);
  assert.throws(() => evaluateFormula('=[a]+1', { a: null }), /Invalid cell value/);
  assert.throws(() => evaluateFormula('=[a]+1', { a: 'ten' }), /Invalid cell value/);
  assert.throws(() => evaluateFormula('=[missing]+1', {}), /Invalid cell value/);
});

test('rejects unsupported syntax instead of evaluating arbitrary JavaScript', () => {
  assert.throws(() => evaluateFormula('=window.alert(1)'), /Unsupported formula/);
  assert.throws(() => evaluateFormula('=a1+b1'), /Unsupported formula/);
  assert.throws(() => evaluateFormula('=1;2'), /Unsupported formula/);
  assert.throws(() => evaluateFormula('=[]*2'), /Unsupported formula/);
  assert.throws(() => evaluateFormula('=()'), /Expected number or cell/);
  assert.throws(() => evaluateFormula('=(1+2))'), /Invalid formula/);
  assert.throws(() => evaluateFormula('=2(3)'), /Invalid formula/);
  assert.throws(() => evaluateFormula('=2+'), /Expected number or cell/);
  assert.throws(() => evaluateFormula('=process.exit(1)'), /Unsupported formula/);
  assert.throws(() => evaluateFormula('=1,2'), /Invalid formula/);
  assert.throws(() => evaluateFormula('=UNKNOWN(1)'), /Unknown function/);
});

test('evaluates power and percent, matching spreadsheet precedence', () => {
  assert.equal(evaluateFormula('=2^3'), 8);
  assert.equal(evaluateFormula('=2^3^2'), 512);
  assert.equal(evaluateFormula('=-2^2'), -4);
  assert.equal(evaluateFormula('=2^-2'), 0.25);
  assert.equal(evaluateFormula('=50%'), 0.5);
  assert.equal(evaluateFormula('=200*10%'), 20);
});

test('supports Excel-compatible math and aggregate functions', () => {
  assert.equal(evaluateFormula('=SUM(1,2,3)'), 6);
  assert.equal(evaluateFormula('=AVERAGE(2,4,6)'), 4);
  assert.equal(evaluateFormula('=MIN(3,1,2)'), 1);
  assert.equal(evaluateFormula('=MAX(3,1,2)'), 3);
  assert.equal(evaluateFormula('=COUNT(1,2,"x")'), 2);
  assert.equal(evaluateFormula('=COUNTA(1,"",2)'), 2);
  assert.equal(evaluateFormula('=ROUND(2.5,0)'), 3);
  assert.equal(evaluateFormula('=ROUNDUP(2.1,0)'), 3);
  assert.equal(evaluateFormula('=ROUNDDOWN(2.9,0)'), 2);
  assert.equal(evaluateFormula('=ABS(-4)'), 4);
  assert.equal(evaluateFormula('=INT(2.9)'), 2);
  assert.equal(evaluateFormula('=MOD(-7,3)'), 2);
  assert.equal(evaluateFormula('=SQRT(9)'), 3);
  assert.equal(evaluateFormula('=POWER(2,10)'), 1024);
  assert.equal(evaluateFormula('=CEILING(2.1,1)'), 3);
  assert.equal(evaluateFormula('=FLOOR(2.9,1)'), 2);
  assert.throws(() => evaluateFormula('=SQRT(-1)'), /#NUM!/);
});

test('supports comparisons, booleans and lazy IF branches', () => {
  assert.equal(evaluateFormula('=IF([units] > 10, "Bulk", "Std")', { units: 11 }), 'Bulk');
  assert.equal(evaluateFormula('=IF([units] > 10, "Bulk", "Std")', { units: 3 }), 'Std');
  assert.equal(evaluateFormula('=IF([units] > 10, 1/0, 0)', { units: 3 }), 0);
  assert.equal(evaluateFormula('=IF([ok], "yes", "no")', { ok: true }), 'yes');
  assert.equal(evaluateFormula('=1 < 2'), true);
  assert.equal(evaluateFormula('="a" <> "b"'), true);
  assert.equal(evaluateFormula('="b" > "a"'), true);
  assert.equal(evaluateFormula('=AND(TRUE, 1, "x")'), true);
  assert.equal(evaluateFormula('=OR(FALSE, 0, "")'), false);
  assert.equal(evaluateFormula('=NOT(FALSE)'), true);
  assert.equal(evaluateFormula('=IFERROR(1/0, 42)'), 42);
  assert.equal(evaluateFormula('=IFERROR(1+1, 42)'), 2);
});

test('supports text functions and concatenation', () => {
  assert.equal(evaluateFormula('="a" & "b" & 1'), 'ab1');
  assert.equal(evaluateFormula('=CONCAT("a", 2, "b")'), 'a2b');
  assert.equal(evaluateFormula('=LEN("hello")'), 5);
  assert.equal(evaluateFormula('=LEFT("hello",2)'), 'he');
  assert.equal(evaluateFormula('=RIGHT("hello",2)'), 'lo');
  assert.equal(evaluateFormula('=MID("hello",2,3)'), 'ell');
  assert.equal(evaluateFormula('=UPPER("hello")'), 'HELLO');
  assert.equal(evaluateFormula('=LOWER("HELLO")'), 'hello');
  assert.equal(evaluateFormula('=TRIM(" a   b ")'), 'a b');
  assert.equal(evaluateFormula('="say ""hi"""'), 'say "hi"');
});

test('aggregates a whole column when rows are supplied', () => {
  const rows = [{ qty: 2 }, { qty: 3 }, { qty: 5 }];
  assert.equal(evaluateFormula('=SUM([qty])', rows[0], { rows }), 10);
  assert.equal(evaluateFormula('=AVERAGE([qty])', rows[0], { rows }), 10 / 3);
  assert.equal(evaluateFormula('=COUNT([qty])', rows[0], { rows }), 3);
  assert.equal(evaluateFormula('=COUNTA([qty])', rows[0], { rows }), 3);
  assert.equal(evaluateFormula('=SUM(10, [qty])', rows[0], { rows }), 20);
});

test('compileFormulaCells reports invalid cells without aborting the dataset', () => {
  const result = compileFormulaCells(
    [
      { id: 1, qty: 2, price: 5 },
      { id: 2, qty: 'x', price: 5 },
    ],
    { net: '=[qty]*[price]', tax: '=ROUND([net]*0.1,2)' },
  );
  assert.deepEqual(result.order, ['net', 'tax']);
  assert.equal(result.rows[0].net, 10);
  assert.equal(result.rows[0].tax, 1);
  assert.equal(result.rows[1].net, null);
  assert.equal(result.rows[1].tax, null);
  assert.deepEqual(
    result.errors.map((error) => [error.rowId, error.column]),
    [
      [2, 'net'],
      [2, 'tax'],
    ],
  );
});

test('aggregates a calculated column after it has been completed', () => {
  const { rows } = compileFormulaCells(
    [
      { qty: 2, price: 5 },
      { qty: 3, price: 2 },
    ],
    {
      net: '=[qty]*[price]',
      share: '=ROUND([net]/SUM([net])*100,1)',
    },
  );
  assert.equal(rows[0].share, 62.5);
  assert.equal(rows[1].share, 37.5);
});

test('guards division by zero and non-finite results', () => {
  assert.throws(() => evaluateFormula('=1/0'), /Division by zero/);
  assert.throws(() => evaluateFormula('=1/(2-2)'), /Division by zero/);
  assert.throws(() => evaluateFormula('=' + '9'.repeat(400)), /Invalid formula/);
});

test('compiles dependent columns without mutating the source rows', () => {
  const rows = [{ qty: 2, price: 5 }];
  const result = compileFormulaColumns(rows, {
    grand: '=[subtotal]+[tax]',
    tax: '=[subtotal]*0.18',
    subtotal: '=[qty]*[price]',
  });
  assert.equal(result[0].subtotal, 10);
  assert.ok(Math.abs(result[0].tax - 1.8) < 1e-9);
  assert.ok(Math.abs(result[0].grand - 11.8) < 1e-9);
  assert.deepEqual(rows, [{ qty: 2, price: 5 }]);
  assert.notEqual(result[0], rows[0]);
});

test('detects direct, transitive and self cycles', () => {
  assert.throws(() => compileFormulaColumns([{}], { a: '=[b]+1', b: '=[a]+1' }), /Circular formula dependency: a/);
  assert.throws(() => compileFormulaColumns([{}], { a: '=[b]+1', b: '=[c]+1', c: '=[a]+1' }), /Circular/);
  assert.throws(() => compileFormulaColumns([{}], { self: '=[self]+1' }), /Circular formula dependency: self/);
});

test('treats data columns that are not formula keys as inputs', () => {
  const [row] = compileFormulaColumns([{ qty: 3, unitPrice: 10 }], { total: '=[qty]*[unitPrice]' });
  assert.equal(row.total, 30);
  assert.equal(row.qty, 3);
});
