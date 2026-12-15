// ============================================
// ROOH Perfume — Shared Utilities
// Common functions used across app.js, admin/, product.js
// ============================================

try {
  for (const key of ['rooh-cached-products', 'rooh-cached-orders', 'rooh-order-statuses', 'rooh-last-order']) {
    localStorage.removeItem(key);
  }
} catch (_) {}
try { sessionStorage.removeItem('rooh-confirmed-orders'); } catch (_) {}

// ──────────────────────────────────────────────
// Safe DOM Helpers
// ──────────────────────────────────────────────
const $ = selector => {
  try { return document.querySelector(selector); } catch (_) { return null; }
};

const $$ = selector => {
  try { return [...document.querySelectorAll(selector)]; } catch (_) { return []; }
};

function safeOn(selectorOrEl, event, handler, options) {
  if (!selectorOrEl) return;
  try {
    const elements = typeof selectorOrEl === 'string'
      ? $$(selectorOrEl)
      : (selectorOrEl instanceof NodeList || Array.isArray(selectorOrEl) ? selectorOrEl : [selectorOrEl]);
    elements.forEach(el => {
      if (el && typeof el.addEventListener === 'function') {
        el.addEventListener(event, function(e) {
          try {
            return handler.call(this, e);
          } catch (err) {
            console.warn(`[Event notice on ${event} (${selectorOrEl})]:`, err);
          }
        }, options);
      }
    });
  } catch (err) {
    console.warn(`[safeOn notice for ${selectorOrEl}]:`, err);
  }
}

function safeModule(name, initFn) {
  try {
    initFn();
  } catch (err) {
    console.warn(`[Module skipped safely: ${name}]:`, err);
  }
}

// ──────────────────────────────────────────────
// HTML Escaping
// ──────────────────────────────────────────────
function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeMediaUrl(url, fallback = '', options = {}) {
  if (typeof url !== 'string') return fallback;
  const trimmed = url.trim();
  if (!trimmed) return fallback;
  if (/[\x00-\x1f\x7f"'<>`\\]/.test(trimmed)) return fallback;
  if (trimmed.startsWith('//')) return fallback;

  if (/^blob:/i.test(trimmed)) {
    if (!options || options.allowBlob !== true) return fallback;
    try {
      const parsedBlob = new URL(trimmed);
      return parsedBlob.protocol === 'blob:' ? trimmed : fallback;
    } catch (_) {
      return fallback;
    }
  }

  if (/^data:/i.test(trimmed)) {
    return /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[a-zA-Z0-9+/=]+$/i.test(trimmed)
      ? trimmed
      : fallback;
  }

  if (/^(?:\.?\/)?assets\//i.test(trimmed)) {
    if (/(?:^|\/)\.\.(?:$|\/)/.test(trimmed) || trimmed.includes(':')) return fallback;
    return trimmed;
  }

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if ((parsed.protocol === 'https:' || parsed.protocol === 'http:') && parsed.hostname) {
        return trimmed;
      }
    } catch (_) {
      return fallback;
    }
  }

  return fallback;
}

// ──────────────────────────────────────────────
// Number Formatting
// ──────────────────────────────────────────────
function arabicDigits(num) {
  return String(num).replace(/[0-9]/g, d => '٠١٢٣٤٥٦٧٨٩'[d]);
}

function formatDigits(value, currentLang = 'ar') {
  return currentLang === 'ar' ? arabicDigits(value) : String(value);
}

function formatCurrency(num, currentLang = 'ar') {
  const val = Number(num || 0).toLocaleString(currentLang === 'ar' ? 'ar-EG' : 'en-US');
  return currentLang === 'ar' ? `${val} ج.م` : `${val} EGP`;
}

// ──────────────────────────────────────────────
// Date Formatting
// ──────────────────────────────────────────────
function formatArabicDateTime(dateStr) {
  if (!dateStr) return '';
  try {
    const date = new Date(dateStr);
    return date.toLocaleString('ar-EG', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch (_) {
    return dateStr;
  }
}

// ──────────────────────────────────────────────
// Toast Notifications
// ──────────────────────────────────────────────
let toastTimer;

function showToast(message) {
  const toast = $('#toast');
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 2300);
}

// ──────────────────────────────────────────────
// LocalStorage Helpers
// ──────────────────────────────────────────────
function safeLocalStorageGet(key, fallback = null) {
  try {
    const item = localStorage.getItem(key);
    return item !== null ? item : fallback;
  } catch (_) {
    return fallback;
  }
}

function safeLocalStorageSet(key, value) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (_) {
    return false;
  }
}

function safeLocalStorageParse(key, fallback = null) {
  try {
    const item = localStorage.getItem(key);
    return item ? JSON.parse(item) : fallback;
  } catch (_) {
    return fallback;
  }
}

