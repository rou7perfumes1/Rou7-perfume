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
