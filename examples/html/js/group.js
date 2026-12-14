import { groupRows, pivotRows } from '../../../packages/npm/core/src/index.js';
import { orders } from '../../data/orders.js';
import { announce, el } from './ui.js';

const dimensions = ['category', 'warehouse', 'region', 'status', 'owner'];
const measures = [
  { field: 'revenue', label: 'Revenue', type: 'currency' },
  { field: 'units', label: 'Units', type: 'number' },
  { field: 'weightKg', label: 'Weight (kg)', type: 'number' },
];
const numberFormat = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });
const currencyFormat = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const $ = (id) => document.getElementById(id);

function options(select, values, selected) {
  select.replaceChildren(
    ...values.map((value) => {
      const option = el('option', {
        value: value.field ?? value,
        text: value.label ?? value,
      });
      if ((value.field ?? value) === selected) option.selected = true;
      return option;
    }),
  );
}

function format(value, type) {
  if (value == null || !Number.isFinite(Number(value))) return '—';
  return type === 'currency' ? currencyFormat.format(Number(value)) : numberFormat.format(Number(value));
}

options($('group-by'), dimensions, 'category');
options($('row-field'), dimensions, 'region');
options($('row-field-2'), [{ field: '', label: '(none)' }, ...dimensions.filter((field) => field !== 'status')], 'category');
options($('column-field'), dimensions, 'status');
options($('value-field'), measures, 'revenue');
options($('value-field-2'), [{ field: '', label: '(none)' }, ...measures], '');

function renderGroup() {
  const field = $('group-by').value;
  const groups = groupRows(orders, field, {
    revenue: { field: 'revenue', op: 'sum' },
    average: { field: 'revenue', op: 'avg' },
    units: { field: 'units', op: 'sum' },
    max: { field: 'revenue', op: 'max' },
  }).sort((a, b) => b.aggregates.revenue - a.aggregates.revenue);

  $('group-count').textContent = groups.length + ' groups';
  $('group-grid').replaceChildren(
    el(
      'table',
      {},
      el('caption', { class: 'sr-only', text: 'Group totals for ' + field }),
      el(
        'thead',
        {},
        el(
          'tr',
          {},
          ['Group', 'Rows', 'Total revenue', 'Avg revenue', 'Units', 'Largest line'].map((label, index) =>
            el('th', { scope: 'col', class: index > 0 ? 'num' : '', text: label }),
          ),
        ),
      ),
      el(
        'tbody',
        {},
        groups.map((group) =>
          el(
            'tr',
            {},
            el('td', { text: String(group.key ?? '(empty)') }),
            el('td', { class: 'num', text: numberFormat.format(group.count) }),
            el('td', { class: 'num', text: currencyFormat.format(group.aggregates.revenue) }),
            el('td', { class: 'num', text: currencyFormat.format(group.aggregates.average ?? 0) }),
            el('td', { class: 'num', text: numberFormat.format(group.aggregates.units) }),
            el('td', { class: 'num', text: currencyFormat.format(group.aggregates.max ?? 0) }),
          ),
        ),
      ),
    ),
  );
}

function measureFor(field) {
  return measures.find((measure) => measure.field === field) ?? { field, label: field, type: 'number' };
}

