import { createHash } from 'node:crypto';
import { appendFile, mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';

export const GENESIS_HASH = '0'.repeat(64);

/** JSON with recursive key ordering, so a hash does not depend on key order. */
export function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']';
  const keys = Object.keys(value).sort();
  return '{' + keys.map((key) => JSON.stringify(key) + ':' + stableStringify(value[key])).join(',') + '}';
}

export function hashEntry(entry) {
  const { hash, ...payload } = entry;
  return createHash('sha256').update(stableStringify(payload)).digest('hex');
}

/**
 * Append-only audit log with a SHA-256 hash chain.
 *
 * Every record commits to the previous record's hash, so silently editing or
 * reordering a record invalidates the chain. The chain detects tampering; it
 * cannot prevent truncation, so production deployments should ship records to
 * an append-only or off-host sink as well.
 */
export function createAuditLog({
  file = null,
  now = () => new Date().toISOString(),
} = {}) {
  let entries = [];
  let writing = Promise.resolve();

  const ready = (async () => {
    if (!file) return;
    try {
      const text = await readFile(file, 'utf8');
      entries = text
        .split('\n')
        .filter((line) => line.trim() !== '')
        .map((line) => JSON.parse(line));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      await mkdir(path.dirname(file), { recursive: true });
    }
  })();

  function append(action, context = {}, actor = 'anonymous') {
    const job = writing.then(async () => {
      await ready;
      const previous = entries.at(-1);
      const entry = {
        seq: entries.length + 1,
        at: now(),
        actor: String(actor ?? 'anonymous').slice(0, 120),
        action: String(action).slice(0, 120),
        context,
        prevHash: previous ? previous.hash : GENESIS_HASH,
      };
      entry.hash = hashEntry(entry);
      entries.push(entry);
      if (file) await appendFile(file, JSON.stringify(entry) + '\n', 'utf8');
      return entry;
    });
    // Keep the chain usable after a failed write without hiding the failure
    // from the caller: the caller still receives the rejected promise.
    writing = job.catch(() => {});
    return job;
  }

  async function recent(limit = 50) {
    await ready;
    await writing;
    const size = Math.max(1, Math.min(500, Number(limit) || 50));
    return entries.slice(-size).map((entry) => structuredClone(entry));
  }

  async function verify() {
    await ready;
    await writing;
    let previousHash = GENESIS_HASH;
    for (let index = 0; index < entries.length; index += 1) {
      const entry = entries[index];
      if (entry.seq !== index + 1 || entry.prevHash !== previousHash || entry.hash !== hashEntry(entry)) {
        return { ok: false, checked: entries.length, brokenAt: index + 1 };
      }
      previousHash = entry.hash;
    }
    return { ok: true, checked: entries.length, brokenAt: null };
  }

  return { append, recent, verify, file, count: () => entries.length };
}