// ──────────────────────────────────────────────
// Supabase Fetch Helper
// ──────────────────────────────────────────────
async function supaFetch(table, { method = 'GET', filters = '', body = null, select = '*', returnRepresentation = true } = {}) {
  const SUPABASE_URL = window.RoohConstants?.SUPABASE_URL || 'https://qnqawxaktgbxewhwiikr.supabase.co';
  const SUPABASE_ANON = window.RoohConstants?.SUPABASE_ANON || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFucWF3eGFrdGdieGV3aHdpaWtyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYyMzk3MjcsImV4cCI6MjExMTgxNTcyN30.50PDoVyLyAlaZLIS5jlsrRRpUzOWKosmqTUYrQckgKk';

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 10000);
  try {
    const cleanFilters = filters ? filters.replace(/^&/, '') : '';
    const url = method === 'DELETE' || (method === 'POST' && !returnRepresentation)
      ? `${SUPABASE_URL}/rest/v1/${table}${cleanFilters ? `?${cleanFilters}` : ''}`
      : `${SUPABASE_URL}/rest/v1/${table}?select=${select}${filters}`;
    const res = await fetch(url, {
      method,
      signal: controller.signal,
      headers: {
        'apikey':        SUPABASE_ANON,
        'Authorization': `Bearer ${SUPABASE_ANON}`,
        'Content-Type':  'application/json',
        'Prefer':        (method === 'POST' || method === 'PATCH' || method === 'DELETE')
          ? (returnRepresentation ? 'return=representation' : 'return=minimal') : '',
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    clearTimeout(timeoutId);
    if (!res.ok) throw new Error(await res.text());
    if (res.status === 204) return null;
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  } catch (err) {
    clearTimeout(timeoutId);
    if (err.name === 'AbortError') {
      throw new Error('انتهت مهلة الاتصال بالخادم. تحقق من اتصال الإنترنت.');
    }
    throw err;
  }
}

// ──────────────────────────────────────────────
// Product Unpacking
// ──────────────────────────────────────────────
function unpackProduct(p) {
  if (!p) return {};
  let meta = {};
  if (p.notes && typeof p.notes === 'string' && (p.notes.trim().startsWith('{') || p.notes.trim().startsWith('['))) {
    try { meta = JSON.parse(p.notes); } catch (_) {}
  }
  return {
    brand:        p.brand || meta.brand || 'رُوح',
    brand_ar:     meta.brand_ar || '',
    notes:        meta.desc !== undefined ? meta.desc : (p.notes || ''),
    desc:         meta.desc !== undefined ? meta.desc : (p.notes || ''),
    top_notes:    p.top_notes || meta.top_notes || '',
    middle_notes: p.middle_notes || meta.middle_notes || '',
    base_notes:   p.base_notes || meta.base_notes || '',
    inspired_by:  p.inspired_by || meta.inspired_by || '',
    longevity:    parseInt(p.longevity || meta.longevity) || 3,
    sillage:      parseInt(p.sillage || meta.sillage) || 2,
    accords:      p.accords || meta.accords || '',
    main_accord:  p.main_accord || meta.main_accord || '',
    seasons:      p.seasons || meta.seasons || '',
    sale_price:   p.sale_price !== undefined && p.sale_price !== null ? p.sale_price : (meta.sale_price !== undefined ? meta.sale_price : ''),
    discount_percent: p.discount_percent || meta.discount_percent || '',
    discount_badge:   p.discount_badge || meta.discount_badge || '',
    // A box's sealed count is checked by the database (its box size hides at zero), so pieces stay buyable.
    stock_quantity:   meta.product_type === 'box' ? '' : p.stock_quantity !== undefined && p.stock_quantity !== null ? p.stock_quantity : (meta.stock_quantity !== undefined && meta.stock_quantity !== null ? meta.stock_quantity : ''),
    free_shipping: meta.free_shipping === true,
    preorder_days:    Number.isInteger(Number(meta.preorder_days)) && Number(meta.preorder_days) >= 1 ? Number(meta.preorder_days) : 0,
    in_solar_system:  Boolean(p.in_solar_system !== undefined ? p.in_solar_system : meta.in_solar_system),
    images:           Array.isArray(p.images) && p.images.length ? p.images : (Array.isArray(meta.images) && meta.images.length ? meta.images : (p.image_url ? [p.image_url] : [])),
    ...boxInfo(meta, Array.isArray(p.sizes) && p.sizes.length ? p.sizes : (Array.isArray(meta.sizes) ? meta.sizes : []), p)
  };
}

// A gift box (notes.product_type = 'box') lists every piece inside it; index is the piece's place in sizes,
// -1 when it cannot be bought alone right now (no loose piece or no price).
// English names of box pieces, by their Arabic label: the label stays the order key, the English is display only.
const sizeNamesEn = new Map();

function boxInfo(meta, allSizes, p) {
  const sizes = activeSizes(p, allSizes);
  if (meta?.product_type !== 'box') return { sizes, is_box: false, box_items: [] };
  allSizes.forEach(s => { if (s?.size_en) sizeNamesEn.set(String(s.size).trim(), String(s.size_en).trim()); });
  return { sizes, is_box: true, box_items: allSizes.filter(s => s?.kind === 'piece').map(s => ({ ...s, index: sizes.indexOf(s) })) };
}

function productVariantVolume(value) {
  const digits = '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹';
  const text = String(value ?? '').trim()
    .replace(/[٠-٩۰-۹]/g, digit => String(digits.indexOf(digit) % 10))
    .replace(/[٫,]/g, '.');
  const match = text.match(/^(\d+|\d*\.\d{1,2})\s*(?:ml|مل|ملي|مللي|مليلتر|ملليلتر|ملليتر)?$/i);
  const volume = Number(match?.[1]);
  return Number.isFinite(volume) && volume > 0 ? volume : null;
}

// Decants are the store's 5/10/30/50 ml sizes (20 ml gift sets are not).
// 'only' = no other size, 'mixed' = decants plus a bottle, null = none
const DECANT_SIZES_ML = [5, 10, 30, 50];
function decantKind(sizes) {
  const volumes = (Array.isArray(sizes) ? sizes : []).map(s => productVariantVolume(s?.size)).filter(Boolean);
  const small = volumes.filter(v => DECANT_SIZES_ML.includes(v)).length;
  if (!small) return null;
  return small === volumes.length ? 'only' : 'mixed';
}

// The catalog sends only active variants: a size the admin hid drops out of the list.
function activeSizes(p, sizes) {
  if (!Array.isArray(p.variants) || !p.variants.length) return sizes;
  const labels = new Set(p.variants.map(v => String(v?.label ?? '').trim()));
  return sizes.filter(s => labels.has(String(s?.size ?? '').trim()));
}

// Meta knows each size by its variant's content id; the base size keeps the product id.
function metaContentId(p, sizeLabel) {
  const label = String(sizeLabel ?? '').trim();
  const variant = Array.isArray(p?.variants) ? p.variants.find(v => String(v?.label ?? '').trim() === label) : null;
  return String(variant?.meta_content_id || p?.id || '');
}

const PRICE_BANDS = ['0-1000', '1000-2500', '2500-4000', '4000-'];

// A perfume has several scent families: notes.accords (comma list), main accord first.
function productFamilies(p, d = unpackProduct(p)) {
  const list = [d.main_accord, ...String(d.accords || '').split(/[,،]/)].map(v => String(v || '').trim()).filter(Boolean);
  const seen = new Set();
  return list.filter(v => !seen.has(v.toLowerCase()) && seen.add(v.toLowerCase()));
}

function productFacets(p) {
  const d = unpackProduct(p);
  const sizes = Array.isArray(p.variants) && p.variants.length
    ? p.variants.map(v => Number(v?.size_ml)).filter(v => v > 0)
    : d.sizes.map(s => productVariantVolume(s?.size)).filter(Boolean);
  return {
    families: productFamilies(p, d),
    type: String(p.concentration || '').trim(),
    sizes,
    categoryIds: Array.isArray(p.category_ids) ? p.category_ids.map(String) : [],
  };
}

// A category page also lists products filed under its sub-categories.
function categoryWithDescendants(categories, id) {
  const ids = new Set([String(id)]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const c of categories) {
      if (c.parent_id && ids.has(String(c.parent_id)) && !ids.has(String(c.id))) {
        ids.add(String(c.id));
        grew = true;
      }
    }
  }
  return ids;
}

// refine: { family, type, size, price } ('' = any); categoryIds: Set or null
function matchesRefine(p, refine, price, categoryIds) {
  const f = productFacets(p);
  if (categoryIds && !f.categoryIds.some(id => categoryIds.has(id))) return false;
  if (refine.family && !f.families.some(v => v.toLowerCase() === refine.family.toLowerCase())) return false;
  if (refine.type && f.type !== refine.type) return false;
  if (refine.size && !f.sizes.includes(Number(refine.size))) return false;
  if (refine.price) {
    const [lo, hi] = refine.price.split('-').map(Number);
    if (price < lo || (hi && price >= hi)) return false;
  }
  return true;
}

function validateProductVariants(rows) {
  const sizes = [];
  const seen = new Set();

  for (const [index, row] of rows.entries()) {
    const label = String(row.size ?? '').trim();
    const storedSize = String(row.storedSize ?? '').trim();
    const volume = productVariantVolume(label);
    if (!label || (volume === null && label !== storedSize)) return { error: 'size', index };

    const key = volume === null ? label.toLowerCase() : volume;
    if (seen.has(key)) return { error: 'duplicate', index };

    const price = Number(row.price);
    if (!Number.isFinite(price) || price <= 0) return { error: 'price', index };
    const salePrice = row.sale_price == null || row.sale_price === '' ? null : Number(row.sale_price);
    if (salePrice !== null && !(salePrice > 0 && salePrice < price)) return { error: 'sale_price', index };

    const size = storedSize && (label === storedSize || volume === productVariantVolume(storedSize))
      ? storedSize
      : `${volume} مل`;
    seen.add(key);
    sizes.push({ size, price, sale_price: salePrice });
  }
  return { sizes };
}

// ──────────────────────────────────────────────
// Search Normalization
// ──────────────────────────────────────────────
function normalizeSearchText(str) {
  if (!str) return '';
  return String(str)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[ً-ٟ]/g, '')
    .replace(/[^a-z0-9ء-ي\s]/gi, ' ')
    .trim();
}

