const assert = require('node:assert/strict');
const test = require('node:test');
const {
  validateProductVariants,
  computeProductPrice,
  buildProductPricing,
  getPriceMargin,
  unpackProduct,
  resolveSpotlightTargetId,
  resolveHeroProducts,
} = require('../utils.js');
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

test('resolveSpotlightTargetId selects explicit spotlight_perfume_id, falls back to first in-stock product, or returns empty string when disabled/empty', () => {
  assert.equal(typeof unpackProduct, 'function');
  assert.equal(typeof resolveSpotlightTargetId, 'function');

  const catalog = [
    { id: 'sys-1', name: '__system_announcements__', in_stock: false, price: 0 },
    { id: 'p-out', name: 'Out Of Stock', in_stock: false, price: 1500 },
    { id: 'p-zero', name: 'Zero Qty', in_stock: true, stock_quantity: 0, price: 1500 },
    { id: 'p-first', name: 'First Available', in_stock: true, price: 1800 },
    { id: 'p-second', name: 'Second Available', in_stock: true, price: 2100 },
  ];

  assert.equal(resolveSpotlightTargetId(catalog, { spotlight_active: true, spotlight_perfume_id: 'p-second' }), 'p-second');
  assert.equal(resolveSpotlightTargetId(catalog, { spotlight_active: true, spotlight_perfume_id: '' }), 'p-first');
  assert.equal(resolveSpotlightTargetId(catalog, { spotlight_active: true, spotlight_perfume_id: 'p-out' }), 'p-first');
  assert.equal(resolveSpotlightTargetId(catalog, null), 'p-first');
  assert.equal(resolveSpotlightTargetId(catalog, { spotlight_active: false, spotlight_perfume_id: 'p-second' }), '');
  assert.equal(resolveSpotlightTargetId([], { spotlight_active: true, spotlight_perfume_id: 'p-second' }), '');
  assert.equal(resolveSpotlightTargetId([{ id: 'p-out', name: 'Sold Out', in_stock: false }], { spotlight_active: true }), '');
});

test('computeProductPrice applies Daily Spotlight price to size index 0 or null only when lower than original price', () => {
  const product = {
    id: 'p-spot',
    price: 2000,
    notes: JSON.stringify({
      sizes: [
        { size: '100 مل', price: 2000, sale_price: 1800 },
        { size: '10 مل', price: 400, sale_price: null },
      ],
    }),
  };
  const campaign = {
    spotlight_active: true,
    spotlight_perfume_id: '',
    spotlight_price: 1500,
  };

  // Explicit spotlightTargetId applies to size index 0 and null
  const size0 = computeProductPrice(product, campaign, 0, 'ar', { spotlightTargetId: 'p-spot' });
  assert.equal(size0.price, 1500);
  assert.equal(size0.originalPrice, 2000);
  assert.equal(size0.hasDiscount, true);
  assert.equal(size0.savedAmount, 500);
  assert.equal(size0.discountPercent, 25);
  assert.equal(size0.selectedSize, '100 مل');

  const noSize = computeProductPrice(product, campaign, null, 'en', { spotlightTargetId: 'p-spot' });
  assert.equal(noSize.price, 1500);
  assert.equal(noSize.originalPrice, 2000);
  assert.equal(noSize.hasDiscount, true);
  assert.equal(noSize.savedAmount, 500);
  assert.equal(noSize.discountPercent, 25);

  // Non-zero size indexes keep their own size price
  const size1 = computeProductPrice(product, campaign, 1, 'ar', { spotlightTargetId: 'p-spot' });
  assert.equal(size1.price, 400);
  assert.equal(size1.hasDiscount, false);

  // Disabled spotlight or non-matching target or higher spotlight price falls back cleanly
  assert.equal(computeProductPrice(product, { ...campaign, spotlight_active: false }, 0, 'ar', { spotlightTargetId: 'p-spot' }).price, 1800);
  assert.equal(computeProductPrice(product, campaign, 0, 'ar', { spotlightTargetId: 'other-id' }).price, 1800);
  assert.equal(computeProductPrice(product, { ...campaign, spotlight_price: 2200 }, 0, 'ar', { spotlightTargetId: 'p-spot' }).price, 1800);
});

test('resolveHeroProducts renders strictly manually selected is_featured products and ignores best-seller tags', () => {
  const catalog = [
    { id: 'sys-1', name: '__system_announcements__', in_stock: false, is_featured: true },
    { id: 'out-1', name: 'Sold Out Hero', in_stock: false, is_featured: true },
    { id: 'bs-1', name: 'Best Seller Only', in_stock: true, is_featured: false, is_best_seller: true, tag: 'الأكثر مبيعاً' },
    { id: 'bs-2', name: 'Tag Best Only', in_stock: true, is_featured: false, tag: 'Best Seller' },
    { id: 'hero-1', name: 'Chosen Hero One', in_stock: true, is_featured: true },
  ];

  // Selecting 1 hero perfume yields only that 1 slide (no padding to 5 and no best-seller injection)
  const oneSelected = resolveHeroProducts(catalog);
  assert.deepEqual(oneSelected.map(p => p.id), ['hero-1']);

  // Multiple selected yields exact selected order without best-seller items
  const twoSelected = resolveHeroProducts([
    ...catalog,
    { id: 'hero-2', name: 'Chosen Hero Two', in_stock: true, is_featured: true },
  ]);
  assert.deepEqual(twoSelected.map(p => p.id), ['hero-1', 'hero-2']);

  // When 0 products are marked is_featured, gracefully falls back to a single in-stock product instead of pulling best sellers
  const noneSelected = resolveHeroProducts([
    { id: 'out-1', name: 'Sold Out', in_stock: false },
    { id: 'a-1', name: 'First Available', in_stock: true, is_featured: false },
    { id: 'bs-1', name: 'Best Seller', in_stock: true, is_featured: false, is_best_seller: true, tag: 'الأكثر مبيعاً' },
  ]);
  assert.deepEqual(noneSelected.map(p => p.id), ['a-1']);
  assert.deepEqual(resolveHeroProducts([]), []);
});

