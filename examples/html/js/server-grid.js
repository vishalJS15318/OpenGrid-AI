import { normalizeFilters, toSafeCsv } from '../../../packages/npm/core/src/index.js';
import { orderColumns } from '../../data/orders.js';
import { announce, download, el, formatValue, statGrid, statusPill } from './ui.js';
import { renderFilterPanel } from './filter-ui.js';

const $ = (id) => document.getElementById(id);
const columns = orderColumns.filter((column) =>
  ['orderNo', 'product', 'category', 'warehouse', 'status', 'units', 'revenue', 'orderedAt'].includes(column.field),
);
const sortable = [
  ['orderedAt', 'Ordered date'],
  ['revenue', 'Revenue'],
  ['units', 'Units'],
  ['orderNo', 'Order number'],
  ['product', 'Product'],
  ['status', 'Status'],
];

$('sort').replaceChildren(...sortable.map(([value, label]) => el('option', { value, text: label })));
$('sort').value = 'orderedAt';

const state = {
  search: '',
  sort: 'orderedAt',
  direction: 'desc',
  limit: 25,
  cursor: null,
  rows: [],
  total: 0,
  hasMore: false,
  filters: { items: [], logicOperator: 'and' },
  filtersOpen: true,
};

function headers(extra = {}) {
  const result = { Accept: 'application/json', ...extra };
  const token = $('token').value.trim();
  if (token) result.Authorization = 'Bearer ' + token;
  return result;
}

async function api(path) {
  const response = await fetch(path, { headers: headers() });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw Error(body.error ? `${response.status}: ${body.error}` : `HTTP ${response.status}`);
  return body;
}

function chipRow() {
  return el(
    'tr',
    {},
    el('th', { scope: 'col', text: 'Order' }),
    el('th', { scope: 'col', text: 'Product' }),
    el('th', { scope: 'col', text: 'Category' }),
    el('th', { scope: 'col', text: 'Warehouse' }),
    el('th', { scope: 'col', text: 'Status' }),
    el('th', { scope: 'col', class: 'num', text: 'Units' }),
    el('th', { scope: 'col', class: 'num', text: 'Revenue' }),
    el('th', { scope: 'col', text: 'Ordered' }),
  );
}

function renderFilters() {
  const panel = $('filter-panel');
  panel.hidden = !state.filtersOpen;
  $('filters-toggle').setAttribute('aria-expanded', String(state.filtersOpen));
  const active = state.filters.items.filter((item) => {
    if (!item.field) return false;
    if (item.operator === 'isEmpty' || item.operator === 'isNotEmpty') return true;
    if (item.operator === 'between') {
      const pair = Array.isArray(item.value) ? item.value : [item.value, item.valueTo];
      return pair.length >= 2 && String(pair[0] ?? '') !== '' && String(pair[1] ?? '') !== '';
    }
    if (Array.isArray(item.value)) return item.value.some((entry) => String(entry ?? '').trim() !== '');
    return String(item.value ?? '') !== '';
  }).length;
  $('filters-toggle').textContent = active ? `Filters (${active})` : 'Filters';
  if (!state.filtersOpen) return;
  renderFilterPanel(panel, {
    columns,
    value: state.filters,
    onChange: (next) => {
      state.filters = normalizeFilters(next);
      load({ reset: true });
    },
  });
}

function render() {
  const table = el('table', {}, el('thead', {}, chipRow()));
  const body = el('tbody');
  const meta = Object.fromEntries(columns.map((column) => [column.field, column]));
  for (const row of state.rows) {
    body.append(
      el(
        'tr',
        {},
        el('td', { text: row.orderNo }),
        el('td', { text: row.product }),
        el('td', { text: row.category }),
        el('td', { text: row.warehouse }),
        el('td', {}, statusPill(row.status)),
        el('td', { class: 'num', text: formatValue(row.units, meta.units) }),
        el('td', { class: 'num', text: formatValue(row.revenue, meta.revenue) }),
        el('td', { text: row.orderedAt }),
      ),
    );
  }
  if (!state.rows.length) {
    body.append(el('tr', {}, el('td', { colspan: 8, class: 'empty', text: 'No rows match this query.' })));
  }
  table.append(body);
  $('grid').replaceChildren(table);
  $('stats').replaceChildren(
    statGrid([
      ['Matching rows (server)', state.total.toLocaleString('en-IN')],
      ['Loaded in browser', state.rows.length.toLocaleString('en-IN')],
      ['Cursor', state.cursor ? 'keyset' : 'first page'],
    ]),
  );
  $('more').disabled = !state.hasMore;
  $('page').textContent = `${state.rows.length.toLocaleString('en-IN')} of ${state.total.toLocaleString('en-IN')} rows loaded · ${state.hasMore ? 'more available' : 'end reached'}`;
  renderFilters();
}

