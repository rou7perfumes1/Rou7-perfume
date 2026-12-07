import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import {
  META_GRAPH_VERSION,
  STORE_URL,
  metaAdsConfig,
  sha256Lower,
  normalizeEgyptPhone,
  splitPersonName,
  extractCityFromAddress,
  buildMetaPurchasePayload,
  sendMetaCapiEvents,
} from '../server/meta-config.mjs';

function digest(value) {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

test('metaAdsConfig validates META_PIXEL_ID, optional META_CAPI_TOKEN, and optional META_TEST_EVENT_CODE', () => {
  assert.equal(META_GRAPH_VERSION, 'v27.0');
  assert.equal(STORE_URL, 'https://rou7-perfumes.vercel.app');

  assert.equal(metaAdsConfig({}), null);
  assert.equal(metaAdsConfig({ META_PIXEL_ID: 'abc123456789' }), null);
  assert.equal(metaAdsConfig({ META_PIXEL_ID: '123456789' }), null);
  assert.equal(metaAdsConfig({ META_PIXEL_ID: '1'.repeat(21) }), null);

  const validToken = 'EAABsbCS1iHgBAZ_test_token_1234567890';
  assert.deepEqual(metaAdsConfig({
    META_PIXEL_ID: ' 123456789012345 ',
    META_CAPI_TOKEN: ` ${validToken} `,
    META_TEST_EVENT_CODE: ' TEST1234 ',
  }), {
    pixelId: '123456789012345',
    capiToken: validToken,
    testEventCode: 'TEST1234',
  });

  // Missing or invalid optional CAPI token / test code still yields valid pixel-only config
  assert.deepEqual(metaAdsConfig({
    META_PIXEL_ID: '1234567890',
    META_CAPI_TOKEN: 'too short with spaces',
    META_TEST_EVENT_CODE: 'bad code!',
  }), {
    pixelId: '1234567890',
    capiToken: '',
    testEventCode: '',
  });
});

test('Egyptian PII normalization and SHA-256 hashing produce deterministic Meta CAPI digests', () => {
  assert.equal(sha256Lower('  Mohamed@Example.COM '), digest('mohamed@example.com'));
  assert.equal(sha256Lower('   '), null);
  assert.equal(sha256Lower(null), null);

  assert.equal(normalizeEgyptPhone('01000603308'), '201000603308');
  assert.equal(normalizeEgyptPhone('٠١٠٠٠٦٠٣٣٠٨'), '201000603308');
  assert.equal(normalizeEgyptPhone('+20 100-060-3308'), '201000603308');
  assert.equal(normalizeEgyptPhone('00201155544433'), '201155544433');
  assert.equal(normalizeEgyptPhone('201222333444'), '201222333444');
  assert.equal(normalizeEgyptPhone('01599887766'), '201599887766');
  assert.equal(normalizeEgyptPhone('01312345678'), null);
  assert.equal(normalizeEgyptPhone('12345'), null);
  assert.equal(normalizeEgyptPhone(''), null);
  assert.equal(sha256Lower(normalizeEgyptPhone('01000603308')), digest('201000603308'));

  assert.deepEqual(splitPersonName('  Mohamed   Ahmed  '), { fn: 'mohamed', ln: 'ahmed' });
  assert.deepEqual(splitPersonName('Mohamed Ahmed Hassan'), { fn: 'mohamed', ln: 'hassan' });
  assert.deepEqual(splitPersonName('Mohamed'), { fn: 'mohamed', ln: null });
  assert.deepEqual(splitPersonName('محمد أحمد'), { fn: 'محمد', ln: 'أحمد' });
  assert.deepEqual(splitPersonName('   '), { fn: null, ln: null });

  assert.equal(extractCityFromAddress('القاهرة، مدينة نصر، شارع عباس العقاد'), 'القاهرة');
  assert.equal(extractCityFromAddress('Kafr El-Sheikh, Desouk, St 5'), 'kafrelsheikh');
  assert.equal(extractCityFromAddress('Giza'), 'giza');
  assert.equal(extractCityFromAddress('  ،  '), null);
  assert.equal(extractCityFromAddress(null), null);
});

test('buildMetaPurchasePayload builds deduplicated subtotal-only Purchase event and handles boxes/empty items', () => {
  const nowMs = Date.UTC(2026, 11, 7, 12, 0, 0);
  const nowSec = Math.floor(nowMs / 1000);
  const prodA = '11111111-1111-4111-8111-111111111111';
  const prodB = '22222222-2222-4222-8222-222222222222';
  const prodC = '33333333-3333-4333-8333-333333333333';

  const payload = buildMetaPurchasePayload('RO-100001', {
    order_number: 'RO-100001',
    customer_name: 'Mohamed Ahmed',
    phone: '01000603308',
    address: 'القاهرة، مدينة نصر، شارع الطيران',
    total: 1850,
    shipping_fee: 100,
    created_at: new Date(nowMs - 15 * 1000).toISOString(),
    items: [
      { id: prodA, qty: 2, price: 500 },
      { id: prodA, qty: 1, price: 250 },
      { id: 'gift_tier_2', is_custom_box: true, perfume_ids: [prodB, prodC, ''], qty: 1, price: 600 },
      { id: '', qty: 1, price: 100 },
    ],
  }, nowMs);

  assert.equal(payload.event_name, 'Purchase');
  assert.equal(payload.event_id, 'pur_RO-100001');
  assert.equal(payload.event_time, nowSec - 15);
  assert.equal(payload.action_source, 'website');
  assert.equal(payload.event_source_url, `${STORE_URL}/index.html?page=checkout`);

  assert.deepEqual(payload.user_data, {
    country: [digest('eg')],
    ph: [digest('201000603308')],
    fn: [digest('mohamed')],
    ln: [digest('ahmed')],
    ct: [digest('القاهرة')],
  });

  // Merchandise subtotal ONLY (1850), NEVER adding shipping_fee (100)
  assert.equal(payload.custom_data.currency, 'EGP');
  assert.equal(payload.custom_data.value, 1850);
  assert.equal(payload.custom_data.order_id, 'RO-100001');
  assert.equal(payload.custom_data.content_type, 'product');
  assert.deepEqual(payload.custom_data.content_ids, [prodA, prodB, prodC]);
  assert.equal(payload.custom_data.num_items, 5);
  assert.deepEqual(payload.custom_data.contents, [
    { id: prodA, quantity: 2, item_price: 500 },
    { id: prodA, quantity: 1, item_price: 250 },
    { id: prodB, quantity: 1 },
    { id: prodC, quantity: 1 },
  ]);

  // Empty items & out-of-window created_at clamp gracefully
  const emptyPayload = buildMetaPurchasePayload('RO-100002', {
    total: 500,
    shipping_fee: 100,
    created_at: new Date(nowMs - 14 * 86400 * 1000).toISOString(),
    items: [],
  }, nowMs);

  assert.equal(emptyPayload.event_id, 'pur_RO-100002');
  assert.equal(emptyPayload.event_time, nowSec - 7 * 86400);
  assert.equal(emptyPayload.custom_data.value, 500);
  assert.equal(emptyPayload.custom_data.num_items, 0);
  assert.deepEqual(emptyPayload.custom_data.content_ids, []);
  assert.deepEqual(emptyPayload.custom_data.contents, []);
});

test('sendMetaCapiEvents dispatches Graph API v27.0 payload and isolates errors without leaking tokens', async t => {
  const token = 'EAABsbCS1iHgBAZ_secret_capi_token_999999';
  const calls = [];
  const sampleEvent = buildMetaPurchasePayload('RO-100003', { total: 900, items: [{ id: 'p1', qty: 1, price: 900 }] });

  // Skips safely when config is missing token
  const skipped = await sendMetaCapiEvents([sampleEvent], { pixelId: '1234567890', capiToken: '', testEventCode: '' }, async () => {
    throw new Error('Should not fetch without token');
  });
  assert.equal(skipped.ok, false);
  assert.equal(skipped.skipped, true);

  // Dispatches with test_event_code only when present
  const fetchOk = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) });
    return Response.json({ events_received: 1 });
  };
  const withTestCode = await sendMetaCapiEvents([sampleEvent], {
    pixelId: '123456789012345',
    capiToken: token,
    testEventCode: 'TEST99',
  }, fetchOk);
  assert.equal(withTestCode.ok, true);
  assert.equal(calls[0].url, `https://graph.facebook.com/v27.0/123456789012345/events?access_token=${encodeURIComponent(token)}`);
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.redirect, 'error');
  assert.deepEqual(calls[0].body, { data: [sampleEvent], test_event_code: 'TEST99' });

  const withoutTestCode = await sendMetaCapiEvents([sampleEvent], {
    pixelId: '123456789012345',
    capiToken: token,
    testEventCode: '',
  }, fetchOk);
  assert.equal(withoutTestCode.ok, true);
  assert.equal(Object.hasOwn(calls[1].body, 'test_event_code'), false);

  // Upstream HTTP 500 or thrown error with token in message does NOT throw or log token
  const warnings = [];
  t.mock.method(console, 'warn', (...args) => warnings.push(args.join(' ')));

  const httpFail = await sendMetaCapiEvents([sampleEvent], {
    pixelId: '123456789012345',
    capiToken: token,
    testEventCode: '',
  }, async () => new Response('upstream error', { status: 500 }));
  assert.equal(httpFail.ok, false);

  const networkFail = await sendMetaCapiEvents([sampleEvent], {
    pixelId: '123456789012345',
    capiToken: token,
    testEventCode: '',
  }, async () => {
    throw new Error(`Fetch timeout for access_token=${token}`);
  });
  assert.equal(networkFail.ok, false);
  assert.equal(warnings.some(msg => msg.includes(token)), false);
});
