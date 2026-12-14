# React + Vite server-side filtering example

`EnterpriseGrid` in `serverMode` renders empty rows and asks `fetchPage()` for
one page at a time. The built-in MUI-style filter panel sends the same
`filters` array the server examples expect.

```bash
# terminal 1 — API on 4310
node examples/server-side/node/server.mjs

# terminal 2
cd examples/server-side/react
npm install
npm run dev
```

The Vite config proxies `/api` to `http://127.0.0.1:4310`. Set
`OPENGRID_API_URL` to use another API, or `VITE_OPENGRID_API` to point the
browser at an absolute origin (CORS then applies).

## The important part

```jsx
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

  return fetch('/api/opengrid/rows?' + params).then((response) => response.json());
}

<EnterpriseGrid
  columns={columns}
  rows={[]}
  serverMode
  fetchPage={fetchPage}
  onFiltersChange={(next) => console.log(next)}
/>
```

`EnterpriseGrid` never builds SQL and never invents a sort/cursor. It only sends
the allow-listed column names, the operator and the value; the server validates
all three.

## Client-only grids

`DataGrid` and `EnterpriseGrid` without `serverMode` use the same panel but
filter in memory via `applyFilters(rows, filters)`. Nothing to configure.

## Build

```bash
npm run build
```
