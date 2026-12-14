#!/usr/bin/env node
/**
 * Cross-platform `php -l` over every tracked PHP file.
 *
 * CI fails when any PHP file has a syntax error, including the Laravel
 * adapter, which the monorepo cannot boot without a host application.
 */
import { spawnSync } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';

const roots = ['packages/php', 'examples/php'];
const files = [];

function walk(directory) {
  for (const entry of readdirSync(directory)) {
    if (entry === 'vendor' || entry === 'node_modules') continue;
    const full = path.join(directory, entry);
    const stats = statSync(full);
    if (stats.isDirectory()) walk(full);
    else if (entry.endsWith('.php')) files.push(full);
  }
}

for (const root of roots) {
  try {
    walk(root);
  } catch {
    // Directory is optional in a partial checkout.
  }
}

const php = process.env.PHP_BINARY || 'php';
let failures = 0;
for (const file of files) {
  const result = spawnSync(php, ['-l', file], { encoding: 'utf8' });
  if (result.error) {
    console.error(`Unable to run ${php}: ${result.error.message}`);
    process.exit(1);
  }
  if (result.status !== 0) {
    failures += 1;
    console.error(`FAIL ${file}`);
    console.error((result.stdout || '') + (result.stderr || ''));
  }
}

console.log(`${failures === 0 ? 'PASS' : 'FAIL'} — ${files.length} PHP files checked, ${failures} failing`);
process.exit(failures === 0 ? 0 : 1);
