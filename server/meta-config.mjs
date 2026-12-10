import { createHash } from 'node:crypto';

export const META_GRAPH_VERSION = 'v27.0';
export const STORE_URL = 'https://rou7-perfumes.vercel.app';

const LOCALIZED_DIGITS = '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹';
const PIXEL_ID_PATTERN = /^\d{10,20}$/;
const TEST_EVENT_CODE_PATTERN = /^[A-Za-z0-9_-]{4,64}$/;
const MAX_CAPI_EVENT_AGE_SEC = 7 * 86400;
const MAX_CAPI_EVENT_FUTURE_SEC = 60;

/**
 * Validates Meta Pixel and Conversions API configuration from environment variables.
 * Returns null if META_PIXEL_ID is absent or malformed.
 */
export function metaAdsConfig(env = process.env) {
  const pixelId = typeof env?.META_PIXEL_ID === 'string' ? env.META_PIXEL_ID.trim() : '';
  if (!PIXEL_ID_PATTERN.test(pixelId)) return null;

  const rawToken = typeof env?.META_CAPI_TOKEN === 'string' ? env.META_CAPI_TOKEN.trim() : '';
  const capiToken = rawToken.length >= 20 && rawToken.length <= 512 && !/\s/.test(rawToken) ? rawToken : '';

  const rawTestCode = typeof env?.META_TEST_EVENT_CODE === 'string' ? env.META_TEST_EVENT_CODE.trim() : '';
  const testEventCode = TEST_EVENT_CODE_PATTERN.test(rawTestCode) ? rawTestCode : '';

  return { pixelId, capiToken, testEventCode };
}

/**
 * Normalizes (trim + lowercase) and hashes a PII field using SHA-256 hex for Meta CAPI.
 */
export function sha256Lower(value) {
  if (value === null || value === undefined) return null;
  const normalized = String(value).trim().toLowerCase();
  if (!normalized) return null;
  return createHash('sha256').update(normalized, 'utf8').digest('hex');
}

/**
 * Normalizes an Egyptian mobile number to E.164 digits without '+' (201[0125]xxxxxxxx).
 */
export function normalizeEgyptPhone(phone) {
  if (phone === null || phone === undefined) return null;
  let digits = String(phone)
    .replace(/[٠-٩۰-۹]/g, digit => String(LOCALIZED_DIGITS.indexOf(digit) % 10))
    .replace(/\D/g, '');
  if (digits.startsWith('0020')) digits = digits.slice(2);
  if (/^01[0125]\d{8}$/.test(digits)) digits = `20${digits.slice(1)}`;
  return /^201[0125]\d{8}$/.test(digits) ? digits : null;
}

/**
 * Extracts normalized first and last name tokens for Meta CAPI fn/ln matching.
 */
export function splitPersonName(fullName) {
  if (fullName === null || fullName === undefined) return { fn: null, ln: null };
  const tokens = String(fullName)
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .map(token => token.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))
    .filter(Boolean);
  if (!tokens.length) return { fn: null, ln: null };
  return {
    fn: tokens[0],
    ln: tokens.length >= 2 ? tokens[tokens.length - 1] : null,
  };
}

/**
 * Extracts normalized governorate/city token before the first comma for Meta CAPI ct matching.
 */
export function extractCityFromAddress(address) {
  if (address === null || address === undefined) return null;
  const firstSegment = String(address).split(/[،,]/)[0] || '';
  const normalized = firstSegment
    .trim()
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, '');
  return normalized || null;
}

function clampEventTime(createdAt, nowMs = Date.now) {
  const nowValue = typeof nowMs === 'function' ? nowMs() : Number(nowMs);
  const currentSec = Math.floor((Number.isFinite(nowValue) ? nowValue : Date.now()) / 1000);
  const parsedMs = createdAt ? Date.parse(createdAt) : NaN;
  const rawSec = Number.isFinite(parsedMs) ? Math.floor(parsedMs / 1000) : currentSec;
  return Math.min(currentSec + MAX_CAPI_EVENT_FUTURE_SEC, Math.max(currentSec - MAX_CAPI_EVENT_AGE_SEC, rawSec));
}

function buildPurchaseContent(items) {
  const uniqueIds = new Set();
  const contents = [];
  let numItems = 0;

  if (!Array.isArray(items)) {
    return { contentIds: [], contents, numItems };
  }

  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const rawQty = Number(item.qty);
    const qty = Number.isFinite(rawQty) && Math.trunc(rawQty) >= 1 ? Math.trunc(rawQty) : 1;
    numItems += qty;

    const expandedBoxIds = item.is_custom_box && Array.isArray(item.perfume_ids)
      ? item.perfume_ids.map(entry => String(entry ?? '').trim()).filter(Boolean)
      : [];

    if (expandedBoxIds.length > 0) {
      for (const perfumeId of expandedBoxIds) {
        uniqueIds.add(perfumeId);
        contents.push({ id: perfumeId, quantity: qty });
      }
      continue;
    }

    const itemId = String(item.meta_content_id || item.id || '').trim();
    if (!itemId || item.is_custom_box || /^gift_tier_/i.test(itemId)) continue;

    uniqueIds.add(itemId);
    const rawPrice = Number(item.price);
    contents.push({
      id: itemId,
      quantity: qty,
      ...(Number.isFinite(rawPrice) && rawPrice >= 0 ? { item_price: Number(rawPrice.toFixed(2)) } : {}),
    });
  }

  return { contentIds: [...uniqueIds], contents, numItems };
}

