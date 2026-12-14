/**
 * Small, deterministic spreadsheet formula engine.
 *
 * Grammar (a deliberately restricted, Excel-compatible subset):
 *   =1 + 2 * (3 - [column])          arithmetic with [column] cell references
 *   =ROUND([net] * 0.18, 2)          functions
 *   =IF([units] > 10, "Bulk", "Std") comparisons, strings and lazy branches
 *   =SUM([revenue])                  a bare column ref inside an aggregate is
 *                                    the whole column, not the current cell
 *
 * There is no `eval`, no property access and no arbitrary identifiers, so an
 * untrusted formula cannot reach the host JavaScript environment.
 */

export class FormulaError extends Error {
  constructor(message) {
    super(message);
    this.name = 'FormulaError';
  }
}

const TOKEN_PATTERN =
  /\s*(?:(\d+(?:\.\d+)?)|(\[[A-Za-z_][A-Za-z0-9_]*\])|("(?:[^"]|"")*")|([A-Za-z_][A-Za-z0-9_]*)|(<=|>=|<>|[+\-*/^%&<>=])|([(),]))/y;

const TOKEN_TYPES = ['number', 'ref', 'string', 'ident', 'op', 'punct'];

function pushToken(tokens, match) {
  const index = match.slice(1).findIndex((value) => value !== undefined);
  if (index < 0) return;
  const type = TOKEN_TYPES[index];
  let value = match[index + 1];
  if (type === 'ref') value = value.slice(1, -1);
  if (type === 'string') value = value.slice(1, -1).replaceAll('""', '"');
  tokens.push({ type, value });
}

/** Tokenize a formula; throws on characters outside the supported grammar. */
export function tokenizeFormula(formula) {
  const source = String(formula ?? '').trim().replace(/^=/, '');
  const tokens = [];
  let index = 0;
  while (index < source.length) {
    TOKEN_PATTERN.lastIndex = index;
    const match = TOKEN_PATTERN.exec(source);
    if (!match) {
      if (/^\s*$/.test(source.slice(index))) break;
      throw new FormulaError('Unsupported formula');
    }
    index = TOKEN_PATTERN.lastIndex;
    pushToken(tokens, match);
  }
  return tokens;
}

const FUNCTIONS = new Set([
  'SUM',
  'AVERAGE',
  'AVG',
  'MIN',
  'MAX',
  'COUNT',
  'COUNTA',
  'ROUND',
  'ROUNDUP',
  'ROUNDDOWN',
  'ABS',
  'INT',
  'MOD',
  'SQRT',
  'POWER',
  'CEILING',
  'FLOOR',
  'IF',
  'IFERROR',
  'AND',
  'OR',
  'NOT',
  'CONCAT',
  'CONCATENATE',
  'LEN',
  'LEFT',
  'RIGHT',
  'MID',
  'UPPER',
  'LOWER',
  'TRIM',
]);

export function isFormulaFunction(name) {
  return FUNCTIONS.has(String(name).toUpperCase());
}

const PRECEDENCE = {
  '=': 1,
  '<>': 1,
  '<': 1,
  '>': 1,
  '<=': 1,
  '>=': 1,
  '&': 2,
  '+': 3,
  '-': 3,
  '*': 4,
  '/': 4,
  '^': 6,
};

