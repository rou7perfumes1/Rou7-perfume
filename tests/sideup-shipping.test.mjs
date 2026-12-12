import assert from 'node:assert/strict';
import test from 'node:test';
import { createSideupHandler, nextOrderStatus, sideupBase, DEFAULT_SIDEUP_API } from '../api/sideup.mjs';

const authorization = 'Bearer integration-test-session-token';
const base = new URL(DEFAULT_SIDEUP_API);

function fixture({ admin = true, env = { SIDEUP_EMAIL: 'shop@example.com', SIDEUP_PASSWORD: 'secret' }, order: extra = {}, store, list = [], cancel = 200, expireOnce = false } = {}) {
  const calls = [];
  let logins = 0;
  let expired = expireOnce;
  const order = {
    id: 'order-1', order_number: 'RO-00001', status: 'confirmed', total: 1000,
    customer_name: 'Test Customer', phone: '٠١٠٠٠٠٠٠٠٠٠', address: '12 Example Street',
    items: [{ latin: 'Oud Night', selectedSize: '10 مل', qty: 2 }], bosta_state: null, sideup_state: null, ...extra,
  };
  const fetchImpl = async (rawUrl, init) => {
    const url = new URL(rawUrl);
    const body = init.body && JSON.parse(init.body);
    calls.push({ url, method: init.method, body, headers: init.headers });
    if (url.pathname.endsWith('/is_rooh_admin')) return Response.json(admin);
    if (url.pathname === '/rest/v1/orders') {
      if (init.method === 'PATCH') {
        for (const [key, value] of url.searchParams) {
          if (key === 'sideup_state' && value === 'is.null' && order.sideup_state) return Response.json([]);
          if (key === 'sideup_state' && value.startsWith('eq.') && order.sideup_state !== value.slice(3)) return Response.json([]);
          if (key === 'bosta_state' && value === 'is.null' && order.bosta_state) return Response.json([]);
          if (key === 'status' && value.startsWith('eq.') && order.status !== value.slice(3)) return Response.json([]);
        }
        Object.assign(order, body);
      }
      return Response.json([{ ...order }]);
    }
    assert.equal(url.host, base.host);
    const path = url.pathname.slice(base.pathname.length);
    if (path === '/login') {
      logins += 1;
      return Response.json({ status: 200, data: { access_token: `token-${logins}`, expires_in: 3600 } });
    }
    if (expired) { expired = false; return Response.json({ message: 'Unauthenticated' }, { status: 401 }); }
    assert.match(init.headers.Authorization, /^Bearer token-\d+$/);
    if (path === '/city') return Response.json({ status: 200, data: [{ id: 1, name: 'Cairo', name_ar: 'القاهرة' }] });
    if (path === '/city/1/areas') return Response.json({ status: 200, data: [{ id: 298, name: 'Nasr City', name_ar: 'مدينة نصر', zone_id: 1 }] });
    if (path === '/myaddressess') return Response.json({ status: 200, data: [{ id: 55, area_id: 95, is_default: true }] });
    if (path === '/order/store') {
      if (store) return store(body);
      return Response.json({ status: 200, data: { id: 90341, shipment_code: body.shipment_code, tracking_code: '2749103311', shipment_status: 'to_be_assigned' } });
    }
    if (path === '/order') return Response.json({ status: 200, data: { items: list, total: list.length } });
    if (path === '/orders/90341/cancelNormalOrder') return Response.json({ status: cancel }, { status: cancel });
    if (path === '/orders/90341/printSingleBillIframe') return new Response('<!DOCTYPE html><html><body>AWB</body></html>', { headers: { 'Content-Type': 'text/html' } });
    throw new Error(`Unexpected request ${path}`);
  };
  return { calls, order, logins: () => logins, handler: createSideupHandler({ fetchImpl, env }) };
}

async function call(handler, body, headers = { authorization }) {
  const res = { statusCode: 0, headers: {}, setHeader(name, value) { this.headers[name] = value; }, end(value) { this.body = JSON.parse(value); } };
  await handler({ method: 'POST', url: '/api/sideup', headers, body }, res);
  return res;
}