/**
 * Builds a server-authoritative Meta CAPI Purchase event payload using merchandise subtotal only.
 */
export function buildMetaPurchasePayload(orderNumber, order, nowMs = Date.now) {
  const orderId = String(orderNumber || order?.order_number || '').trim();
  const rawTotal = Number(order?.total);
  const value = Number.isFinite(rawTotal) && rawTotal >= 0 ? Number(rawTotal.toFixed(2)) : 0;

  const userData = {
    country: [sha256Lower('eg')],
  };

  const hashedPhone = sha256Lower(normalizeEgyptPhone(order?.phone));
  if (hashedPhone) userData.ph = [hashedPhone];

  const { fn, ln } = splitPersonName(order?.customer_name);
  const hashedFn = sha256Lower(fn);
  if (hashedFn) userData.fn = [hashedFn];
  const hashedLn = sha256Lower(ln);
  if (hashedLn) userData.ln = [hashedLn];

  const hashedCity = sha256Lower(extractCityFromAddress(order?.address));
  if (hashedCity) userData.ct = [hashedCity];

  // Browser ids /api/bosta saved at checkout; Meta takes these unhashed.
  const meta = order?.meta || {};
  if (typeof meta.fbp === 'string' && meta.fbp) userData.fbp = meta.fbp;
  if (typeof meta.fbc === 'string' && meta.fbc) userData.fbc = meta.fbc;
  if (typeof meta.client_ip === 'string' && meta.client_ip) userData.client_ip_address = meta.client_ip;
  if (typeof meta.user_agent === 'string' && meta.user_agent) userData.client_user_agent = meta.user_agent;

  const { contentIds, contents, numItems } = buildPurchaseContent(order?.items);

  return {
    event_name: 'Purchase',
    event_id: `pur_${orderId}`,
    event_time: clampEventTime(order?.created_at, nowMs),
    action_source: 'website',
    event_source_url: `${STORE_URL}/index.html?page=checkout`,
    user_data: userData,
    custom_data: {
      currency: 'EGP',
      value,
      ...(contentIds.length ? { content_type: 'product' } : {}),
      content_ids: contentIds,
      contents,
      num_items: numItems,
      order_id: orderId,
    },
  };
}

/**
 * Dispatches Conversions API events to Meta Graph API without throwing or leaking secrets.
 */
export async function sendMetaCapiEvents(events, config, fetchImpl = globalThis.fetch) {
  if (!Array.isArray(events) || !events.length || !config?.pixelId || !config?.capiToken || typeof fetchImpl !== 'function') {
    return { ok: false, skipped: true };
  }

  const endpoint = `https://graph.facebook.com/${META_GRAPH_VERSION}/${encodeURIComponent(config.pixelId)}/events?access_token=${encodeURIComponent(config.capiToken)}`;
  const payload = {
    data: events,
    ...(config.testEventCode ? { test_event_code: config.testEventCode } : {}),
  };

  try {
    const result = await fetchImpl(endpoint, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(4500),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!result?.ok) {
      let errInfo = '';
      if (typeof result?.json === 'function') {
        const errJson = await result.json().catch(() => null);
        const err = errJson?.error;
        if (err && typeof err === 'object') {
          const safeMsg = String(err.message || '')
            .replace(/EAA[A-Za-z0-9_-]{8,}/g, '[redacted]')
            .slice(0, 200);
          errInfo = ` code=${err.code ?? ''} subcode=${err.error_subcode ?? ''} type=${err.type ?? ''} msg=${safeMsg}`;
        }
      }
      await result?.body?.cancel?.().catch(() => {});
      console.warn(`Meta CAPI request returned non-OK status (${result?.status || 0})${errInfo}`);
      return { ok: false, status: result?.status || 0 };
    }
    const data = await result.json().catch(() => null);
    if (data?.error) {
      const safeMsg = String(data.error.message || '')
        .replace(/EAA[A-Za-z0-9_-]{8,}/g, '[redacted]')
        .slice(0, 200);
      console.warn(`Meta CAPI response reported an upstream error code=${data.error.code ?? ''} subcode=${data.error.error_subcode ?? ''} msg=${safeMsg}`);
      return { ok: false, status: result.status };
    }
    return { ok: true, status: result.status };
  } catch {
    console.warn('Meta CAPI request could not be completed');
    return { ok: false };
  }
}
