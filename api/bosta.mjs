import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import constants from '../constants.js';
import orderSecurity from '../order-security.js';
import { BEARER_TOKEN, isAdminUser, whatsappConfig } from '../server/notification-config.mjs';
import { STORE_URL } from '../server/meta-config.mjs';
import { metaBrowserIds } from './commerce-events.mjs';

const BOSTA_API = 'https://app.bosta.co/api/v2';
const EGYPT = '60e4482c7cb7d4bc4849c4d5';
const ORDER_COLUMNS = 'id,order_number,status,customer_name,phone,address,items,total,bosta_state,bosta_delivery_id,bosta_tracking_number';
const PARCEL_SIZES = new Set(['SMALL', 'MEDIUM', 'LARGE']);
const TRACKING_NUMBER = /^[0-9]{4,24}$/;
const ID = /^[A-Za-z0-9_-]{1,80}$/;
const REQUEST_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHIPMENT_REJECTIONS = new Map([
  [1073, 'BOSTA_PICKUP_REQUIRED'],
  [3001, 'INVALID_DESTINATION'],
  [3002, 'INVALID_DESTINATION'],
  [3003, 'INVALID_DESTINATION'],
  [3004, 'INVALID_DESTINATION'],
  [3007, 'INVALID_COD'],
  [3009, 'INVALID_DESTINATION'],
]);
const VALIDATION_FIELDS = [
  [/\bspecs\.(?:size|packageType)\b|\bpackage\s*(?:type|size)\b/i, 'BOSTA_PACKAGE_REJECTED'],
  [/\bcod\b|\bcash on delivery\b/i, 'BOSTA_COD_REJECTED'],
  [/\b(?:dropOffAddress|firstLine|districtId|zoneId|cityId)\b/i, 'INVALID_DESTINATION'],
  [/\b(?:receiver|firstName|lastName|phone)\b/i, 'INVALID_ORDER'],
  [/\b(?:businessLocationId|pickup location)\b/i, 'BOSTA_PICKUP_REQUIRED'],
];

