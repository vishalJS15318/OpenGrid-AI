import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  applyFilters,
  canAccess,
  columnLabel,
  countActiveFilters,
  createFilterItem,
  createGridStore,
  createXlsxAdapter,
  filterRows,
  groupRows,
  moveCell,
  normalizeColumns,
  normalizeFilters,
  pasteIntoRows,
  pivotRows,
  rangeLabel,
  rangeToTsv,
  selectionRange,
  sortRows,
  toSafeCsv,
  virtualWindow,
} from '@opengrid-ai/core';
import { createFormatters, downloadBlob, formatCell, writeClipboard } from './format.js';
import { FilterPanel } from './FilterPanel.js';

const h = React.createElement;
const EMPTY = [];
const NUMERIC_TYPES = new Set(['number', 'currency', 'percent']);
const PIVOT_OPS = ['sum', 'avg', 'count', 'min', 'max'];

function isNumericColumn(column) {
  return NUMERIC_TYPES.has(column?.type);
}

function coerceEdit(value, column) {
  const text = String(value ?? '');
  if (NUMERIC_TYPES.has(column?.type)) {
    if (text.trim() === '') return null;
    const number = Number(text.replaceAll(',', ''));
    return Number.isFinite(number) ? number : text;
  }
  if (column?.type === 'boolean') {
    if (/^(true|yes|1)$/i.test(text)) return true;
    if (/^(false|no|0)$/i.test(text)) return false;
  }
  return text;
}

/**
 * Enterprise grid with keyboard navigation, Excel-style clipboard, virtual
 * scrolling, inline editing with undo/redo, grouping, a pivot builder and
 * optional database-backed paging.
 *
 * `user` is a principal: `{ role: 'admin' | 'editor' | 'viewer', permissions }`.
 * With no user the grid is read-only, which is the safe default.
 *
 * `serverMode` expects `fetchPage({ cursor, pageSize, search, sort, direction })`
 * to resolve `{ rows, total, nextCursor, hasMore }`. The grid never sends a
 * raw SQL sort or cursor of its own: the server is responsible for validating
 * both (see `@opengrid-ai/server`).
 */
