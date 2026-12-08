const assert = require('node:assert/strict');
const test = require('node:test');
const { perfumeStock, validatePackaging } = require('../admin/inventory.js');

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

test('packaging validation', () => {
  const ok = { name: 'فيال', unit_cost: '8', stock_qty: '10', low_stock_qty: '2' };
  assert.equal(validatePackaging(ok), '');
  assert.match(validatePackaging({ ...ok, name: ' ' }), /اسم/);
  assert.match(validatePackaging({ ...ok, unit_cost: '-1' }), /سعر/);
  assert.match(validatePackaging({ ...ok, stock_qty: '1.5' }), /صحيحة/);
  assert.match(validatePackaging({ ...ok, low_stock_qty: '' }), /صحيحة/);
});
