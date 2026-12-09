const test = require('node:test');
const assert = require('node:assert/strict');
const { buildReport, fallbackMovements, toCsv } = require('../admin/reports.js');

test('report: closed orders not counted, profit only where cost is recorded, products summed', () => {
  const orders = [
    { id: 'a', status: 'delivered', total: 500, discount: 50, bosta_checkout_fee: 90, created_at: '2026-12-01T10:00:00Z', items: [{ id: 'p1', name: 'X', qty: 2, price: 200 }, { id: 'p2', name: 'Y', qty: 1, price: 150 }] },
    { id: 'b', status: 'confirmed', total: 300, discount: 0, bosta_checkout_fee: null, created_at: '2026-12-01T12:00:00Z', items: [{ id: 'p1', name: 'X', qty: 1, price: 300 }] },
    { id: 'c', status: 'cancelled', total: 999, discount: 0, created_at: '2026-12-02T10:00:00Z', items: [{ id: 'p3', name: 'Z', qty: 1, price: 999 }] },
  ];
  const movements = [{ order_id: 'a', cost: 120 }, { order_id: 'a', cost: 30.5 }, { order_id: 'c', cost: 80 }, { order_id: 'c', cost: -80 }];
  const r = buildReport(orders, movements);
  assert.deepEqual(r.summary, { orders: 2, revenue: 800, discount: 50, shipping: 90, cost: 150.5, profit: 349.5, noCost: 1, closed: 1, average: 400 });
  assert.deepEqual(r.products.map(p => [p.id, p.qty, p.revenue]), [['p1', 3, 700], ['p2', 1, 150]]);
  assert.deepEqual(r.statuses, { delivered: 1, confirmed: 1, cancelled: 1 });
  assert.equal(r.days.length, 1);
  assert.deepEqual([r.rows[1].cost, r.rows[1].profit, r.rows[2].profit], [null, null, null]);
});

test('csv: BOM, quoting, and no formulas from customer text', () => {
  const csv = toCsv([['name', 'n'], ['=HYPERLINK("x")', -5], ['a,b', null], ['-1 street', 1.5]]);
  assert.ok(csv.startsWith('﻿name,n\r\n'));
  assert.match(csv, /"'=HYPERLINK\(""x""\)",-5\r\n/);
  assert.match(csv, /"a,b",\r\n/);
  assert.match(csv, /'-1 street,1.5\r\n$/);
});

const { series, change, moneySplit, productProfit, hourGrid } = require('../admin/reports.js');

test('series fills every day in range; change is null with no base', () => {
  const s = series([{ day: '2026-12-02', orders: 2, revenue: 300 }], '2026-12-01', '2026-12-03');
  assert.deepEqual(s.map(d => [d.day, d.revenue, d.orders]), [['2026-12-01', 0, 0], ['2026-12-02', 300, 2], ['2026-12-03', 0, 0]]);
  assert.equal(change(112, 100), 12);
  assert.equal(change(50, 0), null);
});

test('money split: perfume vs packaging cost, discount, profit, only orders with cost', () => {
  const orders = [
    { id: 'a', status: 'delivered', total: 400, discount: 100, items: [{ id: 'p1', qty: 2, price: 250 }] },
    { id: 'b', status: 'confirmed', total: 300, discount: 0, items: [{ id: 'p2', qty: 1, price: 300 }] },
    { id: 'c', status: 'cancelled', total: 900, discount: 0, items: [{ id: 'p1', qty: 1, price: 900 }] },
  ];
  const moves = [
    { order_id: 'a', product_id: 'p1', cost: 150 }, { order_id: 'a', product_id: 'p1', packaging_item_id: 'k', cost: 20 },
    { order_id: 'c', product_id: 'p1', cost: 99 },
  ];
  const m = moneySplit(orders, moves);
  assert.deepEqual(m, { orders: 1, gross: 500, perfume: 150, pack: 20, discount: 100, profit: 230 });
  const p = productProfit(orders, moves);
  assert.deepEqual(p.map(x => [x.id, x.revenue, x.cost, x.profit]), [['p1', 500, 150, 350]]);
  const old = productProfit([{ id: 'd', status: 'pending', total: 300, items: [{ id: 'p9', qty: 1, price: 300 }] }], [{ order_id: 'd', cost: 120 }]);
  assert.deepEqual(old.map(x => [x.id, x.cost]), [['p9', 120]]);
});

test('hour grid: Saturday first row, two-hour columns, closed orders skipped, peak found', () => {
  const at = (y, mo, d, h) => new Date(y, mo - 1, d, h).toISOString();
  const g = hourGrid([
    { status: 'delivered', created_at: at(2026, 12, 5, 21) }, // Saturday 21:00
    { status: 'confirmed', created_at: at(2026, 12, 5, 20) },
    { status: 'pending', created_at: at(2026, 12, 4, 9) }, // Friday
    { status: 'cancelled', created_at: at(2026, 12, 5, 21) },
  ]);
  assert.equal(g.cells[0][10], 2);
  assert.equal(g.cells[6][4], 1);
  assert.deepEqual(g.peak, { row: 0, col: 10, n: 2 });
  assert.equal(g.total, 3);
});

test('fallbackMovements estimates cost from products.notes.cost_price only for uncosted non-closed orders', () => {
  const products = [
    { id: 'p1', notes: JSON.stringify({ cost_price: 3000 }) },
    { id: 'p2', notes: JSON.stringify({ cost_price: { amount: 1700, sizes: { '200 مل': 1700 } } }) },
  ];
  const orders = [
    { id: 'o1', status: 'pending', total: 4000, items: [{ id: 'p1', qty: 1, price: 4000 }] },
    { id: 'o2', status: 'confirmed', total: 2200, items: [{ id: 'p2', qty: 1, price: 2200, selectedSize: '200 مل' }] },
    { id: 'o3', status: 'cancelled', total: 4000, items: [{ id: 'p1', qty: 1, price: 4000 }] },
    { id: 'o4', status: 'pending', total: 1500, items: [{ id: 'missing', qty: 1, price: 1500 }] },
    { id: 'o5', status: 'pending', total: 2800, items: [{ id: 'box', is_custom_box: true, qty: 1, price: 2800 }] },
  ];
  const existing = [{ order_id: 'o2', cost: 1650 }];
  const est = fallbackMovements(orders, products, existing);
  assert.deepEqual(est, [{ order_id: 'o1', product_id: 'p1', cost: 3000, estimated: true }]);
  const rep = buildReport(orders, [...existing, ...est]);
  assert.equal(rep.summary.cost, 4650);
  assert.equal(rep.summary.noCost, 2);
});