// ──────────────────────────────────────────────
// Product Matching
// ──────────────────────────────────────────────
function productMatchesQuery(product, queryText) {
  if (!queryText) return true;
  const qNorm = normalizeSearchText(queryText);
  if (!qNorm) return true;

  const d = unpackProduct(product);
  const pCat = (product.category || 'unisex').toLowerCase();
  const normCat = (pCat === 'women' || pCat.includes('نسائ') || pCat.includes('her')) ? 'women'
    : (pCat === 'men' || pCat.includes('رجال') || pCat.includes('him')) ? 'men' : 'unisex';

  if (qNorm === 'نسائي' || qNorm === 'حريمي' || qNorm === 'بناتي' || qNorm === 'women' || qNorm === 'for her') {
    return normCat === 'women' || normCat === 'unisex';
  }
  if (qNorm === 'رجالي' || qNorm === 'شبابي' || qNorm === 'men' || qNorm === 'for him') {
    return normCat === 'men' || normCat === 'unisex';
  }
  if (qNorm === 'للجميع' || qNorm === 'مشترك' || qNorm === 'للجنسين' || qNorm === 'unisex') {
    return normCat === 'unisex';
  }

  const prodBrand = (d.brand || product.brand || 'رُوح');
  const bObj = findBrand(prodBrand);
  const bAr = bObj ? bObj.name_ar : '';
  const bEn = bObj ? bObj.name_en : '';
  const brandAlias = BRAND_SEARCH_ALIASES[prodBrand.toLowerCase()] || BRAND_SEARCH_ALIASES[prodBrand] || '';
  const catAlias = CATEGORY_SEARCH_ALIASES[normCat] || '';

  const haystack = normalizeSearchText(
    `${product.name} ${product.latin || ''} ${prodBrand} ${bAr} ${bEn} ${brandAlias} ${d.brand_ar || ''} ${catAlias} ${d.notes} ${d.top_notes} ${d.middle_notes} ${d.base_notes} ${d.inspired_by} ${d.accords}`
  );

  if (haystack.includes(qNorm)) return true;

  const rawTokens = qNorm.split(/\s+/).filter(Boolean);
  const tokens = rawTokens.filter(t => !SEARCH_STOPWORDS.has(t));
  const toCheck = tokens.length > 0 ? tokens : rawTokens;

  return toCheck.every(tok => haystack.includes(tok));
}

