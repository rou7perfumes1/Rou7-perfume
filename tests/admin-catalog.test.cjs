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