function parse(tokens) {
  let index = 0;
  const peek = () => tokens[index];
  const take = () => tokens[index++];

  function postfix() {
    let node = primary();
    while (peek()?.type === 'op' && peek().value === '%') {
      take();
      node = { type: 'percent', arg: node };
    }
    return node;
  }

  function expression(minPrecedence) {
    let left = postfix();
    for (;;) {
      const token = peek();
      if (!token || token.type !== 'op') break;
      const precedence = PRECEDENCE[token.value];
      if (!precedence || precedence < minPrecedence) break;
      take();
      const right = expression(token.value === '^' ? precedence : precedence + 1);
      left = { type: 'binary', op: token.value, left, right };
    }
    return left;
  }

  function primary() {
    const token = take();
    if (!token) throw new FormulaError('Expected number or cell');
    if (token.type === 'number') return { type: 'number', value: Number(token.value) };
    if (token.type === 'string') return { type: 'string', value: token.value };
    if (token.type === 'ref') return { type: 'ref', name: token.value };
    if (token.type === 'ident') {
      const name = token.value.toUpperCase();
      if (name === 'TRUE' || name === 'FALSE') return { type: 'boolean', value: name === 'TRUE' };
      if (peek()?.value !== '(') throw new FormulaError('Unsupported formula');
      take();
      const args = [];
      if (peek()?.value !== ')') {
        for (;;) {
          args.push(expression(0));
          if (peek()?.value === ',') {
            take();
            continue;
          }
          break;
        }
      }
      if (take()?.value !== ')') throw new FormulaError('Missing )');
      return { type: 'call', name, args };
    }
    if (token.type === 'op' && (token.value === '-' || token.value === '+')) {
      return { type: 'unary', op: token.value, arg: expression(5) };
    }
    if (token.value === '(') {
      const node = expression(0);
      if (take()?.value !== ')') throw new FormulaError('Missing )');
      return node;
    }
    throw new FormulaError('Expected number or cell');
  }

  const ast = expression(0);
  if (index !== tokens.length) throw new FormulaError('Invalid formula');
  return ast;
}

function isBlank(value) {
  return value === null || value === undefined || value === '';
}

function toNumber(value) {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new FormulaError('Invalid formula');
    return value;
  }
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (isBlank(value) || (typeof value === 'string' && value.trim() === '')) {
    throw new FormulaError('Invalid cell value');
  }
  const number = Number(value);
  if (!Number.isFinite(number)) throw new FormulaError('Invalid cell value');
  return number;
}

function toNumberOrNull(value) {
  try {
    return toNumber(value);
  } catch {
    return null;
  }
}

function toString(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isInteger(value) ? String(value) : String(Number(value.toPrecision(15)));
  return String(value);
}

function toBoolean(value) {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (isBlank(value)) return false;
  return String(value).trim() !== '';
}

function roundTo(value, digits, mode = 'round') {
  const places = Math.max(-15, Math.min(15, Number(digits) || 0));
  const factor = 10 ** places;
  const scaled = Math.abs(value) * factor;
  const rounded =
    mode === 'up' ? Math.ceil(scaled - 1e-12) : mode === 'down' ? Math.floor(scaled + 1e-12) : Math.round(scaled);
  return (Math.sign(value) || 1) * (rounded / factor);
}

function aggregateNumbers(nodes, context) {
  const values = [];
  for (const node of nodes) {
    if (node.type === 'ref') {
      if (context.rows) {
        for (const row of context.rows) {
          const value = toNumberOrNull(row?.[node.name]);
          if (value !== null) values.push(value);
        }
      } else {
        const value = toNumberOrNull(context.row?.[node.name]);
        if (value !== null) values.push(value);
      }
      continue;
    }
    const value = evaluateNode(node, context);
    if (!isBlank(value) && typeof value !== 'boolean') {
      const number = toNumberOrNull(value);
      if (number !== null) values.push(number);
    }
  }
  return values;
}

