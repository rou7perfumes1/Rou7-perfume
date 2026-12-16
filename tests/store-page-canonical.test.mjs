import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import utils from '../utils.js';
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
    const seo = utils.storePageSeo(page, 'ar');
    const one = (re) => assert.equal((res.body.match(re) || []).length, 1, String(re));
    one(/<title>[^<]*<\/title>/g);
    one(/<meta name="description"[^>]*>/g);
    assert.ok(res.body.includes(`<title>${seo.title}</title>`));
    assert.ok(res.body.includes(`<meta name="description" content="${seo.description}">`));
    assert.ok(res.body.includes(`<meta property="og:title" content="${seo.title}">`));
    assert.ok(res.body.includes(`<meta name="twitter:description" content="${seo.description}">`));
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

test('shop, reviews and home all have different titles and descriptions', () => {
  const home = { title: INDEX_HTML.match(/<title>([^<]*)</)[1], description: INDEX_HTML.match(/name="description" content="([^"]*)"/)[1] };
  const all = [home, utils.storePageSeo('shop'), utils.storePageSeo('reviews'), utils.storePageSeo('shop', 'en'), utils.storePageSeo('reviews', 'en')];
  assert.equal(new Set(all.map(x => x.title)).size, all.length);
  assert.equal(new Set(all.map(x => x.description)).size, all.length);
  assert.equal(utils.storePageSeo('brands'), null);
  assert.equal(utils.storePageSeo('__proto__'), null);
});
