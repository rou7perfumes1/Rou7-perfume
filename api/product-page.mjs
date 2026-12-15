import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { createPublicCatalogClient } from '../server/public-catalog.mjs';
import { STORE_URL } from '../server/meta-config.mjs';
import utils from '../utils.js';

const {
  unpackProduct,
  computeProductPrice,
  sanitizeMediaUrl,
  productSlug,
  findProductBySlug,
} = utils;

const PAGE_CACHE_CONTROL = 'public, max-age=0, s-maxage=300, stale-while-revalidate=600';
const FALLBACK_CACHE_CONTROL = 'public, max-age=0, s-maxage=30';
const DEFAULT_IMAGE = `${STORE_URL}/assets/branding/og-cover.jpg`;
const DROPPED_QUERY_KEYS = new Set(['id', 'slug', 'page']);

function htmlEscape(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function plainText(value, maxLen) {
  const text = String(value ?? '').replace(/[\x00-\x1F\x7F]/g, ' ').replace(/\s+/g, ' ').trim();
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen - 1).trimEnd()}…`;
}

// JSON inside <script type="application/ld+json">: "<" is escaped so the text can never close the tag.
function jsonForScript(value) {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

function isoDay(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
}

function absoluteImage(raw) {
  const cleaned = sanitizeMediaUrl(raw, '');
  if (!cleaned) return DEFAULT_IMAGE;
  try {
    return new URL(cleaned, `${STORE_URL}/`).href;
  } catch {
    return DEFAULT_IMAGE;
  }
}

/**
 * Title, description, canonical URL, social tags and Product JSON-LD of one perfume,
 * written into product.html so that search engines and link previews read them without JavaScript.
 */
export function renderProductHead(html, { product, catalog, campaignData = null, reviews = null }) {
  const d = unpackProduct(product);
  const nameAr = plainText(product.name, 120);
  const nameEn = plainText(product.latin, 120);
  const displayName = nameAr && nameEn && nameAr.toLowerCase() !== nameEn.toLowerCase() ? `${nameAr} | ${nameEn}` : (nameAr || nameEn || 'عطر رُوح');
  const title = `${displayName} — رُوح | Rou7 Perfume`;
  // The store opens in Arabic, so the Arabic description leads when the product has one.
  let meta = {};
  try { meta = JSON.parse(product.notes || '{}') || {}; } catch { meta = {}; }
  const description = plainText(meta.desc_ar || d.desc || [d.top_notes, d.middle_notes, d.base_notes].filter(Boolean).join(' · '), 300)
    || `${displayName} من متجر رُوح للعطور الأصلية، مع شحن لجميع محافظات مصر.`;
  const url = `${STORE_URL}/perfume/${encodeURIComponent(productSlug(product, catalog))}`;
  const image = absoluteImage(product.image_url);
  const pricing = computeProductPrice(product, campaignData);
  const stock = d.stock_quantity === '' || d.stock_quantity === undefined || d.stock_quantity === null ? NaN : parseInt(d.stock_quantity, 10);
  const preorder = product.in_stock !== false && d.preorder_days > 0 && stock <= 0;
  const outOfStock = !preorder && (product.in_stock === false || stock <= 0);
  const brand = plainText(d.brand || product.brand || 'رُوح', 80);
  const ld = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: displayName,
    image: [image],
    description,
    sku: String(product.id),
    brand: { '@type': 'Brand', name: brand },
    offers: {
      '@type': 'Offer',
      priceCurrency: 'EGP',
      price: String(Number(pricing.price || 0)),
      availability: preorder ? 'https://schema.org/PreOrder' : outOfStock ? 'https://schema.org/OutOfStock' : 'https://schema.org/InStock',
      url,
      itemCondition: 'https://schema.org/NewCondition',
      seller: { '@type': 'Organization', name: 'رُوح | Rou7 Perfume' },
    },
  };
  // Star ratings in Google come only from the store's own approved reviews, quoted word for word.
  const reviewCount = Number(reviews?.count) || 0;
  const ratingValue = Number(reviews?.average);
  if (reviewCount > 0 && ratingValue > 0) {
    ld.aggregateRating = { '@type': 'AggregateRating', ratingValue: String(ratingValue), reviewCount: String(reviewCount), bestRating: '5', worstRating: '1' };
    const quoted = (Array.isArray(reviews.reviews) ? reviews.reviews : [])
      .filter(r => Number(r?.rating) >= 1 && String(r?.body ?? '').trim())
      .slice(0, 5)
      .map(r => ({
        '@type': 'Review',
        author: { '@type': 'Person', name: plainText(r.author_name, 80) || 'عميل رُوح' },
        reviewRating: { '@type': 'Rating', ratingValue: String(Number(r.rating)), bestRating: '5', worstRating: '1' },
        reviewBody: String(r.body).trim().slice(0, 1000),
        ...(isoDay(r.created_at) ? { datePublished: isoDay(r.created_at) } : {}),
      }));
    if (quoted.length) ld.review = quoted;
  }
  const breadcrumbs = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'الرئيسية', item: `${STORE_URL}/` },
      { '@type': 'ListItem', position: 2, name: 'تسوّق العطور', item: `${STORE_URL}/shop` },
      { '@type': 'ListItem', position: 3, name: displayName, item: url },
    ],
  };

  const e = htmlEscape;
  return html
    .replace(/<title id="pageTitle">[^<]*<\/title>/, `<title id="pageTitle">${e(title)}</title>`)
    .replace(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${e(description)}">`)
    .replace(/<link rel="canonical" id="canonicalLink" href="[^"]*">/, `<link rel="canonical" id="canonicalLink" href="${e(url)}">`)
    .replace(/<meta property="og:title" content="[^"]*">/, `<meta property="og:title" content="${e(title)}">`)
    .replace(/<meta property="og:description" content="[^"]*">/, `<meta property="og:description" content="${e(description)}">`)
    .replace(/<meta property="og:image" content="[^"]*">/, `<meta property="og:image" content="${e(image)}">`)
    .replace(/<meta property="og:url" content="[^"]*">/, `<meta property="og:url" content="${e(url)}">`)
    .replace(/<meta name="twitter:title" content="[^"]*">/, `<meta name="twitter:title" content="${e(title)}">`)
    .replace(/<meta name="twitter:description" content="[^"]*">/, `<meta name="twitter:description" content="${e(description)}">`)
    .replace(/<meta name="twitter:image" content="[^"]*">/, `<meta name="twitter:image" content="${e(image)}">`)
    .replace(/<script id="productJsonLd" type="application\/ld\+json">[\s\S]*?<\/script>/, `<script id="productJsonLd" type="application/ld+json">${jsonForScript(ld)}</script>`)
    .replace(/<h1 class="prod-main-title" id="prodMainTitle">[^<]*<\/h1>/, `<h1 class="prod-main-title" id="prodMainTitle">${e(nameAr || nameEn || displayName)}</h1>`)
    .replace('</head>', `  <script id="breadcrumbJsonLd" type="application/ld+json">${jsonForScript(breadcrumbs)}</script>\n</head>`);
}

