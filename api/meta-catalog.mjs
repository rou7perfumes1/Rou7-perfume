import { readFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import constants from '../constants.js';
import { STORE_URL } from '../server/meta-config.mjs';
import utils from '../utils.js';

const {
  unpackProduct,
  computeProductPrice,
  resolveSpotlightTargetId,
  sanitizeMediaUrl,
  productPath,
} = utils;

const CATALOG_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const MAX_GALLERY_SLOTS = 5;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const ALLOWED_IMAGE_HOSTS = new Set([
  'qnqawxaktgbxewhwiikr.supabase.co',
  'fimgs.net',
  'rou7-perfumes.vercel.app',
]);
const DEFAULT_BRANDS = [
  { id: 'rou7', name_ar: 'رُوح', name_en: 'Rou7' },
  { id: 'matiere-premiere', name_ar: 'ماتيير بريمير', name_en: 'Matière Première' },
  { id: 'ibraq', name_ar: 'إبراق', name_en: 'Ibraq' },
];
const FALLBACK_BRAND = 'رُوح | Rou7 Perfume';
const FALLBACK_IMAGE_REL = 'assets/branding/logo-light.png';
const GOOGLE_PRODUCT_CATEGORY = 'Health & Beauty > Personal Care > Cosmetics > Perfume & Cologne';
const XML_CACHE_CONTROL = 'public, max-age=300, stale-while-revalidate=60';
const IMAGE_CACHE_CONTROL = 'public, max-age=86400, s-maxage=86400, stale-while-revalidate=604800';
const IMAGE_FALLBACK_CACHE_CONTROL = 'public, max-age=300, stale-while-revalidate=60';

function stripXmlControlChars(value) {
  if (value === null || value === undefined) return '';
  return String(value).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, ' ');
}

function cleanPlainText(value) {
  return stripXmlControlChars(value).replace(/\s+/g, ' ').trim();
}

function clampText(value, maxLen) {
  const normalized = cleanPlainText(value);
  if (normalized.length <= maxLen) return normalized;
  let slice = normalized.slice(0, maxLen);
  const lastCode = slice.charCodeAt(slice.length - 1);
  if (lastCode >= 0xD800 && lastCode <= 0xDBFF) slice = slice.slice(0, -1);
  return slice.trimEnd();
}

/**
 * Escapes XML 1.0 reserved characters after stripping forbidden control characters.
 */
export function xmlEscape(value) {
  return stripXmlControlChars(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function scrubProductRecord(row) {
  if (!row || typeof row !== 'object') return null;
  const clean = { ...row };
  delete clean.cost_price;
  delete clean.supplier_source;
  delete clean.supplier;

  let meta = null;
  let plainNotes = '';
  if (typeof clean.notes === 'string') {
    const trimmed = clean.notes.trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const scrubbedMeta = { ...parsed };
          delete scrubbedMeta.cost_price;
          delete scrubbedMeta.supplier_source;
          delete scrubbedMeta.supplier;
          meta = scrubbedMeta;
          clean.notes = JSON.stringify(scrubbedMeta);
        } else {
          clean.notes = '';
        }
      } catch {
        clean.notes = '';
      }
    } else {
      plainNotes = cleanPlainText(trimmed);
    }
  }

  return { product: clean, meta, plainNotes };
}

function isCatalogProduct(row) {
  if (!row || typeof row !== 'object') return false;
  const id = row.id === null || row.id === undefined ? '' : String(row.id).trim();
  if (!CATALOG_ID_PATTERN.test(id)) return false;
  const name = typeof row.name === 'string' ? row.name.trim() : '';
  if (name.startsWith('__system_')) return false;
  if (/^gift_tier_/i.test(id) || /^gift_tier_/i.test(String(row.key || '').trim())) return false;
  return true;
}