const sideupCalls = calls => calls.filter(c => c.url.host === base.host && !c.url.pathname.endsWith('/login'));

test('only a signed-in admin reaches SideUp', async () => {
  const anonymous = fixture();
  assert.equal((await call(anonymous.handler, { action: 'cities' }, {})).statusCode, 401);
  const staff = fixture({ admin: false });
  const res = await call(staff.handler, { action: 'cities' });
  assert.equal(res.statusCode, 403);
  assert.equal(sideupCalls(staff.calls).length, 0);
});

test('missing credentials leave SideUp off without calling it', async () => {
  const { handler, calls } = fixture({ env: {} });
  const res = await call(handler, { action: 'connection' });
  assert.equal(res.statusCode, 503);
  assert.equal(res.body.code, 'SIDEUP_NOT_CONFIGURED');
  assert.equal(calls.filter(c => c.url.host === base.host).length, 0);
});

test('the API host must be an https sideup.co address', () => {
  assert.equal(sideupBase({}), DEFAULT_SIDEUP_API);
  assert.equal(sideupBase({ SIDEUP_API_BASE: 'https://portal.eg.sideup.co/api/merchants/' }), 'https://portal.eg.sideup.co/api/merchants');
  assert.throws(() => sideupBase({ SIDEUP_API_BASE: 'https://evil.example/api' }));
  assert.throws(() => sideupBase({ SIDEUP_API_BASE: 'http://portal.eg.sideup.co/api' }));
});

test('cities and areas are read with one cached login', async () => {
  const { handler, logins } = fixture();
  const cities = await call(handler, { action: 'cities' });
  assert.deepEqual(cities.body.cities, [{ id: '1', name: 'Cairo', nameAr: 'القاهرة' }]);
  const areas = await call(handler, { action: 'areas', cityId: '1' });
  assert.deepEqual(areas.body.areas, [{ id: '298', name: 'Nasr City', nameAr: 'مدينة نصر' }]);
  assert.equal(logins(), 1);
});

test('an expired token signs in again once and retries', async () => {
  const { handler, logins } = fixture({ expireOnce: true });
  const res = await call(handler, { action: 'cities' });
  assert.equal(res.statusCode, 200);
  assert.equal(logins(), 2);
});

test('creating a shipment sends the server-side order with the collection amount and saves the SideUp ids', async () => {
  const { handler, calls, order } = fixture();
  const res = await call(handler, { action: 'create', orderId: 'order-1', areaId: '298', payment: 'cod', shipping: '100', weight: '0.5' });
  assert.equal(res.statusCode, 201);
  const sent = sideupCalls(calls).find(c => c.url.pathname.endsWith('/order/store')).body;
  assert.deepEqual(sent, {
    shipment_code: 'RO-00001', name: 'Test Customer', phone: '01000000000', address: '12 Example Street', area_id: 298, weight: 0.5,
    total_cash_collection: 1100, zero_cash_collection: false, item_description: 'Rou7: Oud Night 10 مل x2',
  });
  assert.equal(order.sideup_state, 'created');
  assert.equal(order.sideup_order_id, '90341');
  assert.equal(order.sideup_tracking_code, '2749103311');
  assert.deepEqual(res.body.shipment, { state: 'created', trackingCode: '2749103311', status: 'to_be_assigned', reference: 'RO-00001' });
});

test('a prepaid shipment collects nothing', async () => {
  const { handler, calls } = fixture();
  await call(handler, { action: 'create', orderId: 'order-1', areaId: '298', payment: 'prepaid' });
  const sent = sideupCalls(calls).find(c => c.url.pathname.endsWith('/order/store')).body;
  assert.equal(sent.total_cash_collection, 0);
  assert.equal(sent.zero_cash_collection, true);
});

test('an order already with Bosta, or not confirmed, is never sent to SideUp', async () => {
  for (const extra of [{ bosta_state: 'created' }, { status: 'pending' }]) {
    const { handler, calls } = fixture({ order: extra });
    const res = await call(handler, { action: 'create', orderId: 'order-1', areaId: '298', payment: 'prepaid' });
    assert.equal(res.statusCode, 409);
    assert.equal(sideupCalls(calls).length, 0);
  }
});

