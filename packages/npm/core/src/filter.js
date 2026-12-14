/**
 * MUI-DataGrid-style column filters.
 *
 * A filter is `{ field, operator, value }`. A filter set is
 * `{ items: [...], logicOperator: 'and' | 'or' }`. The helper is intentionally
 * tiny, deterministic and DOM-free so the same rules can be used by React,
 * the vanilla examples and a server that wants to re-apply a filter in memory.
 *
 * Operators use readable names (`greaterThan`) but the usual symbols (`>`,
 * `>=`, `=`, `!=`) are accepted as aliases, which makes it easy to persist or
 * hand-write a filter set.
 */

const TEXT_OPERATORS = [
  { value: 'contains', label: 'contains' },
  { value: 'doesNotContain', label: 'does not contain' },
  { value: 'equals', label: 'equals' },
  { value: 'doesNotEqual', label: 'does not equal' },
  { value: 'startsWith', label: 'starts with' },
  { value: 'endsWith', label: 'ends with' },
  { value: 'isEmpty', label: 'is empty', unary: true },
  { value: 'isNotEmpty', label: 'is not empty', unary: true },
];

const NUMBER_OPERATORS = [
  { value: 'equals', label: '=' },
  { value: 'doesNotEqual', label: '≠' },
  { value: 'greaterThan', label: '>' },
  { value: 'greaterThanOrEqual', label: '≥' },
  { value: 'lessThan', label: '<' },
  { value: 'lessThanOrEqual', label: '≤' },
  { value: 'between', label: 'between', valueCount: 2 },
  { value: 'isEmpty', label: 'is empty', unary: true },
  { value: 'isNotEmpty', label: 'is not empty', unary: true },
];

const DATE_OPERATORS = [
  { value: 'equals', label: 'is' },
  { value: 'doesNotEqual', label: 'is not' },
  { value: 'greaterThan', label: 'is after', valueCount: 1 },
  { value: 'greaterThanOrEqual', label: 'is on or after' },
  { value: 'lessThan', label: 'is before' },
  { value: 'lessThanOrEqual', label: 'is on or before' },
  { value: 'between', label: 'is between', valueCount: 2 },
  { value: 'isEmpty', label: 'is empty', unary: true },
  { value: 'isNotEmpty', label: 'is not empty', unary: true },
];

const BOOLEAN_OPERATORS = [
  { value: 'equals', label: 'is' },
  { value: 'doesNotEqual', label: 'is not' },
  { value: 'isEmpty', label: 'is empty', unary: true },
  { value: 'isNotEmpty', label: 'is not empty', unary: true },
];

const SELECT_OPERATORS = [
  { value: 'equals', label: 'is' },
  { value: 'doesNotEqual', label: 'is not' },
  { value: 'isAnyOf', label: 'is any of' },
  { value: 'isEmpty', label: 'is empty', unary: true },
  { value: 'isNotEmpty', label: 'is not empty', unary: true },
];

const UNARY_OPERATORS = new Set(['isEmpty', 'isNotEmpty']);

const OPERATOR_ALIASES = {
  '=': 'equals',
  '==': 'equals',
  is: 'equals',
  '!=': 'doesNotEqual',
  '<>': 'doesNotEqual',
  not: 'doesNotEqual',
  notContains: 'doesNotContain',
  '>': 'greaterThan',
  after: 'greaterThan',
  '>=': 'greaterThanOrEqual',
  '<': 'lessThan',
  before: 'lessThan',
  '<=': 'lessThanOrEqual',
  in: 'isAnyOf',
};

export const FILTER_OPERATORS = {
  text: TEXT_OPERATORS,
  number: NUMBER_OPERATORS,
  date: DATE_OPERATORS,
  boolean: BOOLEAN_OPERATORS,
  select: SELECT_OPERATORS,
};

let filterCounter = 0;

