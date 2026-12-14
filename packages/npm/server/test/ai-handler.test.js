import test from 'node:test';
import assert from 'node:assert/strict';
import { createAiHandler, extractJson, HttpError } from '../src/ai-handler.js';
import { createRateLimiter } from '../src/rate-limit.js';

const KEY = 'sk-test-never-log-this';
const columns = [{ field: 'units' }, { field: 'unitPrice' }, { field: 'discountPct' }];

function reply(content) {
  return new Response(
    JSON.stringify({
      id: 'chatcmpl-test',
      choices: [{ index: 0, message: { role: 'assistant', content: String(content) } }],
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
}

function handler(overrides = {}) {
  const calls = [];
  const events = [];
  const ai = createAiHandler({
    apiKey: KEY,
    baseUrl: 'https://llm.example/v1',
    model: 'test-model',
    audit: { append: async (...event) => events.push(event) },
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return reply('{"formula":"=[units]*[unitPrice]*(1-[discountPct]/100)","explanation":"Discounted line value."}');
    },
    ...overrides,
  });
  return { ai, calls, events };
}

test('calls an OpenAI-compatible endpoint with the server-held key', async () => {
  const { ai, calls, events } = handler();
  const result = await ai.handle({ prompt: 'Apply the discount', columns, actor: 'mira' });
  assert.equal(result.formula, '=[units]*[unitPrice]*(1-[discountPct]/100)');
  assert.equal(result.explanation, 'Discounted line value.');
  assert.equal(result.model, 'test-model');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://llm.example/v1/chat/completions');
  assert.equal(calls[0].options.headers.Authorization, `Bearer ${KEY}`);
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.model, 'test-model');
  assert.equal(body.temperature, 0);
  assert.match(body.messages[0].content, /\[units\]/);
  assert.equal(body.messages[1].content, 'Apply the discount');
  assert.equal(events.length, 1);
  assert.equal(events[0][0], 'ai.formula');
  assert.equal(events[0][2], 'mira');
  assert.equal(events[0][1].formula, result.formula);
  assert.ok(!JSON.stringify(events).includes(KEY), 'audit log must not contain the provider key');
});

test('accepts an endpoint that already points at chat/completions', async () => {
  const calls = [];
  const ai = createAiHandler({
    apiKey: KEY,
    baseUrl: 'http://localhost:1234/v1/chat/completions',
    fetchImpl: async (url) => {
      calls.push(url);
      return reply('{"formula":"=[units]+1","explanation":"x"}');
    },
  });
  await ai.handle({ prompt: 'plus one', columns: ['units'] });
  assert.deepEqual(calls, ['http://localhost:1234/v1/chat/completions']);
});

test('fails closed when no key is configured', async () => {
  const ai = createAiHandler({ apiKey: '' });
  assert.equal(ai.configured, false);
  await assert.rejects(ai.handle({ prompt: 'x', columns: ['units'] }), (error) => {
    assert.ok(error instanceof HttpError);
    assert.equal(error.status, 503);
    return true;
  });
});

test('validates input before contacting the provider', async () => {
  const { ai, calls } = handler();
  await assert.rejects(ai.handle({ prompt: '', columns }), /non-empty/);
  await assert.rejects(ai.handle({ prompt: 'x', columns: [] }), /non-empty array/);
  await assert.rejects(ai.handle({ prompt: 'x', columns: ['bad name'] }), /invalid field/);
  await assert.rejects(ai.handle({ prompt: 'x', columns: ['__proto__'] }), /reserved field/);
  await assert.rejects(ai.handle({ prompt: 'x'.repeat(501), columns }), (error) => error.status === 413);
  assert.equal(calls.length, 0);
});

test('maps provider failures without leaking the key', async () => {
  const failing = createAiHandler({
    apiKey: KEY,
    fetchImpl: async () => new Response('nope', { status: 500 }),
  });
  await assert.rejects(failing.handle({ prompt: 'x', columns }), (error) => {
    assert.equal(error.status, 502);
    assert.doesNotMatch(error.message, /sk-/);
    return true;
  });

  const offline = createAiHandler({ apiKey: KEY, fetchImpl: async () => { throw new Error('ECONNREFUSED ' + KEY); } });
  await assert.rejects(offline.handle({ prompt: 'x', columns }), (error) => {
    assert.equal(error.status, 502);
    assert.ok(!error.message.includes(KEY));
    return true;
  });

  const timeout = createAiHandler({
    apiKey: KEY,
    timeoutMs: 10,
    fetchImpl: async () => {
      const error = new Error('timed out');
      error.name = 'AbortError';
      throw error;
    },
  });
  await assert.rejects(timeout.handle({ prompt: 'x', columns }), (error) => error.status === 504);
});

test('rejects model output that is not a safe JSON formula', async () => {
  const cases = [
    ['not json at all', 502],
    ['{"formula":"=[secret]+1","explanation":"x"}', 422],
    ['{"formula":"=window.alert(1)","explanation":"x"}', 422],
    ['{"formula":"=DROP(1)","explanation":"x"}', 422],
    ['{"formula":42}', 422],
  ];
  for (const [content, status] of cases) {
    const ai = createAiHandler({ apiKey: KEY, fetchImpl: async () => reply(content) });
    await assert.rejects(ai.handle({ prompt: 'x', columns: ['units'] }), (error) => {
      assert.ok(error instanceof HttpError);
      assert.equal(error.status, status);
      return true;
    });
  }
});

test('parses fenced JSON from a provider reply', () => {
  assert.deepEqual(extractJson('```json\n{"formula":"=[units]*2"}\n```'), { formula: '=[units]*2' });
  assert.deepEqual(extractJson('Sure: {"formula":"=1+1","explanation":"x"} thanks'), {
    formula: '=1+1',
    explanation: 'x',
  });
  assert.throws(() => extractJson('nothing here'), /no JSON object/);
});

test('rate limits per actor', async () => {
  let time = 0;
  const limiter = createRateLimiter({ limit: 2, windowMs: 60_000, now: () => time });
  const { ai } = handler({ limiter });
  await ai.handle({ prompt: 'a', columns, actor: 'a' });
  await ai.handle({ prompt: 'b', columns, actor: 'a' });
  await assert.rejects(ai.handle({ prompt: 'c', columns, actor: 'a' }), (error) => {
    assert.equal(error.status, 429);
    assert.equal(error.headers['Retry-After'], '60');
    return true;
  });
  await ai.handle({ prompt: 'd', columns, actor: 'b' });
  time += 60_000;
  await ai.handle({ prompt: 'e', columns, actor: 'a' });
});

test('a failed audit write does not discard a valid formula or expose the key', async () => {
  const logged = [];
  const { ai } = handler({
    audit: { append: async () => { throw new Error('disk full'); } },
    logger: { error: (...args) => logged.push(args) },
  });
  const result = await ai.handle({ prompt: 'x', columns });
  assert.ok(result.formula);
  assert.equal(logged.length, 1);
  assert.ok(!JSON.stringify(logged).includes(KEY));
});
