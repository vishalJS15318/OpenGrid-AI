import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const htmlDir = path.join(root, 'html');
const jsDir = path.join(htmlDir, 'js');

async function htmlPages() {
  const names = (await readdir(htmlDir)).filter((name) => name.endsWith('.html'));
  return Promise.all(
    names.map(async (name) => ({ name, source: await readFile(path.join(htmlDir, name), 'utf8') })),
  );
}

function localReferences(source) {
  const references = [];
  for (const match of source.matchAll(/(?:src|href)="([^"]+)"/g)) {
    const value = match[1];
    if (/^(https?:|mailto:|#)/.test(value) || value.startsWith('?')) continue;
    references.push(value.split('?')[0]);
  }
  return references;
}

test('every local asset referenced by an example page exists', async () => {
  const pages = await htmlPages();
  assert.ok(pages.length >= 9, 'expected the example gallery pages');
  for (const page of pages) {
    for (const reference of localReferences(page.source)) {
      const resolved = path.resolve(htmlDir, reference);
      const info = await stat(resolved).catch(() => null);
      assert.ok(info?.isFile(), `${page.name} references missing asset ${reference}`);
    }
  }
});

test('every page has language, viewport, title and a navigation path', async () => {
  for (const page of await htmlPages()) {
    assert.match(page.source, /<html lang="en">/, `${page.name} is missing lang="en"`);
    assert.match(page.source, /name="viewport"/, `${page.name} is missing a viewport`);
    assert.match(page.source, /<title>[^<]+<\/title>/, `${page.name} is missing a title`);
    if (page.name !== 'index.html') assert.match(page.source, /href="index\.html"/, `${page.name} is missing a back link`);
  }
});

test('index gallery links to every demo page', async () => {
  const index = await readFile(path.join(htmlDir, 'index.html'), 'utf8');
  const pages = (await readdir(htmlDir)).filter((name) => name.endsWith('.html') && name !== 'index.html');
  for (const page of pages) assert.ok(index.includes(`href="${page}"`), `gallery does not link ${page}`);
});

test('example scripts avoid HTML injection sinks', async () => {
  const files = (await readdir(jsDir)).filter((name) => name.endsWith('.js'));
  assert.ok(files.length >= 8);
  for (const file of files) {
    const source = await readFile(path.join(jsDir, file), 'utf8');
    for (const sink of ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'document.write', 'new Function', 'eval(']) {
      assert.ok(!source.includes(sink), `${file} uses unsafe sink ${sink}`);
    }
  }
});

test('example scripts import the shared core and dataset', async () => {
  const files = (await readdir(jsDir)).filter((name) => name.endsWith('.js') && name !== 'ui.js');
  for (const file of files) {
    const source = await readFile(path.join(jsDir, file), 'utf8');
    const usesCore = source.includes('packages/npm/core/src/index.js');
    const usesData = source.includes('../../data/orders.js');
    assert.ok(usesCore || usesData, `${file} does not import the core library or shared dataset`);
  }
});

test('shared datasets exist for both JavaScript and PHP examples', async () => {
  for (const file of ['orders.js', 'orders.php']) {
    const source = await readFile(path.join(root, 'data', file), 'utf8');
    assert.ok(source.length > 2000, `${file} looks empty`);
  }
  const php = await readFile(path.join(root, 'php', 'index.php'), 'utf8');
  assert.ok(php.includes("require_once __DIR__ . '/../data/orders.php'"));
  assert.ok(php.includes('opengrid_demo_orders()'));
  assert.ok(php.includes('opengrid_demo_columns()'));
});