export function canonicalOperator(operator) {
  const value = String(operator ?? 'contains').trim();
  if (!value) return 'contains';
  return OPERATOR_ALIASES[value] ?? value;
}

export function isUnaryOperator(operator) {
  return UNARY_OPERATORS.has(canonicalOperator(operator));
}

/** Group a column `type` into one of the operator families above. */
export function operatorFamily(columnOrType) {
  const type = typeof columnOrType === 'string' ? columnOrType : columnOrType?.type;
  if (['number', 'currency', 'percent', 'integer', 'float', 'double', 'decimal'].includes(type)) {
    return 'number';
  }
  if (['date', 'datetime', 'time'].includes(type)) return 'date';
  if (type === 'boolean') return 'boolean';
  if (['select', 'singleSelect', 'multiSelect', 'enum'].includes(type)) return 'select';
  return 'text';
}

export function operatorsForColumn(columnOrType) {
  return FILTER_OPERATORS[operatorFamily(columnOrType)];
}

export function defaultOperator(columnOrType) {
  return operatorFamily(columnOrType) === 'text' ? 'contains' : 'equals';
}

export function createFilterItem(columns = [], overrides = {}) {
  const column = columns.find((entry) => entry.field === overrides.field) ?? columns[0] ?? {};
  filterCounter += 1;
  return {
    id: overrides.id ?? `og-filter-new-${filterCounter}`,
    field: column.field ?? '',
    operator: overrides.operator ?? defaultOperator(column),
    value: overrides.value ?? '',
  };
}

function splitValues(value) {
  if (Array.isArray(value)) return value;
  return String(value ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry !== '');
}

/** Empty values are ignored, exactly like the MUI DataGrid filter panel. */
export function isActiveFilter(item) {
  if (!item?.field) return false;
  const operator = canonicalOperator(item.operator);
  if (isUnaryOperator(operator)) return true;
  const value = item.value;
  if (Array.isArray(value)) return value.some((entry) => entry !== '' && entry != null);
  return value !== '' && value != null;
}

export function normalizeFilters(input) {
  const source = Array.isArray(input)
    ? { items: input }
    : input && typeof input === 'object'
      ? input
      : {};
  const rawItems = Array.isArray(source.items)
    ? source.items
    : Array.isArray(source.filters)
      ? source.filters
      : [];
  return {
    items: rawItems.map((item, index) => {
      const operator = canonicalOperator(item?.operator);
      let value = item?.value ?? '';
      if (operator === 'between' && !Array.isArray(value)) {
        value = [value, item?.valueTo ?? ''];
      }
      return {
        id: item?.id ?? `og-filter-${index + 1}`,
        field: String(item?.field ?? ''),
        operator,
        value,
      };
    }),
    logicOperator: String(source.logicOperator ?? source.logic ?? 'and').toLowerCase() === 'or' ? 'or' : 'and',
  };
}

/** Parse a JSON string, an array or an object into a normalised filter set. */
export function parseFilters(input, fallbackLogic = 'and') {
  if (typeof input === 'string') {
    const text = input.trim();
    if (!text) return normalizeFilters({ items: [], logicOperator: fallbackLogic });
    try {
      const parsed = toObject(JSON.parse(text));
      return normalizeFilters({
        ...parsed,
        logicOperator: parsed.logicOperator ?? parsed.logic ?? fallbackLogic,
      });
    } catch {
      return normalizeFilters({ items: [], logicOperator: fallbackLogic });
    }
  }
  return normalizeFilters(input);
}

function toObject(value) {
  if (Array.isArray(value)) return { items: value };
  return value && typeof value === 'object' ? value : { items: [] };
}

export function serializeFilters(input) {
  const filters = normalizeFilters(input);
  return JSON.stringify({
    items: filters.items.filter(isActiveFilter),
    logicOperator: filters.logicOperator,
  });
}

export function countActiveFilters(input) {
  return normalizeFilters(input).items.filter(isActiveFilter).length;
}

