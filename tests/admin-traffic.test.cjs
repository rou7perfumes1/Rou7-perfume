const assert = require('node:assert/strict');
const test = require('node:test');
const { buildTraffic, buildVisitorSessions, buildCustomerMovements, buildInsights } = require('../admin/traffic.js');

test('buildTraffic counts visitors, the path to an order, perfumes and who is on now', () => {
  const now = new Date('2026-12-09T12:00:00');
  const at = min => new Date(now.getTime() - min * 60000).toISOString();
  const t = buildTraffic([
    { event_type: 'page_view', session_id: 'a', timestamp: at(60), path: '/' },
    { event_type: 'product_view', session_id: 'a', timestamp: at(59), product_id: 'p1', product_name: 'كلمات' },
    { event_type: 'product_view', session_id: 'a', timestamp: at(58), product_id: 'p1', product_name: 'كلمات' },
    { event_type: 'add_to_cart', session_id: 'a', timestamp: at(57) },
    { event_type: 'order_placed', session_id: 'a', timestamp: at(50) },
    // landed straight on a perfume: still counts as a visit
    { event_type: 'product_view', session_id: 'b', timestamp: at(2), product_id: 'p1', product_name: 'كلمات' },
    { event_type: 'page_view', session_id: 'c', timestamp: at(1), path: '/product.html' },
  ], now);
  assert.equal(t.visitors, 3);
  assert.equal(t.views, 2);
  assert.equal(t.live, 2);
  assert.deepEqual(t.funnel.map(s => s.sessions), [3, 2, 1, 1, 1]);
  assert.deepEqual(t.products, [{ id: 'p1', name: 'كلمات', views: 3, visitors: 2 }]);
  assert.deepEqual(t.pages.map(p => p.name).sort(), ['الرئيسية', 'صفحة عطر'].sort());
  assert.equal(t.days.length, 1);
});

test('buildVisitorSessions creates live and abandoned session timelines sorted newest first', () => {
  const now = new Date('2026-12-09T12:00:00Z');
  const at = min => new Date(now.getTime() - min * 60000).toISOString();
  const sessions = buildVisitorSessions([
    { event_type: 'page_view', session_id: 's1', timestamp: at(40), path: '/index.html' },
    { event_type: 'product_view', session_id: 's1', timestamp: at(39), product_id: 'p1', product_name: 'كلمات' },
    { event_type: 'add_to_cart', session_id: 's1', timestamp: at(38), product_id: 'p1', product_name: 'كلمات', price: 2000, quantity: 1 },
    { event_type: 'checkout_visit', session_id: 's1', timestamp: at(37), cart_value: 2000, item_count: 1 },
    { event_type: 'page_view', session_id: 's2', timestamp: at(2), path: '/account.html' },
  ], now);
  assert.equal(sessions.length, 2);
  assert.equal(sessions[0].sessionId, 's2');
  assert.equal(sessions[0].isLive, true);
  assert.deepEqual(sessions[0].pages, ['حسابي']);
  assert.equal(sessions[1].sessionId, 's1');
  assert.equal(sessions[1].isLive, false);
  assert.equal(sessions[1].abandonedCart, true);
  assert.equal(sessions[1].cartValue, 2000);
  assert.equal(sessions[1].steps.length, 4);
  assert.deepEqual(sessions[1].steps.map(s => s.type), ['page_view', 'product_view', 'add_to_cart', 'checkout_visit']);
});

test('buildCustomerMovements merges signups and orders inside range newest first', () => {
  const accounts = [
    { id: 'u1', full_name: 'سارة', email: 'sara@example.test', created_at: '2026-12-09T09:00:00Z' },
    { id: 'old', full_name: 'قديم', email: 'old@example.test', created_at: '2026-11-01T09:00:00Z' },
  ];
  const orders = [
    { id: 'o1', order_number: 'RO-10', customer_name: 'سارة', phone: '01001234567', user_id: 'u1', status: 'pending', total: 1500, created_at: '2026-12-09T10:00:00Z', items: [{ name: 'كلمات', qty: 1 }] },
  ];
  const moves = buildCustomerMovements(orders, accounts, '2026-12-09T00:00:00Z', '2026-12-10T00:00:00Z');
  assert.equal(moves.length, 2);
  assert.equal(moves[0].kind, 'order');
  assert.equal(moves[0].customerKey, 'u:u1');
  assert.equal(moves[1].kind, 'signup');
  assert.equal(moves[1].customerKey, 'u:u1');
});

test('buildInsights splits visitors by source, device and return visits, per perfume and abandoned carts', () => {
  const t0 = new Date('2026-12-05T21:10:00'); // Saturday, 20-22 slot
  const at = min => new Date(t0.getTime() + min * 60000).toISOString();
  const ad = { source: 'meta_ad', campaign: 'Dec', device: 'mobile', is_returning: false };
  const sessions = buildVisitorSessions([
    { event_type: 'page_view', session_id: 'a', timestamp: at(0), path: '/', ...ad },
    { event_type: 'product_view', session_id: 'a', timestamp: at(1), product_id: 'p1', product_name: 'كلمات', ...ad },
    { event_type: 'add_to_cart', session_id: 'a', timestamp: at(2), product_id: 'p1', product_name: 'كلمات', price: 900, quantity: 1, ...ad },
    { event_type: 'order_placed', session_id: 'a', timestamp: at(3), order_value: 900, items: [{ id: 'p1', qty: 1 }], ...ad },
    { event_type: 'product_view', session_id: 'b', timestamp: at(5), product_id: 'p1', product_name: 'كلمات', source: 'instagram', device: 'desktop', is_returning: true },
    { event_type: 'add_to_cart', session_id: 'b', timestamp: at(6), product_id: 'p2', product_name: 'أسرار', price: 500, quantity: 2, source: 'instagram', device: 'desktop', is_returning: true },
    // an old event from before the new columns existed
    { event_type: 'page_view', session_id: 'c', timestamp: at(7), path: '/' },
  ], new Date(t0.getTime() + 3600e3));
  const i = buildInsights(sessions);
  assert.deepEqual(i.sources.map(s => [s.key, s.visitors, s.carts, s.orders]).sort(),
    [['instagram', 1, 1, 0], ['meta_ad', 1, 1, 1], ['unknown', 1, 0, 0]]);
  assert.deepEqual(i.devices.find(d => d.key === 'mobile'), { key: 'mobile', visitors: 1, carts: 1, orders: 1 });
  assert.deepEqual(i.returning, { returning: 1, fresh: 1, unknown: 1 });
  assert.deepEqual(i.campaigns, [{ name: 'Dec', source: 'meta_ad', visitors: 1, orders: 1 }]);
  assert.deepEqual(i.products.find(p => p.id === 'p1'), { id: 'p1', name: 'كلمات', viewers: 2, carts: 1, orders: 1 });
  assert.deepEqual(i.abandoned, [{ id: 'p2', name: 'أسرار', carts: 1, value: 1000 }]);
  assert.equal(i.lostValue, 1000);
  assert.equal(i.hours.cells[0][10], 3);
  assert.deepEqual(i.hours.peak, { row: 0, col: 10, n: 3 });
});
