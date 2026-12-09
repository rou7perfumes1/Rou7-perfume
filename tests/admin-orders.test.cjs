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

test('packing: board by wait, shelf by brand with ml to pour, steps per order', () => {
  const { packBoard, shelfGroups, packSteps } = require('../admin/orders.js');
  const now = Date.parse('2026-12-09T12:00:00Z');
  const orders = [
    { id: 'o1', status: 'confirmed', created_at: '2026-12-08T10:00:00Z', items: [{ id: 'p1', name: 'عود', selectedSize: '10 مل', qty: 2, variant_id: 'v1' }] },
    { id: 'o2', status: 'confirmed', created_at: '2026-12-09T09:00:00Z', items: JSON.stringify([{ id: 'p1', name: 'عود', selectedSize: '10 مل', qty: 1, variant_id: 'v1' }, { id: 'p2', name: 'مسك', selectedSize: '100 مل', qty: 1, variant_id: 'v2' }]) },
    { id: 'o3', status: 'packing', created_at: '2026-12-09T11:00:00Z', items: [{ name: 'بوكس', is_custom_box: true, box_items: ['عود 5 مل'], qty: 1 }] },
  ];
  const board = packBoard(orders, now);
  assert.deepEqual(board.waiting.map(c => [c.order.id, c.hours, c.pieces, c.late]), [['o1', 26, 2, true], ['o2', 3, 2, false]]);
  assert.deepEqual(board.packing.map(c => [c.order.id, c.late]), [['o3', false]]);
  assert.equal(board.oldestHours, 26);
  assert.equal(packBoard([], now).oldestHours, null);

  const shelf = shelfGroups(orders, new Map([['p1', 'إبراق']]), new Map([['v1', 'decant'], ['v2', 'full']]));
  assert.deepEqual(shelf.groups.map(g => g.brand), ['إبراق', 'من غير براند', 'بوكسات هدايا']);
  assert.deepEqual(shelf.groups[0].lines, [{ name: 'عود', size: '10 مل', qty: 3, orders: 2 }]);
  assert.deepEqual(shelf.groups[2].lines.map(l => [l.name, l.size]), [['بوكس', ''], ['عود 5 مل', 'جوه البوكس']]);
  assert.deepEqual(shelf.pour, [{ name: 'عود', ml: 30 }]);

  const steps = packSteps({ items: [{ name: 'عود', selectedSize: '10 مل', qty: 2, card_message: 'مبروك' }], notes: 'بسرعة', bosta_tracking_number: '3370216340' });
  assert.deepEqual(steps.map(s => [s.key, s.label, s.note]), [
    ['item-0', 'عود · 10 مل ×2', ''], ['card-0', 'الكارت', 'مبروك'], ['notes', 'ملاحظات الطلب', 'بسرعة'], ['label', 'لزق بوليصة بوسطة', '3370216340']]);
  assert.equal(packSteps({ items: [], address: 'القاهرة' }).at(-1).label, 'اكتب العنوان على الطرد');
});
