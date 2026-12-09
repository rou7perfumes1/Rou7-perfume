const assert = require('node:assert/strict');
const test = require('node:test');
const { perfumeStock, untrackedPerfumes, shelfState, packagingTypes, moveStats, groupMoves } = require('../admin/inventory.js');

test('perfume stock sums active bottles, prices ml from the oldest non-empty bottle, lowest stock first', () => {
  const products = [
    { id: 'a', name: 'عود', notes: '{"stock_quantity":3}', low_stock_ml: null },
    { id: 'b', name: 'مسك', notes: '{}', low_stock_ml: 100 },
    { id: 'c', name: 'ورد', notes: 'نص قديم', low_stock_ml: null },
  ];
  const bottles = [
    { product_id: 'a', status: 'active', original_ml: 100, remaining_ml: 0, purchase_price: 1000, purchased_at: '2026-01-01', created_at: '1' },
    { product_id: 'a', status: 'active', original_ml: 100, remaining_ml: 60, purchase_price: 1500, purchased_at: '2026-02-01', created_at: '2' },
    { product_id: 'a', status: 'archived', original_ml: 100, remaining_ml: 100, purchase_price: 9, purchased_at: '2025-01-01', created_at: '0' },
    { product_id: 'b', status: 'active', original_ml: 50, remaining_ml: 40, purchase_price: 1000, purchased_at: '2026-03-01', created_at: '3' },
  ];
  const rows = perfumeStock(products, bottles);
  assert.deepEqual(rows.map(r => r.id), ['b', 'a'], 'untracked product hidden, lowest ml first');
  assert.equal(rows[0].ml, 40);
  assert.equal(rows[0].low, true, 'below its own threshold');
  assert.equal(rows[1].ml, 60);
  assert.equal(rows[1].bottles, 2);
  assert.equal(rows[1].ml_cost, 15, 'empty oldest bottle skipped');
  assert.equal(rows[1].pieces, 3);
  assert.equal(rows[1].low, false, 'default threshold is 50');
  assert.equal(rows[1].capacity, 200);
  assert.equal(rows[1].value, 900, '60 ml left at 15 per ml');
});

test('packaging: one price per type, current price from the old rules', () => {
  const variants = [{ kind: 'decant', size_ml: '10.0' }, { kind: 'decant', size_ml: 5 }, { kind: 'decant', size_ml: 10 }, { kind: 'full', size_ml: 100 }];
  const items = [{ id: 'vial10', unit_cost: '12', is_active: true }, { id: 'sticker', unit_cost: '1.5', is_active: true },
    { id: 'box', unit_cost: '25', is_active: true }, { id: 'off', unit_cost: '99', is_active: false }];
  const rules = [{ variant_kind: 'decant', size_ml: '10.0', qty: 1, packaging_item_id: 'vial10' },
    { variant_kind: 'decant', size_ml: null, qty: 2, packaging_item_id: 'sticker' },
    { variant_kind: 'full', size_ml: null, qty: 1, packaging_item_id: 'box' },
    { variant_kind: 'full', size_ml: null, qty: 1, packaging_item_id: 'off' }];
  assert.deepEqual(packagingTypes(variants, rules, items).map(t => [t.kind, t.size_ml, t.name, t.cost]), [
    ['full', null, 'تغليف إزازة كاملة', 25],
    ['decant', 5, 'تغليف تقسيمة 5 مل', 3],
    ['decant', 10, 'تغليف تقسيمة 10 مل', 15],
  ]);
  assert.deepEqual(packagingTypes([], [], []).map(t => t.cost), [0]);
});

