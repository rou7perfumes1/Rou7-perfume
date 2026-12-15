import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import utils from '../utils.js';
import { createProductPageHandler, renderProductHead } from '../api/product-page.mjs';
import { buildSitemapXml, createSitemapHandler } from '../api/sitemap.mjs';
import { createStorePageHandler, renderStorePageHead } from '../api/store-page.mjs';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PRODUCT_HTML = fs.readFileSync(path.join(ROOT_DIR, 'product.html'), 'utf8');

const SPANISH = { id: 'a44cc91d-55ca-4a3c-aa1c-e1f8b791155f', name: 'سبانش توباكو', latin: 'Spanish Tobacco', price: 1500, in_stock: true, image_url: 'https://qnqawxaktgbxewhwiikr.supabase.co/storage/v1/object/public/p/spanish.png', notes: JSON.stringify({ desc: 'تبغ <دافئ> وفانيليا' }), updated_at: '2026-12-01T10:00:00Z' };
const FRANKEL = { id: 'e564f7d9-3a9d-4a76-a923-5ac587406367', name: 'بيتش افترنون', latin: 'Frankel Beach Afternoon by Assaf | 200ml', price: 900, in_stock: true };
const ARABIC_ONLY = { id: 'df128707-72f2-46c4-9e0f-673b11fcdc2e', name: 'اسرار', latin: null, price: 700, in_stock: false };
const TWIN = { id: 'f0000000-0000-4000-8000-000000000000', name: 'سبانش توباكو ٢', latin: 'Spanish Tobacco', price: 1600, in_stock: true };
const CATALOG = [SPANISH, FRANKEL, ARABIC_ONLY, TWIN];

test('slugifyProductName makes short ASCII slugs from the Latin name', () => {
  assert.equal(utils.slugifyProductName('Spanish Tobacco'), 'spanish-tobacco');
  assert.equal(utils.slugifyProductName('Brazilian Tobacco 100 Ml | IBRAQ'), 'brazilian-tobacco-100-ml');
  assert.equal(utils.slugifyProductName("SUPREMACY COLLECTOR'S EDITION"), 'supremacy-collectors-edition');
  assert.equal(utils.slugifyProductName("La'dor Bakhur Classic"), 'lador-bakhur-classic');
  assert.equal(utils.slugifyProductName('Matière Première'), 'matiere-premiere');
  assert.equal(utils.slugifyProductName('Musk Collection  20ML'), 'musk-collection-20ml');
  assert.equal(utils.slugifyProductName('اسرار'), '');
  assert.equal(utils.slugifyProductName(null), '');
});

test('productPath is unique across the catalog and stable for repeated names', () => {
  assert.equal(utils.productPath(SPANISH, CATALOG), '/perfume/spanish-tobacco');
  assert.equal(utils.productPath(FRANKEL, CATALOG), '/perfume/frankel-beach-afternoon-by-assaf');
  assert.equal(utils.productPath(ARABIC_ONLY, CATALOG), `/perfume/${ARABIC_ONLY.id}`);
  assert.equal(utils.productPath(TWIN, CATALOG), '/perfume/spanish-tobacco-f0000000');
  // The lower id keeps the plain slug whatever the catalog order.
  assert.equal(utils.productPath(SPANISH, [...CATALOG].reverse()), '/perfume/spanish-tobacco');
});

test('findProductBySlug resolves slugs and old ids, and nothing else', () => {
  assert.equal(utils.findProductBySlug(CATALOG, 'spanish-tobacco'), SPANISH);
  assert.equal(utils.findProductBySlug(CATALOG, 'Spanish-Tobacco'), SPANISH);
  assert.equal(utils.findProductBySlug(CATALOG, 'spanish-tobacco-f0000000'), TWIN);
  assert.equal(utils.findProductBySlug(CATALOG, SPANISH.id), SPANISH);
  assert.equal(utils.findProductBySlug(CATALOG, SPANISH.id.toUpperCase()), SPANISH);
  assert.equal(utils.findProductBySlug(CATALOG, 'no-such-perfume'), null);
  assert.equal(utils.findProductBySlug(CATALOG, ''), null);
  assert.equal(utils.findProductBySlug(CATALOG, '%E0%A4%A'), null);
});

