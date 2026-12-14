import React, { useCallback, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { EnterpriseGrid } from '@opengrid-ai/react';
import '@opengrid-ai/react/styles.css';
import './style.css';
import { orderColumns } from '../../../data/orders.js';

const visible = ['orderNo', 'product', 'category', 'warehouse', 'status', 'units', 'revenue', 'orderedAt'];
const columns = orderColumns.filter((column) => visible.includes(column.field));
const API_BASE = import.meta.env.VITE_OPENGRID_API ?? '';

/**
 * The grid calls this for every search, sort, filter or "load more" action.
 * `filters` is the MUI-style payload; send it back as JSON and let the server
 * validate the field/operator allow-lists.
 */
async function fetchPage({ cursor, pageSize, search, sort, direction, filters, logicOperator }) {
  const params = new URLSearchParams({
    limit: String(pageSize),
    sort: sort || 'orderedAt',
    direction: direction || 'desc',
    logic: logicOperator || 'and',
  });
  if (search) params.set('search', search);
  if (filters?.length) params.set('filters', JSON.stringify(filters));
  if (cursor) params.set('cursor', cursor);

  const response = await fetch(`${API_BASE}/api/opengrid/rows?${params}`);
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(body.error ?? `HTTP ${response.status}`);
    error.status = response.status;
    throw error;
  }
  return body;
}

function App() {
  const [filters, setFilters] = useState({ items: [], logicOperator: 'and' });

  const onFiltersChange = useCallback((next) => {
    setFilters(next);
  }, []);

  return (
    <main>
      <h1>OpenGrid-AI · React + server-side filters</h1>
      <p className="muted">
        Open <strong>Filters</strong> (or the funnel button in a column header), add a rule and the
        grid sends <code>filters</code> to <code>/api/opengrid/rows</code>. Paging, search, sort and
        totals all run on the server.
      </p>

      <EnterpriseGrid
        title="Orders · server mode"
        columns={columns}
        rows={[]}
        serverMode
        pageSize={25}
        viewportHeight={440}
        fetchPage={fetchPage}
        onFiltersChange={onFiltersChange}
      />

      <h2>Last filter payload</h2>
      <pre className="payload">{JSON.stringify(filters, null, 2)}</pre>
      <p className="muted">
        Start the API with <code>node examples/server-side/node/server.mjs</code>. Vite proxies
        <code> /api </code> to <code>127.0.0.1:4310</code>.
      </p>
    </main>
  );
}

createRoot(document.getElementById('root')).render(<App />);
