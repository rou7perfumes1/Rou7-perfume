import assert from 'node:assert/strict';
import test from 'node:test';
import constants from '../constants.js';
import { createBostaHandler } from '../api/bosta.mjs';

const authorization = 'Bearer integration-test-session-token';
const form = {
  action: 'create', orderId: 'order-1', cityId: 'city-1', districtId: 'district-1',
  packageType: 'SMALL', payment: 'cod', shipping: '130',
};

const checkoutInput = {
  action: 'checkout-place', cityId: 'city-1', districtId: 'district-1',
  subtotal: 1000, fee: 100, requestId: '8b981269-89b6-41f3-9da1-9f24707a2146',
  name: 'Test Customer', phone: '01000000000', address: '12 Example Street',
  items: [{ product_id: 'item-1', qty: 2 }],
};

function fixture({ admin = true, key = 'fake-bosta-key', failure = false, rejection, rejectionMessage = 'private upstream details', quote = { priceBeforeVat: 50, priceAfterVat: 57 }, whatsapp = false, rates = [], catalog = [{ id: 'item-1', notes: '{}' }] } = {}) {
  const calls = [];
  let checkoutOrderCreated = false;
  const order = {
    id: 'order-1', order_number: 'RO-00001', status: 'confirmed', total: 1000,
    customer_name: 'Test Customer', phone: '٠١٠٠٠٠٠٠٠٠٠', address: '12 Example Street',
    items: [{ latin: 'Oud Night', selectedSize: '10 مل', qty: 2 }], bosta_state: null,
  };
  const fetchImpl = async (rawUrl, init) => {
    const url = new URL(rawUrl);
    const body = init.body && JSON.parse(init.body);
    calls.push({ url, method: init.method, body, headers: init.headers });
    if (url.pathname.endsWith('/is_rooh_admin')) return Response.json(admin);
    if (url.pathname === '/rest/v1/shipping_rates') return Response.json(rates);
    if (url.pathname.endsWith('/rpc/get_public_catalog')) return Response.json(catalog);
    if (/\/rooh_bosta_(?:checkout_status|quote_limit)$/.test(url.pathname)) return Response.json(true);
    if (url.pathname.endsWith('/rooh_begin_bosta_checkout')) {
      if (checkoutOrderCreated) return Response.json({ order_number: order.order_number, trackingNumber: order.bosta_tracking_number, total: order.total });
      if (!body.p_order) return Response.json(null);
      checkoutOrderCreated = true;
      order.bosta_state = 'creating';
      if (body.p_order.whatsapp_language) {
        order.whatsapp_confirmation_state = 'pending';
        order.whatsapp_confirmation_language = body.p_order.whatsapp_language;
      }
      return Response.json({ ...order, reserved: true, shipping_fee: body.p_order.fee });
    }
    if (url.pathname.endsWith('/rooh_bosta_webhook_update')) return Response.json(body.p_tracking === '70123456');
    if (url.pathname.endsWith('/rooh_finish_bosta_checkout')) {
      Object.assign(order, body.p_result);
      return Response.json(true);
    }
    if (url.pathname === '/api/v2/pickup-locations') return Response.json({
      success: true, data: [{ _id: 'pickup-1', address: { city: { name: 'Giza' } } }],
    });
    if (url.pathname === '/api/v2/pricing/shipment/calculator') {
      return Response.json({ success: true, data: quote });
    }
    if (url.pathname === '/rest/v1/orders') {
      if (init.method === 'PATCH') {
        const claim = url.searchParams.get('bosta_state');
        if (claim === 'is.null' && order.bosta_state) return Response.json([]);
        if (claim === 'eq.creating' && order.bosta_state !== 'creating') return Response.json([]);
        Object.assign(order, body);
      }
      return Response.json([{ ...order }]);
    }
    if (url.pathname === '/api/v2/cities') return Response.json({ success: true, data: { list: [{ _id: 'city-1', name: 'Cairo', dropOffAvailability: true }] } });
    if (url.pathname === '/api/v2/cities/city-1/districts') return Response.json({
      success: true, data: [{ districtId: 'district-1', districtName: 'Example', dropOffAvailability: true }],
    });
    if (url.pathname === '/api/v2/deliveries') {
      if (failure) throw new Error('request timed out');
      if (rejection) return Response.json({ success: false, errorCode: rejection, message: rejectionMessage }, { status: 400 });
      if (body.specs?.packageType !== 'Parcel' || !['SMALL', 'MEDIUM', 'LARGE'].includes(body.specs?.size)) {
        return Response.json({ success: false, errorCode: 777, message: 'Invalid specs.packageType or specs.size' }, { status: 400 });
      }
      return Response.json({ success: true, data: { _id: 'delivery-1', trackingNumber: 70123456 } });
    }
    throw new Error('Unexpected request');
  };
  const env = { BOSTA_API_KEY: key };
  if (whatsapp) Object.assign(env, {
    WHATSAPP_ACCESS_TOKEN: 'mock-meta-token',
    WHATSAPP_PHONE_NUMBER_ID: '1234567890',
    WHATSAPP_ORDER_TEMPLATE: 'rou7_order_confirmation',
    ORDER_NOTIFICATION_SECRET: 'a'.repeat(64),
  });
  const handler = createBostaHandler({ fetchImpl, env });
  async function run(body, auth = authorization, query = '', method = query ? 'GET' : 'POST') {
    const result = {};
    const response = {
      statusCode: 0,
      setHeader() {},
      end(value) { result.body = JSON.parse(value); },
    };
    await handler({ method, url: '/api/bosta' + query, headers: {
      authorization: auth, 'x-forwarded-for': '192.0.2.50',
    }, body }, response);
    return { status: response.statusCode, ...result };
  }
  return { run, order, calls, deliveries: () => calls.filter(call => call.url.pathname === '/api/v2/deliveries') };
}

