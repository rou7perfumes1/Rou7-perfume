const assert = require('node:assert/strict');
const test = require('node:test');
const { couponFromForm, couponState, couponUsage } = require('../admin/offers.js');

const base = { code: ' ramadan10 ', kind: 'percent', value: '10', min_subtotal: '', max_discount: '200', starts_at: '', ends_at: '', max_uses: '', max_uses_per_phone: '1', is_active: true, note: '' };

test('coupon form: code upper-cased, empty limits become open, fixed coupons drop the max discount', () => {
  const { row } = couponFromForm(base);
  assert.deepEqual(row, { code: 'RAMADAN10', kind: 'percent', value: 10, min_subtotal: 0, max_discount: 200, starts_at: null, ends_at: null,
    max_uses: null, max_uses_per_phone: 1, is_active: true, note: null });
  assert.equal(couponFromForm({ ...base, kind: 'fixed', value: '150' }).row.max_discount, null);
});

test('coupon form rejects what the database would reject', () => {
  assert.match(couponFromForm({ ...base, code: 'a b' }).error, /الكود/);
  assert.match(couponFromForm({ ...base, value: '100' }).error, /أقل من 100/);
  assert.match(couponFromForm({ ...base, value: '0' }).error, /أكبر من صفر/);
  assert.match(couponFromForm({ ...base, max_uses: '1.5' }).error, /رقم صحيح/);
  assert.match(couponFromForm({ ...base, starts_at: '2026-12-10T10:00', ends_at: '2026-12-09T10:00' }).error, /بعد البداية/);
});

test('coupon state and usage skip cancelled and returned orders', () => {
  const now = new Date('2026-12-08T12:00:00Z');
  assert.equal(couponState({ is_active: true }, 0, now)[1], 'شغال');
  assert.equal(couponState({ is_active: false }, 0, now)[1], 'موقوف');
  assert.equal(couponState({ is_active: true, ends_at: '2026-12-01T00:00:00Z' }, 0, now)[1], 'خلص');
  assert.equal(couponState({ is_active: true, starts_at: '2026-12-20T00:00:00Z' }, 0, now)[1], 'لسه ما بدأش');
  assert.equal(couponState({ is_active: true, max_uses: 2 }, 2, now)[1], 'اتستخدم كله');
  const usage = couponUsage([
    { coupon_code: 'A', status: 'delivered', discount: 50, total: 450 },
    { coupon_code: 'A', status: 'cancelled', discount: 50, total: 450 },
    { coupon_code: null, status: 'pending', discount: 0, total: 100 },
  ]);
  assert.deepEqual(usage, { A: { uses: 1, discount: 50, sales: 450 } });
});
