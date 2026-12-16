import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { STORE_URL } from '../server/meta-config.mjs';

const PAGE_CACHE_CONTROL = 'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400';
// Store sections listed in sitemap.xml that must name themselves as canonical in the first HTML.
export const CANONICAL_PAGES = new Set(['shop', 'reviews']);

const CANONICAL_TAG = /<link rel="canonical" id="canonicalLink" href="[^"]*">/;
const OG_URL_TAG = /<meta property="og:url" content="[^"]*">/;

/**
 * index.html whose canonical link and og:url point at the section's own address,
 * so that Google reads /shop and /reviews as their own pages without running JavaScript.
 * Any other page name gets the template unchanged (the home page keeps its canonical).
 */
export function renderStorePageHead(html, page) {
  if (!CANONICAL_PAGES.has(page)) return html;
  const url = `${STORE_URL}/${page}`;
  return html
    .replace(CANONICAL_TAG, `<link rel="canonical" id="canonicalLink" href="${url}">`)
    .replace(OG_URL_TAG, `<meta property="og:url" content="${url}">`);
}

/** Creates the `/api/store-page` handler behind /shop and /reviews. */
export function createStorePageHandler({ readLocalFile = readFile, rootDir = process.cwd() } = {}) {
  return async function storePageHandler(req, res) {
    const method = String(req.method || 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'HEAD') {
      res.statusCode = 405;
      res.setHeader('Allow', 'GET, HEAD');
      return res.end();
    }
    let template;
    try {
      template = await readLocalFile(path.resolve(rootDir, 'index.html'), 'utf8');
    } catch {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      return res.end('Page unavailable');
    }
    const page = new URL(req.url || '/', STORE_URL).searchParams.get('page');
    const html = renderStorePageHead(template, page);
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', PAGE_CACHE_CONTROL);
    return res.end(method === 'HEAD' ? undefined : html);
  };
}

export default createStorePageHandler();
