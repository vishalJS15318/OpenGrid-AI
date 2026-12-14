'use client';

import { useCallback, useEffect, useState } from 'react';

const COLUMNS = [
  { field: 'orderNo', label: 'Order' },
  { field: 'product', label: 'Product' },
  { field: 'category', label: 'Category' },
  { field: 'warehouse', label: 'Warehouse' },
  { field: 'status', label: 'Status' },
  { field: 'units', label: 'Units' },
  { field: 'revenue', label: 'Revenue' },
  { field: 'orderedAt', label: 'Ordered' },
];

const OPERATORS = [
  { value: 'contains', label: 'contains' },
  { value: 'doesNotContain', label: 'does not contain' },
  { value: 'equals', label: 'equals' },
  { value: 'doesNotEqual', label: 'does not equal' },
  { value: 'startsWith', label: 'starts with' },
  { value: 'endsWith', label: 'ends with' },
  { value: 'isEmpty', label: 'is empty' },
  { value: 'isNotEmpty', label: 'is not empty' },
  { value: 'greaterThan', label: '>' },
  { value: 'greaterThanOrEqual', label: '>=' },
  { value: 'lessThan', label: '<' },
  { value: 'lessThanOrEqual', label: '<=' },
  { value: 'between', label: 'between' },
  { value: 'isAnyOf', label: 'is any of' },
];

let idSeed = 0;
const nextId = () => `filter-${++idSeed}`;

function toPayload(items) {
  return items
    .filter((item) => {
      if (!item.field) return false;
      if (item.operator === 'isEmpty' || item.operator === 'isNotEmpty') return true;
      if (item.operator === 'between') return item.value !== '' && item.valueTo !== '';
      return item.value !== '' && item.value != null;
    })
    .map((item) => {
      if (item.operator === 'between') {
        return { field: item.field, operator: item.operator, value: [item.value, item.valueTo] };
      }
      if (item.operator === 'isEmpty' || item.operator === 'isNotEmpty') {
        return { field: item.field, operator: item.operator };
      }
      return { field: item.field, operator: item.operator, value: item.value };
    });
}

