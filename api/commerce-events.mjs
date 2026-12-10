import { isIP } from 'node:net';
import {
  STORE_URL,
  metaAdsConfig,
  sendMetaCapiEvents,
  sha256Lower,
} from '../server/meta-config.mjs';

const ALLOWED_EVENTS = new Set([
  'PageView',
  'ViewContent',
  'AddToCart',
  'InitiateCheckout',
  'Search',
  'Contact',
]);
const ALLOWED_QUERY_PARAMS = new Set(['id', 'page', 'category', 'q']);
const ALLOWED_CONTENT_TYPES = new Set(['product', 'product_group']);
const EVENT_ID_PATTERN = /^[A-Za-z0-9_-]{8,80}$/;
const CONTENT_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const CONTACT_CHANNEL_PATTERN = /^[A-Za-z0-9_-]{1,40}$/;
const FBP_PATTERN = /^fb\.[0-9]+\.[0-9]+\.[A-Za-z0-9_-]{1,64}$/;
const FBC_PATTERN = /^fb\.[0-9]+\.[0-9]+\.[A-Za-z0-9._-]{1,256}$/;
const SAFE_PATH_PATTERN = /^\/[A-Za-z0-9._/-]*$/;
const MAX_VALUE_EGP = 1_000_000;
const MAX_ITEMS = 50;

function jsonResponse(res, status, data, cacheControl = 'private, no-store') {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', cacheControl);
  res.end(JSON.stringify(data));
}

function getHeader(req, targetName) {
  const headers = req?.headers;
  if (!headers || typeof headers !== 'object') return '';
  const needle = targetName.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() !== needle) continue;
    if (Array.isArray(value)) return value.join(', ');
    return typeof value === 'string' ? value : '';
  }
  return '';
}

function cleanText(value, maxLen) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\r\n\t\0-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function parseCookies(cookieHeader) {
  const cookies = new Map();
  if (!cookieHeader) return cookies;
  for (const pair of cookieHeader.split(';')) {
    const eqIndex = pair.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = pair.slice(0, eqIndex).trim();
    const rawValue = pair.slice(eqIndex + 1).trim();
    if (!key || !rawValue) continue;
    try {
      cookies.set(key, decodeURIComponent(rawValue));
    } catch {
      cookies.set(key, rawValue);
    }
  }
  return cookies;
}

function sanitizeFbp(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length <= 128 && FBP_PATTERN.test(trimmed) ? trimmed : null;
}

function sanitizeFbc(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length <= 300 && FBC_PATTERN.test(trimmed) ? trimmed : null;
}

function extractClientIp(req) {
  const forwarded = getHeader(req, 'x-forwarded-for');
  const firstHop = forwarded ? forwarded.split(',')[0].trim() : '';
  const candidate = firstHop || (typeof req?.socket?.remoteAddress === 'string' ? req.socket.remoteAddress.trim() : '');
  return candidate && candidate.length <= 64 && isIP(candidate) > 0 ? candidate : null;
}

function extractUserAgent(req) {
  const ua = cleanText(getHeader(req, 'user-agent'), 512);
  return ua || null;
}

/**
 * The buyer's Meta browser ids for a server event, from the request's own cookies and headers.
 */
export function metaBrowserIds(req) {
  const cookies = parseCookies(getHeader(req, 'cookie'));
  const ids = {
    fbp: sanitizeFbp(cookies.get('_fbp')),
    fbc: sanitizeFbc(cookies.get('_fbc')),
    client_ip: extractClientIp(req),
    user_agent: extractUserAgent(req),
  };
  return Object.fromEntries(Object.entries(ids).filter(([, value]) => value));
}