export function EnterpriseGrid({
  rows = EMPTY,
  columns = EMPTY,
  rowHeight = 36,
  viewportHeight = 480,
  pageSize = 100,
  serverMode = false,
  fetchPage,
  onRowsChange,
  onAudit,
  user,
  XLSX,
  getRowId = (row) => row.id,
  locale,
  currency,
  title = 'Enterprise grid',
  initialGroupBy = '',
  defaultFilters,
  filters,
  onFiltersChange,
  filterPanelTitle = 'Filters',
}) {
  const format = useMemo(() => createFormatters({ locale, currency }), [locale, currency]);
  const [cols, setCols] = useState(() => normalizeColumns(columns));
  const storeRef = useRef(null);
  if (!storeRef.current) storeRef.current = createGridStore(rows, { getRowId, onAudit });
  const [clientRows, setClientRows] = useState(() => storeRef.current.getRows());
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState(null);
  const [filterOpen, setFilterOpen] = useState(false);
  const [internalFilters, setInternalFilters] = useState(() => normalizeFilters(defaultFilters));
  const [scrollTop, setScrollTop] = useState(0);
  const [anchor, setAnchor] = useState({ row: 0, col: 0 });
  const [focus, setFocus] = useState({ row: 0, col: 0 });
  const [editing, setEditing] = useState(null);
  const [announcement, setAnnouncement] = useState('');
  const [groupBy, setGroupBy] = useState(initialGroupBy);
  const [pivotOpen, setPivotOpen] = useState(false);
  const [pivotConfig, setPivotConfig] = useState({
    row1: '',
    row2: '',
    column: '',
    value: '',
    aggregate: 'sum',
    subtotals: true,
  });
  const [xlsxError, setXlsxError] = useState('');
  const [server, setServer] = useState({
    status: 'idle',
    rows: EMPTY,
    total: 0,
    cursor: null,
    hasMore: false,
    error: '',
  });

  const canUpdate = canAccess(user, 'update');
  const canExport = canAccess(user, 'export');
  const canDelete = canAccess(user, 'delete');

  // Keep the store in sync when the caller replaces the dataset.
  const propRowsRef = useRef(rows);
  useEffect(() => {
    if (serverMode || propRowsRef.current === rows) return;
    propRowsRef.current = rows;
    const next = storeRef.current.replaceRows(rows);
    setClientRows(next);
  }, [rows, serverMode]);

  const visibleCols = useMemo(() => cols.filter((column) => !column.hidden), [cols]);
  const visibleFields = useMemo(() => visibleCols.map((column) => column.field), [visibleCols]);
  const fieldHeader = useCallback(
    (field) => visibleCols.find((column) => column.field === field)?.headerName ?? field,
    [visibleCols],
  );

  const sortField = sort?.field ?? '';
  const sortDirection = sort?.direction ?? 'asc';

  const filterValue = filters === undefined ? internalFilters : filters;
  const normalizedFilters = useMemo(() => normalizeFilters(filterValue), [filterValue]);
  const activeFilterCount = countActiveFilters(normalizedFilters);

  const updateFilters = useCallback(
    (next) => {
      const normalized = normalizeFilters(next);
      if (filters === undefined) setInternalFilters(normalized);
      onFiltersChange?.(normalized);
    },
    [filters, onFiltersChange],
  );

  const addFilterFor = useCallback(
    (field) => {
      updateFilters({
        items: [...normalizedFilters.items, createFilterItem(visibleCols, { field })],
        logicOperator: normalizedFilters.logicOperator,
      });
      setFilterOpen(true);
    },
    [updateFilters, normalizedFilters, visibleCols],
  );

  const loadServer = useCallback(
    async ({ reset = false } = {}) => {
      if (!serverMode || typeof fetchPage !== 'function') return null;
      setServer((state) => ({ ...state, status: reset ? 'loading' : 'loadingMore', error: '' }));
      try {
        const page = await fetchPage({
          cursor: reset ? null : server.cursor,
          pageSize,
          search,
          sort: sortField,
          direction: sortDirection,
          filters: normalizedFilters.items,
          logicOperator: normalizedFilters.logicOperator,
          reset,
        });
        const nextRows = Array.isArray(page?.rows) ? page.rows : [];
        setServer((state) => ({
          status: 'ready',
          rows: reset ? nextRows : [...state.rows, ...nextRows],
          total: Number(page?.total ?? (reset ? nextRows.length : state.total)),
          cursor: page?.nextCursor ?? null,
          hasMore: Boolean(page?.hasMore ?? page?.nextCursor),
          error: '',
        }));
        return nextRows;
      } catch (error) {
        setServer((state) => ({
          ...state,
          status: 'error',
          error: `${error.status ? error.status + ': ' : ''}${error.message ?? error}`,
        }));
        return null;
      }
    },
    // `server.cursor` is read only for "load more"; reloads reset it explicitly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [serverMode, fetchPage, pageSize, search, sortField, sortDirection, normalizedFilters],
  );

  useEffect(() => {
    if (!serverMode || typeof fetchPage !== 'function') return undefined;
    const timer = setTimeout(() => loadServer({ reset: true }), 180);
    return () => clearTimeout(timer);
  }, [loadServer, serverMode, fetchPage]);

  const baseRows = useMemo(() => {
    if (serverMode) return server.rows;
    const searched = filterRows(clientRows, search, visibleFields);
    const filtered = applyFilters(searched, normalizedFilters);
    return sort ? sortRows(filtered, sort.field, sort.direction) : filtered;
  }, [serverMode, server.rows, clientRows, search, visibleFields, normalizedFilters, sort]);

  const total = serverMode ? server.total : baseRows.length;

  // Keep the cursor inside the current shape of the data.
  useEffect(() => {
    const maxRow = Math.max(0, baseRows.length - 1);
    const maxCol = Math.max(0, visibleCols.length - 1);
    setFocus((current) =>
      current.row > maxRow || current.col > maxCol
        ? { row: Math.min(current.row, maxRow), col: Math.min(current.col, maxCol) }
        : current,
    );
    setAnchor((current) =>
      current.row > maxRow || current.col > maxCol
        ? { row: Math.min(current.row, maxRow), col: Math.min(current.col, maxCol) }
        : current,
    );
  }, [baseRows.length, visibleCols.length]);

  const containerRef = useRef(null);
  const cellRefs = useRef(new Map());
  const pendingFocus = useRef(false);
  const [focusTick, setFocusTick] = useState(0);

  function requestFocus() {
    pendingFocus.current = true;
    setFocusTick((tick) => tick + 1);
  }

  useEffect(() => {
    if (!pendingFocus.current) return;
    pendingFocus.current = false;
    const node = cellRefs.current.get(focus.row + ':' + focus.col);
    node?.focus({ preventScroll: true });
  }, [focusTick, focus.row, focus.col]);

  function ensureVisible(rowIndex) {
    const top = rowIndex * rowHeight;
    const current = containerRef.current ? containerRef.current.scrollTop : scrollTop;
    let next = current;
    if (top < current) next = top;
    else if (top + rowHeight > current + viewportHeight) next = top + rowHeight - viewportHeight;
    if (next !== current) {
      setScrollTop(next);
      if (containerRef.current) containerRef.current.scrollTop = next;
    }
  }

  const activeRange = selectionRange(anchor, focus);
  const rowId = useCallback(
    (row, index) => {
      const id = getRowId(row);
      return id ?? index;
    },
    [getRowId],
  );

  function emitRows(next) {
    setClientRows(next);
    onRowsChange?.(next);
  }

  function toggleSort(field) {
    if (!field) return;
    setSort((current) =>
      current?.field === field
        ? { field, direction: current.direction === 'asc' ? 'desc' : 'asc' }
        : { field, direction: 'asc' },
    );
    setAnnouncement(`Sorted by ${fieldHeader(field)}`);
  }

  function startEdit(rowIndex, colIndex) {
    if (!canUpdate || serverMode) {
      setAnnouncement('Editing is disabled for this account');
      return;
    }
    const row = baseRows[rowIndex];
    const column = visibleCols[colIndex];
    if (!row || !column || column.editable === false) return;
    setEditing({ row: rowIndex, col: colIndex, field: column.field, value: row[column.field] ?? '' });
  }

  function commitEdit(advance) {
    if (!editing) return;
    const row = baseRows[editing.row];
    const column = visibleCols[editing.col];
    if (row && column) {
      const next = storeRef.current.updateCell(
        rowId(row, editing.row),
        editing.field,
        coerceEdit(editing.value, column),
      );
      emitRows(next);
      setAnnouncement(`Updated ${columnLabel(editing.col)}${editing.row + 1}`);
    }
    setEditing(null);
    if (advance) {
      const moved = moveCell(focus, 'Enter', {
        rowCount: baseRows.length,
        colCount: visibleCols.length,
        pageSize: 10,
      });
      if (moved) {
        setFocus(moved);
        setAnchor(moved);
        ensureVisible(moved.row);
      }
    }
    requestFocus();
  }

  function clearSelection() {
    if (!canUpdate || serverMode) {
      setAnnouncement('Editing is disabled for this account');
      return;
    }
    if (!canDelete) {
      setAnnouncement('Your role cannot delete cell contents');
      return;
    }
    const edits = [];
    const lastRow = Math.min(activeRange.endRow, baseRows.length - 1);
    const lastCol = Math.min(activeRange.endCol, visibleCols.length - 1);
    for (let rowIndex = activeRange.startRow; rowIndex <= lastRow; rowIndex += 1) {
      const row = baseRows[rowIndex];
      if (!row) continue;
      for (let colIndex = activeRange.startCol; colIndex <= lastCol; colIndex += 1) {
        const column = visibleCols[colIndex];
        if (!column || column.editable === false) continue;
        edits.push({
          id: rowId(row, rowIndex),
          field: column.field,
          value: NUMERIC_TYPES.has(column.type) ? null : '',
        });
      }
    }
    if (!edits.length) return;
    emitRows(storeRef.current.updateCells(edits));
    setAnnouncement(`Cleared ${edits.length} cells`);
  }

  async function copySelection() {
    if (!baseRows.length || !visibleCols.length) return;
    const text = rangeToTsv(baseRows, visibleCols, activeRange);
    const ok = await writeClipboard(text);
    setAnnouncement(
      ok
        ? `Copied ${rangeLabel(activeRange)}`
        : 'Clipboard blocked by the browser — select and copy manually',
    );
  }

  function pasteText(text) {
    if (!text) return;
    if (!canUpdate || serverMode) {
      setAnnouncement('Paste is disabled for this account');
      return;
    }
    const result = pasteIntoRows(baseRows, visibleCols, focus, text);
    const edits = [];
    for (let rowIndex = 0; rowIndex < result.rows.length; rowIndex += 1) {
      const before = baseRows[rowIndex];
      const after = result.rows[rowIndex];
      if (!before || before === after) continue;
      for (const column of visibleCols) {
        if (!Object.is(before[column.field], after[column.field])) {
          edits.push({ id: rowId(before, rowIndex), field: column.field, value: after[column.field] });
        }
      }
    }
    if (!edits.length) {
      setAnnouncement('Nothing to paste');
      return;
    }
    emitRows(storeRef.current.updateCells(edits));
    setAnnouncement(
      `Pasted ${result.applied} cells` + (result.skipped ? `, skipped ${result.skipped}` : ''),
    );
  }

  function undo() {
    if (!canUpdate || serverMode || !storeRef.current.canUndo()) return;
    emitRows(storeRef.current.undo());
    setAnnouncement('Undo');
  }

  function redo() {
    if (!canUpdate || serverMode || !storeRef.current.canRedo()) return;
    emitRows(storeRef.current.redo());
    setAnnouncement('Redo');
  }

  function handleKeyDown(event) {
    const target = event.target;
    if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
    const key = event.key;
    const lower = key.toLowerCase();
    const mod = event.ctrlKey || event.metaKey;
    if (mod && lower === 'c') {
      event.preventDefault();
      copySelection();
      return;
    }
    if (mod && lower === 'a') {
      event.preventDefault();
      const next = {
        row: Math.max(0, baseRows.length - 1),
        col: Math.max(0, visibleCols.length - 1),
      };
      setAnchor({ row: 0, col: 0 });
      setFocus(next);
      setAnnouncement('Selected all rows');
      requestFocus();
      return;
    }
    if (mod && lower === 'z') {
      event.preventDefault();
      if (event.shiftKey) redo();
      else undo();
      return;
    }
    if (mod && lower === 'y') {
      event.preventDefault();
      redo();
      return;
    }
    if (key === 'Escape') {
      setEditing(null);
      return;
    }
    if ((key === 'Enter' || key === 'F2') && !event.altKey) {
      event.preventDefault();
      startEdit(focus.row, focus.col);
      return;
    }
    if (key === 'Delete' || key === 'Backspace') {
      event.preventDefault();
      clearSelection();
      return;
    }
    const moved = moveCell(focus, key, {
      rowCount: baseRows.length,
      colCount: visibleCols.length,
      pageSize: Math.max(1, Math.floor(viewportHeight / rowHeight) - 1),
      shiftKey: event.shiftKey,
      ctrlKey: event.ctrlKey,
      metaKey: event.metaKey,
    });
    if (!moved) return;
    event.preventDefault();
    setFocus(moved);
    if (!event.shiftKey) setAnchor(moved);
    ensureVisible(moved.row);
    requestFocus();
    setAnnouncement(`${columnLabel(moved.col)}${moved.row + 1}`);
    setEditing(null);
  }

  function handlePaste(event) {
    const text = event.clipboardData?.getData('text/plain');
    if (!text) return;
    event.preventDefault();
    pasteText(text);
  }

  function selectCell(row, col, extend) {
    if (extend) setFocus({ row, col });
    else {
      setAnchor({ row, col });
      setFocus({ row, col });
    }
  }

  function resizeColumn(field, width) {
    setCols((current) =>
      normalizeColumns(current.map((column) => (column.field === field ? { ...column, width } : column))),
    );
  }

  function pinColumn(field, pinned) {
    setCols((current) =>
      normalizeColumns(
        current.map((column) => (column.field === field ? { ...column, pinned } : column)),
      ),
    );
  }

  function exportCsv() {
    if (!baseRows.length) return;
    downloadBlob(
      'opengrid.csv',
      new Blob(['\uFEFF' + toSafeCsv(baseRows, visibleCols)], { type: 'text/csv;charset=utf-8' }),
    );
    setAnnouncement(`Exported ${baseRows.length} rows as CSV`);
  }

  function exportXlsx() {
    if (!XLSX) {
      setXlsxError('Pass the SheetJS XLSX module to enable .xlsx export. CSV export is always available.');
      return;
    }
    try {
      const bytes = createXlsxAdapter(XLSX).export(baseRows, visibleCols);
      downloadBlob(
        'opengrid.xlsx',
        new Blob([bytes], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        }),
      );
      setXlsxError('');
      setAnnouncement(`Exported ${baseRows.length} rows as XLSX`);
    } catch (error) {
      setXlsxError(error.message ?? String(error));
    }
  }

  function openPivot() {
    const numeric = visibleCols.find(isNumericColumn) ?? visibleCols[0];
    setPivotConfig((current) => ({
      row1: current.row1 || visibleCols[0]?.field || '',
      row2: current.row2 || visibleCols[1]?.field || '',
      column: current.column || visibleCols[2]?.field || visibleCols[1]?.field || '',
      value: current.value || numeric?.field || '',
      aggregate: current.aggregate,
      subtotals: current.subtotals,
    }));
    setPivotOpen(true);
  }

  const grouped = useMemo(() => {
    if (!groupBy || pivotOpen) return null;
    const aggregates = {};
    for (const column of visibleCols) {
      if (isNumericColumn(column)) aggregates[column.field] = { field: column.field, op: 'sum' };
    }
    return groupRows(baseRows, groupBy, aggregates);
  }, [groupBy, pivotOpen, baseRows, visibleCols]);

  const pivot = useMemo(() => {
    if (!pivotOpen) return null;
    const rowFields = [...new Set([pivotConfig.row1, pivotConfig.row2].filter(Boolean))];
    if (!rowFields.length || !pivotConfig.column || !pivotConfig.value) {
      return { error: 'Choose at least one row field, a column field and a value field.' };
    }
    try {
      return pivotRows(baseRows, {
        rowFields,
        columnField: pivotConfig.column,
        valueFields: [
          {
            field: pivotConfig.value,
            aggregate: pivotConfig.aggregate,
            label: fieldHeader(pivotConfig.value),
          },
        ],
        includeSubtotals: pivotConfig.subtotals,
      });
    } catch (error) {
      return { error: error.message ?? String(error) };
    }
  }, [pivotOpen, baseRows, pivotConfig, fieldHeader]);

  const virtual = virtualWindow({
    count: baseRows.length,
    scrollTop,
    viewportHeight,
    rowHeight,
    overscan: 6,
  });

  const activeCellId = `og-active-${focus.row}-${focus.col}`;
  const pinnedStyle = (column) => ({
    width: column.width,
    minWidth: column.width,
    position: column.pinned ? 'sticky' : undefined,
    left: column.pinned === 'left' ? 0 : undefined,
    right: column.pinned === 'right' ? 0 : undefined,
    background: column.pinned ? '#f8fafc' : undefined,
    zIndex: column.pinned ? 1 : undefined,
  });

  function renderGrid() {
    const header = h(
      'thead',
      null,
      h(
        'tr',
        null,
        h('th', { scope: 'col', className: 'og-index', 'aria-label': 'Row number' }, '#'),
        ...visibleCols.map((column, colIndex) =>
          h(
            'th',
            {
              key: column.field,
              scope: 'col',
              style: pinnedStyle(column),
              className: isNumericColumn(column) ? 'og-num' : '',
              'aria-sort':
                sort?.field === column.field
                  ? sort.direction === 'asc'
                    ? 'ascending'
                    : 'descending'
                  : 'none',
            },
            h(
              'span',
              { className: 'og-th-label' },
              h(
                'button',
                {
                  type: 'button',
                  className: 'og-sort',
                  onClick: () => toggleSort(column.field),
                  title: `Sort by ${column.headerName ?? column.field}`,
                },
                column.headerName ?? column.field,
                sort?.field === column.field ? (sort.direction === 'asc' ? ' ▲' : ' ▼') : '',
              ),
            ),
            h(
              'span',
              { className: 'og-th-tools' },
              h(
                'button',
                {
                  type: 'button',
                  className: 'og-icon',
                  title: `Filter by ${column.headerName ?? column.field}`,
                  'aria-label': `Add filter for ${column.headerName ?? column.field}`,
                  'aria-pressed': normalizedFilters.items.some((item) => item.field === column.field),
                  onClick: () => addFilterFor(column.field),
                },
                '⌄',
              ),
              h(
                'button',
                {
                  type: 'button',
                  className: 'og-icon',
                  'aria-label': `Pin ${column.headerName ?? column.field} left`,
                  'aria-pressed': column.pinned === 'left',
                  onClick: () => pinColumn(column.field, column.pinned === 'left' ? null : 'left'),
                },
                '⇤',
              ),
              h(
                'button',
                {
                  type: 'button',
                  className: 'og-icon',
                  'aria-label': `Pin ${column.headerName ?? column.field} right`,
                  'aria-pressed': column.pinned === 'right',
                  onClick: () => pinColumn(column.field, column.pinned === 'right' ? null : 'right'),
                },
                '⇥',
              ),
              h('input', {
                type: 'range',
                min: 80,
                max: 480,
                step: 10,
                value: column.width,
                'aria-label': `Width of ${column.headerName ?? column.field}`,
                onChange: (event) => resizeColumn(column.field, Number(event.target.value)),
              }),
            ),
          ),
        ),
      ),
    );

    const bodyRows = [];
    if (virtual.start > 0) {
      bodyRows.push(
        h(
          'tr',
          { key: 'spacer-top', 'aria-hidden': 'true', className: 'og-spacer' },
          h('td', { colSpan: visibleCols.length + 1, style: { height: virtual.start * rowHeight } }),
        ),
      );
    }
    for (let rowIndex = virtual.start; rowIndex < virtual.end; rowIndex += 1) {
      const row = baseRows[rowIndex] ?? {};
      bodyRows.push(
        h(
          'tr',
          {
            key: String(rowId(row, rowIndex)),
            role: 'row',
            'aria-rowindex': rowIndex + 2,
            'aria-selected':
              rowIndex >= activeRange.startRow && rowIndex <= activeRange.endRow ? 'true' : 'false',
          },
          h('th', { scope: 'row', className: 'og-index' }, rowIndex + 1),
          ...visibleCols.map((column, colIndex) => {
            const active = focus.row === rowIndex && focus.col === colIndex;
            const selected =
              rowIndex >= activeRange.startRow &&
              rowIndex <= activeRange.endRow &&
              colIndex >= activeRange.startCol &&
              colIndex <= activeRange.endCol;
            const editingThis = editing?.row === rowIndex && editing?.col === colIndex;
            return h(
              'td',
              {
                key: column.field,
                id: 'og-cell-' + rowIndex + '-' + colIndex,
                role: 'gridcell',
                tabIndex: active ? 0 : -1,
                'aria-selected': selected,
                'aria-colindex': colIndex + 2,
                className:
                  (isNumericColumn(column) ? 'og-num ' : '') +
                  (selected ? 'og-selected ' : '') +
                  (active ? 'og-active' : ''),
                style: pinnedStyle(column),
                ref: (node) => {
                  const key = rowIndex + ':' + colIndex;
                  if (node) cellRefs.current.set(key, node);
                  else cellRefs.current.delete(key);
                },
                onClick: (event) => selectCell(rowIndex, colIndex, event.shiftKey),
                onDoubleClick: () => startEdit(rowIndex, colIndex),
              },
              editingThis
                ? h('input', {
                    className: 'og-cell-input',
                    autoFocus: true,
                    value: editing.value,
                    'aria-label': `Edit ${column.headerName ?? column.field}`,
                    onChange: (event) => setEditing({ ...editing, value: event.target.value }),
                    onBlur: () => commitEdit(false),
                    onKeyDown: (event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        commitEdit(true);
                      } else if (event.key === 'Escape') {
                        event.preventDefault();
                        setEditing(null);
                        requestFocus();
                      } else if (event.key === 'Tab') {
                        event.preventDefault();
                        commitEdit(true);
                      }
                    },
                  })
                : formatCell(row[column.field], column, format),
            );
          }),
        ),
      );
    }
    if (virtual.end < baseRows.length) {
      bodyRows.push(
        h(
          'tr',
          { key: 'spacer-bottom', 'aria-hidden': 'true', className: 'og-spacer' },
          h('td', {
            colSpan: visibleCols.length + 1,
            style: { height: Math.max(0, (baseRows.length - virtual.end) * rowHeight) },
          }),
        ),
      );
    }
    if (!baseRows.length) {
      bodyRows.push(
        h(
          'tr',
          null,
          h('td', { colSpan: visibleCols.length + 1, className: 'og-empty' }, 'No rows match this query.'),
        ),
      );
    }

    return h(
      'div',
      {
        className: 'og-virtual-scroll',
        style: { height: viewportHeight, overflow: 'auto' },
        ref: containerRef,
        onScroll: (event) => setScrollTop(event.currentTarget.scrollTop),
        onKeyDown: handleKeyDown,
        onPaste: handlePaste,
        tabIndex: -1,
      },
      h(
        'table',
        {
          className: 'og-enterprise-table',
          role: 'grid',
          'aria-label': title,
          'aria-rowcount': baseRows.length + 1,
          'aria-colcount': visibleCols.length + 1,
          'aria-describedby': activeCellId,
        },
        header,
        h('tbody', null, bodyRows),
      ),
    );
  }

  function renderGroups() {
    if (!grouped) return null;
    return h(
      'div',
      { className: 'og-table-wrap' },
      h(
        'table',
        { className: 'og-enterprise-table', 'aria-label': `Grouped by ${fieldHeader(groupBy)}` },
        h(
          'caption',
          { className: 'og-sr-only' },
          `Group totals by ${fieldHeader(groupBy)}`,
        ),
        h(
          'thead',
          null,
          h(
            'tr',
            null,
            h('th', { scope: 'col' }, fieldHeader(groupBy)),
            h('th', { scope: 'col', className: 'og-num' }, 'Rows'),
            ...visibleCols
              .filter(isNumericColumn)
              .map((column) => h('th', { key: column.field, scope: 'col', className: 'og-num' }, column.headerName ?? column.field)),
          ),
        ),
        h(
          'tbody',
          null,
          grouped.map((group) =>
            h(
              'tr',
              { key: JSON.stringify(group.key) },
              h('td', null, String(group.key ?? '(empty)')),
              h('td', { className: 'og-num' }, group.count.toLocaleString('en-IN')),
              ...visibleCols
                .filter(isNumericColumn)
                .map((column) =>
                  h('td', { key: column.field, className: 'og-num' }, formatCell(group.aggregates[column.field], column, format)),
                ),
            ),
          ),
        ),
      ),
    );
  }

  function renderPivot() {
    if (!pivot) return null;
    if (pivot.error) {
      return h('p', { className: 'og-error', role: 'alert' }, pivot.error);
    }
    const additive = pivotConfig.aggregate === 'sum' || pivotConfig.aggregate === 'count';
    const rows = pivot.rows.map((row, index) => {
      const isSubtotal = row.__subtotal === true;
      const labels = [];
      for (let depth = 0; depth < pivot.rowFields.length; depth += 1) {
        const field = pivot.rowFields[depth];
        if (isSubtotal && depth < row.__depth) {
          labels.push(
            h('td', { key: field, style: { paddingLeft: 8 + depth * 14 + 'px' } }, String(row[field] ?? '')),
          );
        } else if (isSubtotal && depth === row.__depth) {
          labels.push(
            h(
              'td',
              { key: field, colSpan: pivot.rowFields.length - row.__depth },
              h('strong', null, 'Subtotal'),
            ),
          );
          break;
        } else if (!isSubtotal) {
          labels.push(h('td', { key: field }, String(row[field] ?? '')));
        }
      }
      let rowTotal = 0;
      const cells = pivot.valueColumns.map((column) => {
        const value = row[column.key];
        if (additive && Number.isFinite(Number(value))) rowTotal += Number(value);
        const meta = visibleCols.find((entry) => entry.field === column.field) ?? { type: 'number' };
        return h(
          'td',
          { key: column.key, className: 'og-num' },
          formatCell(value, meta, format),
        );
      });
      return h(
        'tr',
        { key: index, className: isSubtotal ? 'og-pivot-subtotal' : undefined },
        labels,
        cells,
        additive ? h('td', { className: 'og-num' }, format.number.format(rowTotal)) : null,
      );
    });
    return h(
      'div',
      { className: 'og-table-wrap' },
      h(
        'table',
        {
          className: 'og-enterprise-table og-pivot',
          'aria-label': `Pivot by ${pivot.rowFields.map(fieldHeader).join(' and ')} and ${fieldHeader(pivotConfig.column)}`,
        },
        h(
          'thead',
          null,
          h(
            'tr',
            null,
            pivot.rowFields.map((field) => h('th', { key: field, scope: 'col' }, fieldHeader(field))),
            pivot.valueColumns.map((column) =>
              h(
                'th',
                { key: column.key, scope: 'col', className: 'og-num' },
                column.aggregate === 'sum'
                  ? column.columnKey
                  : `${column.columnKey} · ${column.aggregate}`,
              ),
            ),
            additive ? h('th', { scope: 'col', className: 'og-num' }, 'Row total') : null,
          ),
        ),
        h('tbody', null, rows),
        h(
          'tfoot',
          null,
          h(
            'tr',
            null,
            h('th', { scope: 'row', colSpan: pivot.rowFields.length }, 'Column total'),
            pivot.valueColumns.map((column) =>
              h(
                'td',
                { key: column.key, className: 'og-num' },
                formatCell(pivot.totals[column.key], { type: 'number' }, format),
              ),
            ),
            additive ? h('td', { className: 'og-num' }, '—') : null,
          ),
        ),
      ),
    );
  }

  const pivotFields = visibleCols;
  return h(
    'section',
    { className: 'og-enterprise', 'aria-label': title },
    h(
      'div',
      { className: 'og-enterprise-tools' },
      h(
        'button',
        { type: 'button', disabled: !canUpdate || serverMode || !storeRef.current.canUndo(), onClick: undo },
        'Undo',
      ),
      h(
        'button',
        { type: 'button', disabled: !canUpdate || serverMode || !storeRef.current.canRedo(), onClick: redo },
        'Redo',
      ),
      h('button', { type: 'button', disabled: !baseRows.length, onClick: exportCsv }, 'Export CSV'),
      h(
        'button',
        { type: 'button', disabled: !XLSX || !baseRows.length, onClick: exportXlsx, title: XLSX ? 'Export .xlsx' : 'Pass the SheetJS XLSX module to enable this' },
        'Export XLSX',
      ),
      h(
        'label',
        { className: 'og-inline' },
        'Group by',
        h(
          'select',
          {
            value: groupBy,
            onChange: (event) => {
              setGroupBy(event.target.value);
              setPivotOpen(false);
              setAnnouncement(event.target.value ? `Grouped by ${fieldHeader(event.target.value)}` : 'Grouping cleared');
            },
          },
          h('option', { value: '' }, 'No grouping'),
          ...visibleCols.map((column) =>
            h('option', { key: column.field, value: column.field }, column.headerName ?? column.field),
          ),
        ),
      ),
      pivotOpen
        ? h('button', { type: 'button', onClick: () => setPivotOpen(false) }, 'Close pivot')
        : h('button', { type: 'button', onClick: openPivot }, 'Pivot…'),
    ),
    xlsxError ? h('p', { className: 'og-error', role: 'alert' }, xlsxError) : null,
    h(
      'div',
      { className: 'og-enterprise-tools' },
      h(
        'label',
        { className: 'og-search' },
        h('span', { className: 'og-sr-only' }, 'Search rows'),
        h('input', {
          type: 'search',
          value: search,
          placeholder: 'Search rows…',
          onChange: (event) => setSearch(event.target.value),
        }),
      ),
      h(
        'button',
        {
          type: 'button',
          className: 'og-filter-toggle',
          'aria-expanded': filterOpen,
          'aria-controls': 'og-enterprise-filters',
          onClick: () => setFilterOpen((open) => !open),
        },
        activeFilterCount ? `Filters (${activeFilterCount})` : 'Filters',
      ),
      h(
        'span',
        { className: 'og-muted', role: 'status' },
        serverMode
          ? `${server.rows.length.toLocaleString('en-IN')} of ${total.toLocaleString('en-IN')} rows loaded`
          : `${baseRows.length.toLocaleString('en-IN')} rows`,
      ),
      serverMode && server.status === 'loading' ? h('span', { className: 'og-muted' }, 'Loading…') : null,
      h('span', { className: 'og-muted' }, 'Arrows, Page Up/Down, Home/End · Ctrl+C/V · Enter to edit'),
    ),
    filterOpen
      ? h(FilterPanel, {
          id: 'og-enterprise-filters',
          title: filterPanelTitle,
          columns: visibleCols,
          value: normalizedFilters,
          onChange: updateFilters,
          onClose: () => setFilterOpen(false),
        })
      : null,
    serverMode && server.error
      ? h('p', { className: 'og-error', role: 'alert' }, 'Server error: ' + server.error)
      : null,
    pivotOpen
      ? h(
          'div',
          { className: 'og-pivot-builder' },
          h(
            'label',
            null,
            'Row level 1',
            h(
              'select',
              {
                value: pivotConfig.row1,
                onChange: (event) => setPivotConfig({ ...pivotConfig, row1: event.target.value }),
              },
              pivotFields.map((column) => h('option', { key: column.field, value: column.field }, column.headerName ?? column.field)),
            ),
          ),
          h(
            'label',
            null,
            'Row level 2',
            h(
              'select',
              {
                value: pivotConfig.row2,
                onChange: (event) => setPivotConfig({ ...pivotConfig, row2: event.target.value }),
              },
              h('option', { value: '' }, '(none)'),
              pivotFields.map((column) => h('option', { key: column.field, value: column.field }, column.headerName ?? column.field)),
            ),
          ),
          h(
            'label',
            null,
            'Columns',
            h(
              'select',
              {
                value: pivotConfig.column,
                onChange: (event) => setPivotConfig({ ...pivotConfig, column: event.target.value }),
              },
              pivotFields.map((column) => h('option', { key: column.field, value: column.field }, column.headerName ?? column.field)),
            ),
          ),
          h(
            'label',
            null,
            'Values',
            h(
              'select',
              {
                value: pivotConfig.value,
                onChange: (event) => setPivotConfig({ ...pivotConfig, value: event.target.value }),
              },
              pivotFields.map((column) => h('option', { key: column.field, value: column.field }, column.headerName ?? column.field)),
            ),
          ),
          h(
            'label',
            null,
            'Aggregate',
            h(
              'select',
              {
                value: pivotConfig.aggregate,
                onChange: (event) => setPivotConfig({ ...pivotConfig, aggregate: event.target.value }),
              },
              PIVOT_OPS.map((op) => h('option', { key: op, value: op }, op.toUpperCase())),
            ),
          ),
          h(
            'label',
            { className: 'og-check' },
            h('input', {
              type: 'checkbox',
              checked: pivotConfig.subtotals,
              onChange: (event) => setPivotConfig({ ...pivotConfig, subtotals: event.target.checked }),
            }),
            'Subtotals',
          ),
        )
      : null,
    pivotOpen ? renderPivot() : grouped ? renderGroups() : renderGrid(),
    serverMode && server.hasMore
      ? h(
          'div',
          { className: 'og-footer' },
          h(
            'button',
            { type: 'button', disabled: server.status === 'loadingMore', onClick: () => loadServer({ reset: false }) },
            server.status === 'loadingMore' ? 'Loading…' : 'Load more',
          ),
          h('span', { className: 'og-muted' }, `Cursor: ${server.cursor ? 'keyset' : 'first page'}`),
        )
      : null,
    h('div', { id: activeCellId, className: 'og-sr-only' }, `Active cell ${rangeLabel(activeRange)}`),
    h('div', { className: 'og-sr-only', role: 'status', 'aria-live': 'polite' }, announcement),
  );
}
