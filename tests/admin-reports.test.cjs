const test = require('node:test');
const assert = require('node:assert/strict');
const { buildReport, toCsv } = require('../admin/reports.js');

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
