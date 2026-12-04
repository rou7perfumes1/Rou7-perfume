import constants from '../constants.js';
import orderSecurity from '../order-security.js';

const BOSTA_API = 'https://app.bosta.co/api/v2';
const EGYPT = '60e4482c7cb7d4bc4849c4d5';
const ORDER_COLUMNS = 'id,order_number,status,customer_name,phone,address,items,total,bosta_state,bosta_delivery_id,bosta_tracking_number';
const PARCEL_SIZES = new Set(['SMALL', 'MEDIUM', 'LARGE']);
const TRACKING_NUMBER = /^[0-9]{4,24}$/;
const ID = /^[A-Za-z0-9_-]{1,80}$/;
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
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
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

function orderItems(value) {
  try {
    const items = typeof value === 'string' ? JSON.parse(value) : value;
    if (!Array.isArray(items) || !items.length) throw new Error();
    const quantities = items.map(item => Number(item?.qty));
    if (quantities.some(qty => !Number.isSafeInteger(qty) || qty <= 0)) throw new Error();
    return quantities.reduce((sum, qty) => sum + qty, 0);
  } catch {
    throw new RequestError(422, 'INVALID_ORDER');
  }
}

function deliveryPayload(order, input, location, pickupId) {
  const name = text(order.customer_name).split(/\s+/);
  const address = text(order.address);
  const phone = orderSecurity.normalizeDigits(String(order.phone || '')).replace(/[\s()-]/g, '').replace(/^(?:\+20|0020|20)(?=1\d{9}$)/, '0');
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
      packageDetails: { description: 'Rou7 Perfume', itemsCount: orderItems(order.items) },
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
        if (action === 'cities') return output(res, 200, { cities: await cities() }, cache);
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
    const authorization = req.headers.authorization;
    if (typeof authorization !== 'string' || !/^Bearer [A-Za-z0-9._-]{20,4096}$/.test(authorization)) {
      return output(res, 401, { code: 'SIGN_IN_REQUIRED' });
    }

    const db = (path, options = {}) => request(`${constants.SUPABASE_URL}/rest/v1/${path}`, {
      ...options,
      headers: { apikey: constants.SUPABASE_ANON, Authorization: authorization, 'Content-Type': 'application/json', Prefer: 'return=representation' },
    });

    try {
      const access = await db('rpc/is_rooh_admin', { method: 'POST', body: {} });
      if (!access.ok || access.data !== true) throw new RequestError(403, 'ADMIN_REQUIRED');

      const key = text(env.BOSTA_API_KEY);
      if (!key) throw new RequestError(503, 'BOSTA_NOT_CONFIGURED');
      const pickupId = text(env.BOSTA_PICKUP_LOCATION_ID);
      if (pickupId && !ID.test(pickupId)) throw new RequestError(503, 'BOSTA_NOT_CONFIGURED');
      let input;
      try {
        input = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
      } catch {
        throw new RequestError(400, 'INVALID_REQUEST');
      }
      if (!input || typeof input !== 'object' || Array.isArray(input)) throw new RequestError(400, 'INVALID_REQUEST');
      if (input.action === 'connection' || input.action === 'cities') {
        await resolvePickupLocation(key, pickupId);
        if (input.action === 'connection') return output(res, 200, { connected: true });
        return output(res, 200, { cities: await cities() });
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
      if (order.status !== 'confirmed') throw new RequestError(409, 'CONFIRM_ORDER_FIRST');

      const [cityList, districtList, pickupLocation] = await Promise.all([cities(), districts(cityId), resolvePickupLocation(key, pickupId)]);
      const city = cityList.find(candidate => candidate.id === cityId);
      const district = districtList.find(candidate => candidate.id === districtId);
      if (!city || !district) throw new RequestError(422, 'INVALID_DESTINATION');
      const payload = deliveryPayload(order, input, { city, district }, pickupLocation?._id);
      if (input.action === 'quote') {
        const pickupCity = text(pickupLocation?.address?.city?.name);
        if (!pickupCity) throw new RequestError(422, 'BOSTA_PICKUP_REQUIRED');
        const query = new URLSearchParams({
          pickupCity, dropOffCity: city.name, size: 'Normal', type: 'SEND', cod: String(payload.cod),
        });
        const result = await request(BOSTA_API + '/pricing/shipment/calculator?' + query, {
          headers: { Authorization: key },
        });
        const amount = (result.data?.data ?? result.data)?.priceAfterVat;
        if (!result.ok || result.data?.success === false || !/^\d+(?:\.\d+)?$/.test(String(amount))) {
          throw new RequestError(502, 'BOSTA_QUOTE_UNAVAILABLE');
        }
        const fee = Math.round(Number(amount) * 100) / 100;
        if (!Number.isFinite(fee)) throw new RequestError(502, 'BOSTA_QUOTE_UNAVAILABLE');
        return output(res, 200, { fee });
      }

      const reserved = await db(`${orderPath}&status=eq.confirmed&bosta_state=is.null`, {
        method: 'PATCH', body: { bosta_state: 'creating' },
      });
      if (!reserved.ok) throw new RequestError(503, 'SHIPPING_STORE_UNAVAILABLE');
      if (!reserved.data?.[0]) throw new RequestError(409, 'ORDER_CHANGED');

      const record = body => db(`${orderPath}&bosta_state=eq.creating`, { method: 'PATCH', body });
      let created;
      try {
        const payload = deliveryPayload(reserved.data[0], input, { city, district }, pickupLocation?._id);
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
        return output(res, denied ? 503 : 422, {
          code: denied ? 'BOSTA_KEY_REJECTED' : rejectionCode || validationCode || 'BOSTA_REJECTED',
          ...(providerCode ? { providerCode } : {}),
        });
      }

      const saved = await record({ bosta_state: 'created', bosta_delivery_id: deliveryId, bosta_tracking_number: trackingNumber }).catch(() => null);
      if (!saved?.ok || !saved.data?.[0]) {
        return output(res, 409, { code: 'SHIPMENT_REVIEW', shipment: { state: 'needs_review', trackingNumber, reference: shipment(order).reference } });
      }
      return output(res, 201, { shipment: shipment(saved.data[0]) });
    } catch (error) {
      return output(res, error instanceof RequestError ? error.status : 502,
        { code: error instanceof RequestError ? error.code : 'SHIPPING_UNAVAILABLE' });
    }
  };
}

export default createBostaHandler();
