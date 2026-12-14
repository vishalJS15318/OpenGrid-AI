import { createGridStore } from '../../../packages/npm/core/src/index.js';
import { orders } from '../../data/orders.js';
import { announce, el, formatValue, statusPill, statGrid } from './ui.js';

const initial = orders.slice(0, 12).map((row) => ({
  id: row.id,
  orderNo: row.orderNo,
  product: row.product,
  status: row.status,
  units: row.units,
  revenue: row.revenue,
}));

const audit = [];
const store = createGridStore(initial, {
  maxHistory: 100,
  onAudit: (entry) => {
    audit.unshift(entry);
    audit.splice(40);
    renderAudit();
  },
});
const $ = (id) => document.getElementById(id);
const statuses = ['Processing', 'In transit', 'Delivered', 'Returned', 'Cancelled'];

function renderAudit() {
  $('audit').textContent = audit.length
    ? JSON.stringify(audit, null, 2)
    : 'No edits yet. Change quantity or status to generate audit events.';
}

function render() {
  const rows = store.getRows();
  const table = el(
    'table',
    {},
    el('thead', {}, el('tr', {}, ['Order', 'Product', 'Status', 'Units', 'Revenue'].map((label, index) => el('th', { scope: 'col', class: index > 2 ? 'num' : '', text: label })))),
    el(
      'tbody',
      {},
      rows.map((row) => {
        const statusSelect = el(
          'select',
          {
            'aria-label': `Status for ${row.orderNo}`,
            onchange: (event) => update(row.id, 'status', event.target.value),
          },
          statuses.map((status) => el('option', { value: status, text: status, selected: status === row.status })),
        );
        const unitsInput = el('input', {
          type: 'number',
          min: 0,
          max: 999,
          value: row.units,
          'aria-label': `Units for ${row.orderNo}`,
          style: { width: '90px' },
          onchange: (event) => update(row.id, 'units', Number(event.target.value)),
        });
        return el(
          'tr',
          {},
          el('td', { text: row.orderNo }),
          el('td', { text: row.product }),
          el('td', {}, statusSelect),
          el('td', { class: 'num' }, unitsInput),
          el('td', { class: 'num', text: formatValue(row.revenue, { type: 'currency' }) }),
        );
      }),
    ),
  );
  $('grid').replaceChildren(table);
  $('undo').disabled = !store.canUndo();
  $('redo').disabled = !store.canRedo();
  $('stats').replaceChildren(
    statGrid([
      ['Rows', String(rows.length)],
      ['Audit events', String(audit.length)],
      ['Can undo', store.canUndo() ? 'yes' : 'no'],
      ['Can redo', store.canRedo() ? 'yes' : 'no'],
    ]),
  );
}

function update(id, field, value) {
  try {
    const before = store.getRows().find((row) => row.id === id)?.[field];
    store.updateCell(id, field, value);
    $('status').textContent = `Updated ${field} for line #${id} (was ${before})`;
    announce($('status').textContent);
    render();
  } catch (error) {
    $('status').textContent = 'Edit failed: ' + error.message;
    announce($('status').textContent);
  }
}

$('undo').addEventListener('click', () => {
  store.undo();
  $('status').textContent = 'Undo applied';
  render();
  announce('Undo applied');
});
$('redo').addEventListener('click', () => {
  store.redo();
  $('status').textContent = 'Redo applied';
  render();
  announce('Redo applied');
});
$('reset').addEventListener('click', () => {
  store.replaceRows(initial);
  $('status').textContent = 'Rows reset to the original snapshot';
  render();
  announce('Rows reset');
});

render();
renderAudit();
