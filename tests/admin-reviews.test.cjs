const test = require('node:test');
const assert = require('node:assert/strict');
const { reviewFromForm } = require('../admin/reviews.js');

test('admin review form: approved admin review, or a message saying what is wrong', () => {
  const ok = { product_id: 'p1', author_name: '  سارة ', rating: '4', body: ' حلو جدًا ' };
  assert.deepEqual(reviewFromForm(ok).row, { product_id: 'p1', author_name: 'سارة', rating: 4, body: 'حلو جدًا', status: 'approved', source: 'admin', media: [] });
  assert.match(reviewFromForm({ ...ok, product_id: '' }).error, /العطر/);
  assert.match(reviewFromForm({ ...ok, author_name: 'س' }).error, /الاسم/);
  assert.match(reviewFromForm({ ...ok, rating: '6' }).error, /التقييم/);
  assert.match(reviewFromForm({ ...ok, rating: '3.5' }).error, /التقييم/);
  assert.match(reviewFromForm({ ...ok, body: 'x'.repeat(1001) }).error, /1000/);
  // A review of the store has no perfume and needs a picture to show on the homepage.
  assert.match(reviewFromForm({ ...ok, product_id: 'store' }).error, /صورة/);
  const pic = [{ path: 'https://x/y.webp', type: 'image' }];
  assert.equal(reviewFromForm({ ...ok, product_id: 'store' }, pic).row.product_id, null);
  assert.deepEqual(reviewFromForm(ok, pic).row.media, pic);
  assert.match(reviewFromForm(ok, Array(6).fill(pic[0])).error, /5/);
});

test('reviews: average and spread leave hidden reviews out, perfumes ranked with low ones flagged', () => {
  const { ratingStats, productRatings } = require('../admin/reviews.js');
  const r = (product_id, rating, status = 'approved', name = product_id) => ({ product_id, rating, status, products: { name } });
  const list = [r(null, 1), r('a', 5), r('a', 4, 'pending'), r('b', 3), r('b', 3), r('c', 5), r('c', 1, 'hidden')];
  const s = ratingStats(list);
  assert.equal(s.count, 5);
  assert.equal(s.avg, 4);
  assert.deepEqual(s.dist, { 5: 2, 4: 1, 3: 2, 2: 0, 1: 0 });
  assert.equal(ratingStats([]).avg, null);
  const ranked = productRatings(list);
  assert.deepEqual(ranked.map(p => [p.id, p.avg, p.count, p.low]), [['c', 5, 1, false], ['a', 4.5, 2, false], ['b', 3, 2, true]]);
});
