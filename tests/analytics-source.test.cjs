const assert = require('node:assert/strict');
const test = require('node:test');
const { roohTrafficSource, roohDevice } = require('../analytics.js');

test('roohTrafficSource reads utm tags first, then the referring site; never the store itself', () => {
  const own = 'rou7-perfumes.vercel.app';
  const s = (q, r) => roohTrafficSource(q, r, own);
  assert.deepEqual(s('?utm_source=facebook&utm_medium=paid&utm_campaign=Dec', ''), { source: 'meta_ad', campaign: 'Dec' });
  assert.equal(s('?utm_source=ig&utm_medium=cpc', '').source, 'meta_ad');
  assert.equal(s('?fbclid=x', 'https://l.instagram.com/').source, 'instagram');
  assert.equal(s('?fbclid=x', 'https://lm.facebook.com/').source, 'facebook');
  assert.equal(s('', 'https://www.google.com/').source, 'google');
  assert.equal(s('', 'https://web.whatsapp.com/').source, 'whatsapp');
  assert.equal(s('', '').source, 'direct');
  assert.equal(s('', 'https://rou7-perfumes.vercel.app/product.html').source, 'direct');
  assert.deepEqual(s('', 'https://blog.example/post'), { source: 'other', campaign: 'blog.example' });
  assert.equal(s('?utm_source=bigsale', '').source, 'other');
  assert.deepEqual([375, 800, 1440].map(roohDevice), ['mobile', 'tablet', 'desktop']);
});
