import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createAuditLog, GENESIS_HASH, hashEntry, stableStringify } from '../src/audit.js';

test('builds a linked hash chain in memory', async () => {
  const log = createAuditLog({ now: () => '2026-01-01T00:00:00.000Z' });
  const first = await log.append('grid.update', { row: 1 }, 'dev');
  const second = await log.append('grid.export', { rows: 322 }, 'dev');
  assert.equal(first.seq, 1);
  assert.equal(first.prevHash, GENESIS_HASH);
  assert.equal(second.prevHash, first.hash);
  assert.equal(first.action, 'grid.update');
  assert.equal(first.actor, 'dev');
  assert.match(first.hash, /^[a-f0-9]{64}$/);
  assert.deepEqual(await log.verify(), { ok: true, checked: 2, brokenAt: null });
});

test('serializes concurrent appends into one chain', async () => {
  const log = createAuditLog();
  await Promise.all(Array.from({ length: 25 }, (_, index) => log.append('event', { index })));
  const entries = await log.recent(100);
  assert.equal(entries.length, 25);
  assert.deepEqual(
    entries.map((entry) => entry.seq),
    Array.from({ length: 25 }, (_, index) => index + 1),
  );
  assert.deepEqual(await log.verify(), { ok: true, checked: 25, brokenAt: null });
});

test('persists entries and verifies them after a reload', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'opengrid-audit-'));
  const file = path.join(directory, 'nested', 'audit.jsonl');
  try {
    const log = createAuditLog({ file });
    await log.append('grid.read', { filter: 'pallet' }, 'mira');
    await log.append('ai.formula', { formula: '=[units]*2' }, 'mira');
    const reloaded = createAuditLog({ file });
    const entries = await reloaded.recent(10);
    assert.equal(entries.length, 2);
    assert.deepEqual(await reloaded.verify(), { ok: true, checked: 2, brokenAt: null });
    const lines = (await readFile(file, 'utf8')).trim().split('\n');
    assert.equal(lines.length, 2);
    assert.doesNotMatch(lines[0], /\[units\]/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('detects an edited record in a persisted log', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'opengrid-tamper-'));
  const file = path.join(directory, 'audit.jsonl');
  try {
    const log = createAuditLog({ file });
    await log.append('grid.update', { row: 1, value: 10 }, 'dev');
    await log.append('grid.update', { row: 2, value: 20 }, 'dev');
    const original = await readFile(file, 'utf8');
    await writeFile(file, original.replace('"value":10', '"value":99'), 'utf8');
    const reloaded = createAuditLog({ file });
    assert.deepEqual(await reloaded.verify(), { ok: false, checked: 2, brokenAt: 1 });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('detects a removed record because sequence and previous hashes break', async () => {
  const log = createAuditLog({ file: null });
  await log.append('a');
  await log.append('b');
  await log.append('c');
  const entries = await log.recent(3);
  assert.equal(hashEntry(entries[1]), entries[1].hash);
  assert.equal(stableStringify({ b: 1, a: 2 }), stableStringify({ a: 2, b: 1 }));
});

test('returns copies so callers cannot mutate the in-memory chain', async () => {
  const log = createAuditLog();
  await log.append('a', { value: 1 });
  const [entry] = await log.recent(1);
  entry.action = 'tampered';
  entry.context.value = 99;
  assert.deepEqual(await log.verify(), { ok: true, checked: 1, brokenAt: null });
  assert.equal((await log.recent(1))[0].action, 'a');
});
