const assert = require('node:assert/strict');
const test = require('node:test');
const { buildTraffic } = require('../admin/traffic.js');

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