async function load({ reset = false } = {}) {
  if (reset) {
    state.rows = [];
    state.cursor = null;
    $('status').textContent = 'Loading...';
  }
  const params = new URLSearchParams({
    search: state.search,
    sort: state.sort,
    direction: state.direction,
    limit: String(state.limit),
  });
  const activeFilters = state.filters.items.filter((item) => {
    if (!item.field) return false;
    if (item.operator === 'isEmpty' || item.operator === 'isNotEmpty') return true;
    if (item.operator === 'between') {
      const pair = Array.isArray(item.value) ? item.value : [item.value, item.valueTo];
      return pair.length >= 2 && String(pair[0] ?? '') !== '' && String(pair[1] ?? '') !== '';
    }
    return String(Array.isArray(item.value) ? item.value.join('') : (item.value ?? '')) !== '';
  }).map((item) => {
    if (item.operator === 'between') {
      const pair = Array.isArray(item.value) ? item.value : [item.value, item.valueTo];
      return { field: item.field, operator: item.operator, value: pair };
    }
    return { field: item.field, operator: item.operator, value: item.value };
  });
  if (activeFilters.length) {
    params.set('filters', JSON.stringify(activeFilters));
    params.set('logic', state.filters.logicOperator || 'and');
  }
  if (state.cursor) params.set('cursor', state.cursor);
  try {
    const page = await api('/api/opengrid/rows?' + params);
    state.rows = reset ? page.rows : [...state.rows, ...page.rows];
    state.total = page.total;
    state.cursor = page.nextCursor;
    state.hasMore = page.hasMore;
    const filterNote = activeFilters.length ? ` · ${activeFilters.length} filter(s)` : '';
    $('status').textContent = `${page.total.toLocaleString('en-IN')} rows match on the server${filterNote} · query ${page.sort} ${page.direction}`;
    render();
    announce($('status').textContent);
    await loadAudit();
  } catch (error) {
    $('status').textContent = 'Server error: ' + error.message + ' - start the examples server with npm run examples.';
    $('audit').textContent = 'Audit unavailable: ' + error.message;
    announce($('status').textContent);
  }
}

async function loadAudit() {
  try {
    const body = await api('/api/opengrid/audit?limit=6');
    $('audit').textContent = body.entries
      .map((entry) => `#${entry.seq} ${entry.at} ${entry.actor} ${entry.action} ${JSON.stringify(entry.context)}`)
      .join('\n');
    $('integrity').textContent = body.integrity.ok
      ? `Hash chain verified: ${body.integrity.checked} records.`
      : `AUDIT CHAIN BROKEN at record ${body.integrity.brokenAt}.`;
  } catch (error) {
    $('audit').textContent = 'Audit unavailable: ' + error.message;
    $('integrity').textContent = '';
  }
}

async function health() {
  try {
    const status = await api('/api/opengrid/health');
    if (!status.aiConfigured) {
      $('status').textContent = 'Server is running; set OPENGRID_AI_API_KEY to enable the AI proxy.';
    }
  } catch {
    $('status').textContent = 'Server not reachable. Run npm run examples first.';
  }
}

function exportCsv() {
  if (!state.rows.length) return;
  download('opengrid-server-page.csv', '\uFEFF' + toSafeCsv(state.rows, columns), 'text/csv;charset=utf-8');
}

let timer;
$('q').addEventListener('input', (event) => {
  state.search = event.target.value;
  clearTimeout(timer);
  timer = setTimeout(() => load({ reset: true }), 200);
});
$('sort').addEventListener('change', (event) => {
  state.sort = event.target.value;
  load({ reset: true });
});
$('direction').addEventListener('change', (event) => {
  state.direction = event.target.value;
  load({ reset: true });
});
$('limit').addEventListener('change', (event) => {
  state.limit = Number(event.target.value);
  load({ reset: true });
});
$('reload').addEventListener('click', () => load({ reset: true }));
$('more').addEventListener('click', () => load());
$('token').addEventListener('change', () => load({ reset: true }));
$('filters-toggle').addEventListener('click', () => {
  state.filtersOpen = !state.filtersOpen;
  renderFilters();
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'e' && (event.ctrlKey || event.metaKey)) exportCsv();
});

health();
load({ reset: true });

