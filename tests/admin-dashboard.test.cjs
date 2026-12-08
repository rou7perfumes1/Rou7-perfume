const test = require('node:test');
const assert = require('node:assert/strict');
const { periodRange, change, series, boardColumns, ago } = require('../admin/dashboard.js');

const now = new Date(2026, 11, 8, 15, 0);
const at = (d, h = 12, m = 0) => new Date(2026, 11, d, h, m).toISOString();
const daysAgo = n => new Date(now.getTime() - n * 864e5).toISOString();

test('dashboard: period ranges start at local midnight', () => {
  const week = periodRange('7', now);
  assert.equal(week.from.getTime(), new Date(2026, 11, 2).getTime());
  assert.equal(week.prevFrom.getTime(), new Date(2026, 10, 25).getTime());
  assert.equal(week.days, 7);
  assert.equal(periodRange('today', now).from.getTime(), new Date(2026, 11, 8).getTime());
  assert.equal(periodRange('30', now).days, 30);
});

test('dashboard: change in percent, null when there is nothing to compare', () => {
  assert.equal(change(150, 100), 50);
  assert.equal(change(50, 100), -50);
  assert.equal(change(10, 0), null);
  assert.equal(change(0, 0), null);
});

test('dashboard: series has hour buckets today and day buckets otherwise', () => {
  const orders = [
    { status: 'confirmed', total: 300, created_at: at(8, 13, 20) },
    { status: 'cancelled', total: 999, created_at: at(8, 13, 40) },
    { status: 'pending', total: 100, created_at: at(4) },
    { status: 'delivered', total: 50, created_at: at(1) },
  ];
  const hours = series(orders, 'today', now);
  assert.equal(hours.length, 24);
  assert.deepEqual([hours[13].revenue, hours[13].orders], [300, 1]);
  const week = series(orders, '7', now);
  assert.equal(week.length, 7);
  assert.equal(week[0].key, '2026-12-02');
  assert.equal(week[0].revenue, 0);
  assert.equal(week[2].revenue, 100);
  assert.equal(week[6].revenue, 300);
  assert.equal(week.reduce((s, b) => s + b.revenue, 0), 400);
});

test('dashboard: board groups open orders, keeps old pending, drops old shipped', () => {
  const b = boardColumns([
    { id: 'p-old', status: 'pending', created_at: daysAgo(40) },
    { id: 'p-new', status: 'pending', created_at: daysAgo(0.1) },
    { id: 'c', status: 'confirmed', created_at: daysAgo(0.5) },
    { id: 's-old', status: 'shipped', created_at: daysAgo(8) },
    { id: 's-new', status: 'shipped', created_at: daysAgo(2) },
    { id: 'd', status: 'delivered', created_at: daysAgo(1) },
  ], now);
  assert.deepEqual(b.pending.map(o => o.id), ['p-new', 'p-old']);
  assert.deepEqual(b.confirmed.map(o => o.id), ['c']);
  assert.deepEqual(b.packing, []);
  assert.deepEqual(b.shipped.map(o => o.id), ['s-new']);
  assert.deepEqual(b.late, { pending: true, confirmed: false, packing: false });
});

test('dashboard: age in Egyptian Arabic', () => {
  assert.equal(ago(new Date(now - 30e3).toISOString(), now), 'دلوقتي');
  assert.equal(ago(new Date(now - 5 * 60e3).toISOString(), now), 'من 5 دقايق');
  assert.equal(ago(new Date(now - 3 * 3600e3).toISOString(), now), 'من 3 ساعات');
  assert.equal(ago(new Date(now - 2 * 864e5).toISOString(), now), 'من 2 يوم');
});

test('dashboard: profit margin over the orders that have a cost', () => {
  const { margin } = require('../admin/dashboard.js');
  assert.equal(margin({ profit: 300, cost: 700 }), 30);
  assert.equal(margin({ profit: 0, cost: 0 }), null);
  assert.equal(margin({ profit: -50, cost: 250 }), -25);
});

test('board counts late orders per stage', () => {
  const { boardColumns } = require('../admin/dashboard.js');
  const now = new Date('2026-12-09T12:00:00Z');
  const b = boardColumns([
    { id: 1, status: 'pending', created_at: '2026-12-07T12:00:00Z' },
    { id: 2, status: 'pending', created_at: '2026-12-07T13:00:00Z' },
    { id: 3, status: 'pending', created_at: '2026-12-09T11:00:00Z' },
    { id: 4, status: 'packing', created_at: '2026-12-09T10:00:00Z' },
  ], now);
  assert.equal(b.lateCount.pending, 2);
  assert.equal(b.lateCount.packing, 0);
  assert.equal(b.late.pending, true);
});

test('top sellers sum units per product, skip cancelled and returned orders', () => {
  const { topSellers } = require('../admin/dashboard.js');
  const orders = [
    { status: 'delivered', items: [{ product_id: 'a', name: 'عود', qty: 2 }, { id: 'b', name: 'مسك', qty: 1 }] },
    { status: 'pending', items: '[{"id":"b","name":"مسك","qty":3}]' },
    { status: 'cancelled', items: [{ id: 'a', name: 'عود', qty: 9 }] },
    { status: 'confirmed', items: [{ id: 'c', name: 'ورد' }] },
  ];
  assert.deepEqual(topSellers(orders, 2), [{ id: 'b', name: 'مسك', units: 4 }, { id: 'a', name: 'عود', units: 2 }]);
  assert.deepEqual(topSellers([], 4), []);
});
