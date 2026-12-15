import { STORE_URL } from '../server/meta-config.mjs';
import { createPublicCatalogClient } from '../server/public-catalog.mjs';
import constants from '../constants.js';
import utils from '../utils.js';

const { productPath, sanitizeMediaUrl } = utils;

// Photos the store hosts itself (site assets or its Supabase storage) go in the image sitemap;
// photos linked from other sites are left out, so Google does not credit them to the store.
const OWN_IMAGE_ORIGINS = new Set([new URL(STORE_URL).origin, new URL(constants.SUPABASE_URL).origin]);

// Absolute URL of a perfume photo for the image sitemap, or '' when it has none or it is hosted elsewhere.
function imageUrl(raw) {
  const cleaned = sanitizeMediaUrl(raw, '');
  if (!cleaned) return '';
  try {
    const url = new URL(cleaned, `${STORE_URL}/`);
    return OWN_IMAGE_ORIGINS.has(url.origin) ? url.href : '';
  } catch { return ''; }
}

const SITEMAP_CACHE_CONTROL = 'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400';
// The pages a shopper can land on from search; checkout is left out on purpose.
const SECTION_ENTRIES = [
  { path: '/', changefreq: 'daily', priority: '1.0' },
  { path: '/shop', changefreq: 'daily', priority: '0.9' },
  { path: '/brands', changefreq: 'weekly', priority: '0.8' },
  { path: '/about', changefreq: 'monthly', priority: '0.7' },
  { path: '/policies', changefreq: 'monthly', priority: '0.6' },
];

function xmlEscape(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function isoDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
}

/**
 * sitemap.xml built from the live catalog: the store sections, then one clean /perfume/<slug> URL per perfume.
 */
export function buildSitemapXml(catalog) {
  const entries = [
    ...SECTION_ENTRIES,
    ...catalog.map(product => ({
      path: productPath(product, catalog),
      lastmod: isoDate(product.updated_at || product.created_at),
      changefreq: 'weekly',
      priority: '0.8',
      image: imageUrl(product.image_url),
    })),
  ];
  const urls = entries.map(entry => [
    '  <url>',
    `    <loc>${xmlEscape(`${STORE_URL}${entry.path}`)}</loc>`,
    entry.lastmod ? `    <lastmod>${entry.lastmod}</lastmod>` : '',
    `    <changefreq>${entry.changefreq}</changefreq>`,
    `    <priority>${entry.priority}</priority>`,
    entry.image ? `    <image:image><image:loc>${xmlEscape(entry.image)}</image:loc></image:image>` : '',
    '  </url>',
  ].filter(Boolean).join('\n'));
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">',
    ...urls,
    '</urlset>',
    '',
  ].join('\n');
}

/**
 * Creates the `/api/sitemap` handler behind `/sitemap.xml`. When the catalog cannot be read it answers 503,
 * so search engines try again later instead of dropping the perfume pages.
 */
export function createSitemapHandler({ fetchImpl = globalThis.fetch } = {}) {
  const client = createPublicCatalogClient({ fetchImpl });
  return async function sitemapHandler(req, res) {
    const method = String(req.method || 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'HEAD') {
      res.statusCode = 405;
      res.setHeader('Allow', 'GET, HEAD');
      return res.end();
    }
    try {
      const xml = buildSitemapXml(await client.fetchCatalog());
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      res.setHeader('Cache-Control', SITEMAP_CACHE_CONTROL);
      return res.end(method === 'HEAD' ? undefined : xml);
    } catch {
      res.statusCode = 503;
      res.setHeader('Retry-After', '600');
      res.setHeader('Cache-Control', 'no-store');
      return res.end();
    }
  };
}

export default createSitemapHandler();
