const assert = require('node:assert/strict');
const test = require('node:test');
const { validateProductVariants, computeProductPrice, buildProductPricing, getPriceMargin } = require('../utils.js');
const { sanitizePublicCatalog } = require('../privacy-utils.js');

test('size prices produce a default price and keep costs out of the public size records', () => {
  const sizes = [{ size: '100 مل', price: 3000, sale_price: 2550 }, { size: '5 مل', price: 340, sale_price: null }];
  const { price, salePrice, cost, storedCost } = buildProductPricing(sizes, [['100 مل', '2400'], ['5 مل', '140']], '', '', '');
  assert.deepEqual({ price, salePrice, cost }, { price: 3000, salePrice: null, cost: 2400 });
  assert.deepEqual(storedCost, { amount: 2400, sizes: { '100 مل': 2400, '5 مل': 140 } });
  assert.deepEqual(getPriceMargin(2550, storedCost.sizes['100 مل']), { profit: 150, margin: 5.9 });
  assert.deepEqual(getPriceMargin(340, storedCost.sizes['5 مل']), { profit: 200, margin: 58.8 });
  assert.equal(getPriceMargin(340, ''), null);
  assert.deepEqual(getPriceMargin(340, 0), { profit: 340, margin: 100 });
  assert.equal(computeProductPrice({ price, sale_price: salePrice, sizes }, null, 1).price, 340);
  const [publicProduct] = sanitizePublicCatalog([{
    price, cost_price: cost, notes: JSON.stringify({ sizes, cost_price: storedCost }),
  }]);
  assert.equal(Object.hasOwn(publicProduct, 'cost_price'), false);
  assert.deepEqual(JSON.parse(publicProduct.notes), { sizes });
  assert.equal(computeProductPrice(publicProduct).price, 2550);
});

test('products without sizes keep a single price and cost', () => {
  assert.deepEqual(buildProductPricing([], [], '3000', '2600', '2400'), {
    price: 3000, salePrice: 2600, cost: 2400, storedCost: 2400
  });
});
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

test('the default size uses its own offer instead of the general product offer', () => {
  const product = { price: 3000, notes: JSON.stringify({ sale_price: 2600, sizes: [{ size: '100 مل', price: 3000, sale_price: 2550 }] }) };
  const visible = computeProductPrice(product, null, 0, 'en');
  assert.equal(visible.selectedSize, '100 مل');
  assert.equal(visible.price, 2550);
  assert.equal(visible.originalPrice, 3000);
  assert.equal(visible.discountPercent, 15);
  assert.equal(computeProductPrice(product, null, null, 'en').price, 2600);
});

test('the selected size keeps its own price and follows the active discount scope', () => {
  const product = { price: 3000, sale_price: 2600, sizes: [
    { size: '100 ml', price: 3000, sale_price: 2550 },
    { size: '10 ml', price: 420, sale_price: null },
  ] };
  const offer = { storewide_discount_active: true, storewide_discount_percent: 20, storewide_discount_scope: 'only_no_custom' };
  assert.equal(computeProductPrice(product, offer, 0).price, 2550);
  assert.equal(computeProductPrice(product, offer, 1).price, 336);
  assert.equal(computeProductPrice(product, { ...offer, storewide_discount_scope: 'all' }, 0).price, 2400);
  assert.equal(computeProductPrice({ price: 3000, sale_price: 2600 }).price, 2600);
});