test('shipping requires an authenticated admin before calling Bosta', async () => {
  const service = fixture({ admin: false });
  assert.equal((await service.run(form, '')).status, 401);
  assert.equal((await service.run(form)).status, 403);
  assert.equal(service.calls.length, 1);
  assert.equal(service.deliveries().length, 0);
});

test('an unset server-side Bosta key leaves shipping inactive', async () => {
  const service = fixture({ key: '' });
  assert.deepEqual(await service.run(form), { status: 503, body: { code: 'BOSTA_NOT_CONFIGURED' } });
  assert.equal(service.deliveries().length, 0);
});

test('checkout can read only public Bosta location data without an admin session or key', async () => {
  const service = fixture({ key: '', admin: false });
  assert.deepEqual(await service.run(null, '', '?directory=cities'), {
    status: 200, body: { cities: [{ id: 'city-1', name: 'Cairo', nameAr: 'Cairo', fee: 100 }] },
  });
  assert.deepEqual(await service.run(null, '', '?directory=districts&cityId=city-1'), {
    status: 200, body: { districts: [{ id: 'district-1', name: 'Example', nameAr: 'Example' }] },
  });
  assert.equal((await service.run(null, '', '?directory=create')).status, 405);
  assert.equal(service.calls.length, 4);
  assert.ok(service.calls.every(call => call.method === 'GET'));
  // Bosta itself is read without a key; only the public fee table goes to Supabase.
  assert.ok(service.calls.filter(call => call.url.pathname.startsWith('/api/v2/')).every(call => !call.headers.Authorization));
});

