import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { compileFilters } from './filters.js';

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;
const TYPES = new Set(['INTEGER', 'REAL', 'TEXT', 'BLOB']);

function quote(name) {
  if (!IDENTIFIER.test(String(name))) throw new Error('Unsafe SQL identifier: ' + name);
  return '"' + name + '"';
}

function encodeCursor(value) {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
}

function decodeCursor(cursor) {
  try {
    const value = JSON.parse(Buffer.from(String(cursor), 'base64url').toString('utf8'));
    if (!value || typeof value !== 'object' || !Number.isInteger(value.id)) throw new Error('bad cursor');
    return value;
  } catch {
    throw new Error('Invalid cursor');
  }
}

function normaliseColumns(columns) {
  if (!Array.isArray(columns) || columns.length === 0) throw new Error('columns are required');
  return columns.map((column) => {
    const type = String(column.type ?? 'TEXT').toUpperCase();
    if (!TYPES.has(type)) throw new Error('Unsupported column type: ' + column.type);
    return {
      field: quote(column.field),
      name: column.field,
      type,
      searchable: Boolean(column.searchable),
      sortable: Boolean(column.sortable),
      nullable: column.nullable !== false,
    };
  });
}

/**
 * Create a synchronous repository over a node:sqlite DatabaseSync instance.
 *
 * Sort fields are chosen from the schema allow-list and every value is bound
 * as a parameter, so user input never becomes SQL text.
 */
