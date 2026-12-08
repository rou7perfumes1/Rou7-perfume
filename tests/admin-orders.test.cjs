const assert = require('node:assert/strict');
const test = require('node:test');
const { NEXT, parseItems, matchesSearch, whatsappNumber, pickList } = require('../admin/orders.js');

test('pick list adds the same perfume and size across orders and lists gift-box contents', () => {
  const orders = [
    { items: [{ name: 'عود', selectedSize: '10 مل', qty: 2 }, { name: 'مسك', selectedSize: '100 مل', qty: 1 }] },
    { items: JSON.stringify([{ name: 'عود', selectedSize: '10 مل', qty: 1 }, { name: 'بوكس', is_custom_box: true, qty: 1, box_items: ['عود', 'مسك'] }]) },
    { items: 'broken' },
  ];
  const lines = pickList(orders);
  assert.equal(lines.find(l => l.name === 'عود' && l.size === '10 مل').qty, 3);
  assert.equal(lines.find(l => l.name === 'مسك' && l.size === '100 مل').qty, 1);
  assert.equal(lines.find(l => l.name === 'بوكس').qty, 1);
  assert.equal(lines.filter(l => l.size === 'داخل بوكس').length, 2);
  assert.deepEqual(parseItems('broken'), []);
});

test('order search matches number, name and phone digits in any numeral system', () => {
  const order = { order_number: 'RO-00012', customer_name: 'Mona Ali', phone: '+20 100 123 4567' };
  assert.ok(matchesSearch(order, 'ro-0001'));
  assert.ok(matchesSearch(order, 'mona'));
  assert.ok(matchesSearch(order, '٠١٠٠١٢٣'));
  assert.ok(!matchesSearch(order, '99'));
  assert.ok(matchesSearch(order, ' '));
});

test('WhatsApp numbers only for Egyptian mobiles', () => {
  assert.equal(whatsappNumber('01001234567'), '201001234567');
  assert.equal(whatsappNumber('+20 100 123 4567'), '201001234567');
  assert.equal(whatsappNumber('0223456789'), '');
});

test('status steps: closed orders have no next step except reopening a cancelled one', () => {
  assert.deepEqual(NEXT.returned, []);
  assert.deepEqual(NEXT.cancelled, ['pending']);
  assert.ok(NEXT.packing.includes('shipped'));
});

test('orders: track step, forward move, counts and timeline', () => {
  const { trackStep, forwardStep, statusCounts, timeline } = require('../admin/orders.js');
  assert.equal(trackStep('packing'), 2);
  assert.equal(trackStep('cancelled'), -1);
  assert.equal(forwardStep('pending', ['admin']), 'confirmed');
  assert.equal(forwardStep('delivered', ['admin']), '');
  assert.equal(forwardStep('pending', ['packer']), '');
  assert.equal(forwardStep('confirmed', ['packer']), 'packing');
  assert.deepEqual(statusCounts([{ status: 'pending' }, { status: 'pending' }, { status: 'shipped' }]), { pending: 2, shipped: 1 });
  const order = { id: 7, created_at: '2026-12-01T10:00:00Z' };
  const steps = timeline(order, [
    { target: 'orders', target_id: '7', created_at: '2026-12-02T10:00:00Z', details: { from: 'confirmed', to: 'packing' }, email: 'a@x' },
    { target: 'orders', target_id: '7', created_at: '2026-12-01T12:00:00Z', details: { from: 'pending', to: 'confirmed' } },
    { target: 'orders', target_id: '8', created_at: '2026-12-01T11:00:00Z', details: { from: 'pending', to: 'confirmed' } },
    { target: 'orders', target_id: '7', created_at: '2026-12-01T11:00:00Z', details: { changed: ['notes'] } },
  ]);
  assert.deepEqual(steps.map(s => s.to), ['placed', 'confirmed', 'packing']);
  assert.equal(steps[2].by, 'a@x');
});