test('the delivery fee follows the governorate: own fee, the default row, or no delivery', async () => {
  const rates = [{ city_id: 'default', fee: 90, is_active: true }, { city_id: 'city-1', fee: 120, is_active: true }];
  const fields = { cityId: 'city-1', districtId: 'district-1', subtotal: 1000 };
  const service = fixture({ rates });
  assert.equal((await service.run(null, '', '?directory=cities')).body.cities[0].fee, 120);
  assert.deepEqual(await service.run({ ...fields, action: 'checkout-quote' }, ''), { status: 200, body: { fee: 120 } });
  assert.deepEqual(await service.run({ action: 'checkout-quote' }, ''), { status: 200, body: { fee: 90 } });
  assert.deepEqual(await service.run({ ...checkoutInput, fee: 100 }, ''), { status: 409, body: { code: 'CHECKOUT_FEE_CHANGED', fee: 120 } });
  assert.equal((await service.run({ ...checkoutInput, fee: 120 }, '')).body.order_number, 'RO-00001');
  assert.equal(service.deliveries()[0].body.cod, 1120);

  const closed = fixture({ rates: [{ city_id: 'city-1', fee: null, is_active: false }] });
  assert.deepEqual((await closed.run(null, '', '?directory=cities')).body, { cities: [] });
  assert.deepEqual(await closed.run(checkoutInput, ''), { status: 422, body: { code: 'INVALID_DESTINATION' } });
  assert.equal(closed.calls.some(call => call.body?.p_order), false);
});

test('connection check reads pickup locations without booking a shipment', async () => {
  const service = fixture();
  assert.deepEqual(await service.run({ action: 'connection' }), { status: 200, body: { connected: true } });
  assert.equal(service.deliveries().length, 0);
  assert.equal(service.calls.at(-1).method, 'GET');
});

test('concurrent requests send one shipment with server-side order details and the reviewed shipping fee', async () => {
  const service = fixture();
  const responses = await Promise.all([
    service.run({ ...form, cod: 1, receiver: { phone: 'invalid' } }),
    service.run(form),
  ]);
  assert.ok(responses.some(response => response.status === 201));
  assert.equal(service.deliveries().length, 1);
  const request = service.deliveries()[0];
  assert.equal(request.headers.Authorization, 'fake-bosta-key');
  assert.equal(request.body.cod, 1130);
  assert.equal(request.body.type, 10);
  assert.equal(request.body.allowToOpenPackage, false);
  assert.equal(request.body.businessReference, 'RO-00001');
  assert.equal(request.body.businessLocationId, 'pickup-1');
  assert.deepEqual(request.body.receiver, { firstName: 'Test', lastName: 'Customer', phone: '01000000000' });
  assert.equal(request.body.specs.packageDetails.itemsCount, 2);
  assert.equal((await service.run(form)).body.shipment.trackingNumber, '70123456');
  assert.equal(service.deliveries().length, 1);
});

test('an unknown Bosta response requires review and cannot create another shipment', async () => {
  const service = fixture({ failure: true });
  assert.equal((await service.run(form)).body.code, 'SHIPMENT_REVIEW');
  assert.equal(service.order.bosta_state, 'needs_review');
  assert.equal((await service.run(form)).status, 409);
  assert.equal(service.deliveries().length, 1);
});

test('unavailable districts and unconfirmed orders do not initiate shipping', async () => {
  const service = fixture();
  assert.equal((await service.run({ ...form, districtId: 'elsewhere' })).body.code, 'INVALID_DESTINATION');
  service.order.status = 'pending';
  assert.equal((await service.run(form)).body.code, 'CONFIRM_ORDER_FIRST');
  assert.equal(service.order.bosta_state, null);
  assert.equal(service.deliveries().length, 0);
});

test('a fully prepaid order creates a shipment with no collection', async () => {
  const service = fixture();
  assert.equal((await service.run({ ...form, payment: 'prepaid' })).status, 201);
  const { specs, cod } = service.deliveries()[0].body;
  assert.deepEqual(specs, { packageType: 'Parcel', size: 'SMALL', packageDetails: { description: 'Rou7: Oud Night 10 مل x2', itemsCount: 2 } });
  assert.equal(cod, 0);
});

test('documented Bosta rejections tell the admin what to correct and release the order', async () => {
  for (const [rejection, code] of [[1073, 'BOSTA_PICKUP_REQUIRED'], [3003, 'INVALID_DESTINATION'], [3007, 'INVALID_COD']]) {
    const service = fixture({ rejection });
    assert.deepEqual(await service.run(form), { status: 422, body: { code, providerCode: rejection } });
    assert.equal(service.order.bosta_state, null);
  }
});