function evaluateCall(node, context) {
  const name = node.name;
  if (!isFormulaFunction(name)) throw new FormulaError('Unknown function: ' + node.name);
  const args = node.args;

  const lazy = {
    IF() {
      if (args.length < 2 || args.length > 3) throw new FormulaError('IF expects 2 or 3 arguments');
      if (toBoolean(evaluateNode(args[0], context))) return evaluateNode(args[1], context);
      return args[2] ? evaluateNode(args[2], context) : false;
    },
    IFERROR() {
      if (args.length !== 2) throw new FormulaError('IFERROR expects 2 arguments');
      try {
        return evaluateNode(args[0], context);
      } catch {
        return evaluateNode(args[1], context);
      }
    },
  };
  if (lazy[name]) return lazy[name]();

  const values = () => args.map((arg) => evaluateNode(arg, context));
  const numbers = () => aggregateNumbers(args, context);
  const text = (value) => toString(value);

  switch (name) {
    case 'SUM':
      return numbers().reduce((sum, value) => sum + value, 0);
    case 'AVERAGE':
    case 'AVG': {
      const list = numbers();
      return list.length ? list.reduce((sum, value) => sum + value, 0) / list.length : 0;
    }
    case 'MIN': {
      const list = numbers();
      return list.length ? Math.min(...list) : 0;
    }
    case 'MAX': {
      const list = numbers();
      return list.length ? Math.max(...list) : 0;
    }
    case 'COUNT':
      return numbers().length;
    case 'COUNTA':
      return args.reduce((count, arg) => {
        if (arg.type === 'ref' && context.rows) {
          return count + context.rows.filter((row) => !isBlank(row?.[arg.name])).length;
        }
        return count + (isBlank(evaluateNode(arg, context)) ? 0 : 1);
      }, 0);
    case 'ROUND':
    case 'ROUNDUP':
    case 'ROUNDDOWN': {
      const list = values();
      return roundTo(toNumber(list[0]), list[1] ?? 0, name === 'ROUNDUP' ? 'up' : name === 'ROUNDDOWN' ? 'down' : 'round');
    }
    case 'ABS':
      return Math.abs(toNumber(values()[0]));
    case 'INT':
      return Math.floor(toNumber(values()[0]));
    case 'MOD': {
      const list = values();
      const divisor = toNumber(list[1]);
      if (divisor === 0) throw new FormulaError('Division by zero');
      return ((toNumber(list[0]) % divisor) + divisor) % divisor;
    }
    case 'SQRT': {
      const value = toNumber(values()[0]);
      if (value < 0) throw new FormulaError('#NUM!');
      return Math.sqrt(value);
    }
    case 'POWER':
      return toNumber(values()[0]) ** toNumber(values()[1]);
    case 'CEILING':
    case 'FLOOR': {
      const list = values();
      const value = toNumber(list[0]);
      const significance = Math.abs(toNumber(list[1] ?? 1)) || 1;
      const scaled = value / significance;
      return (name === 'CEILING' ? Math.ceil(scaled - 1e-12) : Math.floor(scaled + 1e-12)) * significance;
    }
    case 'AND':
      return values().every(toBoolean);
    case 'OR':
      return values().some(toBoolean);
    case 'NOT':
      return !toBoolean(values()[0]);
    case 'CONCAT':
    case 'CONCATENATE':
      return values().map(text).join('');
    case 'LEN':
      return text(values()[0]).length;
    case 'LEFT': {
      const list = values();
      return text(list[0]).slice(0, Math.max(0, Number(list[1] ?? 1)));
    }
    case 'RIGHT': {
      const list = values();
      const count = Math.max(0, Number(list[1] ?? 1));
      return count === 0 ? '' : text(list[0]).slice(-count);
    }
    case 'MID': {
      const list = values();
      const start = Math.max(1, Number(list[1] ?? 1));
      const count = Math.max(0, Number(list[2] ?? 0));
      return text(list[0]).slice(start - 1, start - 1 + count);
    }
    case 'UPPER':
      return text(values()[0]).toUpperCase();
    case 'LOWER':
      return text(values()[0]).toLowerCase();
    case 'TRIM':
      return text(values()[0]).trim().replace(/\s+/g, ' ');
    default:
      throw new FormulaError('Unknown function: ' + name);
  }
}

function compare(left, right, op) {
  const bothNumbers = typeof left === 'number' && typeof right === 'number';
  const a = bothNumbers ? left : toString(left);
  const b = bothNumbers ? right : toString(right);
  switch (op) {
    case '=':
      return a === b;
    case '<>':
      return a !== b;
    case '<':
      return a < b;
    case '>':
      return a > b;
    case '<=':
      return a <= b;
    case '>=':
      return a >= b;
    default:
      throw new FormulaError('Unsupported operator: ' + op);
  }
}

