import { createXlsxAdapter } from '../../../packages/npm/core/src/index.js';
import { orderColumns, orders } from '../../data/orders.js';
import { announce, download, el, formatValue } from './ui.js';

const FIELDS = ['orderNo', 'product', 'category', 'warehouse', 'units', 'unitPrice', 'revenue', 'orderedAt'];
const columns = FIELDS.map((field) => orderColumns.find((column) => column.field === field));
const $ = (id) => document.getElementById(id);

function adapter() {
  if (!window.XLSX) throw new Error('SheetJS did not load from the CDN. Check your connection and reload.');
  return createXlsxAdapter(window.XLSX);
}

function showTable(rows, sourceLabel) {
  if (!rows.length) {
    $('out').replaceChildren(el('p', { class: 'empty', text: 'The workbook contained no rows.' }));
    return;
  }
  const fields = Object.keys(rows[0]);
  $('out').replaceChildren(
    el(
      'table',
      {},
      el('caption', { class: 'sr-only', text: sourceLabel }),
      el('thead', {}, el('tr', {}, fields.map((field) => el('th', { scope: 'col', text: field })))),
      el(
        'tbody',
        {},
        rows.slice(0, 12).map((row) => el('tr', {}, fields.map((field) => el('td', { text: String(row[field] ?? '') })))),
      ),
    ),
  );
}

function showDataset() {
  $('out').replaceChildren(
    el(
      'table',
      {},
      el('thead', {}, el('tr', {}, columns.map((column) => el('th', { scope: 'col', text: column.headerName })))),
      el(
        'tbody',
        {},
        orders.slice(0, 8).map((row) => el('tr', {}, columns.map((column) => el('td', { text: formatValue(row[column.field], column) })))),
      ),
    ),
  );
}

$('export').addEventListener('click', () => {
  try {
    const bytes = adapter().export(orders, columns, { sheetName: 'Order lines' });
    download('opengrid-orders.xlsx', new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    $('status').textContent = `Exported ${orders.length} rows.`;
  } catch (error) {
    $('status').textContent = 'Export failed: ' + error.message;
  }
  announce($('status').textContent);
});

$('file').addEventListener('change', async (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    if (file.size > 10 * 1024 * 1024) throw new Error('File is larger than the 10 MB demo limit.');
    const rows = adapter().import(await file.arrayBuffer());
    showTable(rows, 'Imported workbook preview');
    $('status').textContent = `Imported ${rows.length} rows from ${file.name}.`;
  } catch (error) {
    $('status').textContent = 'Import failed: ' + error.message;
  }
  event.target.value = '';
  announce($('status').textContent);
});

showDataset();
$('status').textContent = window.XLSX ? 'SheetJS loaded · ready' : 'SheetJS is still loading…';
