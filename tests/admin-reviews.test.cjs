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
