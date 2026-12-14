const assert = require('node:assert/strict');
const test = require('node:test');
const { parseNotes, validateSizes, buildProductPayload, noteFamilies, sizeKind, hasTrackedStock, resolveCosts, productCostSummary, FULL } = require('../admin/products.js');
const { SCENT_FAMILIES } = require('../constants.js');

test('admin sizes validation catches empty, duplicate, bad sale and bad weight', () => {
  const ok = { size: '10 مل', price: '400', sale_price: '', weight_g: '' };
  assert.equal(validateSizes([ok]), '');
  assert.match(validateSizes([]), /حجم واحد/);
  assert.match(validateSizes([ok, { ...ok }]), /متكرر/);
  assert.match(validateSizes([{ ...ok, price: '0' }]), /أكبر من صفر/);
  assert.match(validateSizes([{ ...ok, sale_price: '400' }]), /أقل من السعر/);
  assert.match(validateSizes([{ ...ok, weight_g: '2.5' }]), /رقم صحيح/);
});

test('admin save keeps other notes keys, writes sizes, and leaves an unmatched brand alone', () => {
  const notes = { desc: 'وصف', brand: 'Old Brand', cost_price: { amount: 100 }, sizes: [{ size: '100 مل', price: 2000, kind: 'full' }] };
  const body = buildProductPayload({
    notes, implicitSizes: false,
    form: { name: ' عود ', latin: 'Oud', category: 'men', in_stock: true, concentration: 'edp', families: ['Woody', 'Warm Spicy', 'Amber'], brand: undefined },
    sizes: [{ size: '100 مل', price: '2100', sale_price: '', kind: 'full', hidden: false, weight_g: '' }, { size: '10 مل ', price: '400', sale_price: '350', hidden: true, weight_g: '30' }],
  });
  const saved = JSON.parse(body.notes);
  assert.equal(body.name, 'عود');
  assert.equal(body.price, 2100);
  assert.equal(saved.desc, 'وصف');
  assert.deepEqual(saved.cost_price, { amount: 100 });
  assert.equal(saved.brand, 'Old Brand');
  assert.equal(saved.accords, 'Woody, Warm Spicy, Amber');
  assert.equal(saved.main_accord, 'Woody');
  assert.deepEqual(saved.sizes, [
    { size: '100 مل', price: 2100, sale_price: null, kind: 'full' },
    { size: '10 مل', price: 400, sale_price: 350 },
  ]);
  assert.ok(!('hidden' in saved.sizes[1]) && !('weight_g' in saved.sizes[1]), 'variant-only fields stay off the notes');
});

test('a product without a size list keeps its single price on the product row', () => {
  const body = buildProductPayload({
    notes: { desc: 'x' }, implicitSizes: true,
    form: { name: 'هدية', latin: '', category: 'unisex', in_stock: false, concentration: '', families: [], brand: 'Ibraq' },
    sizes: [{ size: FULL, price: '1500', sale_price: '1200', hidden: false, weight_g: '' }],
  });
  const saved = JSON.parse(body.notes);
  assert.equal(body.price, 1500);
  assert.equal(saved.sale_price, 1200);
  assert.equal(saved.brand, 'Ibraq');
  assert.ok(!('sizes' in saved));
  assert.equal(body.in_stock, false);
});

test('plain-text notes are kept as the description instead of being lost', () => {
  assert.deepEqual(parseNotes('عطر جميل'), { desc: 'عطر جميل' });
  assert.deepEqual(parseNotes('{"a":1}'), { a: 1 });
  assert.deepEqual(parseNotes(''), {});
});

test('scent families: main first, no duplicates, the shared list has no repeated names', () => {
  assert.deepEqual(noteFamilies({ main_accord: 'Woody', accords: 'Amber, woody، Oud' }), ['Woody', 'Amber', 'Oud']);
  assert.deepEqual(noteFamilies({}), []);
  const names = SCENT_FAMILIES.flatMap(g => g.accords.map(a => a.en.toLowerCase()));
  assert.equal(new Set(names).size, names.length);
  assert.ok(SCENT_FAMILIES.every(g => g.accords.every(a => a.ar && a.en)));
});

test('full-bottle cost per size and stock pieces are saved in the format rou7_unit_cost reads', () => {
  const sizes = [{ size: '100 مل', price: '2000', sale_price: '', kind: 'full', hidden: false, weight_g: '' }];
  const base = { name: 'x', latin: '', category: 'men', in_stock: true, concentration: '', families: [], brand: undefined };
  const one = JSON.parse(buildProductPayload({ notes: { cost_price: 900, stock_quantity: 3 }, implicitSizes: false, sizes,
    form: { ...base, costs: { '100 مل': '1200', '50 مل': '' }, stock_quantity: '5' } }).notes);
  assert.deepEqual(one.cost_price, { amount: 900, sizes: { '100 مل': 1200 } });
  assert.equal(one.stock_quantity, 5);
  const cleared = JSON.parse(buildProductPayload({ notes: { cost_price: { sizes: { '100 مل': 1200 } }, stock_quantity: 3 }, implicitSizes: false, sizes,
    form: { ...base, costs: { '100 مل': '' }, stock_quantity: '' } }).notes);
  assert.deepEqual(cleared.cost_price, { sizes: {} });
  assert.ok(!('stock_quantity' in cleared));
});