function evaluateNode(node, context) {
  switch (node.type) {
    case 'number':
      return node.value;
    case 'string':
      return node.value;
    case 'boolean':
      return node.value;
    case 'ref': {
      const value = context.row?.[node.name];
      if (isBlank(value)) throw new FormulaError('Invalid cell value');
      return value;
    }
    case 'percent':
      return toNumber(evaluateNode(node.arg, context)) / 100;
    case 'unary': {
      const value = toNumber(evaluateNode(node.arg, context));
      return node.op === '-' ? -value : value;
    }
    case 'call':
      return evaluateCall(node, context);
    case 'binary': {
      if (PRECEDENCE[node.op] === 1) {
        return compare(evaluateNode(node.left, context), evaluateNode(node.right, context), node.op);
      }
      if (node.op === '&') return toString(evaluateNode(node.left, context)) + toString(evaluateNode(node.right, context));
      const left = toNumber(evaluateNode(node.left, context));
      const right = toNumber(evaluateNode(node.right, context));
      switch (node.op) {
        case '+':
          return left + right;
        case '-':
          return left - right;
        case '*':
          return left * right;
        case '/':
          if (right === 0) throw new FormulaError('Division by zero');
          return left / right;
        case '^':
          return left ** right;
        default:
          throw new FormulaError('Unsupported operator: ' + node.op);
      }
    }
    default:
      throw new FormulaError('Invalid formula');
  }
}

/**
 * Evaluate one formula against one row.
 * Pass `{ rows }` to let aggregate functions treat `[column]` as a column.
 */
export function evaluateFormula(formula, row = {}, { rows } = {}) {
  const ast = parse(tokenizeFormula(formula));
  const value = evaluateNode(ast, { row, rows });
  if (typeof value === 'number' && !Number.isFinite(value)) throw new FormulaError('Invalid formula');
  return value;
}

/** Dependency order for calculated columns; throws on a circular reference. */
export function formulaOrder(formulas) {
  const keys = Object.keys(formulas);
  const dependencies = {};
  for (const key of keys) {
    dependencies[key] = tokenizeFormula(formulas[key])
      .filter((token) => token.type === 'ref')
      .map((token) => token.value)
      .filter((name) => keys.includes(name));
  }
  const order = [];
  const visiting = new Set();
  const visited = new Set();
  function visit(key) {
    if (visiting.has(key)) throw new FormulaError('Circular formula dependency: ' + key);
    if (visited.has(key)) return;
    visiting.add(key);
    for (const dependency of dependencies[key]) visit(dependency);
    visiting.delete(key);
    visited.add(key);
    order.push(key);
  }
  keys.forEach(visit);
  return order;
}

/**
 * Calculate formula columns per cell. A failing cell becomes `null` and is
 * recorded in `errors` instead of aborting the whole dataset.
 */
export function compileFormulaCells(rows, formulas, { getRowId = (row) => row.id } = {}) {
  const order = formulaOrder(formulas);
  const errors = [];
  const computed = rows.map((row) => ({ ...row }));
  // Fill one column at a time so an aggregate like SUM([net]) can read a
  // calculated column that was completed in an earlier pass.
  for (const column of order) {
    for (let index = 0; index < computed.length; index += 1) {
      try {
        computed[index][column] = evaluateFormula(formulas[column], computed[index], {
          rows: computed,
        });
      } catch (error) {
        computed[index][column] = null;
        errors.push({
          rowId: getRowId(rows[index], index),
          rowIndex: index,
          column,
          message: error.message,
        });
      }
    }
  }
  return { rows: computed, errors, order };
}

/** Strict variant: the first invalid cell rejects the whole calculation. */
export function compileFormulaColumns(rows, formulas) {
  const result = compileFormulaCells(rows, formulas);
  if (result.errors.length) throw new FormulaError(result.errors[0].message);
  return result.rows;
}
