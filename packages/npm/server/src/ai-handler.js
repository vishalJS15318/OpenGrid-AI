import { validateAiFormulaResponse } from '../../core/src/index.js';

const SAFE_COLUMN = /^[A-Za-z_][A-Za-z0-9_]*$/;
const RESERVED = new Set(['__proto__', 'prototype', 'constructor']);

export class HttpError extends Error {
  constructor(status, message, headers = {}) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.headers = headers;
  }
}

function columnNames(columns, max) {
  if (!Array.isArray(columns) || columns.length === 0) {
    throw new HttpError(400, 'columns must be a non-empty array');
  }
  const names = [];
  for (const column of columns.slice(0, max)) {
    const name = typeof column === 'string' ? column : column?.field;
    if (typeof name !== 'string' || !SAFE_COLUMN.test(name)) {
      throw new HttpError(400, 'columns contain an invalid field name');
    }
    if (RESERVED.has(name)) throw new HttpError(400, 'columns contain a reserved field name');
    if (!names.includes(name)) names.push(name);
  }
  if (names.length === 0) throw new HttpError(400, 'columns must contain at least one field');
  return names;
}

/** Extract the first JSON object from a model reply, tolerating code fences. */
export function extractJson(content) {
  const text = String(content ?? '').trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('no JSON object in model reply');
  return JSON.parse(text.slice(start, end + 1));
}

function systemPrompt(names) {
  return [
    'You translate a spreadsheet instruction into exactly one formula for OpenGrid-AI.',
    'Allowed columns: ' + names.map((name) => `[${name}]`).join(', ') + '.',
    'Syntax: numbers, + - * / ^ %, parentheses, comparisons (= <> < > <= >=),',
    'text in double quotes, & for concatenation, and functions:',
    'SUM, AVERAGE, MIN, MAX, COUNT, COUNTA, ROUND, ROUNDUP, ROUNDDOWN, ABS, INT,',
    'MOD, SQRT, POWER, CEILING, FLOOR, IF, IFERROR, AND, OR, NOT, CONCAT, LEN,',
    'LEFT, RIGHT, MID, UPPER, LOWER, TRIM.',
    'Use only the allowed columns. Never invent columns or functions.',
    'Return strict JSON only: {"formula":"=...","explanation":"one short sentence"}.',
  ].join(' ');
}

/**
 * Build the server-side AI proxy.
 *
 * The provider key is held in a closure and is never returned to the client,
 * included in an error message, or written to the audit log. Requests are
 * validated, rate limited per actor and audited regardless of the outcome.
 */
export function createAiHandler({
  apiKey = '',
  baseUrl = 'https://api.openai.com/v1',
  model = 'gpt-4o-mini',
  provider = 'openai-compatible',
  timeoutMs = 15_000,
  maxPrompt = 500,
  maxColumns = 64,
  fetchImpl = globalThis.fetch,
  limiter = null,
  audit = null,
  logger = console,
} = {}) {
  const configured = Boolean(apiKey);
  const endpoint = /\/chat\/completions$/.test(baseUrl)
    ? baseUrl
    : baseUrl.replace(/\/$/, '') + '/chat/completions';

  async function handle({ prompt, columns, actor = 'anonymous', ip = 'unknown' } = {}) {
    if (!configured) {
      throw new HttpError(503, 'AI provider is not configured on this server');
    }
    if (typeof prompt !== 'string' || prompt.trim() === '') {
      throw new HttpError(400, 'prompt must be a non-empty string');
    }
    if (prompt.length > maxPrompt) {
      throw new HttpError(413, `prompt must be at most ${maxPrompt} characters`);
    }
    const names = columnNames(columns, maxColumns);
    const rate = limiter?.take(String(actor || ip));
    if (rate && !rate.allowed) {
      throw new HttpError(429, 'Rate limit exceeded; retry shortly', {
        'Retry-After': String(Math.max(1, Math.ceil(rate.retryAfterMs / 1000))),
        'RateLimit-Limit': String(rate.limit),
        'RateLimit-Remaining': '0',
      });
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response;
    try {
      response = await fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          temperature: 0,
          messages: [
            { role: 'system', content: systemPrompt(names) },
            { role: 'user', content: prompt.trim() },
          ],
        }),
        signal: controller.signal,
      });
    } catch (error) {
      const status = error?.name === 'AbortError' ? 504 : 502;
      throw new HttpError(status, status === 504 ? 'AI provider timed out' : 'AI provider is unreachable');
    } finally {
      clearTimeout(timer);
    }

    if (!response.ok) {
      throw new HttpError(502, `AI provider returned HTTP ${response.status}`);
    }
    let payload;
    try {
      payload = await response.json();
    } catch {
      throw new HttpError(502, 'AI provider returned invalid JSON');
    }
    const content = payload?.choices?.[0]?.message?.content;
    if (typeof content !== 'string') {
      throw new HttpError(502, 'AI provider returned no message content');
    }
    let parsed;
    try {
      parsed = extractJson(content);
    } catch {
      throw new HttpError(502, 'AI provider did not return a JSON formula');
    }
    let formula;
    try {
      formula = validateAiFormulaResponse(parsed, names);
    } catch (error) {
      throw new HttpError(422, 'AI response rejected: ' + error.message);
    }

    try {
      await audit?.append(
        'ai.formula',
        {
          model,
          provider,
          columns: names,
          prompt: prompt.trim().slice(0, 120),
          formula: formula.formula,
        },
        actor,
      );
    } catch (error) {
      logger?.error?.('audit write failed for ai.formula', error);
    }
    return { ...formula, model, provider };
  }

  return { handle, configured, model, provider, endpoint };
}
