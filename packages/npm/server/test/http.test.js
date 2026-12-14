import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { startServer } from '../src/http.js';
import { createAiHandler } from '../src/ai-handler.js';
import { createAuditLog } from '../src/audit.js';
import { createRateLimiter } from '../src/rate-limit.js';

const KEY = 'sk-http-test-key';

function fakeRepository() {
  const calls = [];
  return {
    calls,
    list(options) {
      calls.push(options);
      if (options.sort === 'forbidden') throw new Error('Unsupported sort field: forbidden');
      return {
        rows: [{ id: 1, product: 'Clipboard' }],
        total: 1,
        limit: Number(options.limit ?? 50),
        hasMore: false,
        nextCursor: null,
        page: 0,
        pageCount: 1,
        sort: options.sort ?? 'id',
        direction: options.direction ?? 'asc',
      };
    },
  };
}

function fakeAi() {
  const calls = [];
  return {
    configured: true,
    calls,
    async handle(request) {
      calls.push(request);
      return { formula: '=[units]*2', explanation: 'Double the units.', model: 'fake' };
    },
  };
}

async function withServer(options, run) {
  const server = await startServer({ port: 0, host: '127.0.0.1', ...options });
  try {
    return await run(server);
  } finally {
    await server.close();
  }
}

test('serves health without authentication', async () => {
  await withServer({ repository: fakeRepository(), ai: fakeAi(), tokens: { 'tok-a': 'Mira' } }, async ({ url }) => {
    const response = await fetch(url + '/api/opengrid/health');
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true, aiConfigured: true, rows: true, audit: false });
  });
});

test('requires a bearer token and attributes the actor', async () => {
  const ai = fakeAi();
  await withServer({ ai, tokens: { 'tok-a': 'Mira Kapoor' } }, async ({ url }) => {
    const denied = await fetch(url + '/api/opengrid/ai-formula', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'x', columns: ['units'] }),
    });
    assert.equal(denied.status, 401);
    assert.equal(denied.headers.get('www-authenticate'), 'Bearer');

    const bad = await fetch(url + '/api/opengrid/ai-formula', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer wrong' },
      body: JSON.stringify({ prompt: 'x', columns: ['units'] }),
    });
    assert.equal(bad.status, 401);

    const ok = await fetch(url + '/api/opengrid/ai-formula', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-a' },
      body: JSON.stringify({ prompt: 'Double units', columns: ['units'] }),
    });
    assert.equal(ok.status, 200);
    assert.equal((await ok.json()).formula, '=[units]*2');
    assert.equal(ai.calls[0].actor, 'Mira Kapoor');
  });
});

test('maps row query parameters to the repository', async () => {
  const repository = fakeRepository();
  await withServer({ repository }, async ({ url }) => {
    const response = await fetch(
      url + '/api/opengrid/rows?q=pallet&sort=revenue&direction=desc&limit=25&page=0',
    );
    assert.equal(response.status, 200);
    assert.deepEqual(repository.calls[0], {
      search: 'pallet',
      sort: 'revenue',
      direction: 'desc',
      limit: '25',
      page: '0',
      cursor: undefined,
      filters: [],
      logicOperator: undefined,
    });
    assert.equal((await response.json()).total, 1);
  });
});

test('forwards the filter payload and logic to the repository', async () => {
  const repository = fakeRepository();
  await withServer({ repository }, async ({ url }) => {
    const filters = encodeURIComponent(
      JSON.stringify([{ field: 'status', operator: 'equals', value: 'Delivered' }]),
    );
    const response = await fetch(`${url}/api/opengrid/rows?filters=${filters}&logic=or`);
    assert.equal(response.status, 200);
    assert.deepEqual(repository.calls[0].filters, [
      { field: 'status', operator: 'equals', value: 'Delivered' },
    ]);
    assert.equal(repository.calls[0].logicOperator, 'or');
  });
});

test('rejects malformed filter JSON with a 400', async () => {
  await withServer({ repository: fakeRepository() }, async ({ url }) => {
    const response = await fetch(url + '/api/opengrid/rows?filters=%7Bnot-json');
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error, 'filters must be valid JSON');
  });
});

test('turns an invalid sort into a 400 without leaking internals', async () => {
  await withServer({ repository: fakeRepository() }, async ({ url }) => {
    const response = await fetch(url + '/api/opengrid/rows?sort=forbidden');
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error, 'Unsupported sort field: forbidden');
  });
});