test('a 777 validation rejection identifies the field without returning private provider text', async () => {
  const service = fixture({ rejection: 777, rejectionMessage: 'Invalid specs.size for Test Customer, private address' });
  assert.deepEqual(await service.run({ ...form, payment: 'prepaid' }), {
    status: 422, body: { code: 'BOSTA_PACKAGE_REJECTED', providerCode: 777 },
  });
  assert.equal(service.order.bosta_state, null);
});

test('the shipment quote uses the pickup city and Bosta’s VAT-inclusive amount without booking', async () => {
  const service = fixture();
  const request = { ...form, action: 'quote', payment: 'prepaid' };
  assert.deepEqual(await service.run(request), { status: 200, body: { fee: 57 } });
  const carrier = service.calls.at(-1);
  assert.equal(carrier.method, 'GET');
  assert.deepEqual(Object.fromEntries(carrier.url.searchParams), { pickupCity: 'Giza', dropOffCity: 'Cairo', size: 'Normal', type: 'SEND', cod: '0' });
  assert.equal(service.order.bosta_state, null);
  assert.equal(service.deliveries().length, 0);
  assert.deepEqual(await fixture({ quote: { priceBeforeVat: 50 } }).run(request), {
    status: 502, body: { code: 'BOSTA_QUOTE_UNAVAILABLE' },
  });
});

test('checkout charges the customer 100 EGP independently of Bosta pricing and books once', async () => {
  const { run, deliveries, calls } = fixture({ quote: { priceBeforeVat: 50 } });
  const fields = { cityId: 'city-1', districtId: 'district-1', subtotal: 1000 };
  assert.deepEqual(await run({ ...fields, action: 'checkout-quote' }, ''), { status: 200, body: { fee: 100 } });
  assert.equal(deliveries().length, 0);
  const input = { ...fields, action: 'checkout-place', fee: 100, requestId: '8b981269-89b6-41f3-9da1-9f24707a2146',
    name: 'Test Customer', phone: '01000000000', address: '12 Example Street', items: [{ product_id: 'item-1', qty: 2 }] };
  assert.equal((await run(input, '')).body.order_number, 'RO-00001');
  assert.equal((await run(input, '')).body.trackingNumber, '70123456');
  assert.equal(deliveries().length, 1);
  assert.equal(deliveries()[0].body.cod, 1100);
  assert.ok(calls.find(call => call.url.pathname.endsWith('/rooh_begin_bosta_checkout') && call.body.p_order?.fee === 100));
  assert.equal(calls.some(call => call.url.pathname.endsWith('/pricing/shipment/calculator')), false);
});

test('a stale checkout fee requires a new confirmation before an order or shipment is created', async () => {
  const { run, deliveries, calls } = fixture();
  const input = { action: 'checkout-place', cityId: 'city-1', districtId: 'district-1', subtotal: 1000,
    fee: 50, requestId: '8b981269-89b6-41f3-9da1-9f24707a2146' };
  assert.deepEqual(await run(input, ''), { status: 409, body: { code: 'CHECKOUT_FEE_CHANGED', fee: 100 } });
  assert.equal(deliveries().length, 0);
  assert.equal(calls.some(call => call.body?.p_order), false);
});

test('an uncertain shipment preserves the saved order and is never automatically sent again', async () => {
  const { run, order, deliveries } = fixture({ failure: true });
  const input = { action: 'checkout-place', cityId: 'city-1', districtId: 'district-1', subtotal: 1000, fee: 100,
    requestId: '8b981269-89b6-41f3-9da1-9f24707a2146', name: 'Test Customer', phone: '01000000000',
    address: '12 Example Street', items: [{ product_id: 'item-1', qty: 2 }] };
  assert.equal((await run(input, '')).body.order_number, 'RO-00001');
  assert.equal(order.bosta_state, 'needs_review');
  assert.equal((await run(input, '')).body.order_number, 'RO-00001');
  assert.equal(deliveries().length, 1);
});

