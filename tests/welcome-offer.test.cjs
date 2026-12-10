const assert = require('node:assert/strict');
const test = require('node:test');

const storage = new Map();
global.localStorage = { getItem: k => (storage.has(k) ? storage.get(k) : null), setItem: (k, v) => storage.set(k, String(v)) };
global.window = global;
global.top = global;
const offer = require('../welcome-offer.js');

test('normalizePhone accepts Egyptian mobiles in any common form and rejects the rest', () => {
  for (const raw of ['01012345678', '+20 101 234 5678', '00201012345678', '٠١٠١٢٣٤٥٦٧٨', '0155-123-4567'])
    assert.match(offer.normalizePhone(raw) || '', /^01[0125]\d{8}$/, raw);
  assert.equal(offer.normalizePhone('+201012345678'), '01012345678');
  for (const raw of ['', '0101234567', '01312345678', '0221234567', 'abc', '010123456789'])
    assert.equal(offer.normalizePhone(raw), null, raw);
});

test('shouldShow hides the offer on checkout, after an order and after signing up; closing keeps the icon for 7 days', () => {
  const now = Date.parse('2026-12-09T12:00:00Z');
  let page = 'home';
  global.Rou7StoreLayout = { currentPage: () => page };
  storage.clear();
  assert.equal(offer.shouldShow(now), true);
  page = 'checkout';
  assert.equal(offer.shouldShow(now), false);
  page = 'shop';
  assert.equal(offer.startState(now, false), 'open');
  assert.equal(offer.startState(now, true), 'bar');
  storage.set(offer.STATE_KEY, JSON.stringify({ state: 'closed', at: now - 6 * 864e5 }));
  assert.equal(offer.shouldShow(now), true);
  assert.equal(offer.startState(now, false), 'icon');
  assert.equal(offer.startState(now, true), 'icon');
  storage.set(offer.STATE_KEY, JSON.stringify({ state: 'closed', at: now - 8 * 864e5 }));
  assert.equal(offer.startState(now, false), 'open');
  storage.set(offer.STATE_KEY, JSON.stringify({ state: 'joined', at: now - 99 * 864e5 }));
  assert.equal(offer.shouldShow(now), false);
  storage.clear();
  storage.set(offer.ORDERED_KEY, '1');
  assert.equal(offer.shouldShow(now), false);
});

test('couponPrice takes the welcome 5% off and rounds the discount like the database', () => {
  assert.equal(offer.couponPrice(1800), 1710);
  assert.equal(offer.couponPrice(650), 617);   // 32.5 rounds up to 33
  assert.equal(offer.couponPrice(2650), 2517); // 132.5 rounds up to 133
  assert.equal(offer.couponPrice(10), 9);
});
