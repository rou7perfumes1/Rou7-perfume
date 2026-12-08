const assert = require('node:assert/strict');
const test = require('node:test');
const { perfumeStock, packagingTypes } = require('../admin/inventory.js');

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
