// SideUp shipping, beside Bosta: admin-only. The admin books a confirmed order with SideUp from the order page,
// prints its airway bill, cancels it before pickup, and syncs statuses (SideUp has no webhook).
// Credentials live in Vercel env only: SIDEUP_EMAIL, SIDEUP_PASSWORD, and optionally SIDEUP_API_BASE (production host).
// Prices come from SideUp's separate Pricing Service, which also needs SIDEUP_CLIENT_ID and SIDEUP_CLIENT_SECRET.
import constants from '../constants.js';
import orderSecurity from '../order-security.js';
import { BEARER_TOKEN } from '../server/notification-config.mjs';

export const DEFAULT_SIDEUP_API = 'https://portal.beta.eg.sideup.co/api/merchants';
const PRICING_API = 'https://pricing-service.sideup.co/api';
const IDENTITY_TOKEN = 'https://identity-service.sideup.co/oauth/token';
const ORDER_COLUMNS = 'id,order_number,status,customer_name,phone,address,items,total,notes,bosta_state,sideup_state,sideup_order_id,sideup_tracking_code,sideup_status';
const ID = /^[A-Za-z0-9_-]{1,80}$/;
const NUMERIC_ID = /^[0-9]{1,12}$/;
const STATUS = /^[A-Za-z_]{2,40}$/;
const SYNC_LIMIT = 40;

// SideUp shipment status -> the store's order status, moving forward only.
const SHIPPED = new Set(['to_be_delivered', 'out_for_delivery', 'in_transit', 'picked_up', 'with_courier']);
export function nextOrderStatus(orderStatus, sideupStatus) {
  const status = String(sideupStatus || '').toLowerCase();
  if (SHIPPED.has(status) && ['confirmed', 'packing'].includes(orderStatus)) return 'shipped';
  if (status === 'delivered' && ['confirmed', 'packing', 'shipped'].includes(orderStatus)) return 'delivered';
  if (status === 'returned' && ['confirmed', 'packing', 'shipped', 'delivered'].includes(orderStatus)) return 'returned';
  return null;
}