function resolveSafeImageSource(rawCandidate, rootDir) {
  const cleaned = sanitizeMediaUrl(rawCandidate, '');
  if (!cleaned) return null;

  if (/^(?:\.?\/)?assets\//i.test(cleaned)) {
    const relPath = cleaned.replace(/^\.?\//, '').split(/[?#]/)[0];
    const normalizedRel = `assets/${relPath.slice('assets/'.length)}`;
    const assetsRoot = path.resolve(rootDir, 'assets');
    const resolvedPath = path.resolve(rootDir, normalizedRel);
    const relFromAssets = path.relative(assetsRoot, resolvedPath);
    if (!relFromAssets || relFromAssets.startsWith('..') || path.isAbsolute(relFromAssets)) {
      return null;
    }
    return { kind: 'local', relPath: normalizedRel, resolvedPath };
  }

  if (/^https:\/\//i.test(cleaned)) {
    try {
      const parsed = new URL(cleaned);
      if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port) {
        return null;
      }
      if (!ALLOWED_IMAGE_HOSTS.has(parsed.hostname.toLowerCase())) return null;
      return { kind: 'remote', url: parsed.href };
    } catch {
      return null;
    }
  }

  return null;
}

function collectImageSources(product, unpacked, rootDir) {
  const rawEntries = [];
  if (typeof product?.image_url === 'string') rawEntries.push(product.image_url);
  if (Array.isArray(unpacked?.images)) rawEntries.push(...unpacked.images);

  const seen = new Set();
  const sources = [];
  for (const entry of rawEntries) {
    if (typeof entry !== 'string') continue;
    const trimmed = entry.trim();
    if (!trimmed) continue;
    const resolved = resolveSafeImageSource(trimmed, rootDir);
    if (!resolved) continue;
    const canonicalKey = resolved.kind === 'local' ? resolved.resolvedPath : resolved.url;
    if (seen.has(canonicalKey)) continue;
    seen.add(canonicalKey);
    sources.push(resolved);
    if (sources.length >= MAX_GALLERY_SLOTS) break;
  }
  return sources;
}

function resolveBrandLabel(product, unpacked, meta, brandsList) {
  const explicitRaw = cleanPlainText(product?.brand || meta?.brand || '');
  const lookupKey = (explicitRaw || cleanPlainText(unpacked?.brand || '')).toLowerCase();
  const candidates = Array.isArray(brandsList) && brandsList.length ? brandsList : DEFAULT_BRANDS;

  const findMatch = key => candidates.find(b =>
    (b?.id && String(b.id).trim().toLowerCase() === key) ||
    (b?.name_en && String(b.name_en).trim().toLowerCase() === key) ||
    (b?.name_ar && String(b.name_ar).trim().toLowerCase() === key),
  ) || candidates.find(b =>
    (b?.name_ar && String(b.name_ar).trim() && key.includes(String(b.name_ar).trim().toLowerCase())) ||
    (b?.name_en && String(b.name_en).trim() && key.includes(String(b.name_en).trim().toLowerCase())),
  );

  if (lookupKey) {
    const matched = findMatch(lookupKey);
    const label = cleanPlainText(matched?.name_en || matched?.name_ar || '');
    if (label) return clampText(label, 70);
  }
  if (explicitRaw) return clampText(explicitRaw, 70);
  return FALLBACK_BRAND;
}

function resolveCustomCategory(product, meta) {
  if (Boolean(product?.is_custom_box || meta?.is_custom_box)) return 'gifts';
  const raw = String(product?.category || 'unisex').trim().toLowerCase();
  if (raw === 'gifts' || raw.includes('gift') || raw.includes('box') || raw.includes('هد') || raw.includes('بوكس')) {
    return 'gifts';
  }
  if (raw === 'women' || raw.includes('نسائ') || raw.includes('her')) return 'women';
  if (raw === 'men' || raw.includes('رجال') || raw.includes('him')) return 'men';
  return 'unisex';
}

function resolveTitle(product) {
  const nameAr = cleanPlainText(product?.name);
  const nameEn = cleanPlainText(product?.latin);
  if (nameAr && nameEn && nameAr.toLowerCase() !== nameEn.toLowerCase()) {
    return clampText(`${nameAr} - ${nameEn}`, 150);
  }
  return clampText(nameAr || nameEn || 'عطر رُوح', 150);
}

function resolveDescription(meta, plainNotes, unpacked, fallbackTitle) {
  const rawDesc = cleanPlainText(meta?.desc_ar || meta?.desc || meta?.desc_en || plainNotes || '');
  if (rawDesc) return clampText(rawDesc, 5000);
  const notesSummary = [
    unpacked?.top_notes,
    unpacked?.middle_notes,
    unpacked?.base_notes,
    unpacked?.accords,
  ].map(cleanPlainText).filter(Boolean).join(' · ');
  return clampText(notesSummary || fallbackTitle, 5000);
}