test('checkout records WhatsApp consent alongside the saved order', async () => {
  const service = fixture({ whatsapp: true });
  const input = { ...checkoutInput, whatsappOptIn: true, language: 'ar' };
  const receipt = await service.run(input, '');
  assert.equal(receipt.body.order_number, 'RO-00001');
  assert.equal((await service.run(input, '')).body.order_number, 'RO-00001');
  const reservations = service.calls.filter(call => call.body?.p_order);
  assert.equal(reservations.length, 1);
  assert.equal(reservations[0].body.p_order.whatsapp_language, 'ar');
});

test('customer WhatsApp confirmation requires affirmative opt-in', async () => {
  const service = fixture({ whatsapp: true });
  assert.equal((await service.run({ ...checkoutInput, whatsappOptIn: 'true' }, '')).status, 200);
  assert.equal(service.order.whatsapp_confirmation_language, undefined);
});

test('checkout-place forwards verified non-admin customer JWT to rooh_begin_bosta_checkout and falls back to anon if expired', async () => {
  function checkoutFixture({
    userStatus = 200,
    user = { id: 'cust-1', email_confirmed_at: '2026-01-01T00:00:00Z', app_metadata: {} },
    networkError = false,
    rejectBeginOnceWith401 = false,
  } = {}) {
    const calls = [];
    let rejectedBeginOnce = false;
    const order = {
      id: 'order-1', order_number: 'RO-00001', status: 'confirmed', total: 1000,
      customer_name: 'Test Customer', phone: '01000000000', address: '12 Example Street',
      items: [{ qty: 2 }], bosta_state: null,
    };
    const fetchImpl = async (rawUrl, init = {}) => {
      const url = new URL(rawUrl);
      const body = init.body && JSON.parse(init.body);
      calls.push({ url, method: init.method || 'GET', body, headers: init.headers || {} });
      if (rawUrl === `${constants.SUPABASE_URL}/auth/v1/user`) {
        if (networkError) throw new Error('Auth service unreachable');
        if (userStatus !== 200) return new Response(JSON.stringify({ message: 'JWT expired' }), { status: userStatus });
        return Response.json(user);
      }
      if (/\/rooh_bosta_(?:checkout_status|quote_limit)$/.test(url.pathname)) return Response.json(true);
      if (url.pathname === '/rest/v1/shipping_rates') return Response.json([]);
      if (url.pathname.endsWith('/rpc/get_public_catalog')) return Response.json([]);
      if (url.pathname.endsWith('/rooh_begin_bosta_checkout')) {
        if (!body.p_order) return Response.json(null);
        if (rejectBeginOnceWith401 && !rejectedBeginOnce) {
          rejectedBeginOnce = true;
          return new Response(JSON.stringify({ message: 'JWT expired' }), { status: 401 });
        }
        order.bosta_state = 'creating';
        return Response.json({ ...order, reserved: true, shipping_fee: body.p_order.fee });
      }
      if (url.pathname.endsWith('/rooh_finish_bosta_checkout')) {
        Object.assign(order, body.p_result);
        return Response.json(true);
      }
      if (url.pathname === '/api/v2/pickup-locations') return Response.json({
        success: true, data: [{ _id: 'pickup-1', address: { city: { name: 'Giza' } } }],
      });
      if (url.pathname === '/api/v2/cities') return Response.json({ success: true, data: { list: [{ _id: 'city-1', name: 'Cairo', dropOffAvailability: true }] } });
      if (url.pathname === '/api/v2/cities/city-1/districts') return Response.json({
        success: true, data: [{ districtId: 'district-1', districtName: 'Example', dropOffAvailability: true }],
      });
      if (url.pathname === '/api/v2/deliveries') return Response.json({ success: true, data: { _id: 'delivery-1', trackingNumber: 70123456 } });
      throw new Error(`Unexpected request: ${rawUrl}`);
    };
    const handler = createBostaHandler({ fetchImpl, env: { BOSTA_API_KEY: 'fake-bosta-key' } });
    async function run(body, auth = '') {
      const result = {};
      const response = { statusCode: 0, setHeader() {}, end(value) { result.body = JSON.parse(value); } };
      await handler({ method: 'POST', url: '/api/bosta', headers: {
        authorization: auth, 'x-forwarded-for': '192.0.2.50',
      }, body }, response);
      return { status: response.statusCode, ...result };
    }
    return { run, calls };
  }

  const customerJwt = 'Bearer valid-customer-jwt-token-12345';
  const anonBearer = `Bearer ${constants.SUPABASE_ANON}`;

  // 1) Valid /auth/v1/user non-admin confirmed token attaches customer Bearer on rooh_begin_bosta_checkout
  const validService = checkoutFixture();
  const validRes = await validService.run(checkoutInput, customerJwt);
  assert.equal(validRes.status, 200);
  assert.equal(validRes.body.order_number, 'RO-00001');
  const authCall = validService.calls.find(c => c.url.href === `${constants.SUPABASE_URL}/auth/v1/user`);
  assert.equal(authCall.headers.apikey, constants.SUPABASE_ANON);
  assert.equal(authCall.headers.Authorization, customerJwt);
  const placeCall = validService.calls.find(c => c.url.pathname.endsWith('/rooh_begin_bosta_checkout') && c.body?.p_order);
  assert.equal(placeCall.headers.Authorization, customerJwt);
  const limitCall = validService.calls.find(c => c.url.pathname.endsWith('/rooh_bosta_quote_limit'));
  assert.equal(limitCall.headers.Authorization, anonBearer);
  const finishCall = validService.calls.find(c => c.url.pathname.endsWith('/rooh_finish_bosta_checkout'));
  assert.equal(finishCall.headers.Authorization, anonBearer);

  // Coupon: passed on to the order RPC as typed; a malformed code never reaches the database.
  const couponService = checkoutFixture();
  await couponService.run({ ...checkoutInput, coupon: 'TEN' }, customerJwt);
  assert.equal(couponService.calls.find(c => c.url.pathname.endsWith('/rooh_begin_bosta_checkout') && c.body?.p_order).body.p_order.coupon, 'TEN');
  assert.equal(placeCall.body.p_order.coupon, null);
  const badCoupon = checkoutFixture();
  assert.equal((await badCoupon.run({ ...checkoutInput, coupon: "TEN'; --" }, customerJwt)).body.code, 'COUPON_INVALID');
  assert.ok(!badCoupon.calls.some(c => c.url.pathname.endsWith('/rooh_begin_bosta_checkout') && c.body?.p_order));

  // 2) Expired/rejected /auth/v1/user falls back cleanly to anon Bearer and still returns 200 order receipt
  const expiredService = checkoutFixture({ userStatus: 401 });
  const expiredRes = await expiredService.run(checkoutInput, 'Bearer expired-customer-jwt-token-12345');
  assert.equal(expiredRes.status, 200);
  assert.equal(expiredRes.body.order_number, 'RO-00001');
  const expiredPlaceCall = expiredService.calls.find(c => c.url.pathname.endsWith('/rooh_begin_bosta_checkout') && c.body?.p_order);
  assert.equal(expiredPlaceCall.headers.Authorization, anonBearer);

  // 3) Admin JWT or network error falls back cleanly to anon Bearer
  const adminService = checkoutFixture({ user: { id: 'adm-1', email_confirmed_at: '2026-01-01T00:00:00Z', app_metadata: { role: 'admin' } } });
  assert.equal((await adminService.run(checkoutInput, 'Bearer admin-jwt-token-must-not-link')).status, 200);
  assert.equal(adminService.calls.find(c => c.url.pathname.endsWith('/rooh_begin_bosta_checkout') && c.body?.p_order).headers.Authorization, anonBearer);

  const networkFailService = checkoutFixture({ networkError: true });
  assert.equal((await networkFailService.run(checkoutInput, customerJwt)).status, 200);
  assert.equal(networkFailService.calls.find(c => c.url.pathname.endsWith('/rooh_begin_bosta_checkout') && c.body?.p_order).headers.Authorization, anonBearer);

  // 4) Anonymous Supabase user (is_anonymous: true) or missing user.id falls back cleanly to anon Bearer
  const anonUserService = checkoutFixture({
    user: { id: 'anon-1', email_confirmed_at: '2026-01-01T00:00:00Z', is_anonymous: true, app_metadata: {} },
  });
  assert.equal((await anonUserService.run(checkoutInput, customerJwt)).status, 200);
  assert.equal(anonUserService.calls.find(c => c.url.pathname.endsWith('/rooh_begin_bosta_checkout') && c.body?.p_order).headers.Authorization, anonBearer);

  const missingIdService = checkoutFixture({
    user: { email_confirmed_at: '2026-01-01T00:00:00Z', app_metadata: {} },
  });
  assert.equal((await missingIdService.run(checkoutInput, customerJwt)).status, 200);
  assert.equal(missingIdService.calls.find(c => c.url.pathname.endsWith('/rooh_begin_bosta_checkout') && c.body?.p_order).headers.Authorization, anonBearer);

  // 5) HTTP 401 from rooh_begin_bosta_checkout triggers a single retry with anon Bearer and succeeds
  const beginRetryService = checkoutFixture({ rejectBeginOnceWith401: true });
  const retryRes = await beginRetryService.run(checkoutInput, customerJwt);
  assert.equal(retryRes.status, 200);
  assert.equal(retryRes.body.order_number, 'RO-00001');
  const placeCalls = beginRetryService.calls.filter(c => c.url.pathname.endsWith('/rooh_begin_bosta_checkout') && c.body?.p_order);
  assert.equal(placeCalls.length, 2);
  assert.equal(placeCalls[0].headers.Authorization, customerJwt);
  assert.equal(placeCalls[1].headers.Authorization, anonBearer);
});

