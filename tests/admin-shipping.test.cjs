const test = require('node:test');
const assert = require('node:assert/strict');
const { ratesFromForm } = require('../admin/shipping.js');

test('shipping form: default fee required, blank city fee uses the default, bad fees refused', () => {
  const now = '2026-12-08T00:00:00.000Z';
  const { rows } = ratesFromForm({ default: '90', cities: [
    { id: 'cairo', name: 'القاهرة', fee: '', active: true },
    { id: 'aswan', name: 'أسوان', fee: '150', active: true },
    { id: 'sinai', name: 'شمال سيناء', fee: '', active: false },
  ] }, now);
  assert.deepEqual(rows, [
    { city_id: 'default', city_name: '', fee: 90, is_active: true, updated_at: now },
    { city_id: 'cairo', city_name: 'القاهرة', fee: null, is_active: true, updated_at: now },
    { city_id: 'aswan', city_name: 'أسوان', fee: 150, is_active: true, updated_at: now },
    { city_id: 'sinai', city_name: 'شمال سيناء', fee: null, is_active: false, updated_at: now },
  ]);
  assert.match(ratesFromForm({ default: '', cities: [] }).error, /العادي/);
  assert.match(ratesFromForm({ default: '100', cities: [{ id: 'x', name: 'الجيزة', fee: '-5', active: true }] }).error, /الجيزة/);
  assert.match(ratesFromForm({ default: '5000', cities: [] }).error, /العادي/);
  assert.equal(ratesFromForm({ default: '0', cities: [] }).rows[0].fee, 0);
});

test('shipping: charged fee, gap to Bosta, and every governorate placed once on the map', () => {
  const { chargedFee, feeGap, TILES } = require('../admin/shipping.js');
  assert.equal(chargedFee('', '80'), 80);
  assert.equal(chargedFee('120', '80'), 120);
  assert.equal(chargedFee('0', '80'), 0);
  assert.equal(chargedFee('', ''), 100);
  assert.equal(feeGap(100, 125), -25);
  assert.equal(feeGap(70, '65'), 5);
  assert.equal(feeGap(70, null), null);
  assert.equal(Object.keys(TILES).length, 27);
  const cells = Object.values(TILES).map(([r, c]) => `${r}:${c}`);
  assert.equal(new Set(cells).size, cells.length);
});
