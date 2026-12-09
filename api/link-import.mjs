// Admin-only: read a product page (supplier store, perfume encyclopedia, social post) and return
// its name, brand, description, notes and pictures; or fetch one picture so the admin can copy it
// into our storage. Only public http(s) addresses are fetched (no private or local networks).
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import constants from '../constants.js';
import { BEARER_TOKEN } from '../server/notification-config.mjs';

const PAGE_LIMIT = 3 * 1024 * 1024;
const IMAGE_LIMIT = 6 * 1024 * 1024;
const IMAGE_TYPES = /^image\/(jpeg|png|webp|gif)$/;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
// Sites that block plain requests (Cloudflare, sign-in walls) are read through a public reader instead.
const READER = 'https://r.jina.ai/';

class ImportError extends Error {
  constructor(status, code) { super(code); this.status = status; this.code = code; }
}

function privateAddress(ip) {
  if (isIP(ip) === 4) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || (a === 198 && (b === 18 || b === 19));
  }
  const v6 = ip.toLowerCase();
  if (v6.startsWith('::ffff:')) return privateAddress(v6.slice(7));
  return v6 === '::' || v6 === '::1' || /^f[cd]/.test(v6) || /^fe[89ab]/.test(v6) || v6.startsWith('ff');
}

export function publicUrl(raw) {
  let url;
  try { url = new URL(String(raw || '').trim()); } catch { return null; }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
  if (url.port && !['80', '443'].includes(url.port)) return null;
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return null;
  if (isIP(host) && privateAddress(host)) return null;
  return url;
}

// shortcut: the address is checked, then fetch resolves it again (DNS rebinding window); fine for an admin-only tool.
async function safeFetch(raw, { limit, accept, resolve = lookup, fetchImpl = globalThis.fetch }) {
  let url = publicUrl(raw);
  for (let hop = 0; hop < 5; hop += 1) {
    if (!url) throw new ImportError(422, 'BAD_URL');
    const host = url.hostname.replace(/^\[|\]$/g, '');
    if (!isIP(host)) {
      const addresses = await resolve(host, { all: true }).catch(() => []);
      if (!addresses.length) throw new ImportError(422, 'NOT_FOUND');
      if (addresses.some(a => privateAddress(a.address))) throw new ImportError(422, 'BAD_URL');
    }
    const res = await fetchImpl(url.href, {
      redirect: 'manual', signal: AbortSignal.timeout(9000),
      headers: { 'User-Agent': UA, Accept: accept, 'Accept-Language': 'ar,en;q=0.8' },
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      url = publicUrl(new URL(res.headers.get('location'), url).href);
      continue;
    }
    if (!res.ok) throw new ImportError(502, res.status === 403 || res.status === 401 || res.status === 429 ? 'BLOCKED' : 'UNREACHABLE');
    const declared = Number(res.headers.get('content-length') || 0);
    if (declared > limit) throw new ImportError(413, 'TOO_LARGE');
    const reader = res.body.getReader();
    const chunks = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) { reader.cancel().catch(() => {}); throw new ImportError(413, 'TOO_LARGE'); }
      chunks.push(value);
    }
    return { url, type: (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase(), body: Buffer.concat(chunks) };
  }
  throw new ImportError(422, 'TOO_MANY_REDIRECTS');
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
function decode(text) {
  return String(text || '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') { const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1)); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''; }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}
const clean = (text, max = 2000) => decode(text).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

