const test = require('node:test');
const assert = require('node:assert/strict');
const { integrationRows, vapidKey } = require('../admin/settings.js');

test('integration status: on, off, and unknown when the server did not answer', () => {
  const rows = integrationRows({
    meta: { enabled: true, pixelId: '1234567890', capiEnabled: false },
    whatsapp: null,
    accounts: { enabled: true, google: true, emailPassword: false, pushEnabled: true },
  });
  assert.deepEqual(rows.map(r => r.state), ['on', 'off', 'unknown', 'on']);
  assert.equal(rows[0].note, 'Pixel 1234567890');
  assert.equal(rows[3].note, 'Google، إشعارات');
  assert.deepEqual(integrationRows({ meta: { enabled: true, pixelId: '' } }).map(r => r.state).slice(0, 2), ['off', 'off']);
});

test('VAPID key decodes base64url to bytes', () => {
  assert.deepEqual([...vapidKey('AQID_-8')], [1, 2, 3, 255, 239]);
});

const { setupSummary, pushRow, bostaRow, catalogInfo } = require('../admin/settings.js');

test('setup summary counts what is on and lists the rest with what it costs and its env name', () => {
  const rows = [bostaRow('on'), ...integrationRows({ meta: { enabled: true, pixelId: '1', capiEnabled: false }, whatsapp: { whatsapp: false }, accounts: null }), pushRow(null)];
  const s = setupSummary(rows);
  assert.equal(s.total, 6);
  assert.equal(s.on, 2);
  assert.deepEqual(s.missing.map(r => r.key), ['capi', 'whatsapp', 'accounts', 'push']);
  assert.equal(s.missing[0].env, 'META_CAPI_TOKEN');
  assert.ok(s.missing.every(r => r.loss));
  assert.equal(pushRow({ publicKey: '', telegramConfigured: true }).state, 'on');
  assert.equal(pushRow({ publicKey: null, telegramConfigured: false }).state, 'off');
});

test('catalog info counts items and reads the first title, null for anything that is not the feed', () => {
  const xml = '<rss><channel><item><g:title>عود &amp; مسك</g:title></item><item><g:title>B</g:title></item></channel></rss>';
  assert.deepEqual(catalogInfo(xml), { items: 2, first: 'عود & مسك' });
  assert.equal(catalogInfo('{"devMock":true}'), null);
});