function toNumber(value) {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function textOf(value) {
  return value === null || value === undefined ? '' : String(value);
}

/** Case-insensitive text comparison with a numeric fast path. */
export function compareValues(left, right) {
  const a = toNumber(left);
  const b = toNumber(right);
  if (a !== null && b !== null) return a === b ? 0 : a < b ? -1 : 1;
  return textOf(left).localeCompare(textOf(right), undefined, { numeric: true, sensitivity: 'base' });
}

export function valuesEqual(left, right) {
  const a = toNumber(left);
  const b = toNumber(right);
  if (a !== null && b !== null) return a === b;
  return textOf(left).trim().toLowerCase() === textOf(right).trim().toLowerCase();
}

function includesText(left, right) {
  return textOf(left).toLowerCase().includes(textOf(right).toLowerCase());
}

/**
 * Match one row against one filter item. Unsupported operators and empty
 * values are treated as "no restriction", so a half-built UI row never hides
 * the whole table.
 */
export function matchFilter(row, item) {
  if (!item?.field) return true;
  const operator = canonicalOperator(item.operator);
  const raw = row?.[item.field];
  const value = item.value;

  if (operator === 'isEmpty') return raw === null || raw === undefined || raw === '';
  if (operator === 'isNotEmpty') return !(raw === null || raw === undefined || raw === '');
  if (!isActiveFilter({ ...item, operator })) return true;
  // Ordered comparisons skip null cells, matching `col <op> ?` in SQL.
  if (
    (raw === null || raw === undefined) &&
    ['greaterThan', 'greaterThanOrEqual', 'lessThan', 'lessThanOrEqual', 'between'].includes(operator)
  ) {
    return false;
  }

  switch (operator) {
    case 'contains':
      return includesText(raw, value);
    case 'doesNotContain':
      return !includesText(raw, value);
    case 'equals':
      return valuesEqual(raw, value);
    case 'doesNotEqual':
      return !valuesEqual(raw, value);
    case 'startsWith':
      return textOf(raw).toLowerCase().startsWith(textOf(value).toLowerCase());
    case 'endsWith':
      return textOf(raw).toLowerCase().endsWith(textOf(value).toLowerCase());
    case 'greaterThan':
      return compareValues(raw, value) > 0;
    case 'greaterThanOrEqual':
      return compareValues(raw, value) >= 0;
    case 'lessThan':
      return compareValues(raw, value) < 0;
    case 'lessThanOrEqual':
      return compareValues(raw, value) <= 0;
    case 'between': {
      const [min, max] = Array.isArray(value) ? value : [value, item.valueTo];
      if (textOf(min) === '' || textOf(max) === '') return true;
      return compareValues(raw, min) >= 0 && compareValues(raw, max) <= 0;
    }
    case 'isAnyOf': {
      const list = splitValues(value);
      if (list.length === 0) return true;
      return list.some((entry) => valuesEqual(raw, entry));
    }
    default:
      return true;
  }
}

/**
 * Apply a filter set to rows. `logicOperator` can override the value carried
 * inside the filter object, and the input array is never mutated.
 */
export function applyFilters(rows, filters, options = {}) {
  const normalized = normalizeFilters(filters);
  const items = normalized.items.filter(isActiveFilter);
  if (items.length === 0) return [...rows];
  const logic = (options.logicOperator ?? normalized.logicOperator) === 'or' ? 'or' : 'and';
  if (logic === 'or') return rows.filter((row) => items.some((item) => matchFilter(row, item)));
  return rows.filter((row) => items.every((item) => matchFilter(row, item)));
}

/**
 * Backwards-compatible quick search. Kept here so consumers can import all
 * filtering helpers from one place.
 */
export function filterRows(rows, query, fields) {
  const needle = String(query ?? '').trim().toLowerCase();
  if (!needle) return [...rows];
  return rows.filter((row) =>
    fields.some((field) => String(row?.[field] ?? '').toLowerCase().includes(needle)),
  );
}
