/**
 * Keyboard, selection and clipboard helpers shared by the vanilla and React
 * grids.
 *
 * The module is deliberately DOM-free so the same rules can be unit tested in
 * Node and reused in a browser. Keys are modelled on Excel/Google Sheets:
 * arrows move one cell, Page Up/Down move a screenful, Home/End jump within a
 * row, Ctrl/Cmd+Home/End jump to the corners and Tab/Enter move like a form.
 */

const FORMULA_LEAD = /^\s*[=+\-@\t\r]/;
const ARROWS = {
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
};

export function clampCell({ row, col }, rowCount, colCount) {
  const maxRow = Math.max(0, rowCount - 1);
  const maxCol = Math.max(0, colCount - 1);
  return {
    row: Math.max(0, Math.min(maxRow, Number(row) || 0)),
    col: Math.max(0, Math.min(maxCol, Number(col) || 0)),
  };
}

/**
 * Returns the next position for a key press, or `null` when the key does not
 * move the focus. Positions are always clamped to the grid, so callers can
 * hand the result straight to a DOM focus call.
 */
export function moveCell(position, key, options = {}) {
  const rowCount = Math.max(0, options.rowCount | 0);
  const colCount = Math.max(0, options.colCount | 0);
  if (rowCount === 0 || colCount === 0) return null;
  const page = Math.max(1, options.pageSize | 0 || 10);
  const current = clampCell(position ?? { row: 0, col: 0 }, rowCount, colCount);
  const jump = options.ctrlKey || options.metaKey;
  let next = current;

  if (ARROWS[key]) {
    next = {
      row: current.row + ARROWS[key][1],
      col: current.col + ARROWS[key][0],
    };
  } else if (key === 'PageUp') {
    next = { row: current.row - page, col: current.col };
  } else if (key === 'PageDown') {
    next = { row: current.row + page, col: current.col };
  } else if (key === 'Home') {
    next = jump ? { row: 0, col: 0 } : { row: current.row, col: 0 };
  } else if (key === 'End') {
    next = jump ? { row: rowCount - 1, col: colCount - 1 } : { row: current.row, col: colCount - 1 };
  } else if (key === 'Tab') {
    const step = options.shiftKey ? -1 : 1;
    const flat = current.row * colCount + current.col + step;
    const wrapped = Math.max(0, Math.min(rowCount * colCount - 1, flat));
    next = { row: Math.floor(wrapped / colCount), col: wrapped % colCount };
  } else if (key === 'Enter') {
    next = { row: current.row + (options.shiftKey ? -1 : 1), col: current.col };
  } else {
    return null;
  }

  return clampCell(next, rowCount, colCount);
}

export function selectionRange(anchor, focus) {
  const a = anchor ?? { row: 0, col: 0 };
  const b = focus ?? a;
  return {
    startRow: Math.min(a.row, b.row),
    endRow: Math.max(a.row, b.row),
    startCol: Math.min(a.col, b.col),
    endCol: Math.max(a.col, b.col),
  };
}

/** Spreadsheet-style label for a zero-based column index: 0 → A, 26 → AA. */
export function columnLabel(index) {
  let value = Math.max(0, index | 0);
  let label = '';
  do {
    label = String.fromCharCode(65 + (value % 26)) + label;
    value = Math.floor(value / 26) - 1;
  } while (value >= 0);
  return label;
}

export function rangeLabel(range) {
  const start = columnLabel(range.startCol) + (range.startRow + 1);
  const end = columnLabel(range.endCol) + (range.endRow + 1);
  return start === end ? start : start + ':' + end;
}

export function escapeClipboardCell(value) {
  const text = String(value ?? '');
  // A quoted TSV field is still evaluated by Excel, so neutralise formulas
  // before quoting.
  const safe = FORMULA_LEAD.test(text) ? "'" + text : text;
  return /[\t\n\r"]/.test(safe) ? '"' + safe.replaceAll('"', '""') + '"' : safe;
}

/** Undo the Excel text marker added by `escapeClipboardCell`. */
export function unescapeClipboardCell(value) {
  const text = String(value ?? '');
  return /^'[=+\-@\t\r]/.test(text) ? text.slice(1) : text;
}

/**
 * Serialise a rectangle of cells as TSV. `fields` can be strings, or column
 * objects with `field`/`headerName`. Pass `header: true` to include the header
 * row so a paste into Excel is self-describing.
 */
export function rangeToTsv(rows, fields, range, options = {}) {
  const list = (fields ?? []).map((field) => (typeof field === 'string' ? { field } : field));
  const bounds = range ?? {
    startRow: 0,
    endRow: Math.max(0, rows.length - 1),
    startCol: 0,
    endCol: Math.max(0, list.length - 1),
  };
  const sanitize = options.sanitize !== false;
  const cell = (value) => {
    if (!sanitize) return String(value ?? '');
    return escapeClipboardCell(value);
  };
  const lines = [];
  if (options.header) {
    lines.push(
      list
        .slice(bounds.startCol, bounds.endCol + 1)
        .map((column) => cell(column.headerName ?? column.field))
        .join('\t'),
    );
  }
  for (let row = bounds.startRow; row <= bounds.endRow; row += 1) {
    const source = rows[row] ?? {};
    const cells = [];
    for (let col = bounds.startCol; col <= bounds.endCol; col += 1) {
      cells.push(cell(source[list[col]?.field]));
    }
    lines.push(cells.join('\t'));
  }
  return lines.join('\r\n');
}

/** Parse TSV/CSV-ish clipboard text, honouring quoted fields and CRLF. */
export function parseTsv(text) {
  const source = String(text ?? '').replace(/\r\n?/g, '\n');
  if (!source) return [];
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (quoted) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
    } else if (char === '"' && field === '') {
      quoted = true;
    } else if (char === '\t') {
      row.push(field);
      field = '';
    } else if (char === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += char;
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function coerceValue(value, column) {
  const text = unescapeClipboardCell(value);
  if (column?.type === 'number' || column?.type === 'currency' || column?.type === 'percent') {
    if (text.trim() === '') return null;
    const numeric = Number(text.replaceAll(',', ''));
    return Number.isFinite(numeric) ? numeric : text;
  }
  if (column?.type === 'boolean') {
    if (/^(true|yes|1)$/i.test(text)) return true;
    if (/^(false|no|0)$/i.test(text)) return false;
    return text;
  }
  return text;
}

/**
 * Paste parsed clipboard text into rows. Rows are copied before mutation so
 * React state and undo history never see an in-place change. Cells outside the
 * grid are counted as `skipped` instead of throwing.
 */
export function pasteIntoRows(rows, fields, target, text, options = {}) {
  const list = (fields ?? []).map((field) => (typeof field === 'string' ? { field } : field));
  const grid = parseTsv(text);
  const start = clampCell(target ?? { row: 0, col: 0 }, rows.length, list.length);
  const next = [...rows];
  let applied = 0;
  let skipped = 0;
  const touched = new Map();
  grid.forEach((line, rowOffset) => {
    line.forEach((value, colOffset) => {
      const rowIndex = start.row + rowOffset;
      const colIndex = start.col + colOffset;
      const column = list[colIndex];
      if (!column || rowIndex >= rows.length) {
        skipped += 1;
        return;
      }
      if (!touched.has(rowIndex)) touched.set(rowIndex, { ...(rows[rowIndex] ?? {}) });
      touched.get(rowIndex)[column.field] = coerceValue(value, column);
      applied += 1;
    });
  });
  for (const [index, row] of touched) next[index] = row;
  return { rows: next, applied, skipped, cells: grid.reduce((total, line) => total + line.length, 0) };
}
