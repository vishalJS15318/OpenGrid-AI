import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createAuditLog,
  openSqliteRepository,
  orderRowColumns,
  startServer,
} from '../../../packages/npm/server/src/index.js';
import { orders } from '../../data/orders.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT ?? 4310);
const host = process.env.HOST ?? '127.0.0.1';

// An in-memory SQLite database keeps the example disposable. Swap the file
// path for a real database file (or your own repository) in an application.
const repository = await openSqliteRepository({
  file: ':memory:',
  table: 'orders',
  columns: orderRowColumns,
  seed: orders,
});

const audit = createAuditLog({ file: path.join(here, '..', '..', '.opengrid', 'server-side-audit.jsonl') });

const running = await startServer({
  port,
  host,
  repository,
  audit,
  staticRoot: path.resolve(here, '..'),
  staticIndex: '/angular/index.html',
});

const exampleFilters = encodeURIComponent(
  JSON.stringify([
    { field: 'status', operator: 'equals', value: 'Delivered' },
    { field: 'units', operator: 'greaterThan', value: 10 },
  ]),
);

console.log('Server-side examples running');
console.log('  rows API:     ' + running.url + '/api/opengrid/rows?limit=10');
console.log('  filtered API: ' + running.url + '/api/opengrid/rows?filters=' + exampleFilters + '&logic=and&limit=10');
console.log('  search+sort:  ' + running.url + '/api/opengrid/rows?search=pallet&sort=revenue&direction=desc&limit=10');
console.log('  AngularJS UI: ' + running.url + '/angular/index.html');

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    await running.close();
    repository.close();
    process.exit(0);
  });
}