test('store sections read from clean paths and from old ?page= links', () => {
  assert.equal(utils.storePageFromLocation('/', ''), 'home');
  assert.equal(utils.storePageFromLocation('/shop', '?category=men'), 'shop');
  assert.equal(utils.storePageFromLocation('/brands/', ''), 'brands');
  assert.equal(utils.storePageFromLocation('/index.html', '?page=policies'), 'policies');
  assert.equal(utils.storePageFromLocation('/index.html', '?page=evil'), 'home');
  assert.equal(utils.storePageFromLocation('/perfume/spanish-tobacco', ''), 'product');
  assert.equal(utils.storePageFromLocation('/product.html', '?id=1'), 'product');
  assert.equal(utils.storePagePath('checkout'), '/checkout');
  assert.equal(utils.storePagePath('home'), '/');
  assert.equal(utils.productSlugFromPath('/perfume/spanish-tobacco/'), 'spanish-tobacco');
  assert.equal(utils.productSlugFromPath('/perfume/a/b'), '');
});

function fakeSupabase({ catalog = CATALOG, fail = false, reviews = null, reviewsFail = false } = {}) {
  const calls = [];
  const fetchImpl = async (url, options) => {
    const name = String(url).split('/rpc/')[1];
    calls.push(name);
    if (fail) return { ok: false, status: 503, body: null };
    if (name === 'get_product_reviews' && reviewsFail) return { ok: false, status: 500, body: null };
    const body = name === 'get_public_catalog'
      ? [{ id: 'x', name: '__system_brands__' }, ...catalog]
      : name === 'get_product_reviews'
        ? (reviews || { count: 0, average: null, reviews: [] })
        : { found: true, data: {} };
    assert.equal(JSON.parse(options.body) !== null, true);
    return { ok: true, status: 200, json: async () => body };
  };
  return { fetchImpl, calls };
}

function fakeResponse() {
  return {
    statusCode: 0,
    headers: {},
    body: '',
    setHeader(key, value) { this.headers[key.toLowerCase()] = value; },
    end(body) { this.body = body ?? ''; },
  };
}

async function requestProductPage(url, options = {}) {
  const handler = createProductPageHandler({ fetchImpl: fakeSupabase(options).fetchImpl, rootDir: ROOT_DIR });
  const res = fakeResponse();
  await handler({ method: options.method || 'GET', url }, res);
  return res;
}