test('movements: 30 day totals and cost of stock out per day', () => {
  const now = new Date(2026, 11, 8, 15);
  const at = (d, h = 12) => new Date(2026, 11, d, h).toISOString();
  const s = moveStats([
    { kind: 'sale', created_at: at(8), qty_ml: -10, qty_units: 0, cost: '40.5' },
    { kind: 'sale', created_at: at(8, 9), qty_ml: 0, qty_units: -1, cost: 15 },
    { kind: 'restore', created_at: at(7), qty_ml: 5, qty_units: 0, cost: 20 },
    { kind: 'purchase', created_at: at(3), qty_ml: 100, qty_units: 0, cost: 1500 },
    { kind: 'sale', created_at: new Date(2026, 10, 1).toISOString(), qty_ml: -99, qty_units: 0, cost: 999 },
  ], now);
  assert.equal(s.days.length, 30);
  assert.deepEqual([s.days[0].label, s.days[29].label, s.days[29].cost], ['9/11', '8/12', 55.5]);
  assert.deepEqual(s.out, { ml: 10, units: 1, cost: 55.5 });
  assert.deepEqual(s.added, { ml: 100, units: 0, cost: 1500 });
  assert.deepEqual(s.restored, { ml: 5, units: 0, cost: 20 });
});

test('movements: one row per order, other moves stay single', () => {
  const rows = groupMoves([
    { kind: 'sale', order_number: 'RO-2', created_at: 't3', qty_ml: -10, qty_units: 0, cost: 40, products: { name: 'A' } },
    { kind: 'sale', order_number: 'RO-2', created_at: 't3', qty_ml: 0, qty_units: -1, cost: 8, packaging_items: { name: 'P' } },
    { kind: 'purchase', order_number: null, created_at: 't2', qty_ml: 100, qty_units: 0, cost: 900, products: { name: 'A' } },
    { kind: 'restore', order_number: 'RO-2', created_at: 't1', qty_ml: 10, qty_units: 0, cost: 40, products: { name: 'A' } },
  ]);
  assert.deepEqual(rows.map(r => [r.kind, r.title, r.ml, r.units, r.cost, r.count]), [
    ['sale', 'RO-2', 10, 1, 48, 2],
    ['purchase', 'A', 100, 0, 900, 1],
    ['restore', 'RO-2', 10, 0, 40, 1],
  ]);
});

test('shelf: level and state per perfume', () => {
  assert.deepEqual(shelfState({ ml: 60, capacity: 200, low: false, pieces: null }), { level: 0.3, state: 'ok', decant: 'ok', full: null });
  assert.deepEqual(shelfState({ ml: 20, capacity: 100, low: true, pieces: null }), { level: 0.2, state: 'low', decant: 'low', full: null });
  assert.deepEqual(shelfState({ ml: 0, capacity: 100, low: true, pieces: null }), { level: 0, state: 'out', decant: 'out', full: null });
  assert.deepEqual(shelfState({ ml: null, capacity: 0, low: false, pieces: 3 }), { level: 0.5, state: 'ok', decant: null, full: 'ok' });
  assert.deepEqual(shelfState({ ml: null, capacity: 0, low: false, pieces: 1 }).state, 'low');
  assert.deepEqual(shelfState({ ml: null, capacity: 0, low: false, pieces: 0 }), { level: 0, state: 'out', decant: null, full: 'out' });
  assert.equal(shelfState({ ml: 80, capacity: 100, low: false, pieces: 0 }).state, 'low', 'decant fine but full bottles gone');
  assert.deepEqual(shelfState({ ml: 80, capacity: 100, low: false, pieces: 0 }), { level: 0.8, state: 'low', decant: 'ok', full: 'out' }, 'each shelf section keeps its own state');
});

test('inventory: days left at the 30-day pace, and the ml walked back through signed moves', () => {
  const { daysLeft, mlHistory } = require('../admin/inventory.js');
  const now = new Date('2026-12-09T12:00:00');
  const at = d => new Date(now.getTime() - d * 86400000).toISOString();
  const moves = [
    { product_id: 'p', kind: 'sale', qty_ml: -20, created_at: at(2) },
    { product_id: 'p', kind: 'sale', qty_ml: -40, created_at: at(5) },
    { product_id: 'p', kind: 'restore', qty_ml: 10, created_at: at(4) },
    { product_id: 'p', kind: 'purchase', qty_ml: 100, created_at: at(10) },
    { product_id: 'p', packaging_item_id: 'box', kind: 'sale', qty_ml: -1, created_at: at(1) },
    { product_id: 'q', kind: 'sale', qty_ml: -300, created_at: at(1) },
  ];
  assert.equal(daysLeft(30, moves, 'p'), 18); // 50 ml net in 30 days
  assert.equal(daysLeft(0, moves, 'p'), 0);
  assert.equal(daysLeft(30, moves, 'none'), null);
  assert.equal(daysLeft(null, moves, 'p'), null);
  const line = mlHistory(30, moves, 'p', now);
  assert.equal(line[line.length - 1].ml, 30);
  assert.equal(line[0].ml, 0); // 30 + 20 + 40 - 10 - 100 clamps at 0 before the purchase
  assert.ok(line.every((p, i) => i === 0 || p.at >= line[i - 1].at));
  assert.ok(line.some(p => p.ml === 80)); // just after the purchase: 0 + 100 - 40 + ... walked forward
});

