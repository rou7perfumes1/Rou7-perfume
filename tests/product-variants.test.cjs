const assert = require('node:assert/strict');
const test = require('node:test');
const { validateProductVariants } = require('../utils.js');
const { buildServerOrderItems } = require('../order-security.js');

test('decant volumes have independent prices and keep older checkout labels', () => {
  const { sizes } = validateProductVariants([
    { size: '100', storedSize: '100ml', price: '2400', sale_price: '2200' },
    { size: '٥', price: '180' },
    { size: '١٠٫٥', price: '340.50' },
  ]);
  assert.deepEqual(sizes, [
    { size: '100ml', price: 2400, sale_price: 2200 },
    { size: '5 مل', price: 180, sale_price: null },
    { size: '10.5 مل', price: 340.50, sale_price: null },
  ]);
  const items = buildServerOrderItems(sizes.map(({ size }) => ({ id: 'perfume', selectedSize: size, qty: 1 })));
  assert.deepEqual(items.map(item => item.selected_size), ['100ml', '5 مل', '10.5 مل']);
});

test('missing prices, invalid discounts, and duplicate volumes block a variant update', () => {
  assert.equal(validateProductVariants([{ size: '5', price: '' }]).error, 'price');
  assert.equal(validateProductVariants([{ size: '0', price: '100' }]).error, 'size');
  assert.equal(validateProductVariants([{ size: '5', price: '100', sale_price: '110' }]).error, 'sale_price');
  assert.deepEqual(validateProductVariants([{ size: '٥', price: '100' }, { size: '05.00ml', price: '150' }]), {
    error: 'duplicate', index: 1,
  });
});

test('older non-volume labels remain editable and a product can have no variants', () => {
  assert.deepEqual(validateProductVariants([]), { sizes: [] });
  assert.deepEqual(validateProductVariants([{ size: 'Travel set', storedSize: 'Travel set', price: '500' }]), {
    sizes: [{ size: 'Travel set', price: 500, sale_price: null }],
  });
});
