import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { STORE_URL } from '../server/meta-config.mjs';
import utils from '../utils.js';

const { storePageSeo } = utils;

const PAGE_CACHE_CONTROL = 'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400';
// Store sections listed in sitemap.xml that must name themselves as canonical in the first HTML.
export const CANONICAL_PAGES = new Set(['shop', 'reviews']);

function htmlEscape(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * index.html with the section's own title, description, canonical link and social tags,
 * so that Google reads /shop and /reviews as their own pages without running JavaScript.
 * Any other page name gets the template unchanged (the home page keeps its own tags).
 */
export function renderStorePageHead(html, page) {
  if (!CANONICAL_PAGES.has(page)) return html;
  const seo = storePageSeo(page, 'ar');
  const url = `${STORE_URL}/${page}`;
  const e = htmlEscape;
  let out = html
    .replace(/<link rel="canonical" id="canonicalLink" href="[^"]*">/, `<link rel="canonical" id="canonicalLink" href="${e(url)}">`)
    .replace(/<meta property="og:url" content="[^"]*">/, `<meta property="og:url" content="${e(url)}">`);
  if (seo) {
    out = out
      .replace(/<title>[^<]*<\/title>/, `<title>${e(seo.title)}</title>`)
      .replace(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${e(seo.description)}">`)
      .replace(/<meta property="og:title" content="[^"]*">/, `<meta property="og:title" content="${e(seo.title)}">`)
      .replace(/<meta property="og:description" content="[^"]*">/, `<meta property="og:description" content="${e(seo.description)}">`)
      .replace(/<meta name="twitter:title" content="[^"]*">/, `<meta name="twitter:title" content="${e(seo.title)}">`)
      .replace(/<meta name="twitter:description" content="[^"]*">/, `<meta name="twitter:description" content="${e(seo.description)}">`);
  }
  return out;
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