test('a booked shipment asks Bosta to report status changes to a secret webhook', async () => {
  const service = fixture();
  assert.equal((await service.run(form)).status, 201);
  const { webhookUrl, webhookCustomHeaders } = service.deliveries()[0].body;
  assert.equal(webhookUrl, 'https://rou7-perfumes.vercel.app/api/bosta?webhook=1');
  assert.match(webhookCustomHeaders.Authorization, /^Bearer [0-9a-f]{64}$/);
  assert.ok(!webhookCustomHeaders.Authorization.includes('fake-bosta-key'));

  const update = { trackingNumber: 70123456, state: 45, type: 'SEND' };
  assert.deepEqual(await service.run(update, webhookCustomHeaders.Authorization, '?webhook=1', 'POST'), { status: 200, body: { updated: true } });
  const rpc = service.calls.at(-1);
  assert.ok(rpc.url.pathname.endsWith('/rooh_bosta_webhook_update'));
  assert.deepEqual({ ...rpc.body, p_secret: typeof rpc.body.p_secret }, { p_secret: 'string', p_tracking: '70123456', p_state: 45, p_type: 'SEND' });
  assert.deepEqual(await service.run({ ...update, trackingNumber: 1111 }, webhookCustomHeaders.Authorization, '?webhook=1', 'POST'), { status: 200, body: { updated: false } });
});

