import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import sharp from 'sharp';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { computeProductPrice } = require('../utils.js');
const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('og-cover.jpg exists at assets/branding/og-cover.jpg and measures 1200x630 JPEG', async () => {
  const ogPath = path.join(ROOT_DIR, 'assets', 'branding', 'og-cover.jpg');
  assert.equal(fs.existsSync(ogPath), true);
  const meta = await sharp(ogPath).metadata();
  assert.equal(meta.format, 'jpeg');
  assert.equal(meta.width, 1200);
  assert.equal(meta.height, 630);
});

test('index.html and product.html declare complete OG/Twitter tags with absolute URLs and canonical links', () => {
  for (const [fileName, expectedUrl] of [
    ['index.html', 'https://rou7-perfumes.vercel.app/'],
    ['product.html', 'https://rou7-perfumes.vercel.app/product.html'],
  ]) {
    const html = fs.readFileSync(path.join(ROOT_DIR, fileName), 'utf8');
    assert.match(html, new RegExp(`<link rel="canonical"[^>]*href="${expectedUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`));
    assert.match(html, /<meta property="og:title" content="[^"]+">/);
    assert.match(html, /<meta property="og:description" content="[^"]+">/);
    assert.match(html, /<meta property="og:image" content="https:\/\/rou7-perfumes\.vercel\.app\/assets\/branding\/og-cover\.jpg">/);
    assert.match(html, /<meta property="og:url" content="https:\/\/rou7-perfumes\.vercel\.app\//);
    assert.match(html, /<meta name="twitter:card" content="summary_large_image">/);
  }

  const productHtml = fs.readFileSync(path.join(ROOT_DIR, 'product.html'), 'utf8');
  const ldMatch = productHtml.match(/<script id="productJsonLd" type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(ldMatch, 'product.html must include structured Product JSON-LD script');
  const ld = JSON.parse(ldMatch[1]);
  assert.equal(ld['@type'], 'Product');
  assert.equal(ld.offers['@type'], 'Offer');
  assert.equal(ld.offers.priceCurrency, 'EGP');
  assert.match(ld.image[0], /^https:\/\/rou7-perfumes\.vercel\.app\//);

  const productJs = fs.readFileSync(path.join(ROOT_DIR, 'product.js'), 'utf8');
  assert.match(productJs, /function updateProductSeo\(/);
  assert.match(productJs, /priceCurrency:\s*'EGP'/);
  assert.match(productJs, /https:\/\/schema\.org\/InStock/);
  assert.match(productJs, /https:\/\/schema\.org\/OutOfStock/);
});

test('robots.txt and sitemap.xml exist cleanly at root', () => {
  const robots = fs.readFileSync(path.join(ROOT_DIR, 'robots.txt'), 'utf8');
  assert.match(robots, /User-agent:\s*\*/);
  assert.match(robots, /Disallow:\s*\/admin\.html/);
  assert.match(robots, /Disallow:\s*\/account\.html/);
  assert.match(robots, /Disallow:\s*\/api\//);
  assert.match(robots, /Sitemap:\s*https:\/\/rou7-perfumes\.vercel\.app\/sitemap\.xml/);

  const sitemap = fs.readFileSync(path.join(ROOT_DIR, 'sitemap.xml'), 'utf8');
  assert.match(sitemap, /<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
  assert.match(sitemap, /<loc>https:\/\/rou7-perfumes\.vercel\.app\/<\/loc>/);
  assert.match(sitemap, /<loc>https:\/\/rou7-perfumes\.vercel\.app\/product\.html\?id=/);
});

test('CSS & modal layout rules fix #pdpSizeLabel, #trackingForm, and permanent desktop .quick-add', () => {
  const productCss = fs.readFileSync(path.join(ROOT_DIR, 'product.css'), 'utf8');
  assert.match(productCss, /\.pdp-size-label\s*\{[\s\S]*white-space:\s*nowrap/);
  assert.match(productCss, /\.pdp-size-options\s*\{[\s\S]*gap:\s*8px;[\s\S]*flex-wrap:\s*wrap/);

  const storePagesCss = fs.readFileSync(path.join(ROOT_DIR, 'store-pages.css'), 'utf8');
  assert.match(storePagesCss, /#pdpSizeLabel[\s\S]*white-space:\s*nowrap/);
  assert.match(storePagesCss, /#pdpSizeOptions[\s\S]*gap:\s*8px/);
  assert.match(storePagesCss, /\.product-card \.product-meta\s*\{[\s\S]*flex-wrap:\s*wrap/);
  assert.match(storePagesCss, /\.product-card \.product-meta > \*[\s\S]*overflow-wrap:\s*break-word;[\s\S]*word-break:\s*normal/);

  const stylesCss = fs.readFileSync(path.join(ROOT_DIR, 'styles.css'), 'utf8');
  assert.match(stylesCss, /\.quick-add\{[^}]*opacity:1;transform:translateY\(0\)/);
  assert.match(stylesCss, /#trackingForm label\s*\{[\s\S]*flex-direction:\s*column;[\s\S]*gap:\s*6px/);
  assert.match(stylesCss, /#trackingForm input\s*\{[\s\S]*width:\s*100%;[\s\S]*box-sizing:\s*border-box/);

  const indexHtml = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
  assert.match(indexHtml, /id="trackingPhoneLast4"[^>]*placeholder="مثال: 1234"/);
});

test('storefront Arabic copy, numerals, brand localization, and cleaned leftovers match spec', () => {
  const indexHtml = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(ROOT_DIR, 'app.js'), 'utf8');
  const adminJs = fs.readFileSync(path.join(ROOT_DIR, 'admin.js'), 'utf8');
  const constantsJs = fs.readFileSync(path.join(ROOT_DIR, 'constants.js'), 'utf8');

  for (const src of [indexHtml, appJs, adminJs]) {
    assert.doesNotMatch(src, /نوفرهولك/);
    assert.doesNotMatch(src, /هنوفرهولك/);
    assert.doesNotMatch(src, /هعع/);
    assert.doesNotMatch(src, /شحن مجاني/);
  }

  assert.match(indexHtml, /نقدر نوفّره لك/);
  assert.match(indexHtml, /وهنوفّرها لك فوراً بأفضل سعر، وأصلية مضمونة ١٠٠٪\./);
  assert.match(indexHtml, /خلي <em>حكايتك تكمل<\/em>/);
  assert.match(appJs, /if \(count === 1\) return 'عطر واحد';/);
  assert.match(appJs, /if \(count === 2\) return 'عطرين';/);
  assert.match(appJs, /أضف إلى السلة/);
  assert.match(appJs, /BRAND_AR_FALLBACKS/);
  assert.match(constantsJs, /id:\s*'afnan',\s*name_ar:\s*'أفنان'/);

  const badgeAr = computeProductPrice({ price: 1000, sale_price: 920 }, null, 0, 'ar');
  assert.equal(badgeAr.discountBadge, 'خصم ٨٪');
  const badgeEn = computeProductPrice({ price: 1000, sale_price: 920 }, null, 0, 'en');
  assert.equal(badgeEn.discountBadge, '8% OFF');
});
