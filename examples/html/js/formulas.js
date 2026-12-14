import { compileFormulaColumns } from '../../../packages/npm/core/src/index.js';
import { orders } from '../../data/orders.js';
import { announce, el, formatValue } from './ui.js';

const formulas = {
  gross: '=[units]*[unitPrice]',
  discount: '=[gross]*[discountPct]/100',
  net: '=[gross]-[discount]',
  tax: '=[net]*0.18',
  payable: '=[net]+[tax]',
};

const rows = orders.slice(0, 8).map((row) => ({
  id: row.id,
  product: row.product,
  units: row.units,
  unitPrice: row.unitPrice,
  discountPct: row.discountPct,
}));

const numeric = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const $ = (id) => document.getElementById(id);

$('formulas').replaceChildren(
  el(
    'div',
    {},
    Object.entries(formulas).map(([name, formula]) =>
      el(
        'div',
        { class: 'formula-row' },
        el('code', { text: name }),
        el('code', { text: formula }),
        el('span', { class: 'muted', text: /\[(\w+)\]/.test(formula) ? 'references columns' : 'literal' }),
      ),
    ),
  ),
);

function render(computed, note) {
  const columns = [
    { field: 'product', headerName: 'Product' },
    { field: 'units', headerName: 'Units', align: 'right' },
    { field: 'unitPrice', headerName: 'Unit price', align: 'right', type: 'currency' },
    { field: 'discountPct', headerName: 'Disc %', align: 'right', type: 'number' },
    { field: 'gross', headerName: 'Gross', align: 'right', type: 'number' },
    { field: 'discount', headerName: 'Discount', align: 'right', type: 'number' },
    { field: 'net', headerName: 'Net', align: 'right', type: 'number' },
    { field: 'tax', headerName: 'Tax 18%', align: 'right', type: 'number' },
    { field: 'payable', headerName: 'Payable', align: 'right', type: 'number' },
  ];
  const table = el(
    'table',
    {},
    el('thead', {}, el('tr', {}, columns.map((column) => el('th', { scope: 'col', class: column.align === 'right' ? 'num' : '', text: column.headerName })))),
    el(
      'tbody',
      {},
      computed.map((row) =>
        el(
          'tr',
          {},
          columns.map((column) =>
            el('td', {
              class: column.align === 'right' ? 'num' : '',
              text: column.type === 'currency' ? formatValue(row[column.field], column) : column.type === 'number' && column.field !== 'discountPct' && column.field !== 'units' ? numeric.format(row[column.field]) : String(row[column.field] ?? ''),
            }),
          ),
        ),
      ),
    ),
  );
  $('grid').replaceChildren(table);
  $('status').textContent = note;
  announce(note);
}

function recalculate() {
  try {
    const computed = compileFormulaColumns(rows, formulas);
    render(computed, `Calculated ${computed.length} rows with ${Object.keys(formulas).length} dependent formulas.`);
  } catch (error) {
    $('grid').replaceChildren();
    $('status').textContent = 'Formula error: ' + error.message;
    announce('Formula error: ' + error.message);
  }
}

$('run').addEventListener('click', recalculate);

$('cycle').addEventListener('click', () => {
  try {
    compileFormulaColumns([{ x: 1 }], { a: '=[b]+1', b: '=[a]+1' });
    $('status').textContent = 'Unexpected: the circular dependency was not detected.';
  } catch (error) {
    $('status').textContent = 'Expected circular-dependency error: ' + error.message;
    announce($('status').textContent);
  }
});

$('invalid').addEventListener('click', () => {
  const bad = [{ id: 99, product: 'Missing units', units: '', unitPrice: 10, discountPct: 0 }];
  try {
    compileFormulaColumns(bad, { gross: '=[units]*[unitPrice]' });
    $('status').textContent = 'Unexpected: empty cell accepted.';
  } catch (error) {
    $('status').textContent = 'Expected cell validation error: ' + error.message;
    announce($('status').textContent);
  }
});

recalculate();