test('the Bosta webhook rejects a wrong secret without touching the store', async () => {
  const service = fixture();
  assert.equal((await service.run({ trackingNumber: '70123456', state: 45 }, 'Bearer ' + 'a'.repeat(64), '?webhook=1', 'POST')).status, 401);
  assert.equal((await service.run({ trackingNumber: '70123456', state: 45 }, '', '?webhook=1', 'POST')).status, 401);
  assert.equal(service.calls.length, 0);
  const unset = fixture({ key: '' });
  assert.equal((await unset.run({ trackingNumber: '70123456', state: 45 }, 'Bearer ', '?webhook=1', 'POST')).status, 401);
});

test('an order being packed can still get its Bosta shipment', async () => {
  const service = fixture();
  service.order.status = 'packing';
  assert.equal((await service.run(form)).status, 201);
  assert.equal(service.order.bosta_state, 'created');
  service.order.status = 'shipped';
  service.order.bosta_state = null;
  assert.equal((await service.run(form)).body.code, 'CONFIRM_ORDER_FIRST');
});

test('city reference quotes price every governorate from the pickup city without booking', async () => {
  const service = fixture();
  assert.deepEqual(await service.run({ action: 'city-quotes' }), { status: 200, body: { quotes: { 'city-1': 57 } } });
  const carrier = service.calls.find(call => call.url.pathname === '/api/v2/pricing/shipment/calculator');
  assert.equal(carrier.url.searchParams.get('cod'), '0');
  assert.equal(service.deliveries().length, 0);
  assert.deepEqual(await fixture({ quote: { priceBeforeVat: 50 } }).run({ action: 'city-quotes' }), {
    status: 200, body: { quotes: { 'city-1': null } },
  });
  assert.equal((await fixture({ admin: false }).run({ action: 'city-quotes' })).status, 403);
});