test('size kind follows the database rule', () => {
  assert.equal(sizeKind({ size: '10 مل' }), 'decant');
  assert.equal(sizeKind({ size: '١٠ مل' }), 'decant');
  assert.equal(sizeKind({ size: '100 مل' }), 'full');
  assert.equal(sizeKind({ size: '50 مل', kind: 'full' }), 'full');
});

test('products: completeness checks and margin shares', () => {
  const { completeness, marginParts } = require('../admin/products.js');
  const bare = { id: 'a', notes: '', product_variants: [] };
  assert.deepEqual(completeness(bare, new Set()).missing, ['image', 'latin', 'sizes', 'cost', 'family']);
  const full = { id: 'b', image_url: '/x.png', latin: 'Oud', product_variants: [{ status: 'active', price: 100 }],
    notes: JSON.stringify({ main_accord: 'woody', cost_price: { sizes: { 'إزازة كاملة': 900 } } }) };
  assert.equal(completeness(full, new Set()).done, 5);
  const decant = { ...full, id: 'c', notes: JSON.stringify({ main_accord: 'woody' }) };
  assert.deepEqual(completeness(decant, new Set()).missing, ['cost']);
  assert.deepEqual(completeness(decant, new Set(['c'])).missing, []);
  assert.deepEqual(completeness({ ...decant, notes: 'نص قديم' }, new Set(['c'])).missing, ['family']);
  const p = marginParts({ price: 200, ml_cost: 60, packaging_cost: 20 });
  assert.equal(p.cost, 0.3); assert.equal(p.pack, 0.1); assert.equal(p.profit, 0.6); assert.equal(p.loss, false);
  const l = marginParts({ price: 100, ml_cost: 100, packaging_cost: 25 });
  assert.equal(l.loss, true); assert.equal(l.profit, 0); assert.equal(l.cost, 0.8);
  assert.equal(marginParts({ price: 0 }), null);
});

test('buildProductPayload saves photos, description and notes; the first photo is the main one', () => {
  const sizes = [{ size: '100 مل', price: 900, sale_price: '' }];
  const body = buildProductPayload({ notes: { desc: 'old', top_notes: 'x' }, implicitSizes: false, sizes,
    form: { name: 'ع', latin: 'A', category: 'men', in_stock: true, images: ['https://s/1.jpg', 'https://s/2.jpg'], desc: ' جديد ', top_notes: '', middle_notes: 'ورد', base_notes: undefined } });
  const notes = JSON.parse(body.notes);
  assert.equal(body.image_url, 'https://s/1.jpg');
  assert.deepEqual(notes.images, ['https://s/1.jpg', 'https://s/2.jpg']);
  assert.equal(notes.desc, 'جديد');
  assert.equal(notes.top_notes, undefined);
  assert.equal(notes.middle_notes, 'ورد');
  const none = buildProductPayload({ notes: { images: ['a'] }, implicitSizes: false, sizes, form: { name: 'ع', category: 'men', images: [] } });
  assert.equal(none.image_url, null);
  assert.equal(JSON.parse(none.notes).images, undefined);
  assert.equal('image_url' in buildProductPayload({ notes: {}, implicitSizes: false, sizes, form: { name: 'ع', category: 'men' } }), false);
});

test('buildProductPayload keeps pre-order days only between 1 and 90', () => {
  const sizes = [{ size: '100 مل', price: 900, sale_price: '' }];
  const days = v => JSON.parse(buildProductPayload({ notes: { preorder_days: 5 }, implicitSizes: false, sizes, form: { name: 'ع', category: 'men', preorder_days: v } }).notes).preorder_days;
  assert.equal(days('7'), 7);
  assert.equal(days(''), undefined);
  assert.equal(days('0'), undefined);
  assert.equal(days('120'), undefined);
  assert.equal(days(undefined), 5);
});

test('hasTrackedStock checks active source bottles and finite stock_quantity', () => {
  assert.equal(hasTrackedStock({ id: 'a', notes: '{"stock_quantity":0}' }, new Set()), true);
  assert.equal(hasTrackedStock({ id: 'b', notes: '{}' }, new Set(['b'])), true);
  assert.equal(hasTrackedStock({ id: 'c', notes: '{"stock_quantity":null}' }, new Set()), false);
  assert.equal(hasTrackedStock({ id: 'd', notes: '{"stock_quantity":""}' }, new Set()), false);
  assert.equal(hasTrackedStock({ id: 'e', notes: 'نص قديم' }, new Set()), false);
});

