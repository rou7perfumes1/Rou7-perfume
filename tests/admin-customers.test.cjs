const assert = require('node:assert/strict');
const test = require('node:test');
const { buildCustomers, matchesCustomer, phoneKey } = require('../admin/customers.js');

test('guests are grouped by phone in any format, and an account takes its guest orders with the same phone', () => {
  const accounts = [{ id: 'u1', email: 'mona@example.com', full_name: 'Mona', created_at: '2026-01-01', unread_count: 2 }];
  const orders = [
    { id: 'a', user_id: 'u1', phone: '01001234567', customer_name: 'Mona A', total: 500, status: 'delivered', created_at: '2026-02-01' },
    { id: 'b', user_id: null, phone: '+20 100 123 4567', customer_name: 'Mona', total: 300, status: 'pending', created_at: '2026-03-01' },
    { id: 'c', user_id: null, phone: '01111111111', customer_name: 'Ali', total: 200, status: 'cancelled', created_at: '2026-01-15' },
    { id: 'd', user_id: null, phone: '٠١١١١١١١١١١', customer_name: 'Ali', total: 100, status: 'confirmed', created_at: '2026-04-01' },
  ];
  const list = buildCustomers(orders, accounts);
  assert.equal(list.length, 2);
  const mona = list.find(c => c.userId === 'u1');
  assert.deepEqual(mona.orders.map(o => o.id), ['b', 'a'], 'newest first');
  assert.equal(mona.spent, 800);
  assert.equal(mona.unread, 2);
  assert.equal(mona.name, 'Mona', 'account name wins');
  const ali = list.find(c => c.key === 'p:01111111111');
  assert.equal(ali.orderCount, 1, 'cancelled orders are not counted');
  assert.equal(ali.spent, 100);
  assert.equal(list[0].key, 'p:01111111111', 'latest activity first');
});

test('customer search by name, email or phone digits', () => {
  const c = { name: 'Mona', email: 'mona@example.com', phone: '+201001234567' };
  assert.ok(matchesCustomer(c, 'MON'));
  assert.ok(matchesCustomer(c, 'example'));
  assert.ok(matchesCustomer(c, '0100123'));
  assert.ok(!matchesCustomer(c, 'ali'));
  assert.equal(phoneKey('00201001234567'), '01001234567');
});

test('customers: top spend, segment and order rhythm', () => {
  const { topSpend, segment, rhythm } = require('../admin/customers.js');
  const now = Date.parse('2026-12-09T00:00:00Z');
  const day = 86400000;
  const iso = d => new Date(now - d * day).toISOString();
  const cust = (orders) => ({ orders, orderCount: orders.filter(o => !['cancelled', 'returned'].includes(o.status)).length,
    spent: orders.filter(o => !['cancelled', 'returned'].includes(o.status)).reduce((s, o) => s + o.total, 0) });
  assert.equal(topSpend([{ spent: 0 }]), 0);
  assert.equal(topSpend([{ spent: 100 }, { spent: 900 }, { spent: 300 }]), 900);
  const five = cust([1, 2, 3, 4, 5].map(d => ({ status: 'delivered', total: 100, created_at: iso(d) })));
  assert.equal(segment(five, now, 10000), 'vip');
  assert.equal(segment(cust([{ status: 'delivered', total: 100, created_at: iso(90) }]), now, 10000), 'dormant');
  assert.equal(segment(cust([{ status: 'delivered', total: 100, created_at: iso(3) }, { status: 'pending', total: 50, created_at: iso(1) }]), now, 10000), 'returning');
  assert.equal(segment(cust([{ status: 'pending', total: 50, created_at: iso(1) }]), now, 10000), 'new');
  assert.equal(segment(cust([{ status: 'cancelled', total: 50, created_at: iso(1) }]), now, 10000), '');
  const r = rhythm([{ status: 'delivered', total: 200, created_at: iso(0) }, { status: 'delivered', total: 100, created_at: iso(90) },
    { status: 'cancelled', total: 999, created_at: iso(10) }, { status: 'delivered', total: 50, created_at: iso(400) }], now);
  assert.equal(r.length, 2);
  assert.equal(r[0].pos, 1);
  assert.equal(r[0].share, 1);
  assert.equal(r[1].share, 0.5);
});

test('customerTimeline merges account signup, orders, and messages newest first', () => {
  const { customerTimeline } = require('../admin/customers.js');
  const tl = customerTimeline(
    {
      email: 'a@b.c',
      createdAt: '2026-12-01T10:00:00Z',
      orders: [{ id: 'o1', order_number: 'RO-1', status: 'shipped', total: 1200, created_at: '2026-12-03T10:00:00Z', items: [{ qty: 2 }] }],
    },
    [{ title: 'تم شحن طلبك', order_number: 'RO-1', is_read: false, created_at: '2026-12-04T10:00:00Z' }]
  );
  assert.deepEqual(tl.map(x => x.kind), ['message', 'order', 'signup']);
  assert.equal(tl[1].href, '#orders/o1');
});
