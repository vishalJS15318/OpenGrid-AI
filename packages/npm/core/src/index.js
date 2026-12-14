export * from './formula.js';
export * from './enterprise.js';
export * from './ai.js';
export * from './interaction.js';

export function sortRows(rows, field, direction = 'asc') {
  const sign = direction === 'desc' ? -1 : 1;
  return [...rows].sort((a, b) => {
    const x = a?.[field];
    const y = b?.[field];
    if (x == null && y == null) return 0;
    if (x == null) return -sign;
    if (y == null) return sign;
    return (
      (typeof x === 'number' && typeof y === 'number'
        ? x - y
        : String(x).localeCompare(String(y), undefined, { numeric: true })) * sign
    );
  });
}

export function filterRows(rows, query, fields) {
  const needle = String(query ?? '').trim().toLowerCase();
  if (!needle) return [...rows];
  return rows.filter((row) =>
    fields.some((field) => String(row?.[field] ?? '').toLowerCase().includes(needle)),
  );
}

export function paginateRows(rows, page = 0, pageSize = 25) {
  const size = Math.max(1, Math.min(1000, pageSize | 0));
  const index = Math.max(0, page | 0);
  return {
    rows: rows.slice(index * size, (index + 1) * size),
    total: rows.length,
    page: index,
    pageSize: size,
    pageCount: Math.ceil(rows.length / size),
  };
}

export function toSafeCsv(rows, columns) {
  const cell = (value) => {
    let text = String(value ?? '');
    // Excel, LibreOffice and Google Sheets all treat these leading characters as
    // the start of a formula, so prefix them with an apostrophe.
    if (/^\s*[=+\-@]/.test(text)) text = "'" + text;
    return '"' + text.replaceAll('"', '""') + '"';
  };
  return [
    columns.map((column) => cell(column.headerName ?? column.field)).join(','),
    ...rows.map((row) => columns.map((column) => cell(row[column.field])).join(',')),
  ].join('\r\n');
}
