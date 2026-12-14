# Server-side examples

This folder is a separate, copy-paste-friendly set of examples for **server-side
filtering** with the same filter contract used by the React `DataGrid` /
`EnterpriseGrid` filter panel.

| Folder | Stack | What it shows |
| --- | --- | --- |
| `node/` | Node.js (>= 24) | SQLite repository + `@opengrid-ai/server` HTTP API with filters, plus a tiny Node client |
| `php-core/` | Core PHP + PDO | `SqlGridRepository` filters, bound parameters and a JSON endpoint |
| `laravel/` | Laravel | Eloquent controller + routes with the same filter payload |
| `react/` | React + Vite | `EnterpriseGrid` in `serverMode` sending filters to the API |
| `angular/` | AngularJS (runnable) + modern Angular snippets | Filter panel calling the API, and a modern `HttpClient` service |
| `next/` | Next.js (App Router) | Route handler proxy + client page sending filters |

Read [filters.md](filters.md) first — every example uses the same JSON shape and
operator names.

## Quick start

From the repository root:

```bash
npm install
node examples/server-side/node/server.mjs
```

The Node example serves the API **and** the AngularJS demo:

- API: http://127.0.0.1:4310/api/opengrid/rows
- AngularJS UI: http://127.0.0.1:4310/angular/index.html
- Filtered request:
  `http://127.0.0.1:4310/api/opengrid/rows?filters=%5B%7B%22field%22%3A%22status%22%2C%22operator%22%3A%22equals%22%2C%22value%22%3A%22Delivered%22%7D%5D&limit=10`

Then run any client:

```bash
# Node client (prints a filtered page)
node examples/server-side/node/client.mjs

# React (proxies /api to port 4310)
cd examples/server-side/react
npm install
npm run dev

# PHP core endpoint
php -S 127.0.0.1:8081 -t examples/server-side/php-core
# then: curl "http://127.0.0.1:8081/?filters=..."

# Next.js (proxies to the Node API by default)
cd examples/server-side/next
npm install
npm run dev
```

Laravel is documented in `laravel/README.md`; it uses the packaged
`OpenGridAI\Laravel\Http\Controllers\GridController`, which already accepts the
same `filters` and `logic` parameters.

## Security model

Every server example follows the same rules:

1. **Field allow-list** — a filter may only reference a column the server
   exposes. Unknown fields are rejected (Node/PHP core throw; Laravel aborts
   with a 400).
2. **Operator allow-list** — `contains`, `doesNotContain`, `equals`,
   `doesNotEqual`, `startsWith`, `endsWith`, `isEmpty`, `isNotEmpty`,
   `greaterThan`, `greaterThanOrEqual`, `lessThan`, `lessThanOrEqual`,
   `between`, `isAnyOf`.
3. **Bound values** — filter values are always SQL parameters, never
   concatenated into SQL.
4. **Bounded payload** — at most 50 filters and 200 characters per value.
5. **Same order as the client** — the server applies search + filters before
   counting and paging, so `total` and `hasMore` describe the filtered set.