test('/perfume/<slug> serves product.html with that perfume\'s title, canonical and JSON-LD', async () => {
  const res = await requestProductPage('/api/product-page?slug=spanish-tobacco');
  assert.equal(res.statusCode, 200);
  assert.match(res.headers['content-type'], /text\/html/);
  assert.match(res.headers['cache-control'], /s-maxage=300/);
  assert.match(res.body, /<base href="\/">/);
  assert.match(res.body, /<title id="pageTitle">سبانش توباكو \| Spanish Tobacco — رُوح \| Rou7 Perfume<\/title>/);
  assert.match(res.body, /<link rel="canonical" id="canonicalLink" href="https:\/\/rou7-perfumes\.vercel\.app\/perfume\/spanish-tobacco">/);
  assert.match(res.body, /<meta property="og:url" content="https:\/\/rou7-perfumes\.vercel\.app\/perfume\/spanish-tobacco">/);
  assert.match(res.body, /<meta name="description" content="تبغ &lt;دافئ&gt; وفانيليا">/);
  assert.match(res.body, /<meta property="og:image" content="https:\/\/qnqawxaktgbxewhwiikr\.supabase\.co\/storage\/v1\/object\/public\/p\/spanish\.png">/);
  const ld = JSON.parse(res.body.match(/<script id="productJsonLd" type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  assert.equal(ld.offers.price, '1500');
  assert.equal(ld.offers.url, 'https://rou7-perfumes.vercel.app/perfume/spanish-tobacco');
  assert.equal(ld.offers.availability, 'https://schema.org/InStock');
  assert.equal(ld.description, 'تبغ <دافئ> وفانيليا');
  // "<" inside the JSON-LD is escaped, so a product text can never close the script tag.
  assert.doesNotMatch(res.body.match(/<script id="productJsonLd"[^>]*>([\s\S]*?)<\/script>/)[1], /</);
});

test('product pages carry star ratings from approved reviews word for word, a breadcrumb and a server-written h1', async () => {
  const reviews = { count: 2, average: 4.5, reviews: [
    { author_name: 'منى', rating: 5, body: 'ريحته تجنن وثابت طول اليوم', created_at: '2026-12-10T09:00:00Z', verified: true },
    { author_name: 'أحمد', rating: 4, body: 'حلو جداً', created_at: '2026-12-09T09:00:00Z', verified: true },
  ] };
  const res = await requestProductPage('/api/product-page?slug=spanish-tobacco', { reviews });
  const ld = JSON.parse(res.body.match(/<script id="productJsonLd" type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  assert.deepEqual(ld.aggregateRating, { '@type': 'AggregateRating', ratingValue: '4.5', reviewCount: '2', bestRating: '5', worstRating: '1' });
  assert.equal(ld.review.length, 2);
  assert.equal(ld.review[0].reviewBody, 'ريحته تجنن وثابت طول اليوم');
  assert.equal(ld.review[0].author.name, 'منى');
  assert.equal(ld.review[0].datePublished, '2026-12-10');
  assert.equal(ld.offers.itemCondition, 'https://schema.org/NewCondition');
  const crumbs = JSON.parse(res.body.match(/<script id="breadcrumbJsonLd" type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  assert.deepEqual(crumbs.itemListElement.map(i => i.item), ['https://rou7-perfumes.vercel.app/', 'https://rou7-perfumes.vercel.app/shop', 'https://rou7-perfumes.vercel.app/perfume/spanish-tobacco']);
  assert.match(res.body, /<h1 class="prod-main-title" id="prodMainTitle">سبانش توباكو<\/h1>/);

  const none = await requestProductPage('/api/product-page?slug=spanish-tobacco');
  assert.doesNotMatch(none.body, /aggregateRating/);
  const down = await requestProductPage('/api/product-page?slug=spanish-tobacco', { reviewsFail: true });
  assert.equal(down.statusCode, 200);
  assert.doesNotMatch(down.body, /aggregateRating/);
});

test('store sections get their own search title, description and canonical from the server', async () => {
  const INDEX_HTML = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
  const handler = createStorePageHandler({ rootDir: ROOT_DIR });
  for (const page of ['shop', 'brands', 'about', 'policies']) {
    const res = fakeResponse();
    await handler({ method: 'GET', url: `/api/store-page?page=${page}&brand=x` }, res);
    assert.equal(res.statusCode, 200);
    const seo = utils.storePageSeo(page, 'ar');
    assert.ok(res.body.includes(`<title>${seo.title}</title>`), page);
    assert.ok(res.body.includes(`<meta name="description" content="${seo.description}">`), page);
    assert.ok(res.body.includes(`<link rel="canonical" id="canonicalLink" href="https://rou7-perfumes.vercel.app/${page}">`), page);
    assert.ok(res.body.includes(`<meta property="og:url" content="https://rou7-perfumes.vercel.app/${page}">`), page);
  }
  const home = fakeResponse();
  await handler({ method: 'GET', url: '/api/store-page?page=checkout' }, home);
  assert.equal(home.body, INDEX_HTML);
  assert.equal(renderStorePageHead(INDEX_HTML, 'product'), INDEX_HTML);
  const homeSeo = utils.storePageSeo('home');
  assert.ok(INDEX_HTML.includes(`<title>${homeSeo.title}</title>`));
  assert.ok(INDEX_HTML.includes(`<meta name="description" content="${homeSeo.description}">`));
  assert.equal(utils.storePageSeo('checkout'), null);
  assert.match(utils.storePageSeo('shop', 'en').title, /Rou7/);
  const storeLd = JSON.parse(INDEX_HTML.match(/<script id="storeJsonLd" type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  assert.deepEqual(storeLd['@graph'].map(n => n['@type']), ['OnlineStore', 'WebSite']);
});

test('old id links and changed slugs move permanently to the current slug, keeping tracking params', async () => {
  const byId = await requestProductPage(`/api/product-page?slug=${SPANISH.id}&id=${SPANISH.id}&utm_source=wa&fbclid=abc`);
  assert.equal(byId.statusCode, 301);
  assert.equal(byId.headers.location, '/perfume/spanish-tobacco?utm_source=wa&fbclid=abc');

  const upper = await requestProductPage('/api/product-page?slug=Spanish-Tobacco');
  assert.equal(upper.statusCode, 301);
  assert.equal(upper.headers.location, '/perfume/spanish-tobacco');

  const arabicOnly = await requestProductPage(`/api/product-page?slug=${ARABIC_ONLY.id}`);
  assert.equal(arabicOnly.statusCode, 200);
  assert.match(arabicOnly.body, /"availability":"https:\/\/schema\.org\/OutOfStock"/);
});

test('an unknown slug is a 404 that is not indexed; a catalog outage still serves the page', async () => {
  const missing = await requestProductPage('/api/product-page?slug=no-such-perfume');
  assert.equal(missing.statusCode, 404);
  assert.equal(missing.headers['x-robots-tag'], 'noindex');
  assert.match(missing.body, /<meta name="robots" content="noindex">/);

  const outage = await requestProductPage('/api/product-page?slug=spanish-tobacco', { fail: true });
  assert.equal(outage.statusCode, 200);
  assert.equal(outage.body, PRODUCT_HTML);
  assert.match(outage.headers['cache-control'], /s-maxage=30\b/);

  const head = await requestProductPage('/api/product-page?slug=spanish-tobacco', { method: 'HEAD' });
  assert.equal(head.statusCode, 200);
  assert.equal(head.body, '');

  const post = await requestProductPage('/api/product-page?slug=spanish-tobacco', { method: 'POST' });
  assert.equal(post.statusCode, 405);
});

test('renderProductHead replaces every SEO tag product.html carries', () => {
  const html = renderProductHead(PRODUCT_HTML, { product: FRANKEL, catalog: CATALOG });
  assert.doesNotMatch(html, /https:\/\/rou7-perfumes\.vercel\.app\/product\.html/);
  assert.doesNotMatch(html, /"price": "0"/);
  assert.match(html, /<meta name="twitter:title" content="بيتش افترنون \| Frankel Beach Afternoon by Assaf \| 200ml — رُوح \| Rou7 Perfume">/);
});

test('sitemap lists the clean sections and one /perfume/ URL per perfume', async () => {
  const xml = buildSitemapXml(CATALOG);
  const linked = buildSitemapXml([{ ...SPANISH, image_url: 'https://fimgs.net/mdimg/perfume-thumbs/x.webp' }]);
  assert.doesNotMatch(linked, /fimgs\.net|image:image>/);
  assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8"\?>\n<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9" xmlns:image="http:\/\/www\.google\.com\/schemas\/sitemap-image\/1\.1">/);
  for (const loc of ['/', '/shop', '/brands', '/about', '/policies', '/perfume/spanish-tobacco', '/perfume/spanish-tobacco-f0000000', '/perfume/frankel-beach-afternoon-by-assaf', `/perfume/${ARABIC_ONLY.id}`]) {
    assert.ok(xml.includes(`<loc>https://rou7-perfumes.vercel.app${loc}</loc>`), loc);
  }
  assert.doesNotMatch(xml, /product\.html|page=|checkout/);
  assert.match(xml, /<lastmod>2026-12-01<\/lastmod>/);
  assert.match(xml, /<image:image><image:loc>https:\/\/qnqawxaktgbxewhwiikr\.supabase\.co\/storage\/v1\/object\/public\/p\/spanish\.png<\/image:loc><\/image:image>/);

  const res = fakeResponse();
  await createSitemapHandler({ fetchImpl: fakeSupabase().fetchImpl })({ method: 'GET', url: '/api/sitemap' }, res);
  assert.equal(res.statusCode, 200);
  assert.match(res.headers['content-type'], /application\/xml/);
  assert.doesNotMatch(res.body, /__system_/);

  const down = fakeResponse();
  await createSitemapHandler({ fetchImpl: fakeSupabase({ fail: true }).fetchImpl })({ method: 'GET', url: '/api/sitemap' }, down);
  assert.equal(down.statusCode, 503);
});

test('vercel.json sends old links permanently to the clean addresses', () => {
  const vercel = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'vercel.json'), 'utf8'));
  const productRedirect = vercel.redirects.find(r => r.source === '/product.html');
  assert.equal(productRedirect.destination, '/perfume/:id');
  assert.equal(productRedirect.permanent, true);
  assert.equal(productRedirect.has[0].key, 'id');
  for (const source of ['/', '/index.html']) {
    const redirect = vercel.redirects.find(r => r.source === source);
    assert.equal(redirect.destination, '/:page');
    assert.equal(redirect.permanent, true);
    assert.match(redirect.has[0].value, /\(\?<page>shop\|brands\|about\|policies\|checkout\)/);
  }
});

test('store links use the clean addresses', () => {
  for (const file of ['app.js', 'product.js', 'product.html', 'server/meta-config.mjs', 'store-navigation.js', 'store-layout.js', 'store-reviews.js', 'index.html', 'account.html', 'api/meta-catalog.mjs']) {
    const source = fs.readFileSync(path.join(ROOT_DIR, file), 'utf8');
    assert.doesNotMatch(source, /product\.html\?id=/, file);
    assert.doesNotMatch(source, /index\.html\?page=/, file);
  }
});
