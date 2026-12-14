/**
 * Server-side counterpart of the MUI-style filter panel.
 *
 * The browser sends `filters` as JSON (`[{ field, operator, value }]`) plus a
 * `logicOperator` (`and` | `or`). This module turns that payload into a bound
 * SQL predicate. Fields are chosen from the server-side schema allow-list,
 * operators come from a fixed set and every value is a parameter, so a request
 * can never inject SQL or read a column the repository did not expose.
 */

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

const OPERATORS = new Set([
  'contains',
  'doesNotContain',
  'equals',
  'doesNotEqual',
  'startsWith',
  'endsWith',
  'isEmpty',
  'isNotEmpty',
  'greaterThan',
  'greaterThanOrEqual',
  'lessThan',
  'lessThanOrEqual',
  'between',
  'isAnyOf',
]);

const NUMERIC_TYPES = new Set(['INTEGER', 'REAL', 'NUMERIC', 'DECIMAL', 'FLOAT', 'DOUBLE', 'BIGINT', 'SMALLINT']);

function canonicalOperator(operator) {
  const value = String(operator ?? 'contains').trim();
  return OPERATOR_ALIASES[value] ?? value;
}

function isNumericColumn(column) {
  return NUMERIC_TYPES.has(String(column.type ?? 'TEXT').toUpperCase());
}

function text(value) {
  return value === null || value === undefined ? '' : String(value);
}

function limited(value, max = 200) {
  return text(value).slice(0, max);
}

function escapeLike(value) {
  return text(value).replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_');
}

function valuesOf(value) {
  const list = Array.isArray(value) ? value : text(value).split(',');
  return list
    .map((entry) => limited(entry).trim())
    .filter((entry) => entry !== '')
    .slice(0, 50);
}

/**
 * Accept an array, `{ items, logicOperator }` or the raw JSON query value.
 * Invalid JSON throws so the HTTP layer can answer with a 400.
 */
export function parseFilterPayload(input, logicOverride) {
  let payload = input;
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!trimmed) payload = [];
    else {
      try {
        payload = JSON.parse(trimmed);
      } catch {
        throw new Error('filters must be valid JSON');
      }
    }
  }
  const items = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.items)
      ? payload.items
      : Array.isArray(payload?.filters)
        ? payload.filters
        : [];
  const logic = String(logicOverride ?? payload?.logicOperator ?? payload?.logic ?? 'and').toLowerCase() === 'or'
    ? 'or'
    : 'and';
  return {
    items: items
      .filter((item) => item && typeof item === 'object' && item.field)
      .slice(0, 50),
    logicOperator: logic,
  };
}

/**
 * Compile a filter payload for a repository schema.
 *
 * `schema` is the array returned by `normaliseColumns` in `rows.js`; each entry
 * has a quoted `field`, a public `name` and a SQL `type`.
 */
export function compileFilters(input, schema, logicOverride) {
  const { items, logicOperator } = parseFilterPayload(input, logicOverride);
  const columns = new Map(schema.map((column) => [column.name, column]));
  const clauses = [];
  const params = [];

  for (const item of items) {
    const column = columns.get(String(item.field));
    if (!column) throw new Error('Unsupported filter field: ' + item.field);
    const operator = canonicalOperator(item.operator);
    if (!OPERATORS.has(operator)) throw new Error('Unsupported filter operator: ' + item.operator);
    const quoted = column.field;
    const lowerText = `LOWER(CAST(${quoted} AS TEXT))`;
    const numeric = isNumericColumn(column);

    if (operator === 'isEmpty') {
      clauses.push(`(${quoted} IS NULL OR CAST(${quoted} AS TEXT) = '')`);
      continue;
    }
    if (operator === 'isNotEmpty') {
      clauses.push(`(${quoted} IS NOT NULL AND CAST(${quoted} AS TEXT) <> '')`);
      continue;
    }

    if (operator === 'between') {
      const pair = Array.isArray(item.value) ? item.value : [item.value, item.valueTo];
      if (pair.length < 2 || text(pair[0]) === '' || text(pair[1]) === '') continue;
      if (numeric) {
        const min = Number(pair[0]);
        const max = Number(pair[1]);
        if (!Number.isFinite(min) || !Number.isFinite(max)) continue;
        clauses.push(`${quoted} BETWEEN ? AND ?`);
        params.push(min, max);
      } else {
        clauses.push(`${quoted} BETWEEN ? AND ?`);
        params.push(limited(pair[0]), limited(pair[1]));
      }
      continue;
    }

    if (operator === 'isAnyOf') {
      const values = valuesOf(item.value);
      if (values.length === 0) continue;
      const placeholders = values.map(() => '?').join(', ');
      if (numeric) {
        const numbers = values.map(Number).filter(Number.isFinite);
        if (numbers.length === 0) continue;
        clauses.push(`${quoted} IN (${numbers.map(() => '?').join(', ')})`);
        params.push(...numbers);
      } else {
        clauses.push(`${lowerText} IN (${placeholders})`);
        params.push(...values.map((entry) => entry.toLowerCase()));
      }
      continue;
    }

    const value = Array.isArray(item.value) ? item.value[0] : item.value;
    if (text(value) === '') continue;

    if (operator === 'contains' || operator === 'doesNotContain' || operator === 'startsWith' || operator === 'endsWith') {
      const escaped = escapeLike(value).toLowerCase();
      const pattern =
        operator === 'startsWith' ? `${escaped}%` : operator === 'endsWith' ? `%${escaped}` : `%${escaped}%`;
      if (operator === 'doesNotContain') {
        clauses.push(`(${quoted} IS NULL OR ${lowerText} NOT LIKE ? ESCAPE '\\')`);
      } else {
        clauses.push(`${lowerText} LIKE ? ESCAPE '\\'`);
      }
      params.push(pattern);
      continue;
    }

    if (operator === 'equals' || operator === 'doesNotEqual') {
      if (numeric) {
        const number = Number(value);
        if (!Number.isFinite(number)) continue;
        clauses.push(operator === 'equals' ? `${quoted} = ?` : `(${quoted} IS NULL OR ${quoted} <> ?)`);
        params.push(number);
      } else {
        clauses.push(
          operator === 'equals'
            ? `${lowerText} = ?`
            : `(${quoted} IS NULL OR ${lowerText} <> ?)`,
        );
        params.push(text(value).toLowerCase());
      }
      continue;
    }

    const comparison = {
      greaterThan: '>',
      greaterThanOrEqual: '>=',
      lessThan: '<',
      lessThanOrEqual: '<=',
    }[operator];
    if (!comparison) continue;

    if (numeric) {
      const number = Number(value);
      if (!Number.isFinite(number)) continue;
      clauses.push(`${quoted} ${comparison} ?`);
      params.push(number);
    } else {
      clauses.push(`${quoted} ${comparison} ?`);
      params.push(limited(value));
    }
  }

  return {
    sql: clauses.length === 0
      ? ''
      : '(' + clauses.join(logicOperator === 'or' ? ' OR ' : ' AND ') + ')',
    params,
    logicOperator,
    count: clauses.length,
  };
}