test('a booked order returns its shipment instead of booking again', async () => {
  const { handler, calls } = fixture({ order: { sideup_state: 'created', sideup_order_id: '90341', sideup_tracking_code: '2749103311' } });
  const res = await call(handler, { action: 'create', orderId: 'order-1', areaId: '298', payment: 'prepaid' });
  assert.equal(res.statusCode, 200);
  assert.equal(sideupCalls(calls).length, 0);
});

test('a SideUp validation error names the field and frees the order', async () => {
  const { handler, order } = fixture({ store: () => Response.json({ status: 422, errors: { area_id: ['The selected area id is invalid.'] } }, { status: 422 }) });
  const res = await call(handler, { action: 'create', orderId: 'order-1', areaId: '298', payment: 'prepaid' });
  assert.equal(res.statusCode, 422);
  assert.equal(res.body.code, 'INVALID_DESTINATION');
  assert.equal(order.sideup_state, null);
});

test('an unknown SideUp answer is held for review and cannot book twice', async () => {
  const { handler, calls, order } = fixture({ store: () => Response.json({ message: 'oops' }, { status: 500 }) });
  const first = await call(handler, { action: 'create', orderId: 'order-1', areaId: '298', payment: 'prepaid' });
  assert.equal(first.body.code, 'SIDEUP_REVIEW');
  assert.equal(order.sideup_state, 'needs_review');
  const again = await call(handler, { action: 'create', orderId: 'order-1', areaId: '298', payment: 'prepaid' });
  assert.equal(again.statusCode, 409);
  assert.equal(sideupCalls(calls).filter(c => c.url.pathname.endsWith('/order/store')).length, 1);
});

test('cancelling before pickup frees the order to ship again', async () => {
  const { handler, order } = fixture({ order: { sideup_state: 'created', sideup_order_id: '90341', sideup_tracking_code: '2749103311' } });
  const res = await call(handler, { action: 'cancel', orderId: 'order-1' });
  assert.equal(res.statusCode, 200);
  assert.equal(order.sideup_state, null);
  assert.equal(order.sideup_order_id, null);
  assert.equal(order.sideup_status, 'cancelled');
});

test('a cancel SideUp refuses keeps the shipment', async () => {
  const { handler, order } = fixture({ cancel: 422, order: { sideup_state: 'created', sideup_order_id: '90341' } });
  const res = await call(handler, { action: 'cancel', orderId: 'order-1' });
  assert.equal(res.body.code, 'SIDEUP_CANCEL_TOO_LATE');
  assert.equal(order.sideup_state, 'created');
});

test('the airway bill comes back as HTML for printing', async () => {
  const { handler } = fixture({ order: { sideup_state: 'created', sideup_order_id: '90341' } });
  const res = await call(handler, { action: 'label', orderId: 'order-1' });
  assert.equal(res.statusCode, 200);
  assert.match(res.body.html, /AWB/);
});

test('sync records the SideUp status and moves the order forward only', async () => {
  const { handler, order } = fixture({
    order: { sideup_state: 'created', sideup_order_id: '90341', status: 'packing' },
    list: [{ id: 1, shipment_code: 'RO-000010', shipment_status: 'delivered' }, { id: 90341, shipment_code: 'RO-00001', shipment_status: 'to_be_delivered' }],
  });
  const res = await call(handler, { action: 'sync' });
  assert.deepEqual(res.body, { checked: 1, updated: 1, moved: 1 });
  assert.equal(order.sideup_status, 'to_be_delivered');
  assert.equal(order.status, 'shipped');
});

test('order status follows SideUp forward and never backward', () => {
  assert.equal(nextOrderStatus('confirmed', 'to_be_assigned'), null);
  assert.equal(nextOrderStatus('packing', 'to_be_delivered'), 'shipped');
  assert.equal(nextOrderStatus('shipped', 'delivered'), 'delivered');
  assert.equal(nextOrderStatus('shipped', 'returned'), 'returned');
  assert.equal(nextOrderStatus('delivered', 'to_be_delivered'), null);
  assert.equal(nextOrderStatus('cancelled', 'delivered'), null);
});
