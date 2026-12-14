import {
  applyFilters,
  filterRows,
  normalizeFilters,
  paginateRows,
  sortRows,
  toSafeCsv,
} from '../../../packages/npm/core/src/index.js';
import { orderColumns, orders, summarise } from '../../data/orders.js';
import {
  announce,
  download,
  el,
  formatValue,
  statGrid,
  statusPill,
} from './ui.js';
import { renderFilterPanel } from './filter-ui.js';

const FIELDS = [
  'orderNo',
  'product',
  'category',
  'warehouse',
  'status',
  'units',
  'revenue',
  'orderedAt',
];
const columns = FIELDS.map((field) => orderColumns.find((column) => column.field === field));
const searchFields = ['orderNo', 'product', 'category', 'warehouse', 'owner', 'status', 'sku'];
const $ = (id) => document.getElementById(id);

const state = {
  query: '',
  category: '',
  page: 0,
  pageSize: 15,
  sort: { field: 'orderedAt', direction: 'desc' },
  selected: new Set(),
  filters: { items: [], logicOperator: 'and' },
  filtersOpen: true,
};

const totals = summarise(orders);
$('stats').replaceChildren(
  statGrid([
    ['Order lines', totals.lines.toLocaleString('en-IN')],
    ['Orders', totals.orderCount.toLocaleString('en-IN')],
    ['Units', totals.units.toLocaleString('en-IN')],
    ['Revenue', new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(totals.revenue)],
  ]),
);

for (const category of [...new Set(orders.map((row) => row.category))].sort()) {
  $('category').append(el('option', { value: category, text: category }));
}

function currentRows() {
  let rows = filterRows(orders, state.query, searchFields);
  if (state.category) rows = rows.filter((row) => row.category === state.category);
  rows = applyFilters(rows, state.filters);
  if (state.sort) rows = sortRows(rows, state.sort.field, state.sort.direction);
  return rows;
}

function sortHeader(column) {
  const active = state.sort?.field === column.field;
  const direction = active ? state.sort.direction : null;
  const th = el('th', { scope: 'col', 'aria-sort': direction === 'asc' ? 'ascending' : direction === 'desc' ? 'descending' : 'none' });
  th.append(
    el(
      'button',
      {
        type: 'button',
        text: column.headerName + (active ? (direction === 'asc' ? ' ↑' : ' ↓') : ''),
        onclick: () => {
          state.sort = {
            field: column.field,
            direction: active && direction === 'asc' ? 'desc' : 'asc',
          };
          state.page = 0;
          render();
        },
      },
    ),
  );
  return th;
}

function cell(row, column) {
  const td = el('td', { class: column.align === 'right' ? 'num' : '' });
  if (column.field === 'status') td.append(statusPill(row.status));
  else td.textContent = formatValue(row[column.field], column);
  return td;
}

function renderFilters() {
  const panel = $('filter-panel');
  panel.hidden = !state.filtersOpen;
  $('filters-toggle').setAttribute('aria-expanded', String(state.filtersOpen));
  const active = state.filters.items.filter((item) => item.field).length;
  $('filters-toggle').textContent = active ? `Filters (${active})` : 'Filters';
  if (!state.filtersOpen) return;
  renderFilterPanel(panel, {
    columns,
    value: state.filters,
    onChange: (next) => {
      state.filters = normalizeFilters(next);
      state.page = 0;
      render();
    },
  });
}

function render() {
  const filtered = currentRows();
  const page = paginateRows(filtered, state.page, state.pageSize);
  if (page.pageCount > 0 && state.page > page.pageCount - 1) {
    state.page = page.pageCount - 1;
    return render();
  }

  const head = el(
    'thead',
    {},
    el(
      'tr',
      {},
      el('th', { scope: 'col', class: 'sr-only', text: 'Select' }),
      columns.map(sortHeader),
    ),
  );

  const body = el('tbody', {});
  if (!page.rows.length) {
    body.append(el('tr', {}, el('td', { colspan: columns.length + 1, class: 'empty', text: 'No rows match the current filters.' })));
  }
  for (const row of page.rows) {
    const tr = el('tr', { 'aria-selected': state.selected.has(row.id) ? 'true' : 'false' });
    const checkbox = el('input', {
      type: 'checkbox',
      'aria-label': 'Select ' + row.orderNo,
      checked: state.selected.has(row.id),
      onchange: (event) => {
        if (event.target.checked) state.selected.add(row.id);
        else state.selected.delete(row.id);
        tr.setAttribute('aria-selected', String(event.target.checked));
        updateSelectionLabel();
      },
    });
    tr.append(el('td', {}, checkbox), ...columns.map((column) => cell(row, column)));
    body.append(tr);
  }

  $('grid').replaceChildren(el('table', {}, el('caption', { class: 'sr-only', text: 'Order lines' }), head, body));
  $('page').textContent = `Page ${page.pageCount ? page.page + 1 : 0} / ${page.pageCount} · ${page.total.toLocaleString('en-IN')} matching rows`;
  $('prev').disabled = page.page === 0;
  $('next').disabled = page.page + 1 >= page.pageCount;
  updateSelectionLabel();
  renderFilters();
}

function updateSelectionLabel() {
  $('sel').textContent = state.selected.size + ' selected';
}

$('q').addEventListener('input', (event) => {
  state.query = event.target.value;
  state.page = 0;
  render();
});
$('category').addEventListener('change', (event) => {
  state.category = event.target.value;
  state.page = 0;
  render();
});
$('page-size').addEventListener('change', (event) => {
  state.pageSize = Number(event.target.value);
  state.page = 0;
  render();
});
$('prev').addEventListener('click', () => {
  state.page = Math.max(0, state.page - 1);
  render();
});
$('next').addEventListener('click', () => {
  state.page += 1;
  render();
});
$('clear-selection').addEventListener('click', () => {
  state.selected.clear();
  render();
  announce('Selection cleared');
});
$('filters-toggle').addEventListener('click', () => {
  state.filtersOpen = !state.filtersOpen;
  renderFilters();
});
$('csv').addEventListener('click', () => {
  const filtered = currentRows();
  const csv = '\uFEFF' + toSafeCsv(filtered, columns);
  download('opengrid-orders.csv', csv, 'text/csv;charset=utf-8');
  announce(`Exported ${filtered.length} rows to CSV`);
});

render();

