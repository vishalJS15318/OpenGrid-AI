# Node.js server-side example

A minimal API built on `@opengrid-ai/server` and `node:sqlite` that accepts the
same filter payload as the React filter panel. It also serves the AngularJS demo
from `../angular/`, so you can try filters in a browser at the same origin.

```bash
# from the repository root, after npm install
node examples/server-side/node/server.mjs

# in another terminal
node examples/server-side/node/client.mjs
```

## What the server does

`openSqliteRepository` creates the `orders` table from
`orderRowColumns` and seeds the shared 322-line demo dataset. The `rows`
endpoint maps query parameters to `repository.list()`:

```js
repository.list({
  search,
  sort,
  direction,
  limit,
  page,
  cursor,
  filters,        // [{ field, operator, value }]
  logicOperator,  // 'and' | 'or'
});
```

`filters` is compiled by `packages/npm/server/src/filters.js`:

- field names are checked against the column schema,
- operators come from a fixed allow-list,
- values are bound parameters,
- `contains` / `startsWith` / `endsWith` escape `%`, `_` and `\`.

The repository applies search **and** filters before `COUNT(*)`, so `total`,
`pageCount` and `hasMore` are all correct for the filtered set.

## Try it

```bash
curl "http://127.0.0.1:4310/api/opengrid/rows?filters=%5B%7B%22field%22%3A%22status%22%2C%22operator%22%3A%22equals%22%2C%22value%22%3A%22Delivered%22%7D%5D&limit=10"
```

Unknown fields and operators are rejected with a `400` rather than ignored:

```bash
curl "http://127.0.0.1:4310/api/opengrid/rows?filters=%5B%7B%22field%22%3A%22secret%22%7D%5D"
# {"error":"Unsupported filter field: secret"}
```

## Production notes

The example trusts the `x-opengrid-actor` header because no bearer tokens are
configured. Pass `tokens` to `startServer` (or put the API behind your auth
layer) before exposing it. See the root `README.md` and
`docs/ENTERPRISE-ROADMAP.md` for the full security checklist.
