import React, { useId } from 'react';
import {
  countActiveFilters,
  createFilterItem,
  isUnaryOperator,
  normalizeFilters,
  operatorsForColumn,
} from '@opengrid-ai/core';

const h = React.createElement;

function familyOf(column) {
  const type = column?.type;
  if (['number', 'currency', 'percent', 'integer', 'float', 'double', 'decimal'].includes(type)) return 'number';
  if (['date', 'datetime', 'time'].includes(type)) return 'date';
  if (type === 'boolean') return 'boolean';
  if (['select', 'singleSelect', 'multiSelect', 'enum'].includes(type)) return 'select';
  return 'text';
}

function valuePlaceholder(operator, column) {
  if (operator === 'isAnyOf') return 'Comma-separated values';
  if (operator === 'between') return '';
  if (familyOf(column) === 'date') return 'YYYY-MM-DD';
  return 'Filter value';
}

function ValueEditor({ item, column, onChange }) {
  const operator = item.operator;
  if (isUnaryOperator(operator)) return h('span', { className: 'og-filter-unary' }, '—');

  const family = familyOf(column);
  const inputType = family === 'number' ? 'number' : family === 'date' ? 'date' : 'text';

  if (family === 'boolean') {
    return h(
      'select',
      {
        className: 'og-filter-value',
        value: item.value === true ? 'true' : item.value === false ? 'false' : String(item.value ?? ''),
        'aria-label': `Value for ${column?.headerName ?? item.field}`,
        onChange: (event) =>
          onChange(event.target.value === '' ? '' : event.target.value === 'true'),
      },
      h('option', { value: '' }, '(any)'),
      h('option', { value: 'true' }, 'true'),
      h('option', { value: 'false' }, 'false'),
    );
  }

  if (operator === 'between') {
    const pair = Array.isArray(item.value) ? item.value : [item.value ?? '', ''];
    return h(
      'span',
      { className: 'og-filter-between' },
      h('input', {
        type: inputType,
        className: 'og-filter-value',
        value: pair[0] ?? '',
        placeholder: 'From',
        'aria-label': `From ${column?.headerName ?? item.field}`,
        onChange: (event) => onChange([event.target.value, pair[1] ?? '']),
      }),
      h('span', { className: 'og-muted' }, 'and'),
      h('input', {
        type: inputType,
        className: 'og-filter-value',
        value: pair[1] ?? '',
        placeholder: 'To',
        'aria-label': `To ${column?.headerName ?? item.field}`,
        onChange: (event) => onChange([pair[0] ?? '', event.target.value]),
      }),
    );
  }

  return h('input', {
    type: inputType,
    className: 'og-filter-value',
    value: Array.isArray(item.value) ? item.value[0] ?? '' : item.value ?? '',
    placeholder: valuePlaceholder(operator, column),
    'aria-label': `Value for ${column?.headerName ?? item.field}`,
    onChange: (event) => onChange(event.target.value),
  });
}

/**
 * Controlled filter panel modelled on the MUI DataGrid filter panel: pick a
 * column, an operator and a value, then combine rows with AND/OR.
 *
 * Pass the visible columns so the panel only offers fields the grid renders.
 */
export function FilterPanel({
  columns = [],
  value,
  onChange,
  onClose,
  title = 'Filters',
  id,
}) {
  const autoId = useId();
  const panelId = id ?? `og-filter-panel-${autoId}`;
  const filters = normalizeFilters(value);
  const items = filters.items;
  const active = countActiveFilters(filters);

  function commit(nextItems, logicOperator = filters.logicOperator) {
    onChange?.({ items: nextItems, logicOperator });
  }

  function updateItem(idValue, patch) {
    commit(items.map((item) => (item.id === idValue ? { ...item, ...patch } : item)));
  }

  function changeField(item, field) {
    const column = columns.find((entry) => entry.field === field);
    const candidate = createFilterItem(columns, { field });
    const supported = operatorsForColumn(column).some((entry) => entry.value === item.operator);
    updateItem(item.id, {
      field,
      operator: supported ? item.operator : candidate.operator,
    });
  }

  function changeOperator(item, operator) {
    let nextValue = item.value;
    if (operator === 'between' && !Array.isArray(nextValue)) {
      nextValue = [nextValue ?? '', ''];
    } else if (operator !== 'between' && Array.isArray(nextValue)) {
      nextValue = nextValue[0] ?? '';
    }
    if (operator === 'isAnyOf') nextValue = Array.isArray(nextValue) ? nextValue.join(', ') : nextValue;
    updateItem(item.id, { operator, value: nextValue });
  }

  function addFilter(field) {
    commit([...items, createFilterItem(columns, { field })]);
  }

  function removeFilter(idValue) {
    commit(items.filter((item) => item.id !== idValue));
  }

  return h(
    'div',
    { className: 'og-filter-panel', id: panelId, role: 'region', 'aria-label': title },
    h(
      'div',
      { className: 'og-filter-head' },
      h('strong', null, title),
      h(
        'span',
        { className: 'og-muted' },
        active === 0 ? 'No active filters' : `${active} active filter${active === 1 ? '' : 's'}`,
      ),
      onClose
        ? h(
            'button',
            {
              type: 'button',
              className: 'og-icon',
              'aria-label': 'Close filter panel',
              onClick: onClose,
            },
            '✕',
          )
        : null,
    ),
    items.length === 0
      ? h('p', { className: 'og-muted og-filter-empty' }, 'Add a filter to narrow the rows.')
      : h(
          'div',
          { className: 'og-filter-list' },
          items.map((item) => {
            const column = columns.find((entry) => entry.field === item.field) ?? columns[0];
            const operators = operatorsForColumn(column);
            return h(
              'div',
              { className: 'og-filter-row', key: item.id },
              h(
                'select',
                {
                  className: 'og-filter-field',
                  value: item.field,
                  'aria-label': 'Filter column',
                  onChange: (event) => changeField(item, event.target.value),
                },
                columns.map((entry) =>
                  h(
                    'option',
                    { key: entry.field, value: entry.field },
                    entry.headerName ?? entry.field,
                  ),
                ),
              ),
              h(
                'select',
                {
                  className: 'og-filter-operator',
                  value: item.operator,
                  'aria-label': 'Filter operator',
                  onChange: (event) => changeOperator(item, event.target.value),
                },
                operators.map((operator) =>
                  h('option', { key: operator.value, value: operator.value }, operator.label),
                ),
              ),
              h(ValueEditor, {
                item,
                column,
                onChange: (nextValue) => updateItem(item.id, { value: nextValue }),
              }),
              h(
                'button',
                {
                  type: 'button',
                  className: 'og-icon',
                  'aria-label': `Remove filter for ${column?.headerName ?? item.field}`,
                  onClick: () => removeFilter(item.id),
                },
                '✕',
              ),
            );
          }),
        ),
    h(
      'div',
      { className: 'og-filter-actions' },
      h('button', { type: 'button', onClick: () => addFilter() }, '+ Add filter'),
      h(
        'label',
        { className: 'og-inline' },
        'Match',
        h(
          'select',
          {
            value: filters.logicOperator,
            'aria-label': 'Combine filters with',
            onChange: (event) => commit(items, event.target.value),
          },
          h('option', { value: 'and' }, 'All (AND)'),
          h('option', { value: 'or' }, 'Any (OR)'),
        ),
      ),
      h(
        'button',
        {
          type: 'button',
          disabled: items.length === 0,
          onClick: () => commit([]),
        },
        'Clear filters',
      ),
    ),
  );
}
