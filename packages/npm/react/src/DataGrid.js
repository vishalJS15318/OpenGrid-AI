import React, { useEffect, useMemo, useState } from 'react';
import {
  applyFilters,
  countActiveFilters,
  createFilterItem,
  filterRows,
  normalizeFilters,
  paginateRows,
  sortRows,
  toSafeCsv,
} from '@opengrid-ai/core';
import { createFormatters, downloadBlob, formatCell } from './format.js';
import { FilterPanel } from './FilterPanel.js';

const h = React.createElement;

/**
 * Client-side grid: search, multi-page pagination, sort, row selection and an
 * Excel-safe CSV export. The whole table stays in memory, so use
 * `EnterpriseGrid` for large or database-backed datasets.
 */
export function DataGrid({
  rows = [],
  columns = [],
  pageSize = 25,
  getRowId = (row) => row.id,
  onSelectionChange,
  caption = 'Data grid',
  searchPlaceholder = 'Search…',
  locale,
  currency,
  emptyMessage = 'No rows match this search.',
  defaultFilters,
  filters,
  onFiltersChange,
  filterPanelTitle = 'Filters',
}) {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState(null);
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState([]);
  const [announcement, setAnnouncement] = useState('');
  const [filterOpen, setFilterOpen] = useState(false);
  const [internalFilters, setInternalFilters] = useState(() => normalizeFilters(defaultFilters));
  const format = useMemo(() => createFormatters({ locale, currency }), [locale, currency]);
  const fields = useMemo(() => columns.map((column) => column.field), [columns]);
  const filterValue = filters === undefined ? internalFilters : filters;
  const normalizedFilters = useMemo(() => normalizeFilters(filterValue), [filterValue]);
  const activeFilterCount = countActiveFilters(normalizedFilters);

  const searched = useMemo(() => filterRows(rows, query, fields), [rows, query, fields]);
  const filtered = useMemo(
    () => applyFilters(searched, normalizedFilters),
    [searched, normalizedFilters],
  );
  const ordered = useMemo(
    () => (sort ? sortRows(filtered, sort.field, sort.direction) : filtered),
    [filtered, sort],
  );
  const result = paginateRows(ordered, page, pageSize);
  const pageCount = Math.max(1, result.pageCount);

  useEffect(() => {
    if (page > pageCount - 1) setPage(pageCount - 1);
  }, [page, pageCount]);

  useEffect(() => {
    setPage(0);
  }, [query, pageSize, normalizedFilters]);

  function updateFilters(next) {
    const normalized = normalizeFilters(next);
    if (filters === undefined) setInternalFilters(normalized);
    onFiltersChange?.(normalized);
    setPage(0);
  }

  function addFilterFor(field) {
    updateFilters({
      items: [...normalizedFilters.items, createFilterItem(columns, { field })],
      logicOperator: normalizedFilters.logicOperator,
    });
    setFilterOpen(true);
  }

  const selectedSet = useMemo(() => new Set(selected), [selected]);

  function emitSelection(ids) {
    setSelected(ids);
    onSelectionChange?.(rows.filter((row) => ids.includes(getRowId(row))));
  }

  function toggle(row) {
    const id = getRowId(row);
    const next = selectedSet.has(id)
      ? selected.filter((value) => value !== id)
      : [...selected, id];
    emitSelection(next);
    setAnnouncement(next.length ? `${next.length} rows selected` : 'Selection cleared');
  }

  function toggleAll() {
    const pageIds = result.rows.map(getRowId);
    const allSelected = pageIds.every((id) => selectedSet.has(id));
    const next = allSelected
      ? selected.filter((id) => !pageIds.includes(id))
      : [...new Set([...selected, ...pageIds])];
    emitSelection(next);
    setAnnouncement(allSelected ? 'Page selection cleared' : `Selected ${next.length} rows`);
  }

  function changeSort(field) {
    setSort((current) =>
      current?.field === field
        ? { field, direction: current.direction === 'asc' ? 'desc' : 'asc' }
        : { field, direction: 'asc' },
    );
    setAnnouncement(
      `Sorted by ${columns.find((column) => column.field === field)?.headerName ?? field}`,
    );
  }

  function exportCsv() {
    downloadBlob(
      'opengrid.csv',
      new Blob(['\uFEFF' + toSafeCsv(ordered, columns)], { type: 'text/csv;charset=utf-8' }),
    );
    setAnnouncement(`Exported ${ordered.length} rows as CSV`);
  }

  const allOnPage = result.rows.length > 0 && result.rows.every((row) => selectedSet.has(getRowId(row)));

  return h(
    'section',
    { className: 'og-grid', 'aria-label': caption },
    h(
      'div',
      { className: 'og-toolbar' },
      h('label', { className: 'og-search' },
        h('span', { className: 'og-sr-only' }, 'Search rows'),
        h('input', {
          type: 'search',
          value: query,
          placeholder: searchPlaceholder,
          onChange: (event) => setQuery(event.target.value),
        }),
      ),
      h(
        'button',
        {
          type: 'button',
          className: 'og-filter-toggle',
          'aria-expanded': filterOpen,
          'aria-controls': 'og-datagrid-filters',
          onClick: () => setFilterOpen((open) => !open),
        },
        activeFilterCount ? `Filters (${activeFilterCount})` : 'Filters',
      ),
      h('span', { className: 'og-muted', role: 'status' },
        `${filtered.length.toLocaleString()} of ${rows.length.toLocaleString()} rows`),
      h('button', { type: 'button', onClick: exportCsv }, 'Export CSV'),
    ),
    filterOpen
      ? h(FilterPanel, {
          id: 'og-datagrid-filters',
          title: filterPanelTitle,
          columns,
          value: normalizedFilters,
          onChange: updateFilters,
          onClose: () => setFilterOpen(false),
        })
      : null,
    h(
      'div',
      { className: 'og-table-wrap' },
      h(
        'table',
        null,
        h('caption', { className: 'og-sr-only' }, caption),
        h(
          'thead',
          null,
          h(
            'tr',
            null,
            h(
              'th',
              { scope: 'col', className: 'og-select' },
              h('input', {
                type: 'checkbox',
                checked: allOnPage,
                'aria-label': 'Select all rows on this page',
                onChange: toggleAll,
              }),
            ),
            columns.map((column) =>
              h(
                'th',
                {
                  key: column.field,
                  scope: 'col',
                  className: column.type === 'number' || column.type === 'currency' ? 'og-num' : '',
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
                      onClick: () => changeSort(column.field),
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
                      onClick: () => addFilterFor(column.field),
                    },
                    '⌄',
                  ),
                ),
              ),
            ),
          ),
        ),
        h(
          'tbody',
          null,
          result.rows.length === 0
            ? h('tr', null, h('td', { colSpan: columns.length + 1, className: 'og-empty' }, emptyMessage))
            : result.rows.map((row) => {
                const id = getRowId(row);
                return h(
                  'tr',
                  { key: String(id), 'aria-selected': selectedSet.has(id) },
                  h(
                    'td',
                    { className: 'og-select' },
                    h('input', {
                      type: 'checkbox',
                      checked: selectedSet.has(id),
                      'aria-label': `Select row ${id}`,
                      onChange: () => toggle(row),
                    }),
                  ),
                  columns.map((column) =>
                    h(
                      'td',
                      {
                        key: column.field,
                        className:
                          column.type === 'number' || column.type === 'currency' ? 'og-num' : '',
                      },
                      formatCell(row[column.field], column, format),
                    ),
                  ),
                );
              }),
        ),
      ),
    ),
    h(
      'div',
      { className: 'og-footer' },
      h('button', {
        type: 'button',
        disabled: page === 0,
        onClick: () => {
          setPage((value) => Math.max(0, value - 1));
          setAnnouncement('Previous page');
        },
      }, 'Previous'),
      h('span', { className: 'og-muted' }, `Page ${page + 1} / ${pageCount}`),
      h('button', {
        type: 'button',
        disabled: page + 1 >= pageCount,
        onClick: () => {
          setPage((value) => Math.min(pageCount - 1, value + 1));
          setAnnouncement('Next page');
        },
      }, 'Next'),
    ),
    h('div', { className: 'og-sr-only', role: 'status', 'aria-live': 'polite' }, announcement),
  );
}