export function createRowsRepository({ db, table = 'rows', columns, idField = 'id', now } = {}) {
  const tableName = quote(table);
  const idName = quote(idField);
  const schema = normaliseColumns(columns);
  const idColumn = schema.find((column) => column.name === idField);
  if (!idColumn) throw new Error('idField must be present in columns');
  const sortable = new Map(schema.filter((column) => column.sortable).map((column) => [column.name, column]));
  sortable.set(idField, { ...idColumn, sortable: true });
  const searchable = schema.filter((column) => column.searchable);
  const clock = now ?? (() => new Date().toISOString());

  function ensureSchema(seed = []) {
    const definitions = schema
      .map((column) => {
        const primary = column.name === idField ? ' PRIMARY KEY' : '';
        const notNull = column.name === idField || !column.nullable ? ' NOT NULL' : '';
        return `${quote(column.name)} ${column.type}${primary}${notNull}`;
      })
      .join(', ');
    db.exec(`CREATE TABLE IF NOT EXISTS ${tableName} (${definitions})`);
    for (const column of schema) {
      if (!column.searchable && !sortable.has(column.name)) continue;
      db.exec(`CREATE INDEX IF NOT EXISTS ${quote(`idx_${table}_${column.name}`)} ON ${tableName} (${quote(column.name)})`);
    }
    const count = db.prepare(`SELECT COUNT(*) AS count FROM ${tableName}`).get().count;
    if (count !== 0 || seed.length === 0) return;
    const placeholders = schema.map(() => '?').join(', ');
    const insert = db.prepare(`INSERT INTO ${tableName} (${schema.map((column) => quote(column.name)).join(', ')}) VALUES (${placeholders})`);
    db.exec('BEGIN');
    try {
      for (const row of seed) {
        insert.run(
          ...schema.map((column) => {
            const value = row[column.name];
            if (value === undefined || value === null) return null;
            if (typeof value === 'boolean') return value ? 1 : 0;
            if (column.type === 'INTEGER') return Math.trunc(Number(value));
            if (column.type === 'REAL') return Number(value);
            return typeof value === 'string' ? value : JSON.stringify(value);
          }),
        );
      }
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function searchClause(search) {
    const needle = String(search ?? '').trim().slice(0, 200);
    if (!needle || searchable.length === 0) return { sql: '', params: [] };
    const escaped = needle.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_');
    return {
      sql: '(' + searchable.map((column) => `LOWER(CAST(${quote(column.name)} AS TEXT)) LIKE ? ESCAPE '\\'`).join(' OR ') + ')',
      params: searchable.map(() => `%${escaped.toLowerCase()}%`),
    };
  }

  /**
   * Combine the free-text search and the structured filter panel payload.
   * Both halves are built from server-side allow-lists and bound parameters.
   */
  function whereClause(search, filters, logicOperator) {
    const searchPart = searchClause(search);
    const filterPart = compileFilters(filters, schema, logicOperator);
    const parts = [searchPart.sql, filterPart.sql].filter(Boolean);
    return {
      sql: parts.length ? ' WHERE ' + parts.join(' AND ') : '',
      params: [...searchPart.params, ...filterPart.params],
      filterCount: filterPart.count,
      logicOperator: filterPart.logicOperator,
    };
  }

  function count(search, filters = [], logicOperator) {
    const { sql, params } = whereClause(search, filters, logicOperator);
    return Number(db.prepare(`SELECT COUNT(*) AS count FROM ${tableName}${sql}`).get(...params).count);
  }

  /**
   * List rows with either keyset (`cursor`) or offset (`page`) pagination.
   * Keyset pagination stays O(page) no matter how deep the caller scrolls.
   */
  function list(options = {}) {
    const search = options.search ?? '';
    const filters = options.filters ?? [];
    const requestedLogic = options.logicOperator ?? options.logic;
    const sortName = String(options.sort ?? idField);
    if (!sortable.has(sortName)) throw new Error('Unsupported sort field: ' + sortName);
    const direction = options.direction === 'desc' ? 'desc' : 'asc';
    const limit = Math.max(1, Math.min(200, Math.floor(Number(options.limit ?? options.pageSize ?? 50)) || 50));
    const sortSql = quote(sortName);
    const operator = direction === 'asc' ? '>' : '<';
    const {
      sql: where,
      params,
      filterCount,
      logicOperator,
    } = whereClause(search, filters, requestedLogic);
    const total = count(search, filters, requestedLogic);

    let keysetSql = '';
    const keysetParams = [];
    const cursor = options.cursor ? decodeCursor(options.cursor) : null;
    if (cursor) {
      if (cursor.n) {
        keysetSql = ` AND ${sortSql} IS NULL AND ${idName} ${operator} ?`;
        keysetParams.push(cursor.id);
      } else {
        keysetSql =
          ` AND (${sortSql} IS NULL OR ${sortSql} ${operator} ?` +
          ` OR (${sortSql} = ? AND ${idName} ${operator} ?))`;
        keysetParams.push(cursor.v, cursor.v, cursor.id);
      }
    }

    const page = cursor ? 0 : Math.max(0, Math.floor(Number(options.page ?? 0)) || 0);
    const offset = cursor ? 0 : page * limit;
    const order = ` ORDER BY (${sortSql} IS NULL) ASC, ${sortSql} ${direction.toUpperCase()}, ${idName} ${direction.toUpperCase()}`;
    const whereSql = where || (keysetSql ? ' WHERE 1=1' : '');
    const rows = db
      .prepare(`SELECT * FROM ${tableName}${whereSql}${keysetSql}${order} LIMIT ? OFFSET ?`)
      .all(...params, ...keysetParams, limit + 1, offset)
      .map((row) => ({ ...row }));
    const hasMore = rows.length > limit;
    if (hasMore) rows.pop();
    const last = rows.at(-1);
    const nextCursor =
      hasMore && last ? encodeCursor({ n: last[sortName] == null ? 1 : 0, v: last[sortName] ?? null, id: last[idField] }) : null;
    return {
      rows,
      total,
      limit,
      hasMore,
      nextCursor,
      page: cursor ? null : page,
      pageCount: Math.ceil(total / limit),
      sort: sortName,
      direction,
      filterCount,
      logicOperator,
      generatedAt: clock(),
    };
  }

  function get(id) {
    const row = db.prepare(`SELECT * FROM ${tableName} WHERE ${idName} = ?`).get(id);
    return row ? { ...row } : null;
  }

  function close() {
    db.close?.();
  }

  return { list, get, close, table, columns: schema.map((column) => column.name), ensureSchema, count };
}

/**
 * Open a SQLite-backed repository. Node 22.5+ ships `node:sqlite`; this
 * project targets Node 24+, where the module is available without a flag.
 */
export async function openSqliteRepository({
  file = ':memory:',
  table = 'orders',
  columns,
  idField = 'id',
  seed = [],
} = {}) {
  let DatabaseSync;
  try {
    ({ DatabaseSync } = await import('node:sqlite'));
  } catch {
    throw new Error('node:sqlite is unavailable; use Node 24+ or pass your own database adapter');
  }
  const resolved = file === ':memory:' ? file : path.resolve(file);
  if (resolved !== ':memory:') mkdirSync(path.dirname(resolved), { recursive: true });
  const db = new DatabaseSync(resolved);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');
  const repository = createRowsRepository({ db, table, columns, idField });
  repository.ensureSchema(seed);
  return repository;
}

export const orderRowColumns = [
  { field: 'id', type: 'INTEGER', sortable: true },
  { field: 'orderNo', type: 'TEXT', searchable: true, sortable: true },
  { field: 'sku', type: 'TEXT', searchable: true, sortable: true },
  { field: 'product', type: 'TEXT', searchable: true, sortable: true },
  { field: 'category', type: 'TEXT', searchable: true, sortable: true },
  { field: 'warehouse', type: 'TEXT', searchable: true, sortable: true },
  { field: 'region', type: 'TEXT', searchable: true, sortable: true },
  { field: 'carrier', type: 'TEXT', searchable: true, sortable: true },
  { field: 'status', type: 'TEXT', searchable: true, sortable: true },
  { field: 'units', type: 'INTEGER', sortable: true },
  { field: 'unitPrice', type: 'REAL', sortable: true },
  { field: 'discountPct', type: 'REAL', sortable: true },
  { field: 'revenue', type: 'REAL', sortable: true },
  { field: 'weightKg', type: 'REAL', sortable: true },
  { field: 'orderedAt', type: 'TEXT', searchable: true, sortable: true },
  { field: 'owner', type: 'TEXT', searchable: true, sortable: true },
  { field: 'note', type: 'TEXT', searchable: true },
];
