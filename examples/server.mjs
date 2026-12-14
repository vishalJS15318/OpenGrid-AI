import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAiHandler, createAuditLog, createRateLimiter, openSqliteRepository, orderRowColumns, startServer } from '../packages/npm/server/src/index.js';
import { orders } from './data/orders.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDirectory = path.join(root, 'examples', '.opengrid');
const port = Number(process.env.PORT ?? 4173);
const host = process.env.HOST ?? '127.0.0.1';
const aiKey = process.env.OPENGRID_AI_API_KEY ?? '';
const tokens = process.env.OPENGRID_TOKEN ? { [process.env.OPENGRID_TOKEN]: 'demo-user' } : null;

const repository = await openSqliteRepository({
  file: path.join(dataDirectory, 'orders.sqlite'),
  table: 'orders',
  columns: orderRowColumns,
  seed: orders,
});

const audit = createAuditLog({ file: path.join(dataDirectory, 'audit.jsonl') });
const limiter = createRateLimiter({
  limit: Number(process.env.OPENGRID_AI_RATE_LIMIT ?? 20),
  windowMs: 60_000,
});
const ai = createAiHandler({
  apiKey: aiKey,
  baseUrl: process.env.OPENGRID_AI_BASE_URL ?? 'https://api.openai.com/v1',
  model: process.env.OPENGRID_AI_MODEL ?? 'gpt-4o-mini',
  limiter,
  audit,
});

await audit.append('server.start', { rows: repository.count(''), aiConfigured: ai.configured }, 'system');

const running = await startServer({
  port,
  host,
  repository,
  ai,
  audit,
  limiter,
  staticRoot: root,
  staticIndex: '/examples/html/index.html',
  tokens,
  trustActorHeader: !tokens,
});

console.log('OpenGrid-AI examples: ' + running.url + '/examples/html/index.html');
console.log('  rows API:   ' + running.url + '/api/opengrid/rows?limit=50');
console.log('  AI proxy:   ' + running.url + '/api/opengrid/ai-formula' + (ai.configured ? '' : '  (set OPENGRID_AI_API_KEY to enable)'));
console.log('  audit API:  ' + running.url + '/api/opengrid/audit');
console.log('  database:   ' + path.join(dataDirectory, 'orders.sqlite'));
console.log('  audit file: ' + path.join(dataDirectory, 'audit.jsonl'));

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    await running.close();
    repository.close();
    process.exit(0);
  });
}