// ──────────────────────────────────────────────
// Brand Finding
// ──────────────────────────────────────────────
function findBrand(val) {
  if (!val) return null;
  const s = String(val).toLowerCase().trim();
  const brands = window.RoohConstants?.DEFAULT_BRANDS || [];
  return brands.find(b =>
    (b.id && b.id.toLowerCase() === s) ||
    (b.name_en && b.name_en.toLowerCase().trim() === s) ||
    (b.name_ar && b.name_ar.toLowerCase().trim() === s) ||
    (b.name_ar && s.includes(b.name_ar.toLowerCase().trim())) ||
    (b.name_en && s.includes(b.name_en.toLowerCase().trim()))
  );
}

function findBrandObject(val, currentBrands = []) {
  if (!val) return null;
  const s = String(val).toLowerCase().trim();
  return currentBrands.find(b =>
    (b.id && b.id.toLowerCase() === s) ||
    (b.name_en && b.name_en.toLowerCase().trim() === s) ||
    (b.name_ar && b.name_ar.toLowerCase().trim() === s) ||
    (b.name_ar && s.includes(b.name_ar.toLowerCase().trim())) ||
    (b.name_en && s.includes(b.name_en.toLowerCase().trim()))
  );
}

// ──────────────────────────────────────────────
// Accord Helpers
// ──────────────────────────────────────────────
function getAccordDotColor(name) {
  const n = String(name || '').toLowerCase().trim();
  if (n.includes('sweet') || n.includes('حلو') || n.includes('كراميل') || n.includes('فانيليا')) return '#d97706';
  if (n.includes('wood') || n.includes('خشب') || n.includes('صندل') || n.includes('عود')) return '#8b5a2b';
  if (n.includes('spic') || n.includes('توابل') || n.includes('حار') || n.includes('فلفل')) return '#ea580c';
  if (n.includes('fresh') || n.includes('منعش') || n.includes('حمض') || n.includes('جريب')) return '#0284c7';
  if (n.includes('amber') || n.includes('عنبر')) return '#b45309';
  if (n.includes('floral') || n.includes('زهر') || n.includes('ورد') || n.includes('ياسمين')) return '#ec4899';
  if (n.includes('aromatic') || n.includes('عطري') || n.includes('لافندر') || n.includes('سرو')) return '#10b981';
  if (n.includes('fruit') || n.includes('فاكه') || n.includes('توت')) return '#e11d48';
  if (n.includes('leather') || n.includes('جلد')) return '#451a03';
  return 'var(--pink)';
}

