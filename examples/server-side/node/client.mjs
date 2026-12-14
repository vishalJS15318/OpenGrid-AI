/**
 * Tiny Node client for the server-side examples.
 *
 * Start `node examples/server-side/node/server.mjs`, then run:
 *   node examples/server-side/node/client.mjs
 */
const base = process.env.OPENGRID_URL ?? 'http://127.0.0.1:4310';

async function fetchPage({ filters = [], logicOperator = 'and', search = '', sort = 'revenue', direction = 'desc', limit = 5, cursor = null } = {}) {
  const params = new URLSearchParams({
    search,
    sort,
    direction,
    limit: String(limit),
    logic: logicOperator,
  });
  if (filters.length) params.set('filters', JSON.stringify(filters));
  if (cursor) params.set('cursor', cursor);
  const response = await fetch(`${base}/api/opengrid/rows?${params}`);
  const body = await response.json();
  if (!response.ok) throw new Error(`${response.status}: ${body.error ?? 'request failed'}`);
  return body;
}

const first = await fetchPage({
  filters: [
    { field: 'status', operator: 'equals', value: 'Delivered' },
    { field: 'units', operator: 'greaterThan', value: 10 },
  ],
  search: '',
  sort: 'revenue',
  direction: 'desc',
  limit: 5,
});

console.log(`Matched ${first.total} rows (filterCount=${first.filterCount}, logic=${first.logicOperator})`);
for (const row of first.rows) {
  console.log(`  ${row.orderNo}  ${row.product}  units=${row.units}  revenue=${row.revenue}`);
}

if (first.nextCursor) {
  const next = await fetchPage({
    filters: [
      { field: 'status', operator: 'equals', value: 'Delivered' },
      { field: 'units', operator: 'greaterThan', value: 10 },
    ],
    sort: 'revenue',
    direction: 'desc',
    limit: 5,
    cursor: first.nextCursor,
  });
  console.log(`\nNext keyset page: ${next.rows.length} rows (hasMore=${next.hasMore})`);
}

const anyOf = await fetchPage({
  filters: [{ field: 'status', operator: 'isAnyOf', value: ['Returned', 'Processing'] }],
  limit: 3,
});
console.log(`\nAny-of filter matched ${anyOf.total} rows, e.g. ${anyOf.rows[0]?.orderNo ?? '—'}`);