function isProductAvailable(product, unpacked) {
  if (product?.in_stock === false) return false;
  const stockRaw = unpacked?.stock_quantity;
  const stockStr = stockRaw === null || stockRaw === undefined ? '' : String(stockRaw).trim();
  if (stockStr !== '' && Number.isFinite(Number(stockStr)) && Number(stockStr) <= 0) {
    return false;
  }
  return true;
}

// One catalog item per size, with the same content id the store sends to Meta for that size.
// The base size keeps the product id, so existing catalog items and ad history stay linked.
// Hidden and low-ml sizes stay in the feed as "out of stock" (feedVariants), so Meta keeps their items.
// shortcut: a perfume with every size hidden is not in get_public_catalog, so it still drops out of the feed.
function buildXmlItems(args) {
  const id = String(args.product.id).trim();
  const feed = args.feedVariants?.get(id);
  const variants = feed || (Array.isArray(args.product.variants) ? args.product.variants : []).map(v => ({ ...v, sellable: true }));
  // unpackProduct keeps only the sizes in product.variants: give it every feed size, so indexes and prices line up.
  if (feed) args = { ...args, product: { ...args.product, variants: feed } };
  const sizes = variants.length ? unpackProduct(args.product).sizes || [] : [];
  const items = sizes.map((size, sizeIndex) => {
    const variant = variants.find(v => String(v?.label ?? '').trim() === String(size?.size ?? '').trim());
    const itemId = String(variant?.meta_content_id ?? '');
    if (!CATALOG_ID_PATTERN.test(itemId)) return null;
    const sizeName = Number(variant.size_ml) > 0 ? `${Number(variant.size_ml)} ml` : cleanPlainText(variant.label);
    return { sizeIndex, itemId, sizeName, sellable: variant.sellable !== false };
  }).filter(Boolean);
  if (!items.length) return buildXmlItem({ ...args, itemId: id, sizeIndex: 0 });
  return items.map(item => buildXmlItem({ ...args, ...item, groupId: items.length > 1 ? id : '' })).join('\n');
}

function buildXmlItem({ product, meta, plainNotes, campaignData, spotlightTargetId, brandsList, rootDir, catalog = [], itemId, sizeIndex, sizeName = '', groupId = '', sellable = true }) {
  const id = String(product.id).trim();
  const unpacked = unpackProduct(product);
  const baseTitle = resolveTitle(product);
  const title = sizeName && itemId !== id ? clampText(`${baseTitle} ${sizeName}`, 150) : baseTitle;
  const description = resolveDescription(meta, plainNotes, unpacked, baseTitle);
  const link = `${STORE_URL}${productPath(product, catalog)}`;
  const imageSources = collectImageSources(product, unpacked, rootDir);
  const primaryImageLink = imageSources.length
    ? `${STORE_URL}/catalog-image/${encodeURIComponent(id)}.jpg`
    : `${STORE_URL}/${FALLBACK_IMAGE_REL}`;
  const additionalImageLinks = imageSources
    .slice(1, MAX_GALLERY_SLOTS)
    .map((_, idx) => `${STORE_URL}/catalog-image/${encodeURIComponent(id)}.jpg?idx=${idx + 1}`);

  const availability = sellable && isProductAvailable(product, unpacked) ? 'in stock' : 'out of stock';
  const pricing = computeProductPrice(product, campaignData, sizeIndex, 'en', { spotlightTargetId });
  const originalPrice = Number.isFinite(Number(pricing.originalPrice)) && Number(pricing.originalPrice) >= 0
    ? Number(pricing.originalPrice)
    : 0;
  const hasSale = pricing.hasDiscount
    && Number.isFinite(Number(pricing.price))
    && Number(pricing.price) > 0
    && Number(pricing.price) < originalPrice;
  const brand = resolveBrandLabel(product, unpacked, meta, brandsList);
  const customLabel = resolveCustomCategory(product, meta);

  const lines = [
    '    <item>',
    `      <g:id>${xmlEscape(itemId)}</g:id>`,
    ...(groupId ? [`      <g:item_group_id>${xmlEscape(groupId)}</g:item_group_id>`, `      <g:size>${xmlEscape(sizeName)}</g:size>`] : []),
    `      <g:title>${xmlEscape(title)}</g:title>`,
    `      <g:description>${xmlEscape(description)}</g:description>`,
    `      <g:link>${xmlEscape(link)}</g:link>`,
    `      <g:image_link>${xmlEscape(primaryImageLink)}</g:image_link>`,
    ...additionalImageLinks.map(url => `      <g:additional_image_link>${xmlEscape(url)}</g:additional_image_link>`),
    `      <g:availability>${availability}</g:availability>`,
    '      <g:condition>new</g:condition>',
    `      <g:price>${originalPrice.toFixed(2)} EGP</g:price>`,
    ...(hasSale ? [`      <g:sale_price>${Number(pricing.price).toFixed(2)} EGP</g:sale_price>`] : []),
    `      <g:brand>${xmlEscape(brand)}</g:brand>`,
    `      <g:google_product_category>${xmlEscape(GOOGLE_PRODUCT_CATEGORY)}</g:google_product_category>`,
    `      <g:custom_label_0>${xmlEscape(customLabel)}</g:custom_label_0>`,
    '    </item>',
  ];
  return lines.join('\n');
}