test('decantKind tells decant-only, mixed and full-bottle products apart', () => {
  const { decantKind } = require('../utils.js');
  const s = (...v) => v.map(size => ({ size, price: 1 }));
  assert.equal(decantKind(s('5 مل', '10 مل', '30 مل', '50 مل')), 'only');
  assert.equal(decantKind(s('٥ مل', '100 مل')), 'mixed');
  assert.equal(decantKind(s('100 مل')), null);
  assert.equal(decantKind(s('20 مل')), null);
  assert.equal(decantKind([]), null);
  assert.equal(decantKind(undefined), null);
});
test('shop refine filters: category tree, family, concentration, size, price and hidden sizes', () => {
  const { matchesRefine, categoryWithDescendants, productFacets } = require('../utils.js');
  const cats = [{ id: 'a' }, { id: 'b', parent_id: 'a' }, { id: 'c', parent_id: 'b' }, { id: 'd' }];
  assert.deepEqual([...categoryWithDescendants(cats, 'a')].sort(), ['a', 'b', 'c']);

  const product = {
    concentration: 'edp', category_ids: ['c'],
    notes: JSON.stringify({ main_accord: 'Woody', accords: 'Woody, Warm Spicy, Amber', sizes: [{ size: '100 مل', price: 3000 }, { size: '10 مل', price: 450 }, { size: '5 مل', price: 250 }] }),
    variants: [{ label: '100 مل', size_ml: 100 }, { label: '10 مل', size_ml: 10 }],
  };
  const none = { family: '', type: '', size: '', price: '' };
  assert.equal(unpackProduct(product).sizes.length, 2, 'hidden 5 ml size dropped');
  assert.deepEqual(productFacets(product).sizes, [100, 10]);
  assert.equal(matchesRefine(product, none, 450, categoryWithDescendants(cats, 'a')), true, 'grandchild category matches');
  assert.equal(matchesRefine(product, none, 450, categoryWithDescendants(cats, 'd')), false);
  assert.equal(matchesRefine(product, { ...none, family: 'Woody', type: 'edp', size: '10' }, 450, null), true);
  assert.equal(matchesRefine(product, { ...none, family: 'warm spicy' }, 450, null), true, 'any of the families matches');
  assert.equal(matchesRefine(product, { ...none, family: 'Floral' }, 450, null), false);
  assert.deepEqual(productFacets(product).families, ['Woody', 'Warm Spicy', 'Amber']);
  assert.equal(matchesRefine(product, { ...none, size: '5' }, 450, null), false);
  assert.equal(matchesRefine(product, { ...none, price: '0-1000' }, 450, null), true);
  assert.equal(matchesRefine(product, { ...none, price: '1000-2500' }, 450, null), false);
  assert.equal(matchesRefine(product, { ...none, price: '4000-' }, 4000, null), true);
  assert.equal(unpackProduct({ notes: JSON.stringify({ sizes: [{ size: '5 مل', price: 1 }] }) }).sizes.length, 1, 'no variants field: unchanged');
});

test('metaContentId sends the size variant id and falls back to the product id', () => {
  const { metaContentId } = require('../utils.js');
  const p = { id: 'p1', variants: [{ label: 'إزازة كاملة', meta_content_id: 'p1' }, { label: '10 مل', meta_content_id: 'p1_10ml' }] };
  assert.equal(metaContentId(p, '10 مل'), 'p1_10ml');
  assert.equal(metaContentId(p, 'إزازة كاملة'), 'p1');
  assert.equal(metaContentId(p, '30 مل'), 'p1', 'unknown size keeps the product id');
  assert.equal(metaContentId({ id: 'p2' }, '10 مل'), 'p2', 'old catalog without variants');
  assert.equal(metaContentId(undefined, ''), '');
});

test('gift box: pieces listed inside, only active ones buyable, sealed count not used by the store', () => {
  const { unpackProduct } = require('../utils.js');
  const sizes = [
    { size: 'البوكس كامل', price: 3000, kind: 'box' },
    { size: 'مون 20 مل', price: 700, kind: 'piece' },
    { size: 'عينة 5 مل', price: null, kind: 'piece' },
  ];
  const p = { id: 'b1', notes: JSON.stringify({ product_type: 'box', stock_quantity: 0, sizes }),
    variants: [{ label: 'مون 20 مل' }] };
  const d = unpackProduct(p);
  assert.equal(d.is_box, true);
  assert.equal(d.stock_quantity, '');
  assert.deepEqual(d.sizes.map(s => s.size), ['مون 20 مل']);
  assert.deepEqual(d.box_items.map(i => [i.size, i.index]), [['مون 20 مل', 0], ['عينة 5 مل', -1]]);
  assert.equal(unpackProduct({ notes: JSON.stringify({ sizes }) }).is_box, false);
});

test('box pieces carry their English name by Arabic label', () => {
  const { unpackProduct, sizeNamesEn } = require('../utils.js');
  unpackProduct({ notes: JSON.stringify({ product_type: 'box', sizes: [
    { size: 'البوكس كامل', kind: 'box', price: 2000 },
    { size: 'مسك الخاص', kind: 'piece', price: 300, size_en: 'Special Musk' },
  ] }) });
  assert.equal(sizeNamesEn.get('مسك الخاص'), 'Special Musk');
});