class RequestError extends Error {
  constructor(status, code, details) {
    super(code);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function id(value) {
  const result = String(value ?? '');
  if (!ID.test(result)) throw new RequestError(422, 'INVALID_ID');
  return result;
}

// What the courier sees on the airway bill: each line by name, size and count.
function packageDetails(value) {
  let items;
  try {
    items = typeof value === 'string' ? JSON.parse(value) : value;
    if (!Array.isArray(items) || !items.length) throw new Error();
    if (items.some(item => !Number.isSafeInteger(Number(item?.qty)) || Number(item.qty) <= 0)) throw new Error();
  } catch {
    throw new RequestError(422, 'INVALID_ORDER');
  }
  const lines = items.map(item => {
    const name = text(item.latin) || text(item.name) || 'Perfume';
    const label = item.is_custom_box ? `Gift box ${name}` : [name, text(item.selectedSize)].filter(Boolean).join(' ');
    return `${label} x${Number(item.qty)}`;
  });
  const description = `Rou7: ${lines.join(', ')}`;
  return {
    description: description.length > 200 ? `${description.slice(0, 197)}...` : description,
    itemsCount: items.reduce((sum, item) => sum + Number(item.qty), 0),
  };
}

function egyptianPhone(value) {
  return orderSecurity.normalizeDigits(text(value)).replace(/[\s()-]/g, '').replace(/^(?:\+20|0020|20)(?=1\d{9}$)/, '0');
}

function deliveryPayload(order, input, location, pickupId) {
  const name = text(order.customer_name).split(/\s+/);
  const address = text(order.address);
  const phone = egyptianPhone(order.phone);
  if (!name[0] || address.length < 6 || !/^01[0125]\d{8}$/.test(phone)) {
    throw new RequestError(422, 'INVALID_ORDER');
  }
  if (!PARCEL_SIZES.has(input.packageType) || !['cod', 'prepaid'].includes(input.payment)) {
    throw new RequestError(422, 'INVALID_SHIPMENT');
  }

  let cod = 0;
  if (input.payment === 'cod') {
    const shipping = text(input.shipping);
    const total = Number(order.total);
    if (!/^\d{1,5}(?:\.\d{1,2})?$/.test(shipping) || !Number.isFinite(total) || total <= 0) {
      throw new RequestError(422, 'INVALID_COD');
    }
    cod = (Math.round(total * 100) + Math.round(Number(shipping) * 100)) / 100;
    if (cod > 30000) throw new RequestError(422, 'INVALID_COD');
  }

  const businessReference = text(order.order_number) || `ROU7-${order.id}`;
  return {
    type: 10,
    allowToOpenPackage: false,
    specs: {
      packageType: 'Parcel',
      size: input.packageType,
      packageDetails: packageDetails(order.items),
    },
    cod,
    businessReference,
    receiver: { firstName: name[0], lastName: name.slice(1).join(' ') || name[0], phone },
    dropOffAddress: { city: location.city.name, districtId: location.district.id, firstLine: address },
    ...(pickupId ? { businessLocationId: pickupId } : {}),
  };
}

function shipment(order) {
  return {
    state: order.bosta_state || null,
    trackingNumber: order.bosta_tracking_number || null,
    reference: text(order.order_number) || `ROU7-${order.id}`,
  };
}

// The delivery fee for a Bosta city from shipping_rates rows, or null when the store does not deliver there.
export function cityFee(rates, cityId) {
  const own = rates.find(rate => rate.city_id === cityId);
  if (own && own.is_active === false) return null;
  return Number(own?.fee ?? rates.find(rate => rate.city_id === 'default')?.fee ?? constants.DELIVERY_FEE);
}

export async function resolveCustomerAuth(req, requestImpl) {
  const authorization = req?.headers?.authorization;
  if (typeof authorization !== 'string' || !BEARER_TOKEN.test(authorization)) return null;
  try {
    const result = await requestImpl(`${constants.SUPABASE_URL}/auth/v1/user`, {
      headers: { apikey: constants.SUPABASE_ANON, Authorization: authorization },
    });
    if (!result?.ok) return null;
    const user = result.data;
    if (!user?.id || !user.email_confirmed_at || user.is_anonymous === true || isAdminUser(user)) return null;
    return authorization;
  } catch {
    return null;
  }
}

export function createBostaHandler({ fetchImpl = globalThis.fetch, env = process.env } = {}) {
  async function request(url, { method = 'GET', headers = {}, body } = {}) {
    const response = await fetchImpl(url, {
      method, headers, redirect: 'error', signal: AbortSignal.timeout(8000),
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const data = await response.json().catch(() => null);
    return { ok: response.ok, status: response.status, data };
  }

  async function directory(path, select) {
    const result = await request(BOSTA_API + path);
    if (!result.ok || result.data?.success !== true) throw new RequestError(502, 'DIRECTORY_UNAVAILABLE');
    return select(result.data.data);
  }

  const cities = () => directory(`/cities?countryId=${EGYPT}`, data => (data?.list || [])
    .filter(city => city.dropOffAvailability === true && ID.test(city._id) && text(city.name))
    .map(city => ({ id: city._id, name: city.name, nameAr: text(city.nameAr) || city.name })));

  const districts = cityId => directory(`/cities/${id(cityId)}/districts`, data => (Array.isArray(data) ? data : [])
    .filter(district => district.dropOffAvailability === true && ID.test(district.districtId) && text(district.districtName))
    .map(district => ({ id: district.districtId, name: district.districtName, nameAr: text(district.districtOtherName) || district.districtName })));

  async function resolvePickupLocation(key, pickupId) {
    const result = await request(BOSTA_API + '/pickup-locations', { headers: { Authorization: key } });
    if (result.status === 401 || result.status === 403) throw new RequestError(503, 'BOSTA_KEY_REJECTED');
    if (!result.ok || result.data?.success !== true) throw new RequestError(502, 'SHIPPING_UNAVAILABLE');
    const data = result.data.data;
    const locations = (Array.isArray(data) ? data : data?.list || data?.pickupLocations || [])
      .filter(location => ID.test(text(location?._id)) && location.isActive !== false);
    if (!locations.length || (pickupId && !locations.some(location => location._id === pickupId))) {
      throw new RequestError(422, 'BOSTA_PICKUP_REQUIRED');
    }
    return locations.find(location => location._id === pickupId)
      || locations.find(location => location.isDefault === true)
      || (locations.length === 1 ? locations[0] : null);
  }

  function database(authorization, path, options) {
    return request(`${constants.SUPABASE_URL}/rest/v1/${path}`, {
      ...options,
      headers: { apikey: constants.SUPABASE_ANON, Authorization: authorization, 'Content-Type': 'application/json', Prefer: 'return=representation' },
    });
  }

  const anonAuthorization = `Bearer ${constants.SUPABASE_ANON}`;
  async function shippingRates() {
    const result = await database(anonAuthorization, 'shipping_rates?select=city_id,fee,is_active');
    if (!result.ok || !Array.isArray(result.data)) throw new RequestError(503, 'SHIPPING_STORE_UNAVAILABLE');
    return result.data;
  }
  // True when any cart line is a perfume whose catalog notes carry free_shipping: true.
  async function shipsFree(items) {
    if (!Array.isArray(items)) return false;
    const ids = new Set(items.filter(item => item && item.is_custom_box !== true).map(item => String(item.product_id ?? '')));
    if (!ids.size) return false;
    const result = await database(anonAuthorization, 'rpc/get_public_catalog', { method: 'POST', body: { p_in_stock_only: false } });
    if (!result.ok || !Array.isArray(result.data)) throw new RequestError(503, 'SHIPPING_STORE_UNAVAILABLE');
    return result.data.some(product => {
      if (!ids.has(String(product?.id ?? ''))) return false;
      try {
        const meta = typeof product.notes === 'string' ? JSON.parse(product.notes) : product.notes;
        return meta?.free_shipping === true;
      } catch (_) {
        return false;
      }
    });
  }
  const checkoutSecret = key => createHmac('sha256', key).update('rou7-bosta-checkout-v1').digest('hex');
  // Bosta sends this back in the Authorization header of every status webhook; derived, so no extra env var.
  const webhookSecret = key => createHmac('sha256', key).update('rou7-bosta-webhook-v1').digest('hex');

  async function webhook(req, input) {
    const key = text(env.BOSTA_API_KEY);
    const given = Buffer.from(text(req.headers.authorization));
    const expected = Buffer.from(`Bearer ${key ? webhookSecret(key) : ''}`);
    if (!key || given.length !== expected.length || !timingSafeEqual(given, expected)) throw new RequestError(401, 'SIGN_IN_REQUIRED');
    const trackingNumber = String(input?.trackingNumber ?? '');
    const state = Number(input?.state);
    if (!TRACKING_NUMBER.test(trackingNumber) || !Number.isSafeInteger(state) || state < 0 || state > 999) {
      throw new RequestError(422, 'INVALID_REQUEST');
    }
    const result = await database(anonAuthorization, 'rpc/rooh_bosta_webhook_update', { method: 'POST', body: {
      p_secret: checkoutSecret(key), p_tracking: trackingNumber, p_state: state, p_type: text(input?.type).slice(0, 40) || null,
    } });
    if (!result.ok) throw new RequestError(503, 'SHIPPING_STORE_UNAVAILABLE');
    return { updated: result.data === true };
  }

  async function checkoutRpc(name, body, authorization = anonAuthorization) {
    let result = await database(authorization, `rpc/${name}`, { method: 'POST', body });
    if (!result.ok && result.status === 401 && name === 'rooh_begin_bosta_checkout' && authorization !== anonAuthorization) {
      result = await database(anonAuthorization, `rpc/${name}`, { method: 'POST', body });
    }
    if (!result.ok) {
      const message = result.data?.message;
      const codes = {
        CHECKOUT_SHIPPING_DISABLED: 503, INVALID_PHONE: 422, INVALID_COD: 422, RATE_LIMITED: 429,
        CHECKOUT_TOTAL_CHANGED: 409, INSUFFICIENT_STOCK: 409, NOT_IN_STOCK: 409, INVALID_PRODUCT: 409,
        COUPON_INVALID: 422, COUPON_EXPIRED: 422, COUPON_MIN_SUBTOTAL: 422, COUPON_USED_UP: 422, COUPON_ALREADY_USED: 422,
      };
      if (Object.hasOwn(codes, message)) throw new RequestError(codes[message], message === 'NOT_IN_STOCK' ? 'INSUFFICIENT_STOCK' : message);
      throw new RequestError(503, 'CHECKOUT_SHIPPING_UNAVAILABLE');
    }
    return result.data;
  }

  async function destination(cityId, districtId) {
    const [cityList, districtList] = await Promise.all([cities(), districts(cityId)]);
    const city = cityList.find(candidate => candidate.id === cityId);
    const district = districtList.find(candidate => candidate.id === districtId);
    if (!city || !district) throw new RequestError(422, 'INVALID_DESTINATION');
    return { city, district };
  }

  async function estimate(key, pickup, city, cod) {
    const pickupCity = text(pickup?.address?.city?.name);
    if (!pickupCity) throw new RequestError(422, 'BOSTA_PICKUP_REQUIRED');
    const query = new URLSearchParams({ pickupCity, dropOffCity: city.name, size: 'Normal', type: 'SEND', cod: String(cod) });
    const result = await request(BOSTA_API + '/pricing/shipment/calculator?' + query, { headers: { Authorization: key } });
    const amount = (result.data?.data ?? result.data)?.priceAfterVat;
    if (!result.ok || result.data?.success === false || !/^\d+(?:\.\d+)?$/.test(String(amount))) {
      throw new RequestError(502, 'BOSTA_QUOTE_UNAVAILABLE');
    }
    const cents = Math.round(Number(amount) * 100);
    if (!Number.isSafeInteger(cents)) throw new RequestError(502, 'BOSTA_QUOTE_UNAVAILABLE');
    return cents;
  }

  async function checkout(req, input) {
    const key = text(env.BOSTA_API_KEY);
    if (!key) throw new RequestError(503, 'CHECKOUT_SHIPPING_DISABLED');
    const secret = checkoutSecret(key);
    const cityFeeOrFail = async cityId => {
      const fee = cityFee(await shippingRates(), cityId);
      if (fee === null) throw new RequestError(422, 'INVALID_DESTINATION');
      return fee;
    };
    if (input.action === 'checkout-quote') {
      const active = await checkoutRpc('rooh_bosta_checkout_status', { p_secret: secret });
      if (!active) throw new RequestError(503, 'CHECKOUT_SHIPPING_DISABLED');
      return { fee: await cityFeeOrFail(input.cityId ? id(input.cityId) : 'default') };
    }
    const sourceIp = text(req.headers['x-vercel-forwarded-for'] || req.headers['x-forwarded-for']).split(',')[0].trim();
    if (!isIP(sourceIp)) throw new RequestError(503, 'CHECKOUT_SHIPPING_UNAVAILABLE');
    const source = createHmac('sha256', secret).update(sourceIp).digest('hex');
    if (!REQUEST_ID.test(text(input.requestId))) throw new RequestError(422, 'INVALID_REQUEST');
    const requestInfo = { p_secret: secret, p_request_id: input.requestId, p_source: source };
    const previous = await checkoutRpc('rooh_begin_bosta_checkout', { ...requestInfo, p_order: null });
    if (previous) return previous;
    if (!(await checkoutRpc('rooh_bosta_quote_limit', { p_secret: secret, p_source: source }))) {
      throw new RequestError(429, 'RATE_LIMITED');
    }
    // After the retry lookup: an order already placed is returned even if its city was turned off since.
    const cityFeeValue = await cityFeeOrFail(id(input.cityId));

    const subtotal = input.subtotal;
    if (typeof subtotal !== 'number' || !Number.isFinite(subtotal) || subtotal <= 0 || subtotal > 30000) throw new RequestError(422, 'INVALID_COD');
    const subtotalCents = Math.round(subtotal * 100);
    if (subtotalCents + cityFeeValue * 100 > 3000000) throw new RequestError(422, 'INVALID_COD');
    // The old pick-your-own gift box is gone; the database prices any is_custom_box row (even "true" as text)
    // as that box, while the free-shipping check below would read it as a perfume. Neither can be sent now.
    if (Array.isArray(input.items) && input.items.some(item => item?.is_custom_box !== undefined && item?.is_custom_box !== false)) {
      throw new RequestError(409, 'INVALID_PRODUCT');
    }
    // A perfume flagged free_shipping in the admin makes the whole order ship free (app.js cartShipsFree).
    const fee = (await shipsFree(input.items)) ? 0 : cityFeeValue;
    if (fee !== input.fee) throw new RequestError(409, 'CHECKOUT_FEE_CHANGED', { fee });

    const name = text(input.name);
    const phone = egyptianPhone(input.phone);
    const street = text(input.address);
    if (!/^01[0125]\d{8}$/.test(phone)) throw new RequestError(422, 'INVALID_PHONE');
    if (name.length < 2 || name.length > 120 || street.length < 6 || street.length > 400 ||
        !Array.isArray(input.items) || input.items.length < 1 || input.items.length > 25) throw new RequestError(422, 'INVALID_ORDER');
    if (input.items.some(item => !orderSecurity.isValidQuantity(item?.qty))) throw new RequestError(422, 'INVALID_QUANTITY');
    const coupon = text(input.coupon);
    if (coupon && !/^[A-Za-z0-9_-]{1,30}$/.test(coupon)) throw new RequestError(422, 'COUPON_INVALID');
    const [location, pickup, verifiedAuth] = await Promise.all([
      destination(id(input.cityId), id(input.districtId)),
      resolvePickupLocation(key, text(env.BOSTA_PICKUP_LOCATION_ID)),
      resolveCustomerAuth(req, request),
    ]);
    const address = [location.city.nameAr, location.district.nameAr, street].join('، ');
    if (address.length > 400) throw new RequestError(422, 'INVALID_ORDER');
    const whatsappLanguage = input.whatsappOptIn === true && whatsappConfig(env)
      ? (input.language === 'en' ? 'en_US' : 'ar')
      : null;
    const order = await checkoutRpc('rooh_begin_bosta_checkout', {
      ...requestInfo, p_order: { name, phone, address, items: input.items, subtotal: subtotalCents / 100, fee, coupon: coupon || null,
        whatsapp_language: whatsappLanguage, meta: metaBrowserIds(req) },
    }, verifiedAuth || anonAuthorization);
    if (!order?.order_number) throw new RequestError(503, 'SHIPPING_STORE_UNAVAILABLE');
    if (!order.reserved) return order;
    const receipt = { order_number: order.order_number, total: order.total, shipping_fee: fee, items: order.items };
    const record = async result => {
      const saved = await checkoutRpc('rooh_finish_bosta_checkout', {
        p_secret: secret, p_request_id: input.requestId, p_result: result,
      });
      return { ok: saved === true, data: saved ? [{ ...order, ...result }] : [] };
    };
    // Pre-ordered bottles are not in stock yet: no shipment now; the admin books it from the order page when they arrive.
    if (Array.isArray(order.items) && order.items.some(item => item?.preorder === true)) {
      await record({ bosta_state: null }).catch(() => null);
      return { ...receipt, preorder: true };
    }
    try {
      const shipping = await book(order, { packageType: 'MEDIUM', payment: 'cod', shipping: String(fee) }, location, pickup, key, record);
      return { ...receipt, trackingNumber: shipping.trackingNumber };
    } catch {
      // The customer already has an order. Keep it for follow-up in the admin dashboard.
      return receipt;
    }
  }

  async function book(order, input, location, pickup, key, record) {
    let created;
    try {
      const payload = {
        ...deliveryPayload(order, input, location, pickup?._id),
        webhookUrl: `${STORE_URL}/api/bosta?webhook=1`,
        webhookCustomHeaders: { Authorization: `Bearer ${webhookSecret(key)}` },
      };
      created = await request(BOSTA_API + '/deliveries?apiVersion=1', {
        method: 'POST', headers: { Authorization: key, 'Content-Type': 'application/json' }, body: payload,
      });
    } catch (error) {
      await record({ bosta_state: error instanceof RequestError ? null : 'needs_review' }).catch(() => null);
      throw error instanceof RequestError ? error : new RequestError(409, 'SHIPMENT_REVIEW');
    }

    const delivery = created.data?.data || created.data;
    const deliveryId = String(delivery?._id || '');
    const trackingNumber = String(delivery?.trackingNumber || '');
    if (!created.ok || created.data?.success === false || !ID.test(deliveryId) || !TRACKING_NUMBER.test(trackingNumber)) {
      const rawCode = String(created.data?.errorCode ?? '');
      const providerCode = /^\d{3,6}$/.test(rawCode) ? Number(rawCode) : null;
      const rejectionCode = SHIPMENT_REJECTIONS.get(providerCode);
      const validationCode = providerCode === 777
        ? VALIDATION_FIELDS.find(([pattern]) => pattern.test(text(created.data?.message)))?.[1]
        : null;
      const rejected = [400, 401, 403, 422].includes(created.status)
        || (created.ok && created.data?.success === false && rejectionCode);
      const updated = await record({ bosta_state: rejected ? null : 'needs_review' }).catch(() => null);
      if (!updated?.ok || !updated.data?.[0] || !rejected) throw new RequestError(409, 'SHIPMENT_REVIEW');
      const denied = created.status === 401 || created.status === 403;
      throw new RequestError(denied ? 503 : 422, denied ? 'BOSTA_KEY_REJECTED' : rejectionCode || validationCode || 'BOSTA_REJECTED',
        providerCode ? { providerCode } : undefined);
    }

    const saved = await record({ bosta_state: 'created', bosta_delivery_id: deliveryId, bosta_tracking_number: trackingNumber }).catch(() => null);
    if (!saved?.ok || !saved.data?.[0]) {
      throw new RequestError(409, 'SHIPMENT_REVIEW', { shipment: { state: 'needs_review', trackingNumber, reference: shipment(order).reference } });
    }
    return shipment(saved.data[0]);
  }

  function output(res, status, data, cacheControl = 'private, no-store') {
    res.statusCode = status;
    res.setHeader('Cache-Control', cacheControl);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(data));
  }

  return async function handle(req, res) {
    if (req.method === 'GET') {
      const params = new URL(req.url || '/', 'https://rou7.invalid').searchParams;
      const action = params.get('directory');
      const cache = 'public, max-age=300, s-maxage=600, stale-while-revalidate=600';
      try {
        if (action === 'cities') {
          const [list, rates] = await Promise.all([cities(), shippingRates()]);
          // Each city carries its delivery fee; cities the store does not deliver to are left out.
          return output(res, 200, { cities: list.flatMap(city => {
            const fee = cityFee(rates, city.id);
            return fee === null ? [] : [{ ...city, fee }];
          }) }, cache);
        }
        if (action === 'districts') {
          const cityId = id(params.get('cityId'));
          if (!(await cities()).some(city => city.id === cityId)) throw new RequestError(422, 'INVALID_DESTINATION');
          return output(res, 200, { districts: await districts(cityId) }, cache);
        }
      } catch (error) {
        return output(res, error instanceof RequestError ? error.status : 502,
          { code: error instanceof RequestError ? error.code : 'DIRECTORY_UNAVAILABLE' });
      }
    }
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      return output(res, 405, { code: 'METHOD_NOT_ALLOWED' });
    }
    let input;
    try {
      input = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    } catch {
      return output(res, 400, { code: 'INVALID_REQUEST' });
    }
    if (new URL(req.url || '/', 'https://rou7.invalid').searchParams.get('webhook') === '1') {
      try {
        return output(res, 200, await webhook(req, input));
      } catch (error) {
        return output(res, error instanceof RequestError ? error.status : 502, { code: error instanceof RequestError ? error.code : 'SHIPPING_UNAVAILABLE' });
      }
    }
    if (input && ['checkout-place', 'checkout-quote'].includes(input.action)) {
      try {
        return output(res, 200, await checkout(req, input));
      } catch (error) {
        return output(res, error instanceof RequestError ? error.status : 502,
          { code: error instanceof RequestError ? error.code : 'CHECKOUT_SHIPPING_UNAVAILABLE', ...error.details });
      }
    }
    const authorization = req.headers.authorization;
    if (typeof authorization !== 'string' || !BEARER_TOKEN.test(authorization)) {
      return output(res, 401, { code: 'SIGN_IN_REQUIRED' });
    }

    const db = (path, options) => database(authorization, path, options);

    try {
      const access = await db('rpc/is_rooh_admin', { method: 'POST', body: {} });
      if (!access.ok || access.data !== true) throw new RequestError(403, 'ADMIN_REQUIRED');

      const key = text(env.BOSTA_API_KEY);
      if (!key) throw new RequestError(503, 'BOSTA_NOT_CONFIGURED');
      const pickupId = text(env.BOSTA_PICKUP_LOCATION_ID);
      if (pickupId && !ID.test(pickupId)) throw new RequestError(503, 'BOSTA_NOT_CONFIGURED');
      if (!input || typeof input !== 'object' || Array.isArray(input)) throw new RequestError(400, 'INVALID_REQUEST');
      if (input.action === 'checkout-settings') {
        const secret = checkoutSecret(key);
        const enabled = typeof input.enabled === 'boolean'
          ? await db('rpc/rooh_set_bosta_checkout', { method: 'POST', body: {
            p_hash: input.enabled ? createHash('sha256').update(secret).digest('hex') : null,
          } }).then(result => {
            if (!result.ok) throw new RequestError(503, 'CHECKOUT_SHIPPING_UNAVAILABLE');
            return result.data;
          })
          : await checkoutRpc('rooh_bosta_checkout_status', { p_secret: secret });
        return output(res, 200, { enabled });
      }
      if (input.action === 'connection' || input.action === 'cities') {
        await resolvePickupLocation(key, pickupId);
        if (input.action === 'connection') return output(res, 200, { connected: true });
        return output(res, 200, { cities: await cities() });
      }
      if (input.action === 'city-quotes') {
        // Read-only reference prices for the shipping page: one calculator call per governorate, 5 at a time.
        const [pickup, list] = await Promise.all([resolvePickupLocation(key, pickupId), cities()]);
        const quotes = {};
        for (let i = 0; i < list.length; i += 5) {
          await Promise.all(list.slice(i, i + 5).map(city => estimate(key, pickup, city, 0)
            .then(cents => { quotes[city.id] = cents / 100; }, () => { quotes[city.id] = null; })));
        }
        return output(res, 200, { quotes });
      }
      if (input.action === 'districts') return output(res, 200, { districts: await districts(input.cityId) });
      if (!['quote', 'create'].includes(input.action)) throw new RequestError(400, 'INVALID_REQUEST');

      const orderId = id(input.orderId);
      const cityId = id(input.cityId);
      const districtId = id(input.districtId);
      const orderPath = `orders?id=eq.${orderId}&select=${ORDER_COLUMNS}`;
      const existing = await db(orderPath);
      if (!existing.ok) throw new RequestError(503, 'SHIPPING_STORE_UNAVAILABLE');
      const order = existing.data?.[0];
      if (!order) throw new RequestError(404, 'ORDER_NOT_FOUND');
      if (order.bosta_state === 'created') return output(res, 200, { shipment: shipment(order) });
      if (order.bosta_state) throw new RequestError(409, 'SHIPMENT_REVIEW');
      // Packing is the step between confirming and handing the parcel to Bosta.
      if (!['confirmed', 'packing'].includes(order.status)) throw new RequestError(409, 'CONFIRM_ORDER_FIRST');

      const [location, pickupLocation] = await Promise.all([destination(cityId, districtId), resolvePickupLocation(key, pickupId)]);
      const payload = deliveryPayload(order, input, location, pickupLocation?._id);
      if (input.action === 'quote') {
        return output(res, 200, { fee: await estimate(key, pickupLocation, location.city, payload.cod) / 100 });
      }

      const reserved = await db(`${orderPath}&status=in.(confirmed,packing)&bosta_state=is.null`, {
        method: 'PATCH', body: { bosta_state: 'creating' },
      });
      if (!reserved.ok) throw new RequestError(503, 'SHIPPING_STORE_UNAVAILABLE');
      if (!reserved.data?.[0]) throw new RequestError(409, 'ORDER_CHANGED');

      const record = body => db(`${orderPath}&bosta_state=eq.creating`, { method: 'PATCH', body });
      return output(res, 201, { shipment: await book(reserved.data[0], input, location, pickupLocation, key, record) });
    } catch (error) {
      return output(res, error instanceof RequestError ? error.status : 502,
        { code: error instanceof RequestError ? error.code : 'SHIPPING_UNAVAILABLE', ...error.details });
    }
  };
}

export default createBostaHandler();