function buildCatalogXml({ rawCatalog, announcements, brands, rootDir, feedVariants = null }) {
  const scrubbedEntries = [];
  for (const row of rawCatalog) {
    if (!isCatalogProduct(row)) continue;
    const entry = scrubProductRecord(row);
    if (entry) scrubbedEntries.push(entry);
  }

  const cleanProducts = scrubbedEntries.map(entry => entry.product);
  const campaignData = announcements && typeof announcements === 'object' ? announcements : {};
  const brandsList = Array.isArray(brands) ? brands : DEFAULT_BRANDS;
  const spotlightTargetId = resolveSpotlightTargetId(cleanProducts, campaignData);

  // Same list as /perfume/<slug> resolves against, so each link names the same perfume.
  const slugCatalog = rawCatalog.filter(row => row && row.id != null && !String(row.name ?? '').startsWith('__system_'));
  const itemXmlBlocks = scrubbedEntries.map(entry => buildXmlItems({
    ...entry,
    catalog: slugCatalog,
    feedVariants,
    campaignData,
    spotlightTargetId,
    brandsList,
    rootDir,
  }));

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">',
    '  <channel>',
    `    <title>${xmlEscape('رُوح | Rou7 Perfume')}</title>`,
    `    <link>${xmlEscape(STORE_URL)}</link>`,
    `    <description>${xmlEscape('Rou7 Perfume Official Product Catalog')}</description>`,
    ...itemXmlBlocks,
    '  </channel>',
    '</rss>',
  ].join('\n');
}

async function readBoundedBytes(response, maxBytes = MAX_IMAGE_BYTES) {
  const rawLen = response.headers?.get?.('content-length');
  if (rawLen !== null && rawLen !== undefined && rawLen !== '') {
    const declared = Number(rawLen);
    if (Number.isFinite(declared) && declared > maxBytes) {
      await response.body?.cancel?.().catch(() => {});
      throw new Error('IMAGE_TOO_LARGE');
    }
  }
  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          throw new Error('IMAGE_TOO_LARGE');
        }
        chunks.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
      }
    } finally {
      reader.releaseLock?.();
    }
    return Buffer.concat(chunks, total);
  }
  const buf = Buffer.from(await response.arrayBuffer());
  if (buf.byteLength > maxBytes) throw new Error('IMAGE_TOO_LARGE');
  return buf;
}

function sendResponse(res, { status, contentType, cacheControl, body, headOnly = false }) {
  res.statusCode = status;
  res.setHeader('Content-Type', contentType);
  res.setHeader('Cache-Control', cacheControl);
  if (body !== undefined && body !== null) {
    const length = Buffer.isBuffer(body) ? body.byteLength : Buffer.byteLength(String(body), 'utf8');
    res.setHeader('Content-Length', String(length));
  }
  res.end(headOnly ? undefined : body);
}

/**
 * Creates the `/api/meta-catalog` handler serving Meta Commerce RSS 2.0 XML (`/catalog.xml`)
 * and normalized 800x800 JPEG product thumbnails (`/catalog-image/:id.jpg`).
 */
