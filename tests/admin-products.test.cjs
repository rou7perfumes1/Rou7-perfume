const assert = require('node:assert/strict');
const test = require('node:test');
const { parseNotes, validateSizes, buildProductPayload, FULL } = require('../admin/products.js');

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
    form: { name: ' عود ', latin: 'Oud', category: 'men', in_stock: true, concentration: 'edp', family: 'Woody', brand: undefined },
    sizes: [{ size: '100 مل', price: '2100', sale_price: '', kind: 'full', hidden: false, weight_g: '' }, { size: '10 مل ', price: '400', sale_price: '350', hidden: true, weight_g: '30' }],
  });
  const saved = JSON.parse(body.notes);
  assert.equal(body.name, 'عود');
  assert.equal(body.price, 2100);
  assert.equal(saved.desc, 'وصف');
  assert.deepEqual(saved.cost_price, { amount: 100 });
  assert.equal(saved.brand, 'Old Brand');
  assert.deepEqual(saved.sizes, [
    { size: '100 مل', price: 2100, sale_price: null, kind: 'full' },
    { size: '10 مل', price: 400, sale_price: 350 },
  ]);
  assert.ok(!('hidden' in saved.sizes[1]) && !('weight_g' in saved.sizes[1]), 'variant-only fields stay off the notes');
});

test('a product without a size list keeps its single price on the product row', () => {
  const body = buildProductPayload({
    notes: { desc: 'x' }, implicitSizes: true,
    form: { name: 'هدية', latin: '', category: 'unisex', in_stock: false, concentration: '', family: '', brand: 'Ibraq' },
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