function getAccordMeta(nameOrKey) {
  if (!nameOrKey) return { color: '#D4A373', en: '', ar: '' };
  const raw = String(nameOrKey).toLowerCase().trim();
  const ADMIN_ACCORD_COLORS = window.RoohConstants?.ADMIN_ACCORD_COLORS || {};
  // Exact names first, so "White Floral" is not read as "Floral".
  if (ADMIN_ACCORD_COLORS[raw]) return ADMIN_ACCORD_COLORS[raw];
  for (const group of window.RoohConstants?.SCENT_FAMILIES || []) {
    const exact = group.accords.find(a => a.en.toLowerCase() === raw || a.ar === raw);
    if (exact) return { color: getAccordDotColor(exact.en), en: exact.en, ar: exact.ar };
  }
  for (const k of Object.keys(ADMIN_ACCORD_COLORS)) {
    if (raw.includes(k) || ADMIN_ACCORD_COLORS[k].ar.includes(raw) || ADMIN_ACCORD_COLORS[k].en.toLowerCase().includes(raw)) {
      return ADMIN_ACCORD_COLORS[k];
    }
  }
  return { color: '#D4A373', en: nameOrKey, ar: nameOrKey };
}

// ──────────────────────────────────────────────
// Season Parsing
// ──────────────────────────────────────────────
function parseSeasons(seasonsStr, accordsStr = '') {
  const raw = String(seasonsStr || '').toLowerCase().trim();
  const MASTER_SEASONS = window.RoohConstants?.MASTER_SEASONS || [];
  const found = [];

  if (raw) {
    for (const s of MASTER_SEASONS) {
      if (raw.includes(s.key) || raw.includes(s.ar) || raw.includes(s.en.toLowerCase())) {
        if (!found.some(item => item.key === s.key)) {
          found.push(s);
        }
      }
    }
  }

  if (found.length) return found;

  const accLow = String(accordsStr || '').toLowerCase();
  if (accLow.includes('fresh') || accLow.includes('citrus') || accLow.includes('aquatic') || accLow.includes('منعش') || accLow.includes('صيفي')) {
    return [
      MASTER_SEASONS.find(s => s.key === 'summer'),
      MASTER_SEASONS.find(s => s.key === 'spring')
    ].filter(Boolean);
  }

  if (accLow.includes('oud') || accLow.includes('leather') || accLow.includes('tobacco') || accLow.includes('spicy') || accLow.includes('دافئ')) {
    return [
      MASTER_SEASONS.find(s => s.key === 'winter'),
      MASTER_SEASONS.find(s => s.key === 'night')
    ].filter(Boolean);
  }

  return [];
}

// ──────────────────────────────────────────────
// Product Price Computation
// ──────────────────────────────────────────────
function isSpotlightCandidateAvailable(product) {
  if (!product || product.id == null || String(product.id).trim() === '') return false;
  if (
    product.name === '__system_announcements__'
    || product.name === '__system_brands__'
    || product.name === '__system_orders_meta__'
  ) return false;
  if (product.in_stock === false) return false;
  const d = unpackProduct(product);
  const stock = String(d.stock_quantity ?? '').trim();
  if (/^-?\d+$/.test(stock) && Number(stock) <= 0) return false;
  return true;
}

function resolveSpotlightTargetId(productsList, campaignData) {
  const camp = campaignData && typeof campaignData === 'object' ? campaignData : {};
  if (camp.spotlight_active === false) return '';
  const available = Array.isArray(productsList) ? productsList.filter(isSpotlightCandidateAvailable) : [];
  if (!available.length) return '';
  const explicitId = String(camp.spotlight_perfume_id || '').trim();
  if (explicitId) {
    const match = available.find(p => String(p.id) === explicitId);
    if (match) return String(match.id);
  }
  return String(available[0].id);
}

/**
 * Resolves the Hero Showcase slides strictly from admin-selected (is_featured)
 * in-stock products. Ignores Best Seller tags/flags so only chosen scents display.
 */
function resolveHeroProducts(productsList) {
  const candidates = Array.isArray(productsList)
    ? productsList.filter(p =>
        p &&
        typeof p === 'object' &&
        p.name !== '__system_announcements__' &&
        p.name !== '__system_brands__' &&
        p.name !== '__system_orders_meta__' &&
        p.in_stock !== false
      )
    : [];
  if (!candidates.length) return [];

  const selected = candidates.filter(p => Boolean(p.is_featured));
  return selected.length ? selected : [candidates[0]];
}

