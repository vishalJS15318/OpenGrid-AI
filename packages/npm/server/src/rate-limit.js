/**
 * Fixed-window rate limiter with an injectable clock.
 *
 * It is intentionally small and dependency-free: one bucket per key, swept
 * opportunistically so a hostile caller cannot grow the map without bound.
 */
export function createRateLimiter({
  limit = 20,
  windowMs = 60_000,
  maxKeys = 10_000,
  now = () => Date.now(),
} = {}) {
  const safeLimit = Math.max(1, Math.floor(limit));
  const safeWindow = Math.max(1, Math.floor(windowMs));
  const safeKeys = Math.max(1, Math.floor(maxKeys));
  const buckets = new Map();

  function evict(nowMs) {
    for (const [key, bucket] of buckets) {
      if (nowMs - bucket.start >= safeWindow) buckets.delete(key);
    }
    while (buckets.size > safeKeys) buckets.delete(buckets.keys().next().value);
  }

  function take(key = 'anonymous') {
    const at = now();
    let bucket = buckets.get(String(key));
    if (!bucket || at - bucket.start >= safeWindow) {
      bucket = { start: at, count: 0 };
      buckets.set(String(key), bucket);
    }
    bucket.count += 1;
    const allowed = bucket.count <= safeLimit;
    const retryAfterMs = allowed ? 0 : Math.max(0, safeWindow - (at - bucket.start));
    if (buckets.size > safeKeys) evict(at);
    return {
      allowed,
      remaining: Math.max(0, safeLimit - bucket.count),
      limit: safeLimit,
      retryAfterMs,
      resetMs: Math.max(0, safeWindow - (at - bucket.start)),
    };
  }

  return {
    take,
    reset(key) {
      if (key === undefined) buckets.clear();
      else buckets.delete(String(key));
    },
    size: () => buckets.size,
    evict: () => evict(now()),
    limit: safeLimit,
    windowMs: safeWindow,
  };
}

/** Standard headers for a rate-limited response. */
export function rateLimitHeaders(result) {
  return {
    'RateLimit-Limit': String(result.limit),
    'RateLimit-Remaining': String(result.remaining),
    'RateLimit-Reset': String(Math.ceil(result.resetMs / 1000)),
  };
}
