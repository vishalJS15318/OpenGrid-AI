import test from 'node:test';
import assert from 'node:assert/strict';
import { createRateLimiter, rateLimitHeaders } from '../src/rate-limit.js';

test('allows up to the limit and then blocks the same key', () => {
  let time = 1_000;
  const limiter = createRateLimiter({ limit: 3, windowMs: 10_000, now: () => time });
  assert.deepEqual(limiter.take('alice').allowed, true);
  assert.equal(limiter.take('alice').remaining, 1);
  assert.equal(limiter.take('alice').remaining, 0);
  const blocked = limiter.take('alice');
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.retryAfterMs, 10_000);
  assert.equal(limiter.take('bob').allowed, true);
});

test('resets the window after the interval and exposes reset headers', () => {
  let time = 0;
  const limiter = createRateLimiter({ limit: 1, windowMs: 1_000, now: () => time });
  assert.equal(limiter.take('a').allowed, true);
  assert.equal(limiter.take('a').allowed, false);
  time = 500;
  const headers = rateLimitHeaders(limiter.take('a'));
  assert.equal(headers['RateLimit-Remaining'], '0');
  assert.equal(headers['RateLimit-Reset'], '1');
  time = 1_000;
  assert.equal(limiter.take('a').allowed, true);
});

test('sweeps expired keys and bounds the map', () => {
  let time = 0;
  const limiter = createRateLimiter({ limit: 5, windowMs: 1_000, maxKeys: 2, now: () => time });
  limiter.take('a');
  limiter.take('b');
  limiter.take('c');
  assert.ok(limiter.size() <= 2);
  time = 1_001;
  limiter.evict();
  assert.equal(limiter.size(), 0);
});

test('clamps silly configuration and resets a single key', () => {
  const limiter = createRateLimiter({ limit: 0, windowMs: 0 });
  assert.equal(limiter.limit, 1);
  assert.equal(limiter.take('x').allowed, true);
  limiter.reset('x');
  assert.equal(limiter.take('x').allowed, true);
  limiter.reset();
  assert.equal(limiter.size(), 0);
});
