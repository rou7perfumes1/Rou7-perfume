const test = require('node:test');
const assert = require('node:assert/strict');
const { reviewFromForm } = require('../admin/reviews.js');

test('admin review form: approved admin review, or a message saying what is wrong', () => {
  const ok = { product_id: 'p1', author_name: '  سارة ', rating: '4', body: ' حلو جدًا ' };
  assert.deepEqual(reviewFromForm(ok).row, { product_id: 'p1', author_name: 'سارة', rating: 4, body: 'حلو جدًا', status: 'approved', source: 'admin' });
  assert.match(reviewFromForm({ ...ok, product_id: '' }).error, /العطر/);
  assert.match(reviewFromForm({ ...ok, author_name: 'س' }).error, /الاسم/);
  assert.match(reviewFromForm({ ...ok, rating: '6' }).error, /التقييم/);
  assert.match(reviewFromForm({ ...ok, rating: '3.5' }).error, /التقييم/);
  assert.match(reviewFromForm({ ...ok, body: 'x'.repeat(1001) }).error, /1000/);
});

test('reviews: average and spread leave hidden reviews out, perfumes ranked with low ones flagged', () => {
  const { ratingStats, productRatings } = require('../admin/reviews.js');
  const r = (product_id, rating, status = 'approved', name = product_id) => ({ product_id, rating, status, products: { name } });
  const list = [r('a', 5), r('a', 4, 'pending'), r('b', 3), r('b', 3), r('c', 5), r('c', 1, 'hidden')];
  const s = ratingStats(list);
  assert.equal(s.count, 5);
  assert.equal(s.avg, 4);
  assert.deepEqual(s.dist, { 5: 2, 4: 1, 3: 2, 2: 0, 1: 0 });
  assert.equal(ratingStats([]).avg, null);
  const ranked = productRatings(list);
  assert.deepEqual(ranked.map(p => [p.id, p.avg, p.count, p.low]), [['c', 5, 1, false], ['a', 4.5, 2, false], ['b', 3, 2, true]]);
});