function markNotFound(html) {
  return html.replace('<meta name="viewport"', '<meta name="robots" content="noindex">\n  <meta name="viewport"');
}

/**
 * Creates the `/api/product-page` handler behind `/perfume/:slug`.
 * A known slug gets product.html with that perfume's SEO tags; an old id link or an outdated slug
 * is sent permanently to the current `/perfume/<slug>`; an unknown slug gets a 404 that is not indexed.
 * When the catalog cannot be read, plain product.html is served and the page finds the perfume itself.
 */
export function createProductPageHandler({
  fetchImpl = globalThis.fetch,
  readLocalFile = readFile,
  rootDir = process.cwd(),
} = {}) {
  const client = createPublicCatalogClient({ fetchImpl });

  function send(res, status, headers, body, headOnly) {
    res.statusCode = status;
    for (const [key, value] of Object.entries(headers)) res.setHeader(key, value);
    res.end(headOnly ? undefined : body);
  }

  return async function productPageHandler(req, res) {
    const method = String(req.method || 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'HEAD') {
      return send(res, 405, { Allow: 'GET, HEAD', 'Content-Type': 'text/plain; charset=utf-8' }, 'Method Not Allowed', false);
    }
    const headOnly = method === 'HEAD';
    const requestUrl = new URL(req.url || '/', STORE_URL);
    const slug = requestUrl.searchParams.get('slug') || utils.productSlugFromPath(requestUrl.pathname);
    const htmlHeaders = cacheControl => ({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': cacheControl });

    let template;
    try {
      template = await readLocalFile(path.resolve(rootDir, 'product.html'), 'utf8');
    } catch {
      return send(res, 500, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }, 'Product page unavailable', headOnly);
    }

    let catalog;
    let campaignData;
    try {
      [catalog, campaignData] = await Promise.all([client.fetchCatalog(), client.fetchConfig('__system_announcements__')]);
    } catch {
      return send(res, 200, htmlHeaders(FALLBACK_CACHE_CONTROL), template, headOnly);
    }

    const product = findProductBySlug(catalog, slug);
    if (!product) {
      return send(res, 404, { ...htmlHeaders(FALLBACK_CACHE_CONTROL), 'X-Robots-Tag': 'noindex' }, markNotFound(template), headOnly);
    }

    const currentSlug = productSlug(product, catalog);
    let requested = slug;
    try { requested = decodeURIComponent(slug); } catch { /* keep the raw slug */ }
    if (requested !== currentSlug) {
      const target = new URL(`/perfume/${encodeURIComponent(currentSlug)}`, STORE_URL);
      for (const [key, value] of requestUrl.searchParams) {
        if (!DROPPED_QUERY_KEYS.has(key)) target.searchParams.append(key, value);
      }
      return send(res, 301, { Location: `${target.pathname}${target.search}`, 'Cache-Control': PAGE_CACHE_CONTROL }, '', headOnly);
    }

    let reviews = null;
    try {
      reviews = await client.callRpc('get_product_reviews', { p_product_id: product.id });
    } catch { /* the page is still served, without star ratings */ }
    const html = renderProductHead(template, { product, catalog, campaignData, reviews });
    return send(res, 200, htmlHeaders(PAGE_CACHE_CONTROL), html, headOnly);
  };
}

export default createProductPageHandler();