export function createMetaCatalogHandler({
  env = process.env,
  fetchImpl = globalThis.fetch,
  readLocalFile = readFile,
  sharpImpl = sharp,
  rootDir = process.cwd(),
} = {}) {
  void env;
  const supabaseUrl = String(constants.SUPABASE_URL).replace(/\/+$/, '');
  const supabaseAnon = String(constants.SUPABASE_ANON);

  let fallbackJpegPromise = null;

  async function callRpc(name, body) {
    const response = await fetchImpl(`${supabaseUrl}/rest/v1/rpc/${name}`, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
      headers: {
        apikey: supabaseAnon,
        Authorization: `Bearer ${supabaseAnon}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    if (!response?.ok) {
      await response?.body?.cancel?.().catch(() => {});
      throw new Error(`RPC ${name} failed (${response?.status || 0})`);
    }
    return response.json();
  }

  async function fetchPublicCatalog() {
    const data = await callRpc('get_public_catalog', { p_in_stock_only: false });
    if (!Array.isArray(data)) {
      throw new Error('Invalid catalog payload');
    }
    return data;
  }

  // Every non-archived size by product id, or null (then only the sellable sizes are listed).
  async function fetchFeedVariants() {
    try {
      const rows = await callRpc('get_meta_feed_variants', {});
      if (!Array.isArray(rows)) return null;
      const byProduct = new Map();
      for (const row of rows) {
        const key = String(row?.product_id ?? '').trim();
        if (!byProduct.has(key)) byProduct.set(key, []);
        byProduct.get(key).push(row);
      }
      return byProduct;
    } catch {
      return null;
    }
  }

  async function fetchPublicConfig(configName) {
    const payload = await callRpc('get_public_config', { p_name: configName });
    if (payload && typeof payload === 'object' && Object.hasOwn(payload, 'found')) {
      return payload.found ? (payload.data ?? null) : null;
    }
    return payload ?? null;
  }

  async function convertToCatalogJpeg(inputBuffer) {
    return sharpImpl(inputBuffer)
      .rotate()
      .flatten({ background: '#ffffff' })
      .resize(800, 800, { fit: 'contain', background: '#ffffff' })
      .jpeg({ quality: 88 })
      .toBuffer();
  }

  async function getFallbackJpegBuffer() {
    if (!fallbackJpegPromise) {
      const fallbackPath = path.resolve(rootDir, FALLBACK_IMAGE_REL);
      fallbackJpegPromise = (async () => {
        const pngBuffer = await readLocalFile(fallbackPath);
        return convertToCatalogJpeg(pngBuffer);
      })().catch(err => {
        fallbackJpegPromise = null;
        throw err;
      });
    }
    return fallbackJpegPromise;
  }

  async function fetchAllowlistedImage(url) {
    const response = await fetchImpl(url, {
      method: 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
    if (!response?.ok) {
      await response?.body?.cancel?.().catch(() => {});
      throw new Error(`Remote image failed (${response?.status || 0})`);
    }
    return readBoundedBytes(response, MAX_IMAGE_BYTES);
  }

  async function resolveImageJpeg(source) {
    if (!source) {
      const buf = await getFallbackJpegBuffer();
      return { buffer: buf, cacheControl: IMAGE_FALLBACK_CACHE_CONTROL };
    }

    try {
      let rawBuffer;
      if (source.kind === 'local') {
        try {
          rawBuffer = await readLocalFile(source.resolvedPath);
        } catch {
          rawBuffer = await fetchAllowlistedImage(`${STORE_URL}/${source.relPath}`);
        }
      } else {
        rawBuffer = await fetchAllowlistedImage(source.url);
      }
      const jpegBuffer = await convertToCatalogJpeg(rawBuffer);
      return { buffer: jpegBuffer, cacheControl: IMAGE_CACHE_CONTROL };
    } catch {
      const fallbackBuf = await getFallbackJpegBuffer();
      return { buffer: fallbackBuf, cacheControl: IMAGE_FALLBACK_CACHE_CONTROL };
    }
  }

  async function handleCatalogFeed(res, headOnly) {
    try {
      const [rawCatalog, announcements, brands, feedVariants] = await Promise.all([
        fetchPublicCatalog(),
        fetchPublicConfig('__system_announcements__'),
        fetchPublicConfig('__system_brands__'),
        fetchFeedVariants(),
      ]);
      const xml = buildCatalogXml({ rawCatalog, announcements, brands, rootDir, feedVariants });
      return sendResponse(res, {
        status: 200,
        contentType: 'application/xml; charset=utf-8',
        cacheControl: XML_CACHE_CONTROL,
        body: xml,
        headOnly,
      });
    } catch {
      return sendResponse(res, {
        status: 503,
        contentType: 'application/json; charset=utf-8',
        cacheControl: 'private, no-store',
        body: JSON.stringify({ code: 'CATALOG_UNAVAILABLE' }),
        headOnly,
      });
    }
  }

  async function handleCatalogImage(res, rawImageId, rawIdx, headOnly) {
    const imageId = typeof rawImageId === 'string' ? rawImageId.trim() : '';
    if (!CATALOG_ID_PATTERN.test(imageId) || /^gift_tier_/i.test(imageId)) {
      return sendResponse(res, {
        status: 404,
        contentType: 'application/json; charset=utf-8',
        cacheControl: 'private, no-store',
        body: JSON.stringify({ code: 'PRODUCT_NOT_FOUND' }),
        headOnly,
      });
    }

    let rawCatalog;
    try {
      rawCatalog = await fetchPublicCatalog();
    } catch {
      return sendResponse(res, {
        status: 503,
        contentType: 'application/json; charset=utf-8',
        cacheControl: 'private, no-store',
        body: JSON.stringify({ code: 'CATALOG_UNAVAILABLE' }),
        headOnly,
      });
    }

    const match = rawCatalog.find(row => isCatalogProduct(row) && String(row.id).trim() === imageId);
    if (!match) {
      return sendResponse(res, {
        status: 404,
        contentType: 'application/json; charset=utf-8',
        cacheControl: 'private, no-store',
        body: JSON.stringify({ code: 'PRODUCT_NOT_FOUND' }),
        headOnly,
      });
    }

    const scrubbed = scrubProductRecord(match);
    const unpacked = unpackProduct(scrubbed.product);
    const sources = collectImageSources(scrubbed.product, unpacked, rootDir);
    const parsedIdx = rawIdx !== null && rawIdx !== undefined && /^\d+$/.test(String(rawIdx).trim())
      ? Number(String(rawIdx).trim())
      : 0;
    const boundedIdx = parsedIdx >= 0 && parsedIdx < MAX_GALLERY_SLOTS ? parsedIdx : -1;
    const targetSource = boundedIdx >= 0 ? (sources[boundedIdx] || null) : null;

    try {
      const { buffer, cacheControl } = await resolveImageJpeg(targetSource);
      return sendResponse(res, {
        status: 200,
        contentType: 'image/jpeg',
        cacheControl,
        body: buffer,
        headOnly,
      });
    } catch {
      return sendResponse(res, {
        status: 502,
        contentType: 'application/json; charset=utf-8',
        cacheControl: 'private, no-store',
        body: JSON.stringify({ code: 'IMAGE_UNAVAILABLE' }),
        headOnly,
      });
    }
  }

  return async function metaCatalogHandler(req, res) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.setHeader('Allow', 'GET, HEAD');
      return sendResponse(res, {
        status: 405,
        contentType: 'application/json; charset=utf-8',
        cacheControl: 'private, no-store',
        body: JSON.stringify({ code: 'METHOD_NOT_ALLOWED' }),
      });
    }

    const headOnly = req.method === 'HEAD';
    let parsedUrl;
    try {
      parsedUrl = new URL(req.url || '/', STORE_URL);
    } catch {
      parsedUrl = new URL('/', STORE_URL);
    }
    const params = parsedUrl.searchParams;
    const hasImageParam = params.has('image') || (req?.query && Object.hasOwn(req.query, 'image'));

    if (hasImageParam) {
      const rawImageId = params.has('image') ? params.get('image') : req.query.image;
      const rawIdx = params.has('idx') ? params.get('idx') : req?.query?.idx;
      return handleCatalogImage(res, rawImageId, rawIdx, headOnly);
    }

    return handleCatalogFeed(res, headOnly);
  };
}

export default createMetaCatalogHandler();