test('inventory: stock cost of full bottles and decants', () => {
  const { stockCost } = require('../admin/inventory.js');
  const products = [
    { id: 'a', name: 'A', notes: JSON.stringify({ stock_quantity: 2, cost_price: { sizes: { '100 مل': 1500, '50 مل': 900 } } }) },
    { id: 'b', name: 'B', notes: JSON.stringify({ stock_quantity: 3, cost_price: 400 }) },
    { id: 'c', name: 'C', notes: JSON.stringify({ stock_quantity: 1 }) },
    { id: 'd', name: 'D', notes: JSON.stringify({ stock_quantity: 0, cost_price: 999 }) },
    { id: 'e', name: 'E', notes: JSON.stringify({ stock_quantity: 1, cost_price: { amount: 700, sizes: {} } }) },
  ];
  const variants = [
    { product_id: 'a', kind: 'full', label: '50 مل', size_ml: 50, status: 'active' },
    { product_id: 'a', kind: 'full', label: '100 مل', size_ml: 100, status: 'active' },
    { product_id: 'a', kind: 'decant', label: '10 مل', size_ml: 10, status: 'active' },
  ];
  const bottles = [
    { status: 'active', original_ml: 100, remaining_ml: 40, purchase_price: 2000 },
    { status: 'archived', original_ml: 100, remaining_ml: 100, purchase_price: 2000 },
  ];
  assert.deepEqual(stockCost(products, variants, bottles),
    { full: 2 * 1500 + 3 * 400 + 700, pieces: 7, decants: 800, total: 4900 + 800, noCost: ['C'] });
});

test('untrackedPerfumes returns products with no source bottles and no piece count, skipping system rows', () => {
  const products = [
    { id: '1', name: 'رير رييف', latin: 'Rare Reef', in_stock: true, notes: '{}' },
    { id: '2', name: 'اروجيت بينك', latin: 'Arrogate Pink', in_stock: false, notes: '{"cost_price":1700}' },
    { id: '3', name: 'كلمات', notes: '{"stock_quantity":0}' },
    { id: '4', name: 'عود', notes: '{}' },
    { id: '5', name: '__system_announcements__', notes: '{}' },
  ];
  const bottles = [{ product_id: '4', status: 'active' }, { product_id: '1', status: 'archived' }];
  assert.deepEqual(untrackedPerfumes(products, bottles), [
    { id: '2', name: 'اروجيت بينك', latin: 'Arrogate Pink', in_stock: false },
    { id: '1', name: 'رير رييف', latin: 'Rare Reef', in_stock: true },
  ]);
});

test('perfumeStock reads saved full-bottle purchase cost and size label', () => {
  const products = [
    { id: 'p1', name: 'كلمات', notes: JSON.stringify({ stock_quantity: 2, cost_price: 3000 }) },
    { id: 'p2', name: 'اروجيت', notes: JSON.stringify({ stock_quantity: 1, cost_price: { amount: 1700, sizes: { '200 مل': 1750 } } }) },
  ];
  const fullSizes = [{ product_id: 'p2', kind: 'full', label: '200 مل', size_ml: 200, status: 'active' }];
  const rows = perfumeStock(products, [], fullSizes);
  assert.equal(rows.find(r => r.id === 'p1').unit_cost, 3000);
  assert.equal(rows.find(r => r.id === 'p2').unit_cost, 1750);
  assert.equal(rows.find(r => r.id === 'p2').size_label, '200 مل');
});