function computeProductPrice(p, campaignData = null, sizeIndex = 0, lang = 'ar', options = {}) {
  if (!p) return { price: 0, originalPrice: 0, hasDiscount: false, discountPercent: 0, discountBadge: '', savedAmount: 0, selectedSize: null };
  const d = unpackProduct(p);
  const activeSize = typeof sizeIndex === 'number' ? d.sizes[sizeIndex] : null;
  const originalPrice = Number((activeSize ? activeSize.price : p.price) || 0);
  const rawSale = Number(activeSize?.sale_price ?? d.sale_price);
  const hasCustomSale = rawSale > 0 && rawSale < originalPrice;
  const camp = campaignData || {};
  const globalPct = Number(camp.storewide_discount_percent) || 0;
  const globalPrice = Math.round(originalPrice * (1 - globalPct / 100));
  const useGlobal = camp.storewide_discount_active && globalPct > 0 &&
    (!hasCustomSale || (camp.storewide_discount_scope === 'all' && globalPrice < rawSale));
  let price = useGlobal ? globalPrice : hasCustomSale ? rawSale : originalPrice;
  let hasDiscount = Boolean(useGlobal || hasCustomSale);
  let savedAmount = originalPrice - price;
  let discountPercent = useGlobal ? globalPct : hasCustomSale ? Math.round(savedAmount / originalPrice * 100) : 0;
  const defaultBadge = lang === 'ar' ? `خصم ${arabicDigits(discountPercent)}٪` : `${discountPercent}% OFF`;
  let discountBadge = hasDiscount ? (useGlobal ? camp.storewide_discount_badge : d.discount_badge) || defaultBadge : '';

  const opts = options && typeof options === 'object' ? options : {};
  const spotlightTargetId = String(opts.spotlightTargetId ?? camp.spotlight_perfume_id ?? '').trim();
  const spotlightPrice = Number(camp.spotlight_price);
  const isDefaultSize = sizeIndex === 0 || sizeIndex === null || sizeIndex === undefined;
  const isSpotlightTarget = camp.spotlight_active !== false
    && spotlightTargetId !== ''
    && p.id != null
    && String(p.id) === spotlightTargetId;

  if (isSpotlightTarget && isDefaultSize && Number.isFinite(spotlightPrice) && spotlightPrice > 0 && spotlightPrice < originalPrice) {
    price = spotlightPrice;
    hasDiscount = true;
    savedAmount = originalPrice - price;
    discountPercent = originalPrice > 0 ? Math.round((savedAmount / originalPrice) * 100) : 0;
    discountBadge = lang === 'ar' ? `خصم ${arabicDigits(discountPercent)}٪` : `${discountPercent}% OFF`;
  }

  return {
    price,
    originalPrice,
    hasDiscount,
    discountPercent,
    discountBadge,
    savedAmount,
    selectedSize: activeSize?.size || null
  };
}

function parseProductCost(value) {
  if (value == null || value === '') return null;
  const cost = Number(value);
  return Number.isFinite(cost) && cost >= 0 ? cost : null;
}

function buildProductPricing(sizes, sizeCosts, basePrice, baseSale, baseCost) {
  const price = Number(sizes[0]?.price ?? basePrice) || 0;
  const sale = Number(baseSale);
  if (!sizes.length) {
    const cost = parseProductCost(baseCost);
    return { price, salePrice: sale > 0 && sale < price ? sale : null, cost, storedCost: cost };
  }

  const costs = Object.fromEntries(sizeCosts
    .map(([size, value]) => [size, parseProductCost(value)])
    .filter(([, cost]) => cost !== null));
  const cost = Object.hasOwn(costs, sizes[0].size) ? costs[sizes[0].size] : null;
  // Store costs under the private cost_price key, never inside publicly projected sizes.
  const storedCost = { amount: cost, sizes: costs };
  return { price, salePrice: null, cost, storedCost };
}

function getPriceMargin(price, rawCost) {
  const cost = parseProductCost(rawCost);
  if (cost === null || !Number.isFinite(price) || price <= 0) return null;
  const profit = Math.round((price - cost) * 100) / 100;
  return { profit, margin: Math.round(profit / price * 1000) / 10 };
}

// ──────────────────────────────────────────────
// Image Compression
// ──────────────────────────────────────────────
function compressImage(file, maxWidth = 800, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const allowedMimes = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif'];
    const mime = String(file?.type || '').trim().toLowerCase();
    if (!file || (mime && !allowedMimes.includes(mime))) {
      reject(new Error('صيغة الصورة غير مدعومة (يُسمح فقط بـ PNG و JPG و WEBP و GIF).'));
      return;
    }
    if (typeof file.size === 'number' && file.size > 5 * 1024 * 1024) {
      reject(new Error('حجم الصورة يتجاوز الحد الأقصى المسموح به (5 ميجابايت).'));
      return;
    }
    const reader = new FileReader();
    reader.onload = ev => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let width = img.width;
        let height = img.height;
        if (width > maxWidth) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => reject(new Error('ملف الصورة تالف أو غير صالح للعرض كصورة'));
      img.src = ev.target.result;
    };
    reader.onerror = () => reject(new Error('تعذر قراءة ملف الصورة'));
    reader.readAsDataURL(file);
  });
}

// ──────────────────────────────────────────────
// Phone Cleaning for WhatsApp
// ──────────────────────────────────────────────
function cleanPhoneForWhatsApp(phone) {
  if (!phone) return '';
  let digits = String(phone).replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('0')) digits = digits.slice(1);
  if (digits.startsWith('20')) digits = digits.slice(2);
  if (digits.length === 10 && digits.startsWith('1')) digits = '20' + digits;
  else if (digits.length === 11 && digits.startsWith('01')) digits = '20' + digits.slice(1);
  else if (digits.length === 10) digits = '20' + digits;
  return digits;
}