function normalizeEventSourceUrl(rawUrl) {
  if (rawUrl === undefined || rawUrl === null || rawUrl === '') return `${STORE_URL}/`;
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) return null;

  let parsed;
  try {
    parsed = new URL(trimmed, STORE_URL);
  } catch {
    return null;
  }

  if (parsed.origin !== STORE_URL || parsed.username || parsed.password) return null;
  if (parsed.pathname.length > 256 || !SAFE_PATH_PATTERN.test(parsed.pathname)) return null;

  const cleanParams = new URLSearchParams();
  for (const [key, val] of parsed.searchParams.entries()) {
    if (!ALLOWED_QUERY_PARAMS.has(key)) continue;
    const cleaned = cleanText(val, 120);
    if (cleaned) cleanParams.append(key, cleaned);
  }

  const query = cleanParams.toString();
  return `${STORE_URL}${parsed.pathname}${query ? `?${query}` : ''}`;
}

function parseBoundedNumber(value, max) {
  if (typeof value !== 'number' && (typeof value !== 'string' || value.trim() === '')) return null;
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0 || num > max) return null;
  return num;
}

function sanitizeCustomData(rawCustom) {
  if (rawCustom === undefined) return { ok: true, value: { currency: 'EGP' } };
  if (rawCustom === null || typeof rawCustom !== 'object' || Array.isArray(rawCustom)) return { ok: false };

  const out = { currency: 'EGP' };

  if (Object.hasOwn(rawCustom, 'value') && rawCustom.value !== undefined && rawCustom.value !== null) {
    const value = parseBoundedNumber(rawCustom.value, MAX_VALUE_EGP);
    if (value === null) return { ok: false };
    out.value = Number(value.toFixed(2));
  }

  if (typeof rawCustom.content_type === 'string') {
    const contentType = rawCustom.content_type.trim();
    if (ALLOWED_CONTENT_TYPES.has(contentType)) out.content_type = contentType;
  }

  if (Array.isArray(rawCustom.content_ids)) {
    const ids = [];
    const seen = new Set();
    for (const entry of rawCustom.content_ids) {
      const id = typeof entry === 'string' || typeof entry === 'number' ? String(entry).trim() : '';
      if (!CONTENT_ID_PATTERN.test(id) || seen.has(id)) continue;
      seen.add(id);
      ids.push(id);
      if (ids.length >= MAX_ITEMS) break;
    }
    if (ids.length) out.content_ids = ids;
  }

  if (Array.isArray(rawCustom.contents)) {
    const contents = [];
    for (const entry of rawCustom.contents) {
      if (!entry || typeof entry !== 'object') continue;
      const id = typeof entry.id === 'string' || typeof entry.id === 'number' ? String(entry.id).trim() : '';
      if (!CONTENT_ID_PATTERN.test(id)) continue;
      const rawQty = entry.quantity === undefined ? 1 : Number(entry.quantity);
      const quantity = Number.isFinite(rawQty) && Math.trunc(rawQty) >= 1 ? Math.min(1000, Math.trunc(rawQty)) : 1;
      const item = { id, quantity };
      if (entry.item_price !== undefined && entry.item_price !== null) {
        const price = parseBoundedNumber(entry.item_price, MAX_VALUE_EGP);
        if (price !== null) item.item_price = Number(price.toFixed(2));
      }
      contents.push(item);
      if (contents.length >= MAX_ITEMS) break;
    }
    if (contents.length) out.contents = contents;
  }

  const contentName = cleanText(rawCustom.content_name, 200);
  if (contentName) out.content_name = contentName;

  const contentCategory = cleanText(rawCustom.content_category, 100);
  if (contentCategory) out.content_category = contentCategory;

  const searchString = cleanText(rawCustom.search_string, 200);
  if (searchString) out.search_string = searchString;

  if (Object.hasOwn(rawCustom, 'num_items') && rawCustom.num_items !== undefined && rawCustom.num_items !== null) {
    const numItems = parseBoundedNumber(rawCustom.num_items, 1000);
    if (numItems === null) return { ok: false };
    out.num_items = Math.trunc(numItems);
  }

  if (typeof rawCustom.contact_channel === 'string') {
    const channel = rawCustom.contact_channel.trim();
    if (CONTACT_CHANNEL_PATTERN.test(channel)) out.contact_channel = channel;
  }

  return { ok: true, value: out };
}

