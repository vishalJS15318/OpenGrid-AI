/**
 * Small MUI-style filter panel for the vanilla HTML examples.
 * Uses the same filter model as @opengrid-ai/core and the React grid.
 */
import {
  countActiveFilters,
  createFilterItem,
  isUnaryOperator,
  normalizeFilters,
  operatorsForColumn,
} from '../../../packages/npm/core/src/index.js';
import { el } from './ui.js';

function valueEditor(item, column, onChange) {
  const operator = item.operator;
  if (isUnaryOperator(operator)) {
    return el('span', { class: 'muted filter-unary', text: '—' });
  }
  const type = column?.type;
  const isNumber = ['number', 'currency', 'percent', 'integer', 'float'].includes(type);
  const isDate = ['date', 'datetime'].includes(type);
  const inputType = isNumber ? 'number' : isDate ? 'date' : 'text';

  if (type === 'boolean') {
    const select = el(
      'select',
      { class: 'filter-value', 'aria-label': 'Filter value', onchange: (event) => onChange(event.target.value === '' ? '' : event.target.value === 'true') },
      el('option', { value: '', text: '(any)' }),
      el('option', { value: 'true', text: 'true' }),
      el('option', { value: 'false', text: 'false' }),
    );
    select.value = item.value === true ? 'true' : item.value === false ? 'false' : String(item.value ?? '');
    return select;
  }

  if (operator === 'between') {
    const pair = Array.isArray(item.value) ? item.value : [item.value ?? '', ''];
    return el(
      'span',
      { class: 'filter-between' },
      el('input', {
        type: inputType,
        class: 'filter-value',
        value: pair[0] ?? '',
        placeholder: 'From',
        'aria-label': 'From value',
        oninput: (event) => onChange([event.target.value, pair[1] ?? '']),
      }),
      el('span', { class: 'muted', text: 'and' }),
      el('input', {
        type: inputType,
        class: 'filter-value',
        value: pair[1] ?? '',
        placeholder: 'To',
        'aria-label': 'To value',
        oninput: (event) => onChange([pair[0] ?? '', event.target.value]),
      }),
    );
  }

  return el('input', {
    type: inputType,
    class: 'filter-value',
    value: Array.isArray(item.value) ? item.value[0] ?? '' : item.value ?? '',
    placeholder: operator === 'isAnyOf' ? 'a, b, c' : 'Filter value',
    'aria-label': 'Filter value',
    oninput: (event) => onChange(event.target.value),
  });
}

export function renderFilterPanel(container, { columns, value, onChange, title = 'Filters' }) {
  const filters = normalizeFilters(value);
  const items = filters.items;
  const active = countActiveFilters(filters);

  function commit(nextItems, logicOperator = filters.logicOperator) {
    onChange({ items: nextItems, logicOperator });
  }

  function updateItem(id, patch) {
    commit(items.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }

  const list = el('div', { class: 'filter-list' });
  if (items.length === 0) {
    list.append(el('p', { class: 'muted filter-empty', text: 'No filters applied. Add one to narrow rows.' }));
  }

  for (const item of items) {
    const column = columns.find((entry) => entry.field === item.field) ?? columns[0];
    const operators = operatorsForColumn(column);

    const fieldSelect = el(
      'select',
      {
        class: 'filter-field',
        'aria-label': 'Filter column',
        onchange: (event) => {
          const nextField = event.target.value;
          const nextColumn = columns.find((entry) => entry.field === nextField);
          const supported = operatorsForColumn(nextColumn).some((entry) => entry.value === item.operator);
          updateItem(item.id, {
            field: nextField,
            operator: supported ? item.operator : createFilterItem(columns, { field: nextField }).operator,
            value: supported ? item.value : '',
          });
        },
      },
      columns.map((entry) => el('option', { value: entry.field, text: entry.headerName ?? entry.field, selected: entry.field === item.field })),
    );

    const operatorSelect = el(
      'select',
      {
        class: 'filter-operator',
        'aria-label': 'Filter operator',
        onchange: (event) => {
          const operator = event.target.value;
          let nextValue = item.value;
          if (operator === 'between' && !Array.isArray(nextValue)) nextValue = [nextValue ?? '', ''];
          if (operator !== 'between' && Array.isArray(nextValue)) nextValue = nextValue[0] ?? '';
          if (operator === 'isAnyOf') nextValue = Array.isArray(nextValue) ? nextValue.join(', ') : nextValue;
          if (isUnaryOperator(operator)) nextValue = item.value ?? '';
          updateItem(item.id, { operator, value: nextValue });
        },
      },
      operators.map((operator) => el('option', { value: operator.value, text: operator.label, selected: operator.value === item.operator })),
    );

    list.append(
      el(
        'div',
        { class: 'filter-row' },
        fieldSelect,
        operatorSelect,
        valueEditor(item, column, (nextValue) => updateItem(item.id, { value: nextValue })),
        el('button', {
          type: 'button',
          class: 'filter-remove',
          'aria-label': `Remove filter ${column?.headerName ?? item.field}`,
          text: '✕',
          onclick: () => commit(items.filter((entry) => entry.id !== item.id)),
        }),
      ),
    );
  }

  container.replaceChildren(
    el(
      'div',
      { class: 'filter-head' },
      el('strong', { text: title }),
      el('span', { class: 'muted', text: active ? `${active} active filter${active === 1 ? '' : 's'}` : 'No active filters' }),
    ),
    list,
    el(
      'div',
      { class: 'filter-actions' },
      el('button', { type: 'button', text: '+ Add filter', onclick: () => commit([...items, createFilterItem(columns)]) }),
      el(
        'label',
        { class: 'inline' },
        'Match ',
        el(
          'select',
          {
            'aria-label': 'Combine filters with',
            onchange: (event) => commit(items, event.target.value),
          },
          el('option', { value: 'and', text: 'All (AND)', selected: filters.logicOperator === 'and' }),
          el('option', { value: 'or', text: 'Any (OR)', selected: filters.logicOperator === 'or' }),
        ),
      ),
      el('button', { type: 'button', text: 'Clear filters', disabled: items.length === 0, onclick: () => commit([]) }),
    ),
  );
}