function metaTags(html) {
  const tags = {};
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attr = name => (tag.match(new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i')) || [])[2] ?? (tag.match(new RegExp(`\\b${name}\\s*=\\s*'([^']*)'`, 'i')) || [])[1];
    const key = (attr('property') || attr('name') || attr('itemprop') || '').toLowerCase();
    const value = attr('content');
    if (key && value) (tags[key] ||= []).push(decode(value).trim());
  }
  return tags;
}

function jsonLdProduct(html) {
  for (const [, raw] of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    let data;
    try { data = JSON.parse(raw.trim()); } catch { continue; }
    const stack = [data];
    while (stack.length) {
      const node = stack.pop();
      if (!node || typeof node !== 'object') continue;
      if (Array.isArray(node)) { stack.push(...node); continue; }
      const type = [].concat(node['@type'] || []).map(String);
      if (type.some(t => /^(Product|ProductGroup|IndividualProduct)$/i.test(t))) return node;
      if (node['@graph']) stack.push(node['@graph']);
    }
  }
  return null;
}

const imageList = value => [].concat(value || []).map(v => (typeof v === 'string' ? v : v?.url || v?.contentUrl || '')).filter(Boolean);

// "Top notes: Bergamot, Pepper" lines, or a "Top Notes" heading with one note per line under it (Fragrantica as markdown).
const NOTE_HEADS = [
  ['top', /^(?:#+\s*)?(?:top|head)\s+notes?\b|^(?:#+\s*)?(?:النفحات|المكونات)\s+(?:العليا|العلوية)|^(?:#+\s*)?(?:قمة|مقدمة)\s+العطر/i],
  ['middle', /^(?:#+\s*)?(?:middle|heart)\s+notes?\b|^(?:#+\s*)?(?:النفحات\s+الوسطى|قلب\s+العطر)/i],
  ['base', /^(?:#+\s*)?(?:base|bottom)\s+notes?\b|^(?:#+\s*)?(?:النفحات\s+الأساسية|قاعدة\s+العطر)/i],
];
export function extractNotes(text) {
  const out = { top: [], middle: [], base: [] };
  let current = null;
  // Markdown lists notes as links side by side on one line: one note per line.
  for (const rawLine of String(text || '').replace(/\)\s*\[/g, ')\n[').split(/\n/)) {
    const line = rawLine.replace(/!\[[^\]]*\]\([^)]*\)/g, ' ').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`>]/g, '').trim();
    if (!line) continue;
    const head = NOTE_HEADS.find(([, re]) => re.test(line));
    if (head) {
      current = head[0];
      const rest = line.replace(head[1], '').replace(/^[\s:：\-–]+/, '').replace(/^(?:is|are)\s+/i, '');
      if (rest) { out[current].push(...rest.split(/[,،;]|\band\b|\sو\s/).map(s => s.trim()).filter(Boolean)); current = rest.length > 3 ? null : current; }
      continue;
    }
    if (!current) continue;
    // A list under a heading ends at the next heading-like or long line.
    if (/^#/.test(line) || line.length > 40 || /notes?|vote|accord/i.test(line)) { current = null; continue; }
    out[current].push(line.replace(/^[-•·\d.)\s]+/, ''));
  }
  const tidy = list => [...new Set(list.map(s => s.replace(/\s+/g, ' ').trim()).filter(s => s.length > 1 && s.length <= 40))].slice(0, 12);
  return { top: tidy(out.top), middle: tidy(out.middle), base: tidy(out.base) };
}

// Name, brand, description, pictures and notes from a product page (HTML, or the reader's markdown).
export function extractProduct(body, pageUrl, { markdown = false } = {}) {
  const abs = value => { try { const u = new URL(decode(value), pageUrl); return /^https?:$/.test(u.protocol) ? u.href : ''; } catch { return ''; } };
  if (markdown) {
    const title = (body.match(/^Title:\s*(.+)$/m) || [])[1] || (body.match(/^#\s+(.+)$/m) || [])[1] || '';
    // Pictures standing alone (not inside a link: those are notes, shops, ads), the ones named like the page first.
    const words = clean(title).toLowerCase().split(/\s+/).filter(w => w.length > 3);
    const pictures = [...body.matchAll(/(^|[^[])!\[([^\]]*)\]\((https?:[^)\s]+)\)/g)]
      .map(m => ({ alt: m[2].toLowerCase(), src: abs(m[3]) }))
      .filter(p => p.src && !/\.svg(\?|$)/i.test(p.src) && !/logo|avatar|icon/.test(p.alt + p.src.toLowerCase()));
    const named = pictures.filter(p => words.some(w => p.alt.includes(w)));
    const images = (named.length ? named : pictures.slice(0, 3)).map(p => p.src);
    const text = body.replace(/^(Title|URL Source|Published Time|Markdown Content):.*$/gm, '');
    // The first plain paragraph (no links in it) long enough to describe the perfume.
    const description = (text.split(/\n{2,}/).filter(p => !/\]\(/.test(p)).map(p => clean(p.replace(/[*_#>]/g, ''), 600)).find(p => p.length > 60)) || '';
    const brand = (body.match(/\*\*[^*\n]+\*\*\s+by\s+\*\*([^*\n]+)\*\*/) || [])[1] || '';
    const name = clean(title, 200).replace(/\s+perfume\s+-\s+a\s+(new\s+)?fragrance\b.*$/i, '').replace(/\s+\|\s+.*$/, '');
    return { name, brand: clean(brand, 120), description, images: [...new Set(images.filter(Boolean))].slice(0, 10), notes: extractNotes(text) };
  }
  const html = String(body);
  const meta = metaTags(html);
  const product = jsonLdProduct(html);
  const first = key => meta[key]?.[0] || '';
  const brandValue = product?.brand?.name || (typeof product?.brand === 'string' ? product.brand : '') || first('product:brand') || first('og:brand');
  const images = [...imageList(product?.image), ...(meta['og:image'] || []), ...(meta['og:image:url'] || []), ...(meta['og:image:secure_url'] || []), ...(meta['twitter:image'] || [])]
    .map(abs).filter(Boolean);
  const text = html.replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(br|\/p|\/div|\/li|\/h\d|\/tr)\b[^>]*>/gi, '\n').replace(/<[^>]+>/g, ' ')
    .split('\n').map(l => decode(l).replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
  return {
    name: clean(product?.name || first('og:title') || first('twitter:title') || (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '', 200),
    brand: clean(brandValue, 120),
    description: clean(product?.description || first('og:description') || first('description') || first('twitter:description'), 1500),
    images: [...new Set(images)].slice(0, 10),
    notes: extractNotes(text),
  };
}

const empty = r => !r.name && !r.description && !r.images.length;

export function createLinkImportHandler({ fetchImpl = globalThis.fetch, resolve = lookup } = {}) {
  async function isAdmin(authorization) {
    const res = await fetchImpl(`${constants.SUPABASE_URL}/rest/v1/rpc/is_rooh_admin`, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
      headers: { apikey: constants.SUPABASE_ANON, Authorization: authorization, 'Content-Type': 'application/json' }, body: '{}',
    });
    return res.ok && (await res.json()) === true;
  }

  async function readPage(raw) {
    let direct = null;
    try {
      const page = await safeFetch(raw, { limit: PAGE_LIMIT, accept: 'text/html,application/xhtml+xml', resolve, fetchImpl });
      if (/html|xml/.test(page.type) || !page.type) direct = extractProduct(page.body.toString('utf8'), page.url.href);
    } catch (error) {
      if (!(error instanceof ImportError) || !['BLOCKED', 'UNREACHABLE'].includes(error.code)) throw error;
    }
    const noNotes = !direct || !(direct.notes.top.length + direct.notes.middle.length + direct.notes.base.length);
    if (direct && !empty(direct) && !noNotes) return { ...direct, via: 'page' };
    // Blocked, empty, or no notes found: try the reader (it renders the page and returns markdown).
    try {
      const url = publicUrl(raw);
      const res = await fetchImpl(READER + url.href, { signal: AbortSignal.timeout(15000), headers: { Accept: 'text/plain', 'X-Return-Format': 'markdown' } });
      if (res.ok) {
        const md = extractProduct(await res.text(), url.href, { markdown: true });
        if (direct && !empty(direct)) {
          return { ...direct, notes: noNotes ? md.notes : direct.notes, images: [...new Set([...direct.images, ...md.images])].slice(0, 10), via: 'page' };
        }
        if (!empty(md)) return { ...md, via: 'reader' };
      }
    } catch { /* reader down: fall through */ }
    if (direct && !empty(direct)) return { ...direct, via: 'page' };
    throw new ImportError(502, 'NOTHING_FOUND');
  }

  return async function handle(req, res) {
    const send = (status, data) => {
      res.statusCode = status;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'private, no-store');
      res.end(JSON.stringify(data));
    };
    if (req.method !== 'POST') return send(405, { code: 'METHOD_NOT_ALLOWED' });
    const authorization = req.headers.authorization;
    if (typeof authorization !== 'string' || !BEARER_TOKEN.test(authorization)) return send(401, { code: 'SIGN_IN_REQUIRED' });
    let input = req.body;
    try {
      if (typeof input === 'string') input = JSON.parse(input);
      if (!input) { let raw = ''; for await (const c of req) raw += c; input = JSON.parse(raw || '{}'); }
    } catch { return send(400, { code: 'INVALID_REQUEST' }); }
    try {
      if (!(await isAdmin(authorization))) return send(403, { code: 'ADMIN_REQUIRED' });
      if (typeof input?.url !== 'string' || input.url.length > 2048 || !publicUrl(input.url)) return send(422, { code: 'BAD_URL' });
      if (input.action === 'page') return send(200, await readPage(input.url));
      if (input.action === 'image') {
        const image = await safeFetch(input.url, { limit: IMAGE_LIMIT, accept: 'image/avif,image/webp,image/png,image/jpeg,image/*', resolve, fetchImpl });
        if (!IMAGE_TYPES.test(image.type)) return send(415, { code: 'NOT_AN_IMAGE' });
        res.statusCode = 200;
        res.setHeader('Content-Type', image.type);
        res.setHeader('Cache-Control', 'private, no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        return res.end(image.body);
      }
      return send(400, { code: 'INVALID_REQUEST' });
    } catch (error) {
      if (error instanceof ImportError) return send(error.status, { code: error.code });
      return send(502, { code: 'UNREACHABLE' });
    }
  };
}

export default createLinkImportHandler();