test('resolveCosts maps scalar cost_price onto largest full bottle when multiple sizes exist', () => {
  const multi = [{ size: '200 مل', price: 2600 }, { size: '100 مل', price: 1600 }];
  assert.deepEqual(resolveCosts(multi, 1850), { '200 مل': 1850, '100 مل': '' });
  assert.deepEqual(resolveCosts(multi, { amount: 1850, sizes: { '100 مل': 1100 } }), { '200 مل': 1850, '100 مل': 1100 });
  assert.deepEqual(resolveCosts([{ size: '100 مل', price: 2000 }], 1500), { '100 مل': 1500 });
});

test('productCostSummary computes unit purchase cost and profit from primary full variant', () => {
  const p = {
    price: 2600,
    notes: JSON.stringify({ cost_price: 1850 }),
    product_variants: [
      { label: '200 مل', size_ml: 200, kind: 'full', price: 2600, sale_price: 2200, status: 'active', sort_order: 0 },
      { label: '100 مل', size_ml: 100, kind: 'full', price: 1600, sale_price: 1250, status: 'active', sort_order: 1 },
    ],
  };
  assert.deepEqual(productCostSummary(p), { cost: 1850, sell: 2200, profit: 350, label: '200 مل' });
  assert.deepEqual(productCostSummary({ price: 1000, notes: '{}' }), { cost: null, sell: null, profit: null, label: '' });
});

test('productActivity counts units sold and visitor sessions per perfume; daysLeft uses the 30-day pace', () => {
  const { productActivity, daysLeft } = require('../admin/products.js');
  const a = productActivity([
    { status: 'delivered', created_at: '2026-12-01T10:00:00Z', items: [{ id: 'p1', qty: 2 }] },
    { status: 'pending', created_at: '2026-12-05T10:00:00Z', items: '[{"product_id":"p1","qty":1}]' },
    { status: 'cancelled', created_at: '2026-12-06T10:00:00Z', items: [{ id: 'p1', qty: 9 }] },
    { status: 'pending', created_at: '2026-12-04T10:00:00Z', items: [{ id: 'p1', qty: 4, selectedSize: '10 مل' }] },
  ], [
    { event_type: 'product_view', session_id: 's1', product_id: 'p1' },
    { event_type: 'product_view', session_id: 's1', product_id: 'p1' },
    { event_type: 'product_view', session_id: 's2', product_id: 'p1' },
    { event_type: 'add_to_cart', session_id: 's1', product_id: 'p1' },
    { event_type: 'order_placed', session_id: 's1', items: [{ id: 'p1', qty: 1 }] },
  ]);
  assert.deepEqual(a.get('p1'), { units: 3, lastOrder: '2026-12-05T10:00:00Z', views: 2, carts: 1, ordered: 1 });
  assert.equal(daysLeft(3, 12), 8);
  assert.equal(daysLeft(0, 12), null);
  assert.equal(daysLeft(5, 0), null);
});

test('box products: one whole-box row first, pieces may have no price, product_type saved', () => {
  const box = { size: 'البوكس كامل', kind: 'box', price: '3000' };
  const piece = { size: 'مون 20 مل', kind: 'piece', price: '' };
  assert.equal(validateSizes([box, piece], true), '');
  assert.match(validateSizes([piece], true), /سطر واحد/);
  assert.match(validateSizes([box], true), /قطعة واحدة/);
  assert.match(validateSizes([box, { ...piece, sale_price: '100' }], true), /مالهاش سعر/);
  assert.match(validateSizes([{ size: 'x', price: '' }]), /أكبر من صفر/, 'a perfume size still needs a price');
  const body = buildProductPayload({ notes: {}, implicitSizes: false, sizes: [piece, box],
    form: { name: 'بوكس', category: 'unisex', in_stock: true, product_type: 'box' } });
  const notes = JSON.parse(body.notes);
  assert.equal(notes.product_type, 'box');
  assert.deepEqual(notes.sizes.map(s => s.kind), ['box', 'piece']);
  assert.equal(body.price, 3000);
  assert.equal(notes.sizes[1].price, null);
  const back = JSON.parse(buildProductPayload({ notes, implicitSizes: false, sizes: [{ size: '100 مل', price: '900' }],
    form: { name: 'عطر', category: 'unisex', in_stock: true, product_type: 'perfume' } }).notes);
  assert.equal(back.product_type, undefined);
});

test('free shipping is saved as a true flag and removed when unticked', () => {
  const sizes = [{ size: '100 مل', price: '2650', sale_price: '', weight_g: '' }];
  const flag = (notes, v) => JSON.parse(buildProductPayload({ notes, implicitSizes: false, sizes, form: { name: 'ع', category: 'men', free_shipping: v } }).notes).free_shipping;
  assert.equal(flag({}, true), true);
  assert.equal(flag({ free_shipping: true }, false), undefined);
  assert.equal(flag({ free_shipping: true }, undefined), true);
});