/**
 * Creates the `/api/commerce-events` handler for public Pixel config discovery and CAPI funnel bridging.
 */
export function createCommerceEventsHandler({
  env = process.env,
  fetchImpl = globalThis.fetch,
  nowMs = Date.now,
} = {}) {
  const metaConfig = metaAdsConfig(env);
  const hashedCountry = sha256Lower('eg');

  return async function commerceEventsHandler(req, res) {
    if (req.method === 'GET') {
      return jsonResponse(
        res,
        200,
        {
          enabled: Boolean(metaConfig?.pixelId),
          pixelId: metaConfig?.pixelId || '',
          capiEnabled: Boolean(metaConfig?.pixelId && metaConfig?.capiToken),
          currency: 'EGP',
        },
        'public, max-age=300, stale-while-revalidate=60',
      );
    }

    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      return jsonResponse(res, 405, { code: 'METHOD_NOT_ALLOWED' });
    }

    let input;
    try {
      if (Buffer.isBuffer(req.body)) {
        input = JSON.parse(req.body.toString('utf8'));
      } else {
        input = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
      }
    } catch {
      input = null;
    }
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      return jsonResponse(res, 400, { code: 'INVALID_REQUEST' });
    }

    const eventName = typeof input.eventName === 'string' ? input.eventName.trim() : '';
    if (eventName.toLowerCase() === 'purchase') {
      return jsonResponse(res, 403, { code: 'SERVER_EVENT_ONLY' });
    }
    if (!ALLOWED_EVENTS.has(eventName)) {
      return jsonResponse(res, 422, { code: 'INVALID_EVENT' });
    }

    const eventId = typeof input.eventId === 'string' ? input.eventId.trim() : '';
    if (!EVENT_ID_PATTERN.test(eventId)) {
      return jsonResponse(res, 422, { code: 'INVALID_EVENT' });
    }

    const eventSourceUrl = normalizeEventSourceUrl(input.eventSourceUrl);
    if (!eventSourceUrl) {
      return jsonResponse(res, 422, { code: 'INVALID_EVENT' });
    }

    const customDataResult = sanitizeCustomData(input.customData);
    if (!customDataResult.ok) {
      return jsonResponse(res, 422, { code: 'INVALID_EVENT' });
    }

    if (!metaConfig?.pixelId || !metaConfig?.capiToken) {
      return jsonResponse(res, 200, { ok: true, forwarded: false });
    }

    const cookies = parseCookies(getHeader(req, 'cookie'));
    const fbp = sanitizeFbp(cookies.get('_fbp')) || sanitizeFbp(input.fbp) || sanitizeFbp(input._fbp);
    const fbc = sanitizeFbc(cookies.get('_fbc')) || sanitizeFbc(input.fbc) || sanitizeFbc(input._fbc);
    const ip = extractClientIp(req);
    const userAgent = extractUserAgent(req);

    const nowValue = typeof nowMs === 'function' ? nowMs() : Number(nowMs);
    const eventTime = Math.floor((Number.isFinite(nowValue) ? nowValue : Date.now()) / 1000);

    const userData = {
      country: [hashedCountry],
      ...(ip ? { client_ip_address: ip } : {}),
      ...(userAgent ? { client_user_agent: userAgent } : {}),
      ...(fbp ? { fbp } : {}),
      ...(fbc ? { fbc } : {}),
    };

    const capiEvent = {
      event_name: eventName,
      event_id: eventId,
      event_time: eventTime,
      action_source: 'website',
      event_source_url: eventSourceUrl,
      user_data: userData,
      custom_data: customDataResult.value,
    };

    const result = await sendMetaCapiEvents([capiEvent], metaConfig, fetchImpl);
    return jsonResponse(res, 200, { ok: true, forwarded: Boolean(result?.ok) });
  };
}

export default createCommerceEventsHandler();