export default function Page() {
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [pageCount, setPageCount] = useState(0);
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('revenue');
  const [direction, setDirection] = useState('desc');
  const [logic, setLogic] = useState('and');
  const [filters, setFilters] = useState([
    { id: 'f1', field: 'status', operator: 'equals', value: 'Delivered' },
    { id: 'f2', field: 'units', operator: 'greaterThan', value: '10' },
  ]);
  const [payload, setPayload] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(
    async (pageIndex) => {
      const items = toPayload(filters);
      const params = new URLSearchParams({
        page: String(pageIndex),
        limit: '25',
        sort,
        direction,
        logic,
      });
      if (search) params.set('search', search);
      if (items.length) params.set('filters', JSON.stringify(items));

      setPayload(params.toString());
      setLoading(true);
      setError('');
      try {
        const response = await fetch('/api/opengrid/rows?' + params);
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.error ?? `HTTP ${response.status}`);
        setRows(Array.isArray(body.rows) ? body.rows : []);
        setTotal(Number(body.total ?? 0));
        setPageCount(Number(body.pageCount ?? 0));
        setPage(pageIndex);
      } catch (requestError) {
        setRows([]);
        setTotal(0);
        setPageCount(0);
        setError(requestError.message ?? String(requestError));
      } finally {
        setLoading(false);
      }
    },
    [filters, search, sort, direction, logic],
  );

  useEffect(() => {
    load(0);
    // Load once on mount; use Apply / search Enter for later requests.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function updateFilter(id, patch) {
    setFilters((items) => items.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }

  return (
    <main>
      <h1>OpenGrid-AI · Next.js server-side filters</h1>
      <p className="muted">
        The page calls the Next.js route handler at <code>/api/opengrid/rows</code>, which forwards
        search, sort, cursor and <code>filters</code> to the OpenGrid-AI API. Start the API with{' '}
        <code>node examples/server-side/node/server.mjs</code>.
      </p>

      <div className="panel">
        <div className="toolbar">
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') load(0);
            }}
            placeholder="Search order, product, owner… (Enter)"
            aria-label="Search rows"
          />
          <select value={sort} onChange={(event) => setSort(event.target.value)} aria-label="Sort field">
            <option value="orderedAt">Ordered date</option>
            <option value="revenue">Revenue</option>
            <option value="units">Units</option>
            <option value="orderNo">Order number</option>
            <option value="product">Product</option>
          </select>
          <select value={direction} onChange={(event) => setDirection(event.target.value)} aria-label="Sort direction">
            <option value="desc">Descending</option>
            <option value="asc">Ascending</option>
          </select>
          <button type="button" className="primary" onClick={() => load(0)}>
            Apply / reload
          </button>
          <span className="muted">{total.toLocaleString()} matching rows</span>
        </div>

        <div className="filter-panel">
          {filters.map((item) => (
            <div className="filter-row" key={item.id}>
              <select
                className="field"
                value={item.field}
                onChange={(event) =>
                  updateFilter(item.id, { field: event.target.value, operator: 'contains', value: '' })
                }
                aria-label="Filter column"
              >
                {COLUMNS.map((column) => (
                  <option key={column.field} value={column.field}>{column.label}</option>
                ))}
              </select>
              <select
                className="operator"
                value={item.operator}
                onChange={(event) =>
                  updateFilter(item.id, {
                    operator: event.target.value,
                    value: event.target.value === 'between' ? '' : item.value,
                    valueTo: '',
                  })
                }
                aria-label="Filter operator"
              >
                {OPERATORS.map((operator) => (
                  <option key={operator.value} value={operator.value}>{operator.label}</option>
                ))}
              </select>

              {item.operator === 'isEmpty' || item.operator === 'isNotEmpty' ? (
                <span className="unary">—</span>
              ) : item.operator === 'between' ? (
                <span>
                  <input
                    className="value"
                    value={item.value ?? ''}
                    onChange={(event) => updateFilter(item.id, { value: event.target.value })}
                    placeholder="From"
                    aria-label="From value"
                  />
                  <input
                    className="value"
                    value={item.valueTo ?? ''}
                    onChange={(event) => updateFilter(item.id, { valueTo: event.target.value })}
                    placeholder="To"
                    aria-label="To value"
                  />
                </span>
              ) : (
                <input
                  className="value"
                  value={item.value ?? ''}
                  onChange={(event) => updateFilter(item.id, { value: event.target.value })}
                  placeholder={item.operator === 'isAnyOf' ? 'a, b, c' : 'Value'}
                  aria-label="Filter value"
                />
              )}

              <button
                type="button"
                onClick={() => setFilters((items) => items.filter((entry) => entry.id !== item.id))}
                aria-label="Remove filter"
              >
                ✕
              </button>
            </div>
          ))}

          <div className="filter-actions">
            <button
              type="button"
              onClick={() => setFilters((items) => [...items, { id: nextId(), field: 'status', operator: 'equals', value: '' }])}
            >
              + Add filter
            </button>
            <label>
              Match{' '}
              <select value={logic} onChange={(event) => setLogic(event.target.value)} aria-label="Combine filters">
                <option value="and">All (AND)</option>
                <option value="or">Any (OR)</option>
              </select>
            </label>
            <button
              type="button"
              disabled={filters.length === 0}
              onClick={() => setFilters([])}
            >
              Clear filters
            </button>
            <button type="button" className="primary" onClick={() => load(0)}>Apply</button>
          </div>
        </div>

        {error ? <p className="error">{error}</p> : null}
        {loading ? <p className="muted">Loading…</p> : null}

        <table aria-label="Orders">
          <thead>
            <tr>
              <th>Order</th><th>Product</th><th>Category</th><th>Warehouse</th>
              <th>Status</th><th className="num">Units</th><th className="num">Revenue</th><th>Ordered</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td>{row.orderNo}</td>
                <td>{row.product}</td>
                <td>{row.category}</td>
                <td>{row.warehouse}</td>
                <td><span className="status">{row.status}</span></td>
                <td className="num">{Number(row.units ?? 0).toLocaleString()}</td>
                <td className="num">{Number(row.revenue ?? 0).toLocaleString('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 })}</td>
                <td>{row.orderedAt}</td>
              </tr>
            ))}
            {!rows.length && !loading ? (
              <tr><td colSpan={8} className="empty">No rows match these filters.</td></tr>
            ) : null}
          </tbody>
        </table>

        <div className="pager">
          <button type="button" disabled={page === 0 || loading} onClick={() => load(page - 1)}>Previous</button>
          <span className="muted">Page {page + 1} / {pageCount || 1}</span>
          <button type="button" disabled={page + 1 >= pageCount || loading} onClick={() => load(page + 1)}>Next</button>
        </div>
      </div>

      <h2>Request query sent to the route handler</h2>
      <pre>{payload || '(loading)'}</pre>
    </main>
  );
}
