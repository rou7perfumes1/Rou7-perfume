import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createStorePageHandler, renderStorePageHead } from '../api/store-page.mjs';

const INDEX_HTML = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const ROOT_DIR = new URL('..', import.meta.url).pathname;

function canonicals(html) {
  return [...html.matchAll(/<link[^>]*rel="canonical"[^>]*>/g)].map(m => m[0].match(/href="([^"]*)"/)[1]);
}

async function serve(url, method = 'GET') {
  const handler = createStorePageHandler({ rootDir: ROOT_DIR });
  const res = { statusCode: 0, headers: {}, body: '', setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end(b) { this.body = b ?? ''; } };
  await handler({ method, url }, res);
  return res;
}

test('home page keeps its own canonical', () => {
  assert.deepEqual(canonicals(INDEX_HTML), ['https://rou7-perfumes.vercel.app/']);
  assert.equal(renderStorePageHead(INDEX_HTML, 'brands'), INDEX_HTML);
  assert.equal(renderStorePageHead(INDEX_HTML, null), INDEX_HTML);
});

for (const page of ['shop', 'reviews']) {
  test(`/${page} server HTML has exactly one canonical pointing at itself`, async () => {
    const res = await serve(`/api/store-page?page=${page}`);
    assert.equal(res.statusCode, 200);
    assert.match(res.headers['content-type'], /text\/html/);
    assert.deepEqual(canonicals(res.body), [`https://rou7-perfumes.vercel.app/${page}`]);
    assert.match(res.body, new RegExp(`<meta property="og:url" content="https://rou7-perfumes.vercel.app/${page}">`));
  });
}

test('unknown page falls back to the unchanged home HTML; POST is refused', async () => {
  assert.equal((await serve('/api/store-page?page=evil')).body, INDEX_HTML);
  assert.equal((await serve('/api/store-page?page=shop', 'POST')).statusCode, 405);
});

test('vercel bundles index.html with the store-page function', () => {
  const vercel = JSON.parse(fs.readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  assert.equal(vercel.functions['api/store-page.mjs'].includeFiles, 'index.html');
});
