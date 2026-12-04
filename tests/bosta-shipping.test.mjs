import assert from 'node:assert/strict';
import test from 'node:test';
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

function fixture({ admin = true, key = 'fake-bosta-key', failure = false, rejection, rejectionMessage = 'private upstream details', quote = { priceBeforeVat: 50, priceAfterVat: 57 }, whatsapp = false } = {}) {
  const calls = [];
  let checkoutOrderCreated = false;
  const order = {
    id: 'order-1', order_number: 'RO-00001', status: 'confirmed', total: 1000,
    customer_name: 'Test Customer', phone: '٠١٠٠٠٠٠٠٠٠٠', address: '12 Example Street',
    items: [{ qty: 2 }], bosta_state: null,
  };
  const fetchImpl = async (rawUrl, init) => {
    const url = new URL(rawUrl);
    const body = init.body && JSON.parse(init.body);
    calls.push({ url, method: init.method, body, headers: init.headers });
    if (url.pathname.endsWith('/is_rooh_admin')) return Response.json(admin);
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
  async function run(body, auth = authorization, query = '') {
    const result = {};
    const response = {
      statusCode: 0,
      setHeader() {},
      end(value) { result.body = JSON.parse(value); },
    };
    await handler({ method: query ? 'GET' : 'POST', url: '/api/bosta' + query, headers: {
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
    status: 200, body: { cities: [{ id: 'city-1', name: 'Cairo', nameAr: 'Cairo' }] },
  });
  assert.deepEqual(await service.run(null, '', '?directory=districts&cityId=city-1'), {
    status: 200, body: { districts: [{ id: 'district-1', name: 'Example', nameAr: 'Example' }] },
  });
  assert.equal((await service.run(null, '', '?directory=create')).status, 405);
  assert.equal(service.calls.length, 3);
  assert.ok(service.calls.every(call => call.method === 'GET' && !call.headers.Authorization));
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
  assert.deepEqual(specs, { packageType: 'Parcel', size: 'SMALL', packageDetails: { description: 'Rou7 Perfume', itemsCount: 2 } });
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