// ──────────────────────────────────────────────
// CSV Formula-Injection Sanitizer
// ──────────────────────────────────────────────
function sanitizeCsvCell(value) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return `"${String(value)}"`;
  }
  const raw = value === null || value === undefined ? '' : String(value);
  const neutralized = /^(?:[\t\r]|[\x00-\x20]*[=+\-@])/.test(raw)
    ? `'${raw}`
    : raw;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

// ──────────────────────────────────────────────
// Order Items Parsing
// ──────────────────────────────────────────────
function parseOrderItems(items) {
  if (!items) return [];
  if (Array.isArray(items)) return items;
  if (typeof items === 'string') {
    try {
      return JSON.parse(items);
    } catch (_) {
      return [];
    }
  }
  return [];
}

// ──────────────────────────────────────────────
// Clean store URLs: /perfume/<slug> and /shop, /brands, ...
// ──────────────────────────────────────────────
const STORE_ORIGIN = 'https://rou7-perfumes.vercel.app';
const STORE_SECTION_PAGES = ['shop', 'brands', 'about', 'policies', 'checkout'];
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// "Brazilian Tobacco 100 Ml | IBRAQ" -> "brazilian-tobacco-100-ml". Empty when the name has no Latin letters or digits.
function slugifyProductName(value) {
  return String(value ?? '')
    .split('|')[0]
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '');
}

const productSlugCache = typeof WeakMap === 'function' ? new WeakMap() : null;

// Every product's slug, unique across the catalog: by id, and the product by slug.
// A product with no Latin name keeps its id; a repeated name gets the start of its id appended.
function productSlugIndex(products) {
  const list = Array.isArray(products) ? products : [];
  const cached = productSlugCache?.get(list);
  if (cached) return cached;
  const byId = new Map();
  const bySlug = new Map();
  const sorted = list.filter(p => p && p.id != null).sort((a, b) => String(a.id).localeCompare(String(b.id)));
  for (const p of sorted) {
    const id = String(p.id);
    let slug = slugifyProductName(p.latin) || id.toLowerCase();
    if (bySlug.has(slug) || UUID_PATTERN.test(slug) && slug !== id.toLowerCase()) slug = `${slug}-${id.slice(0, 8).toLowerCase()}`;
    byId.set(id, slug);
    bySlug.set(slug, p);
  }
  const index = { byId, bySlug };
  productSlugCache?.set(list, index);
  return index;
}

function productSlug(product, products) {
  if (!product || product.id == null) return '';
  const id = String(product.id);
  if (Array.isArray(products)) {
    const slug = productSlugIndex(products).byId.get(id);
    if (slug) return slug;
  }
  return slugifyProductName(product.latin) || id.toLowerCase();
}

// Root-relative path of a product page, e.g. "/perfume/spanish-tobacco".
function productPath(product, products) {
  const slug = productSlug(product, products);
  return slug ? `/perfume/${encodeURIComponent(slug)}` : '/';
}

// The product a /perfume/<segment> path names: by its slug or by its id (old links).
function findProductBySlug(products, segment) {
  let key = String(segment ?? '');
  try { key = decodeURIComponent(key); } catch { /* keep the raw segment */ }
  key = key.trim().toLowerCase();
  if (!key) return null;
  const index = productSlugIndex(products);
  return index.bySlug.get(key)
    || (Array.isArray(products) ? products.find(p => p && String(p.id).toLowerCase() === key) : null)
    || null;
}

// The slug in a pathname such as "/perfume/spanish-tobacco/", or "".
function productSlugFromPath(pathname) {
  const match = /^\/perfume\/([^/]+)\/?$/.exec(String(pathname ?? ''));
  return match ? match[1] : '';
}

// Root-relative path of a store section: "/" for home, "/shop", "/brands"...
function storePagePath(page) {
  return STORE_SECTION_PAGES.includes(page) ? `/${page}` : '/';
}

