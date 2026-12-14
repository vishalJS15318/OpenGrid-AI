# Next.js server-side filtering example

A Next.js App Router example with a same-origin proxy route and a client page
that sends the MUI-style filter payload to the OpenGrid-AI API.

```
app/
  layout.jsx
  globals.css
  page.jsx                          client page with the filter panel
  api/opengrid/rows/route.js        proxy -> http://127.0.0.1:4310
```

## Run

```bash
# terminal 1 — the Node API on 4310
node examples/server-side/node/server.mjs

# terminal 2
cd examples/server-side/next
npm install
npm run dev
```

Open http://127.0.0.1:3001.

The proxy keeps the browser same-origin, so there is no CORS configuration. Set
`OPENGRID_API_URL` to forward to a different API, and add your own session/auth
checks inside `route.js` before proxying.

## Why a route handler

```js
const API_BASE = process.env.OPENGRID_API_URL ?? 'http://127.0.0.1:4310';

export async function GET(request) {
  const incoming = new URL(request.url);
  const target = new URL('/api/opengrid/rows', API_BASE);
  incoming.searchParams.forEach((value, key) => target.searchParams.set(key, value));

  const response = await fetch(target, { headers: { accept: 'application/json' }, cache: 'no-store' });
  return new Response(await response.text(), {
    status: response.status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}
```

It forwards `search`, `sort`, `direction`, `cursor`, `page`, `limit`, `filters`
and `logic` unchanged. Validation still happens on the API, where the field and
operator allow-lists live.

## Using the packaged React grid instead

The page here is plain React so it works without extra aliases. If you prefer
the packaged components, add the workspace packages to this app and use
`EnterpriseGrid` with `serverMode` exactly like `../react/src/main.jsx`:

```jsx
<EnterpriseGrid
  columns={columns}
  rows={[]}
  serverMode
  fetchPage={fetchPage}
  onFiltersChange={(next) => setFilters(next)}
/>
```

## Build

```bash
npm run build
npm start
```