function renderPivot() {
  const rowFields = [$('row-field').value, $('row-field-2').value].filter(Boolean);
  const columnField = $('column-field').value;
  const aggregate = $('aggregate').value;
  const valueFields = [$('value-field').value, $('value-field-2').value]
    .filter(Boolean)
    .map((field) => ({ field, aggregate, label: measureFor(field).label }));
  const includeSubtotals = $('subtotals').checked;

  let pivot;
  try {
    pivot = pivotRows(orders, {
      rowFields,
      columnField,
      valueFields,
      includeSubtotals,
    });
  } catch (error) {
    $('pivot-grid').replaceChildren(el('p', { class: 'empty', text: error.message }));
    return;
  }

  const single = pivot.valueColumns.length === 1;
  const additive = aggregate === 'sum' || aggregate === 'count';
  const header = el(
    'tr',
    {},
    pivot.rowFields.map((field) => el('th', { scope: 'col', text: titleCase(field) })),
    pivot.valueColumns.map((column) =>
      el('th', {
        scope: 'col',
        class: 'num',
        text: single ? column.columnKey : `${column.columnKey} · ${column.label}`,
      }),
    ),
    additive ? el('th', { scope: 'col', class: 'num', text: 'Row total' }) : null,
  );

  const bodyRows = pivot.rows.map((row) => {
    const isSubtotal = row.__subtotal === true;
    let rowTotal = 0;
    const cells = pivot.valueColumns.map((column) => {
      const value = Number(row[column.key]);
      const numeric = Number.isFinite(value) ? value : null;
      if (additive && numeric !== null) rowTotal += numeric;
      return el('td', {
        class: 'num',
        text: format(numeric, column.aggregate === 'count' ? 'number' : measureFor(column.field).type),
      });
    });
    const labelCells = [];
    for (let index = 0; index < pivot.rowFields.length; index += 1) {
      const field = pivot.rowFields[index];
      if (isSubtotal) {
        if (index < row.__depth) {
          labelCells.push(
            el('td', {
              class: 'pivot-subtotal-label',
              style: { paddingLeft: `${8 + index * 14}px` },
              text: String(row[field] ?? ''),
            }),
          );
        } else if (index === row.__depth) {
          labelCells.push(
            el('td', {
              class: 'pivot-subtotal-label',
              colspan: pivot.rowFields.length - row.__depth,
              text: 'Subtotal',
            }),
          );
        }
      } else {
        labelCells.push(el('td', { text: String(row[field] ?? '') }));
      }
    }
    return el(
      'tr',
      { class: isSubtotal ? 'pivot-subtotal' : '' },
      labelCells,
      cells,
      additive ? el('td', { class: 'num', text: format(rowTotal, measureFor(pivot.valueColumns[0].field).type) }) : null,
    );
  });

  const footer = el(
    'tfoot',
    {},
    el(
      'tr',
      {},
      el('th', { scope: 'row', colspan: pivot.rowFields.length, text: 'Column total' }),
      pivot.valueColumns.map((column) =>
        el('td', {
          class: 'num',
          text: format(
            pivot.totals[column.key],
            column.aggregate === 'count' ? 'number' : measureFor(column.field).type,
          ),
        }),
      ),
      additive ? el('td', { class: 'num', text: '—' }) : null,
    ),
  );

  $('pivot-grid').replaceChildren(
    pivot.rows.length
      ? el(
          'table',
          { class: 'pivot-table' },
          el('caption', {
            class: 'sr-only',
            text: `Pivot of ${valueFields.map((value) => value.label).join(' and ')} by ${rowFields.join(' and ')} and ${columnField}`,
          }),
          el('thead', {}, header),
          el('tbody', {}, bodyRows),
          footer,
        )
      : el('p', { class: 'empty', text: 'No numeric rows for this pivot.' }),
  );
  const subtotalCount = pivot.rows.filter((row) => row.__subtotal).length;
  $('pivot-note').textContent =
    `${aggregate.toUpperCase()} · ${pivot.rows.length} visible rows` +
    (includeSubtotals ? ` (${subtotalCount} subtotals)` : '') +
    ` · ${pivot.columnKeys.length} ${titleCase(columnField)} columns · ${pivot.valueColumns.length} measures`;
  announce('Pivot updated');
}

function titleCase(value) {
  return String(value).charAt(0).toUpperCase() + String(value).slice(1);
}

$('group-by').addEventListener('change', renderGroup);
for (const id of ['row-field', 'row-field-2', 'column-field', 'value-field', 'value-field-2', 'aggregate', 'subtotals']) {
  $(id).addEventListener('change', renderPivot);
}

renderGroup();
renderPivot();