test('rejects malformed and oversized AI requests', async () => {
  const ai = createAiHandler({
    apiKey: KEY,
    fetchImpl: async () => new Response('{}', { status: 200 }),
  });
  await withServer({ ai }, async ({ url }) => {
    const wrongType = await fetch(url + '/api/opengrid/ai-formula', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: 'x',
    });
    assert.equal(wrongType.status, 415);

    const invalid = await fetch(url + '/api/opengrid/ai-formula', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{',
    });
    assert.equal(invalid.status, 400);

    const huge = await fetch(url + '/api/opengrid/ai-formula', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'x'.repeat(40_000), columns: ['units'] }),
    });
    assert.equal(huge.status, 413);
    assert.doesNotMatch(await huge.text(), new RegExp(KEY));
  });
});

test('enforces the AI rate limit through the HTTP layer', async () => {
  const ai = createAiHandler({
    apiKey: KEY,
    limiter: createRateLimiter({ limit: 2, windowMs: 60_000 }),
    fetchImpl: async () =>
      new Response(
        JSON.stringify({ choices: [{ message: { content: '{"formula":"=[units]+1","explanation":"x"}' } }] }),
        { status: 200 },
      ),
  });
  await withServer({ ai }, async ({ url }) => {
    const call = () =>
      fetch(url + '/api/opengrid/ai-formula', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: 'plus one', columns: ['units'] }),
      });
    assert.equal((await call()).status, 200);
    assert.equal((await call()).status, 200);
    const blocked = await call();
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.headers.get('retry-after')) >= 1);
  });
});

test('writes rejected AI attempts to the audit chain', async () => {
  const audit = createAuditLog();
  const ai = createAiHandler({
    apiKey: KEY,
    fetchImpl: async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: '{"formula":"=[secret]+1"}' } }] }), {
        status: 200,
      }),
  });
  await withServer({ ai, audit, tokens: { 'tok-a': 'Dev' } }, async ({ url }) => {
    const rejected = await fetch(url + '/api/opengrid/ai-formula', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-a' },
      body: JSON.stringify({ prompt: 'secret margin', columns: ['units'] }),
    });
    assert.equal(rejected.status, 422);
    const entries = await audit.recent(5);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].action, 'ai.rejected');
    assert.equal(entries[0].actor, 'Dev');
    assert.equal(entries[0].context.status, 422);
    assert.deepEqual(await audit.verify(), { ok: true, checked: 1, brokenAt: null });
  });
});

test('returns audit entries and their integrity', async () => {
  const audit = createAuditLog();
  await audit.append('grid.export', { rows: 322 }, 'mira');
  await withServer({ audit, tokens: { 'tok-a': 'mira' } }, async ({ url }) => {
    const denied = await fetch(url + '/api/opengrid/audit');
    assert.equal(denied.status, 401);
    const response = await fetch(url + '/api/opengrid/audit?limit=10', {
      headers: { Authorization: 'Bearer tok-a' },
    });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.entries.length, 1);
    assert.deepEqual(body.integrity, { ok: true, checked: 1, brokenAt: null });
  });
});

test('serves static files, blocks traversal and supports HEAD', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'opengrid-static-'));
  await writeFile(path.join(root, 'index.html'), '<!doctype html><title>ok</title>', 'utf8');
  await writeFile(path.join(root, 'app.js'), 'export const ok = true;', 'utf8');
  try {
    await withServer({ staticRoot: root }, async ({ url }) => {
      const page = await fetch(url + '/');
      assert.equal(page.status, 200);
      assert.match(page.headers.get('content-type'), /text\/html/);
      assert.equal(page.headers.get('x-content-type-options'), 'nosniff');
      assert.match(await page.text(), /<title>ok<\/title>/);

      const script = await fetch(url + '/app.js');
      assert.equal(script.status, 200);
      assert.match(script.headers.get('content-type'), /text\/javascript/);

      const head = await fetch(url + '/app.js', { method: 'HEAD' });
      assert.equal(head.status, 200);
      assert.equal(await head.text(), '');

      const missing = await fetch(url + '/nope.txt');
      assert.equal(missing.status, 404);

      const traversal = await fetch(url + '/%2e%2e/%2e%2e/package.json');
      assert.equal(traversal.status, 404);

      const method = await fetch(url + '/app.js', { method: 'POST' });
      assert.equal(method.status, 405);
      assert.equal(method.headers.get('allow'), 'GET, HEAD');
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('unknown endpoints and API methods return JSON errors', async () => {
  await withServer({}, async ({ url }) => {
    const unknown = await fetch(url + '/api/opengrid/nope');
    assert.equal(unknown.status, 404);
    assert.equal((await unknown.json()).error, 'Unknown API endpoint');
    const wrong = await fetch(url + '/api/opengrid/rows', { method: 'POST' });
    assert.equal(wrong.status, 405);
    assert.equal(wrong.headers.get('allow'), 'GET');
  });
});