// Search titles and descriptions of the store sections, in Arabic and English.
// Written for the words shoppers type into Google ("عطور أصلية", "تقسيمات عطور", "مصر").
const STORE_PAGE_SEO = {
  home: {
    title: { ar: 'رُوح Rou7 | متجر عطور أصلية في مصر — تقسيمات وزجاجات كاملة', en: 'Rou7 Perfume | Original Perfumes in Egypt — Decants & Full Bottles' },
    description: {
      ar: 'متجر رُوح للعطور الأصلية في مصر: عطور عالمية وعربية ونيش، تقسيمات وزجاجات كاملة، الدفع عند الاستلام وتوصيل لكل المحافظات خلال ٢–٣ أيام عمل.',
      en: 'Rou7 Perfume, original perfumes in Egypt: designer, Arabic and niche fragrances as decants and full bottles. Cash on delivery to every governorate in 2–3 business days.',
    },
  },
  shop: {
    title: { ar: 'تسوّق العطور الأصلية أونلاين في مصر | رُوح Rou7', en: 'Shop Original Perfumes Online in Egypt | Rou7 Perfume' },
    description: {
      ar: 'كل عطور رُوح في مكان واحد: ابحث بالبراند أو العائلة العطرية أو الحجم أو السعر، واطلب أونلاين مع الدفع عند الاستلام في كل محافظات مصر.',
      en: 'Every Rou7 fragrance in one place: filter by brand, scent family, size or price, and order online with cash on delivery anywhere in Egypt.',
    },
  },
  brands: {
    title: { ar: 'براندات العطور العالمية والعربية | رُوح Rou7', en: 'Designer, Arabic and Niche Perfume Brands | Rou7 Perfume' },
    description: {
      ar: 'تصفح كل براندات العطور المتاحة في رُوح، العالمية والعربية والنيش، واختار عطرك الأصلي من البراند اللي بتحبه.',
      en: 'Browse every perfume brand at Rou7, designer, Arabic and niche, and pick your original fragrance by the house you love.',
    },
  },
  about: {
    title: { ar: 'عن رُوح | متجر عطور أصلية في مصر', en: 'About Rou7 | Original Perfume Store in Egypt' },
    description: {
      ar: 'حكاية رُوح للعطور الأصلية في مصر، وإزاي نساعدك تختار العطر المناسب لذوقك ومناسبتك.',
      en: 'The story of Rou7, an original perfume store in Egypt, and how we help you choose the right fragrance.',
    },
  },
  policies: {
    title: { ar: 'الشحن والدفع والاستبدال | رُوح Rou7', en: 'Delivery, Payment and Returns | Rou7 Perfume' },
    description: {
      ar: 'سياسات متجر رُوح: الشحن لكل محافظات مصر خلال ٢–٣ أيام عمل، الدفع عند الاستلام، الاستبدال والاسترجاع والخصوصية.',
      en: 'Rou7 store policies: delivery to every governorate in 2–3 business days, cash on delivery, returns, exchanges and privacy.',
    },
  },
};

// { title, description } of a store section in a language ('ar' by default); null for pages without one (checkout, product).
function storePageSeo(page, lang = 'ar') {
  const entry = STORE_PAGE_SEO[page];
  if (!entry) return null;
  const key = lang === 'en' ? 'en' : 'ar';
  return { title: entry.title[key], description: entry.description[key] };
}

// The store section a pathname names, also from the old ?page= links.
function storePageFromLocation(pathname, search = '') {
  const path = String(pathname ?? '').replace(/\/+$/, '');
  if (/\/product\.html$/.test(path) || productSlugFromPath(pathname)) return 'product';
  const fromPath = path.replace(/^\//, '');
  if (STORE_SECTION_PAGES.includes(fromPath)) return fromPath;
  const page = new URLSearchParams(search).get('page');
  return STORE_SECTION_PAGES.includes(page) ? page : 'home';
}

// ──────────────────────────────────────────────
// Export to window namespace
// ──────────────────────────────────────────────
if (typeof window !== 'undefined') {
  window.RoohUtils = {
    sizeNamesEn,
    $,
    $$,
    safeOn,
    safeModule,
    escapeHtml,
    arabicDigits,
    formatDigits,
    formatCurrency,
    formatArabicDateTime,
    showToast,
    safeLocalStorageGet,
    safeLocalStorageSet,
    safeLocalStorageParse,
    supaFetch,
    unpackProduct,
    productVariantVolume,
    decantKind,
    validateProductVariants,
    normalizeSearchText,
    productMatchesQuery,
    findBrand,
    findBrandObject,
    getAccordDotColor,
    getAccordMeta,
    parseSeasons,
    resolveSpotlightTargetId,
    resolveHeroProducts,
    computeProductPrice,
    buildProductPricing,
    getPriceMargin,
    compressImage,
    sanitizeMediaUrl,
    sanitizeCsvCell,
    cleanPhoneForWhatsApp,
    parseOrderItems,
    slugifyProductName,
    productSlugIndex,
    productSlug,
    storePageSeo,
    productPath,
    findProductBySlug,
    productSlugFromPath,
    storePagePath,
    storePageFromLocation,
    STORE_ORIGIN,
    STORE_SECTION_PAGES
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    sizeNamesEn,
    escapeHtml,
    sanitizeMediaUrl,
    sanitizeCsvCell,
    unpackProduct,
    boxInfo,
    resolveSpotlightTargetId,
    resolveHeroProducts,
    validateProductVariants,
    decantKind,
    productFacets,
    categoryWithDescendants,
    matchesRefine,
    productFamilies,
    metaContentId,
    PRICE_BANDS,
    computeProductPrice,
    buildProductPricing,
    getPriceMargin,
    slugifyProductName,
    productSlugIndex,
    productSlug,
    productPath,
    findProductBySlug,
    productSlugFromPath,
    storePagePath,
    storePageSeo,
    STORE_PAGE_SEO,
    storePageFromLocation,
    STORE_ORIGIN,
    STORE_SECTION_PAGES
  };
}
