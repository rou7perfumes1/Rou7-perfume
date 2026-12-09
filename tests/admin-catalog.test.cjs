const assert = require('node:assert/strict');
const test = require('node:test');
const { slugify, uniqueId, validateCategory, validateBrand, putBrand, moveItem } = require('../admin/catalog.js');

test('slugs and brand ids are lowercase, dashed and unique', () => {
  assert.equal(slugify(' Men Oud & Musk! '), 'men-oud-musk');
  assert.equal(slugify('عود'), '');
  assert.equal(uniqueId('Le Bonheur', ['le-bonheur']), 'le-bonheur-2');
  assert.equal(uniqueId('عود', []), 'brand');
});

test('categories stay one level deep and keep unique slugs', () => {
  const all = [{ id: 'a', slug: 'oriental', parent_id: null }, { id: 'b', slug: 'oud', parent_id: 'a' }];
  const ok = { id: 'n', name_ar: 'مسك', slug: 'musk', parent_id: 'a', image_url: '' };
  assert.equal(validateCategory(ok, all), '');
  assert.match(validateCategory({ ...ok, name_ar: ' ' }, all), /بالعربي/);
  assert.match(validateCategory({ ...ok, slug: 'Musk Oil' }, all), /الرابط/);
  assert.match(validateCategory({ ...ok, slug: 'oud' }, all), /مستخدم/);
  assert.match(validateCategory({ ...ok, parent_id: 'b' }, all), /مستوى واحد/);
  assert.match(validateCategory({ id: 'a', name_ar: 'شرقي', slug: 'oriental', parent_id: 'x' }, [...all, { id: 'x', slug: 'x', parent_id: null }]), /تحته/);
  assert.match(validateCategory({ ...ok, image_url: 'javascript:alert(1)' }, all), /https/);
});

test('brands: edit keeps id and extra keys, add appends with a new id, move swaps neighbours', () => {
  const list = [{ id: 'ibraq', name_ar: 'إبراق', name_en: 'Ibraq', created_at: 'x' }];
  const edited = putBrand(list, { id: 'ibraq', name_ar: ' إبراق ', name_en: 'Ibraq', logo_url: '', description: 'Saudi' });
  assert.deepEqual(edited[0], { id: 'ibraq', name_ar: 'إبراق', name_en: 'Ibraq', logo_url: '', description: 'Saudi', created_at: 'x' });
  const added = putBrand(list, { name_ar: 'عساف', name_en: 'Assaf' });
  assert.equal(added[1].id, 'assaf');
  assert.deepEqual(moveItem(added, 1, -1).map(b => b.id), ['assaf', 'ibraq']);
  assert.equal(moveItem(added, 0, -1), added);
  assert.match(validateBrand({ name_ar: '', name_en: ' ' }), /اسم/);
  assert.match(validateBrand({ name_en: 'X', logo_url: 'http://x' }), /https/);
});

test('brands: drag order, sales per brand, board, gaps, linking a perfume', () => {
  const { moveTo, brandSales, brandBoard, brandGaps, withBrand } = require('../admin/catalog.js');
  const list = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  assert.deepEqual(moveTo(list, 0, 2).map(b => b.id), ['b', 'c', 'a']);
  assert.deepEqual(moveTo(list, 2, 0).map(b => b.id), ['c', 'a', 'b']);
  assert.equal(moveTo(list, 1, 1), list);
  assert.equal(moveTo(list, 0, 5), list);

  const products = [{ id: 'p1', brand_id: 'a', in_stock: true }, { id: 'p2', brand_id: 'a', in_stock: false }, { id: 'p3', brand_id: 'b' }];
  const brandOf = new Map(products.map(p => [p.id, p.brand_id]));
  const sales = brandSales([
    { items: [{ id: 'p1', price: 500, qty: 2 }, { id: 'p3', price: 300, qty: 1 }, { id: 'gift_tier_2', price: 2800, qty: 1, is_custom_box: true }] },
    { items: [{ id: 'p2', price: 450, qty: 1 }, { id: 'gone', price: 99, qty: 1 }] },
  ], brandOf);
  assert.deepEqual(sales.get('a'), { revenue: 1450, units: 3 });
  assert.deepEqual(sales.get('b'), { revenue: 300, units: 1 });

  const board = brandBoard(list, products, sales);
  assert.deepEqual(board.map(r => [r.brand.id, r.count, r.available, r.revenue]), [['a', 2, 1, 1450], ['b', 1, 1, 300], ['c', 0, 0, 0]]);

  assert.deepEqual(brandGaps({ logo_url: '', description: ' ' }), ['من غير لوجو', 'الوصف ناقص']);
  assert.deepEqual(brandGaps({ logo_url: 'https://x', description: 'Saudi' }), []);

  assert.deepEqual(JSON.parse(withBrand('{"sizes":[1],"brand":""}', 'afnan')), { sizes: [1], brand: 'afnan' });
  assert.deepEqual(JSON.parse(withBrand('not json', 'afnan')), { brand: 'afnan' });
});