test('a pre-ordered item is confirmed without a Bosta shipment, left for the admin to book later', async () => {
  const { run, order, deliveries, calls } = fixture();
  order.items = [{ latin: 'Oud Night', selectedSize: '100 مل', qty: 1, preorder: true }];
  const result = await run({ ...checkoutInput }, '');
  assert.equal(result.status, 200);
  assert.equal(result.body.preorder, true);
  assert.equal(result.body.order_number, 'RO-00001');
  assert.equal(deliveries().length, 0);
  assert.equal(order.bosta_state, null);
  assert.ok(calls.some(call => call.url.pathname.endsWith('/rooh_finish_bosta_checkout') && call.body.p_result.bosta_state === null));
});

test('a free-shipping perfume in the cart ships the whole order free and rejects the city fee', async () => {
  const catalog = [{ id: 'item-1', notes: JSON.stringify({ free_shipping: true }) }];
  const stale = fixture({ catalog });
  assert.deepEqual(await stale.run(checkoutInput, ''), { status: 409, body: { code: 'CHECKOUT_FEE_CHANGED', fee: 0 } });
  assert.equal(stale.deliveries().length, 0);

  const service = fixture({ catalog });
  const result = await service.run({ ...checkoutInput, fee: 0 }, '');
  assert.equal(result.status, 200);
  const begin = service.calls.find(call => call.url.pathname.endsWith('/rooh_begin_bosta_checkout') && call.body.p_order);
  assert.equal(begin.body.p_order.fee, 0);
});

test('a perfume without the flag keeps the governorate fee', async () => {
  const service = fixture({ catalog: [{ id: 'item-1', notes: JSON.stringify({ free_shipping: 'yes' }) }, { id: 'other', notes: JSON.stringify({ free_shipping: true }) }] });
  assert.deepEqual(await service.run({ ...checkoutInput, fee: 0 }, ''), { status: 409, body: { code: 'CHECKOUT_FEE_CHANGED', fee: 100 } });
});

test('a hand-made gift-box row is refused before any order or free-shipping check', async () => {
  const catalog = [{ id: 'item-1', notes: JSON.stringify({ free_shipping: true }) }];
  for (const flag of [true, 'true', 1, 'yes']) {
    const service = fixture({ catalog });
    const result = await service.run({ ...checkoutInput, fee: 0, items: [{ is_custom_box: flag, product_id: 'item-1', tier_id: 4, perfume_ids: ['a', 'b', 'c', 'd'], qty: 1 }] }, '');
    assert.deepEqual(result, { status: 409, body: { code: 'INVALID_PRODUCT' } }, String(flag));
    assert.ok(!service.calls.some(call => call.url.pathname.endsWith('/rooh_begin_bosta_checkout') && call.body.p_order));
  }
  const normal = fixture();
  assert.equal((await normal.run({ ...checkoutInput, items: [{ is_custom_box: false, product_id: 'item-1', qty: 2 }] }, '')).status, 200);
});