class RequestError extends Error {
  constructor(status, code, details) {
    super(code);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const text = value => (typeof value === 'string' ? value.trim() : '');

function id(value, pattern = ID) {
  const result = String(value ?? '');
  if (!pattern.test(result)) throw new RequestError(422, 'INVALID_ID');
  return result;
}

export function sideupBase(env) {
  const raw = text(env.SIDEUP_API_BASE) || DEFAULT_SIDEUP_API;
  let url;
  try { url = new URL(raw); } catch { throw new RequestError(503, 'SIDEUP_NOT_CONFIGURED'); }
  if (url.protocol !== 'https:' || !/(^|\.)sideup\.co$/.test(url.hostname) || url.search || url.hash) {
    throw new RequestError(503, 'SIDEUP_NOT_CONFIGURED');
  }
  return url.href.replace(/\/+$/, '');
}

function egyptianPhone(value) {
  return orderSecurity.normalizeDigits(text(value)).replace(/[\s()-]/g, '').replace(/^(?:\+20|0020|20)(?=1\d{9}$)/, '0');
}

// What the courier sees on the airway bill: each line by name, size and count.
function itemDescription(value) {
  let items;
  try {
    items = typeof value === 'string' ? JSON.parse(value) : value;
    if (!Array.isArray(items) || !items.length) throw new Error();
  } catch {
    throw new RequestError(422, 'INVALID_ORDER');
  }
  const lines = items.map(item => {
    const name = text(item?.latin) || text(item?.name) || 'Perfume';
    const label = item?.is_custom_box ? `Gift box ${name}` : [name, text(item?.selectedSize)].filter(Boolean).join(' ');
    return `${label} x${Number(item?.qty) || 1}`;
  });
  const description = `Rou7: ${lines.join(', ')}`;
  return description.length > 200 ? `${description.slice(0, 197)}...` : description;
}

export function orderPayload(order, input) {
  const name = text(order.customer_name);
  const address = text(order.address);
  const phone = egyptianPhone(order.phone);
  if (name.length < 2 || address.length < 6 || !/^01[0125]\d{8}$/.test(phone)) throw new RequestError(422, 'INVALID_ORDER');
  if (!['cod', 'prepaid'].includes(input.payment)) throw new RequestError(422, 'INVALID_SHIPMENT');
  const weight = input.weight === undefined || input.weight === '' ? 0.5 : Number(input.weight);
  if (!Number.isFinite(weight) || weight <= 0 || weight > 30) throw new RequestError(422, 'INVALID_SHIPMENT');

  let cod = 0;
  if (input.payment === 'cod') {
    const shipping = text(String(input.shipping ?? ''));
    const total = Number(order.total);
    if (!/^\d{1,5}(?:\.\d{1,2})?$/.test(shipping) || !Number.isFinite(total) || total <= 0) throw new RequestError(422, 'INVALID_COD');
    cod = (Math.round(total * 100) + Math.round(Number(shipping) * 100)) / 100;
    if (cod > 30000) throw new RequestError(422, 'INVALID_COD');
  }
  const notes = text(input.notes).slice(0, 250);
  const courier = text(input.courier);
  if (courier && !/^[\p{L}\p{N} &._-]{2,60}$/u.test(courier)) throw new RequestError(422, 'INVALID_SHIPMENT');
  return {
    shipment_code: text(order.order_number) || `ROU7-${order.id}`,
    name: name.slice(0, 120),
    phone,
    address: address.slice(0, 400),
    area_id: Number(id(input.areaId, NUMERIC_ID)),
    weight,
    total_cash_collection: cod,
    zero_cash_collection: cod === 0,
    item_description: itemDescription(order.items),
    ...(notes ? { order_notes: notes } : {}),
    ...(courier ? { courier } : {}),
  };
}

const shipment = order => ({
  state: order.sideup_state || null,
  trackingCode: order.sideup_tracking_code || null,
  status: order.sideup_status || null,
  reference: text(order.order_number) || `ROU7-${order.id}`,
});

export function createSideupHandler({ fetchImpl = globalThis.fetch, env = process.env } = {}) {
  let session = null; // { key, token, until } — the Merchant API token lasts one hour

  async function request(url, { method = 'GET', headers = {}, body, raw = false } = {}) {
    const response = await fetchImpl(url, {
      method, headers, redirect: 'error', signal: AbortSignal.timeout(10000),
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const data = raw ? await response.text().catch(() => '') : await response.json().catch(() => null);
    if (!response.ok) note(url, method, response.status, data);
    return { ok: response.ok, status: response.status, data };
  }

  // The last SideUp refusal of this request, for the Vercel log and the admin's error line. Never holds a token or password.
  let upstream = null;
  function note(url, method, status, data) {
    let host;
    let path;
    try { ({ host, pathname: path } = new URL(url)); } catch { return; }
    if (!/(^|\.)sideup\.co$/.test(host)) return;
    const raw = typeof data === 'string' ? data : data?.message || data?.error_description || data?.error
      || (data?.errors && Object.values(data.errors).flat().join(' ')) || '';
    const message = String(raw).replace(/\s+/g, ' ').slice(0, 160);
    upstream = { status, path: `${host}${path}`.replace(/\/\d+(?=\/|$)/g, '/:id'), message };
    console.warn(`[sideup] ${method} ${upstream.path} -> ${status}${message ? ` ${message}` : ''}`);
  }

  function credentials() {
    const email = text(env.SIDEUP_EMAIL);
    const password = typeof env.SIDEUP_PASSWORD === 'string' ? env.SIDEUP_PASSWORD : '';
    if (!email || !password) throw new RequestError(503, 'SIDEUP_NOT_CONFIGURED');
    return { email, password, base: sideupBase(env) };
  }

  async function token(fresh = false) {
    const { email, password, base } = credentials();
    const key = `${base}|${email}`;
    if (!fresh && session?.key === key && session.until > Date.now()) return session.token;
    const result = await request(`${base}/login`, {
      method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: { email, password },
    });
    const value = result.data?.data?.access_token;
    if (result.status === 401 || result.status === 422 || result.status === 403) throw new RequestError(503, 'SIDEUP_LOGIN_REJECTED');
    if (!result.ok || typeof value !== 'string' || !value) throw new RequestError(502, 'SIDEUP_UNAVAILABLE');
    const seconds = Number(result.data.data.expires_in) || 3600;
    session = { key, token: value, until: Date.now() + Math.max(60, seconds - 300) * 1000 };
    return value;
  }

  // One Merchant API call; a 401 refreshes the login once and retries.
  async function sideup(path, options = {}) {
    const { base } = credentials();
    let result;
    for (const fresh of [false, true]) {
      const bearer = await token(fresh);
      result = await request(base + path, {
        ...options, headers: { Accept: 'application/json', Authorization: `Bearer ${bearer}`, ...(options.body ? { 'Content-Type': 'application/json' } : {}) },
      });
      if (result.status !== 401) break;
      session = null;
    }
    if (result.status === 401) throw new RequestError(503, 'SIDEUP_LOGIN_REJECTED');
    return result;
  }

  // SideUp's list answers are not uniform: data may be the array, or an object holding it (data.data, items, addresses…).
  async function list(path) {
    const result = await sideup(path);
    const data = result.data?.data ?? result.data;
    const rows = Array.isArray(data) ? data
      : Array.isArray(data?.data) ? data.data
      : Array.isArray(data?.items) ? data.items
      : data && typeof data === 'object' ? (Object.values(data).find(Array.isArray)
        // an object keyed by id ({ "0": {...}, "424": {...} }) is a list too
        ?? (Object.keys(data).length && Object.values(data).every(row => row && typeof row === 'object') ? Object.values(data) : null))
      : null;
    if (!result.ok || !Array.isArray(rows)) {
      if (result.ok) console.warn(`[sideup] GET ${path.replace(/\/\d+(?=\/|$)/g, '/:id')} unexpected shape: ${describe(result.data)}`);
      throw new RequestError(502, 'SIDEUP_UNAVAILABLE');
    }
    return rows;
  }
  // Field names and types only, for the log: never values.
  function describe(value, depth = 0) {
    if (Array.isArray(value)) return `[${value.length ? describe(value[0], depth + 1) : ''}]`;
    if (!value || typeof value !== 'object') return typeof value;
    if (depth > 1) return '{…}';
    return `{${Object.keys(value).slice(0, 12).map(key => `${key}:${describe(value[key], depth + 1)}`).join(',')}}`.slice(0, 300);
  }
  // An area row's pricing zone: zone_id in the docs; the live API sends zone (object or id) and zones.
  function zoneOf(row) {
    const candidates = [row?.zone_id, row?.zone?.id, typeof row?.zone !== 'object' ? row?.zone : undefined, row?.zones?.[0]?.id, row?.zones?.[0]];
    const found = candidates.find(value => value !== null && value !== undefined && typeof value !== 'object' && NUMERIC_ID.test(String(value)));
    return found === undefined ? null : String(found);
  }

  const cities = () => list('/city').then(rows => rows
    .filter(row => NUMERIC_ID.test(String(row?.id)) && text(row?.name))
    .map(row => ({ id: String(row.id), name: row.name, nameAr: text(row.name_ar) || row.name })));
  const areas = cityId => list(`/city/${id(cityId, NUMERIC_ID)}/areas`).then(rows => rows
    .filter(row => NUMERIC_ID.test(String(row?.id)) && text(row?.name))
    .map(row => ({ id: String(row.id), name: row.name, nameAr: text(row.name_ar) || row.name,
      ...(zoneOf(row) ? { zoneId: zoneOf(row) } : {}) })));

  // An area's pricing zone. The Egyptian API has no single-area lookup (GET /area/:id answers 404), so the zone is read
  // from the city's area list; when the city is unknown (the pickup address), every city is scanned once per warm instance.
  const zones = new Map();
  let scanned = false;
  async function cityZones(cityId) {
    const rows = await list(`/city/${id(cityId, NUMERIC_ID)}/areas`);
    for (const row of rows) {
      const zone = zoneOf(row);
      if (NUMERIC_ID.test(String(row?.id)) && zone) zones.set(String(row.id), zone);
    }
    if (rows.length && !rows.some(zoneOf)) console.warn(`[sideup] areas carry no zone; shape: ${describe(rows[0])}`);
  }
  async function areaZone(areaId, cityId) {
    const key = id(String(areaId), NUMERIC_ID);
    if (!zones.has(key) && cityId) await cityZones(cityId);
    if (!zones.has(key) && !scanned) {
      const direct = await sideup(`/area/${key}`);
      const zone = String(direct.data?.data?.zone_id ?? '');
      if (direct.ok && NUMERIC_ID.test(zone)) zones.set(key, zone);
      else {
        scanned = true;
        const all = await cities();
        for (let i = 0; i < all.length; i += 5) await Promise.all(all.slice(i, i + 5).map(city => cityZones(city.id).catch(() => null)));
      }
    }
    if (!zones.has(key)) throw new RequestError(502, 'SIDEUP_ZONE_UNKNOWN');
    return zones.get(key);
  }

  // The zone parcels leave from: the default pickup address's area.
  let pickupZone = null;
  async function fromZone() {
    if (pickupZone) return pickupZone;
    const addresses = await list('/myaddressess');
    const pickup = addresses.find(row => row?.is_default) || addresses[0];
    const own = zoneOf(pickup) || zoneOf(pickup?.area);
    const areaId = pickup?.area_id ?? pickup?.area?.id;
    if (!own && !NUMERIC_ID.test(String(areaId))) {
      console.warn(`[sideup] pickup address has no area or zone; shape: ${describe(pickup)}`);
      throw new RequestError(422, 'SIDEUP_PICKUP_REQUIRED');
    }
    pickupZone = own || await areaZone(areaId, pickup.city_id ?? pickup.city?.id ?? pickup.area?.city_id);
    return pickupZone;
  }

  // Pricing Service token (Identity Service password grant, lasts 15 days), kept per warm instance.
  let pricing = null;
  async function pricingToken(fresh = false) {
    const clientId = text(env.SIDEUP_CLIENT_ID);
    const clientSecret = text(env.SIDEUP_CLIENT_SECRET);
    if (!clientId || !clientSecret) throw new RequestError(503, 'SIDEUP_PRICING_NOT_CONFIGURED');
    const { email, password } = credentials();
    if (!fresh && pricing?.until > Date.now()) return pricing.token;
    const form = new URLSearchParams({ grant_type: 'password', client_id: clientId, client_secret: clientSecret, username: email, password });
    const response = await fetchImpl(IDENTITY_TOKEN, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
      headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded', 'x-tenant': 'eg' }, body: form.toString(),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) note(IDENTITY_TOKEN, 'POST', response.status, data);
    if ([400, 401, 403].includes(response.status)) throw new RequestError(503, 'SIDEUP_PRICING_REJECTED');
    if (!response.ok || typeof data?.access_token !== 'string' || !data.access_token) throw new RequestError(502, 'SIDEUP_QUOTE_UNAVAILABLE');
    const seconds = Number(data.expires_in) || 86400;
    pricing = { token: data.access_token, until: Date.now() + Math.max(60, seconds - 3600) * 1000 };
    return pricing.token;
  }

  // What each courier would charge for this parcel: delivery, extra weight and the COD fee, from the merchant's own rate card.
  async function quotes({ areaId, cityId, weight, cod }) {
    const [from, to] = await Promise.all([fromZone(), areaZone(areaId, cityId)]);
    const query = new URLSearchParams({ from_zone: from, to_zone: to, weight: String(weight), cod: String(cod), payment_method: cod > 0 ? 'COD' : 'PREPAID' });
    let result;
    for (const fresh of [false, true]) {
      result = await request(`${PRICING_API}/domestic-prices?${query}`, {
        headers: { Accept: 'application/json', 'x-tenant': 'eg', Authorization: `Bearer ${await pricingToken(fresh)}` },
      });
      if (result.status !== 401) break;
      pricing = null;
    }
    if (result.status === 401) throw new RequestError(503, 'SIDEUP_PRICING_REJECTED');
    if (!result.ok || !Array.isArray(result.data?.data)) throw new RequestError(502, 'SIDEUP_QUOTE_UNAVAILABLE');
    return result.data.data.flatMap(courier => {
      const price = (Array.isArray(courier?.prices) ? courier.prices : []).find(row => String(row?.to_zone_id) === to) || courier?.prices?.[0];
      const total = Number(price?.total_due);
      if (courier?.blocked || !text(courier?.name) || !Number.isFinite(total) || total < 0) return [];
      return [{
        courier: text(courier.name).slice(0, 60),
        deliveryTime: text(courier.delivery_time).slice(0, 40) || null,
        total,
        delivery: Number(price.summary?.basic_price ?? price.delivery_fees) || 0,
        weightFee: Number(price.summary?.extra_weight_fees) || 0,
        codFee: Number(price.summary?.COD_fees) || 0,
      }];
    }).sort((a, b) => a.total - b.total);
  }

  // The SideUp order matching our shipment code, read through the keyword search.
  async function findShipment(code) {
    const query = new URLSearchParams({ keyword: code, page: '1', per_page: '10' });
    const result = await sideup(`/order?${query}`);
    const items = result.data?.data?.items;
    if (!result.ok || !Array.isArray(items)) throw new RequestError(502, 'SIDEUP_UNAVAILABLE');
    return items.find(item => String(item?.shipment_code) === code) || null;
  }

  function output(res, status, data, headers = {}) {
    res.statusCode = status;
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
    res.end(JSON.stringify(data));
  }

  return async function handle(req, res) {
    upstream = null;
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return output(res, 405, { code: 'METHOD_NOT_ALLOWED' });
    }
    const authorization = req.headers.authorization;
    if (typeof authorization !== 'string' || !BEARER_TOKEN.test(authorization)) return output(res, 401, { code: 'SIGN_IN_REQUIRED' });
    let input;
    try {
      input = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    } catch {
      return output(res, 400, { code: 'INVALID_REQUEST' });
    }
    const db = (path, options = {}) => request(`${constants.SUPABASE_URL}/rest/v1/${path}`, {
      ...options,
      headers: { apikey: constants.SUPABASE_ANON, Authorization: authorization, 'Content-Type': 'application/json', Prefer: 'return=representation' },
    });

    try {
      const access = await db('rpc/is_rooh_admin', { method: 'POST', body: {} });
      if (!access.ok || access.data !== true) throw new RequestError(403, 'ADMIN_REQUIRED');
      if (!input || typeof input !== 'object' || Array.isArray(input)) throw new RequestError(400, 'INVALID_REQUEST');
      credentials();

      if (input.action === 'connection') {
        const pickups = await list('/myaddressess').catch(error => {
          if (error instanceof RequestError && error.code === 'SIDEUP_LOGIN_REJECTED') throw error;
          return [];
        });
        return output(res, 200, { connected: true, pickups: pickups.length });
      }
      if (input.action === 'cities') return output(res, 200, { cities: await cities() });
      if (input.action === 'areas') return output(res, 200, { areas: await areas(input.cityId) });

      if (input.action === 'sync') {
        // Open SideUp shipments, oldest first; each gets its latest status, and the order moves forward when it should.
        const open = await db(`orders?select=${ORDER_COLUMNS}&sideup_state=eq.created&status=in.(confirmed,packing,shipped)&order=created_at&limit=${SYNC_LIMIT}`);
        if (!open.ok || !Array.isArray(open.data)) throw new RequestError(503, 'SHIPPING_STORE_UNAVAILABLE');
        let updated = 0;
        let moved = 0;
        for (const order of open.data) {
          const found = await findShipment(shipment(order).reference).catch(() => null);
          const status = text(found?.shipment_status);
          if (!STATUS.test(status)) continue;
          const next = nextOrderStatus(order.status, status);
          if (status === order.sideup_status && !next) continue;
          const saved = await db(`orders?id=eq.${encodeURIComponent(order.id)}&status=eq.${order.status}&sideup_state=eq.created`, {
            method: 'PATCH', body: { sideup_status: status, sideup_status_at: new Date().toISOString(), ...(next ? { status: next } : {}) },
          });
          if (saved.ok && saved.data?.[0]) {
            updated += 1;
            if (next) moved += 1;
          }
        }
        return output(res, 200, { checked: open.data.length, updated, moved });
      }

      if (!['create', 'cancel', 'label', 'quote'].includes(input.action)) throw new RequestError(400, 'INVALID_REQUEST');
      const orderId = id(input.orderId);
      const orderPath = `orders?id=eq.${orderId}&select=${ORDER_COLUMNS}`;
      const existing = await db(orderPath);
      if (!existing.ok) throw new RequestError(503, 'SHIPPING_STORE_UNAVAILABLE');
      const order = existing.data?.[0];
      if (!order) throw new RequestError(404, 'ORDER_NOT_FOUND');

      if (input.action === 'label') {
        if (order.sideup_state !== 'created' || !NUMERIC_ID.test(String(order.sideup_order_id))) throw new RequestError(409, 'NO_SIDEUP_SHIPMENT');
        const result = await (async () => {
          const { base } = credentials();
          for (const fresh of [false, true]) {
            const got = await request(`${base}/orders/${order.sideup_order_id}/printSingleBillIframe`, {
              headers: { Accept: 'text/html', Authorization: `Bearer ${await token(fresh)}` }, raw: true,
            });
            if (got.status !== 401) return got;
            session = null;
          }
          throw new RequestError(503, 'SIDEUP_LOGIN_REJECTED');
        })();
        if (!result.ok || !/<html[\s>]/i.test(result.data)) throw new RequestError(502, 'SIDEUP_LABEL_UNAVAILABLE');
        return output(res, 200, { html: result.data });
      }

      if (input.action === 'cancel') {
        if (order.sideup_state !== 'created' || !NUMERIC_ID.test(String(order.sideup_order_id))) throw new RequestError(409, 'NO_SIDEUP_SHIPMENT');
        const result = await sideup(`/orders/${order.sideup_order_id}/cancelNormalOrder`, { method: 'POST' });
        if (!result.ok) throw new RequestError(result.status === 422 || result.status === 400 ? 409 : 502, result.status === 422 || result.status === 400 ? 'SIDEUP_CANCEL_TOO_LATE' : 'SIDEUP_UNAVAILABLE');
        // Cancelled before pickup: the order is free to ship again, with SideUp or Bosta.
        const cleared = await db(`${orderPath}&sideup_state=eq.created`, {
          method: 'PATCH', body: { sideup_state: null, sideup_order_id: null, sideup_tracking_code: null, sideup_status: 'cancelled', sideup_status_at: new Date().toISOString() },
        });
        if (!cleared.ok || !cleared.data?.[0]) throw new RequestError(409, 'SIDEUP_REVIEW');
        return output(res, 200, { cancelled: true });
      }

      if (input.action === 'quote') {
        // Read-only: the same parcel the create button would send, priced by every courier on the account.
        const payload = orderPayload(order, input);
        return output(res, 200, { quotes: await quotes({ areaId: payload.area_id, cityId: NUMERIC_ID.test(String(input.cityId)) ? String(input.cityId) : undefined, weight: payload.weight, cod: payload.total_cash_collection }) });
      }

      // create
      if (order.sideup_state === 'created') return output(res, 200, { shipment: shipment(order) });
      if (order.sideup_state) throw new RequestError(409, 'SIDEUP_REVIEW');
      if (order.bosta_state) throw new RequestError(409, 'SHIPPED_WITH_BOSTA');
      if (!['confirmed', 'packing'].includes(order.status)) throw new RequestError(409, 'CONFIRM_ORDER_FIRST');
      const payload = orderPayload(order, input);

      const reserved = await db(`${orderPath}&status=in.(confirmed,packing)&sideup_state=is.null&bosta_state=is.null`, {
        method: 'PATCH', body: { sideup_state: 'creating' },
      });
      if (!reserved.ok) throw new RequestError(503, 'SHIPPING_STORE_UNAVAILABLE');
      if (!reserved.data?.[0]) throw new RequestError(409, 'ORDER_CHANGED');
      const record = body => db(`${orderPath}&sideup_state=eq.creating`, { method: 'PATCH', body });

      let created;
      try {
        created = await sideup('/order/store', { method: 'POST', body: payload });
      } catch (error) {
        // Unknown outcome (timeout): SideUp may have the shipment, so the admin checks before sending again.
        await record({ sideup_state: error instanceof RequestError ? null : 'needs_review' }).catch(() => null);
        throw error instanceof RequestError ? error : new RequestError(409, 'SIDEUP_REVIEW');
      }
      const data = created.data?.data;
      const orderRef = String(data?.id ?? '');
      if (!created.ok || !NUMERIC_ID.test(orderRef)) {
        const rejected = [400, 403, 422].includes(created.status);
        await record({ sideup_state: rejected ? null : 'needs_review' }).catch(() => null);
        if (!rejected) throw new RequestError(409, 'SIDEUP_REVIEW');
        const fields = Object.keys(created.data?.errors || {});
        const code = fields.some(field => /area/.test(field)) ? 'INVALID_DESTINATION'
          : fields.some(field => /cash|cod/.test(field)) ? 'INVALID_COD'
          : fields.some(field => /name|phone|address/.test(field)) ? 'INVALID_ORDER'
          : fields.some(field => /shipment_code/.test(field)) ? 'SIDEUP_DUPLICATE' : 'SIDEUP_REJECTED';
        throw new RequestError(created.status === 403 ? 503 : 422, created.status === 403 ? 'SIDEUP_NOT_ALLOWED' : code, fields.length ? { fields: fields.slice(0, 8) } : undefined);
      }
      const status = STATUS.test(text(data.shipment_status)) ? text(data.shipment_status) : null;
      const tracking = /^[A-Za-z0-9-]{3,40}$/.test(String(data.tracking_code ?? '')) ? String(data.tracking_code) : null;
      const saved = await record({
        sideup_state: 'created', sideup_order_id: orderRef, sideup_tracking_code: tracking, sideup_status: status, sideup_status_at: new Date().toISOString(),
      }).catch(() => null);
      if (!saved?.ok || !saved.data?.[0]) throw new RequestError(409, 'SIDEUP_REVIEW', { shipment: { state: 'needs_review', trackingCode: tracking } });
      return output(res, 201, { shipment: shipment(saved.data[0]) });
    } catch (error) {
      if (!(error instanceof RequestError)) console.warn(`[sideup] ${input?.action || 'request'} failed: ${String(error?.message || error).slice(0, 160)}`);
      return output(res, error instanceof RequestError ? error.status : 502,
        { code: error instanceof RequestError ? error.code : 'SIDEUP_UNAVAILABLE', ...error.details, ...(upstream ? { upstream } : {}) });
    }
  };
}

export default createSideupHandler();
