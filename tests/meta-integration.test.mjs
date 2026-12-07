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
import { createCommerceEventsHandler } from '../api/commerce-events.mjs';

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

function commerceFixture({ env = {}, fetchImpl, nowMs } = {}) {
  const calls = [];
  const defaultFetch = async (url, init = {}) => {
    calls.push({ url, init, body: init.body ? JSON.parse(init.body) : null });
    return Response.json({ events_received: 1 });
  };
  const handler = createCommerceEventsHandler({
    env,
    fetchImpl: fetchImpl || defaultFetch,
    nowMs,
  });
  async function run({ method = 'GET', body, headers = {} } = {}) {
    const res = {
      statusCode: 0,
      headers: {},
      setHeader(name, value) {
        this.headers[name.toLowerCase()] = value;
      },
      end(data) {
        this.rawBody = data;
        this.body = data ? JSON.parse(data) : null;
      },
    };
    await handler({ method, body, headers }, res);
    return res;
  }
  return { run, calls };
}

test('GET /api/commerce-events exposes safe public Pixel/CAPI flags with cache headers and zero secrets', async () => {
  const pixelId = '123456789012345';
  const capiToken = 'EAABsbCS1iHgBAZ_secret_capi_token_999999';
  const testEventCode = 'TEST_CODE_SECRET';

  const configured = commerceFixture({
    env: { META_PIXEL_ID: pixelId, META_CAPI_TOKEN: capiToken, META_TEST_EVENT_CODE: testEventCode },
  });
  const res = await configured.run({ method: 'GET' });
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['cache-control'], 'public, max-age=300, stale-while-revalidate=60');
  assert.equal(res.headers['content-type'], 'application/json; charset=utf-8');
  assert.deepEqual(res.body, {
    enabled: true,
    pixelId,
    capiEnabled: true,
    currency: 'EGP',
  });
  assert.equal(res.rawBody.includes(capiToken), false);
  assert.equal(res.rawBody.includes(testEventCode), false);

  const pixelOnly = commerceFixture({ env: { META_PIXEL_ID: pixelId } });
  const pixelOnlyRes = await pixelOnly.run({ method: 'GET' });
  assert.equal(pixelOnlyRes.statusCode, 200);
  assert.deepEqual(pixelOnlyRes.body, {
    enabled: true,
    pixelId,
    capiEnabled: false,
    currency: 'EGP',
  });

  const disabled = commerceFixture({ env: {} });
  const disabledRes = await disabled.run({ method: 'GET' });
  assert.equal(disabledRes.statusCode, 200);
  assert.deepEqual(disabledRes.body, {
    enabled: false,
    pixelId: '',
    capiEnabled: false,
    currency: 'EGP',
  });
});

test('POST /api/commerce-events rejects spoofed Purchase (403), bad methods (405), bad JSON (400), and invalid payloads (422)', async () => {
  const capiToken = 'EAABsbCS1iHgBAZ_secret_capi_token_999999';
  let fetchCalled = false;
  const service = commerceFixture({
    env: { META_PIXEL_ID: '123456789012345', META_CAPI_TOKEN: capiToken },
    fetchImpl: async () => {
      fetchCalled = true;
      return Response.json({ events_received: 1 });
    },
  });

  // Spoofed browser Purchase -> 403 SERVER_EVENT_ONLY
  const purchaseRes = await service.run({
    method: 'POST',
    body: {
      eventName: 'Purchase',
      eventId: 'pur_RO-123456',
      eventSourceUrl: `${STORE_URL}/index.html?page=checkout`,
      customData: { value: 1500, currency: 'EGP' },
    },
  });
  assert.equal(purchaseRes.statusCode, 403);
  assert.equal(purchaseRes.body.code, 'SERVER_EVENT_ONLY');
  assert.equal(fetchCalled, false);

  // Invalid HTTP methods -> 405
  for (const method of ['PUT', 'DELETE', 'PATCH']) {
    const methodRes = await service.run({ method });
    assert.equal(methodRes.statusCode, 405);
    assert.equal(methodRes.headers.allow, 'GET, POST');
  }

  // Invalid JSON / non-object body -> 400
  for (const badBody of ['{not valid json', '[]', null, 'hello']) {
    const jsonRes = await service.run({ method: 'POST', body: badBody });
    assert.equal(jsonRes.statusCode, 400);
  }

  // Malformed eventName, eventId, offsite eventSourceUrl, or invalid customData.value -> 422
  const baseValid = {
    eventName: 'ViewContent',
    eventId: 'evt_12345678',
    eventSourceUrl: `${STORE_URL}/product.html?id=111`,
    customData: { value: 500 },
  };

  const invalidCases = [
    { ...baseValid, eventName: 'CustomEventHack' },
    { ...baseValid, eventName: '' },
    { ...baseValid, eventId: 'short' },
    { ...baseValid, eventId: 'bad event id!' },
    { ...baseValid, eventSourceUrl: 'https://evil.example/phish' },
    { ...baseValid, eventSourceUrl: '//evil.example/phish' },
    { ...baseValid, eventSourceUrl: 'http://rou7-perfumes.vercel.app/index.html' },
    { ...baseValid, eventSourceUrl: 'javascript:alert(1)' },
    { ...baseValid, customData: { value: -5 } },
    { ...baseValid, customData: { value: 'NaN' } },
    { ...baseValid, customData: { value: Number.NaN } },
    { ...baseValid, customData: 'not-an-object' },
  ];

  for (const payload of invalidCases) {
    const badRes = await service.run({ method: 'POST', body: payload });
    assert.equal(badRes.statusCode, 422, `Expected 422 for payload: ${JSON.stringify(payload)}`);
  }
  assert.equal(fetchCalled, false);
});

test('POST /api/commerce-events sanitizes inputs, forwards allowlisted funnel events to Meta CAPI, and isolates failures', async t => {
  const capiToken = 'EAABsbCS1iHgBAZ_secret_capi_token_999999';
  const nowMs = Date.UTC(2026, 11, 7, 15, 0, 0);
  const service = commerceFixture({
    env: {
      META_PIXEL_ID: '123456789012345',
      META_CAPI_TOKEN: capiToken,
      META_TEST_EVENT_CODE: 'TEST42',
    },
    nowMs: () => nowMs,
  });

  // 1) Cookie-based _fbp/_fbc, query allowlist, customData allowlist, IP/UA headers
  const res = await service.run({
    method: 'POST',
    headers: {
      'x-forwarded-for': '41.44.10.20, 10.0.0.5',
      'user-agent': 'Mozilla/5.0 Rou7TestAgent',
      cookie: 'other=1; _fbp=fb.1.1700000000.99887766; _fbc=fb.1.1700000000.ClickId_123',
    },
    body: {
      eventName: 'ViewContent',
      eventId: 'evt_view_12345678',
      eventSourceUrl: `${STORE_URL}/product.html?id=prod-1&page=pdp&category=men&q=oud&fbclid=StripMe&token=secret`,
      customData: {
        currency: 'USD',
        value: 850.5,
        content_type: 'product',
        content_ids: ['prod-1'],
        contents: [{ id: 'prod-1', quantity: 1, item_price: 850.5 }],
        content_name: 'Oud Royal',
        content_category: 'men',
        num_items: 1,
        unknownSecret: 'strip-me',
        cost_price: 200,
      },
    },
  });

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { ok: true, forwarded: true });
  assert.equal(service.calls.length, 1);
  assert.equal(
    service.calls[0].url,
    `https://graph.facebook.com/v27.0/123456789012345/events?access_token=${encodeURIComponent(capiToken)}`,
  );
  assert.equal(service.calls[0].body.test_event_code, 'TEST42');
  const evt = service.calls[0].body.data[0];
  assert.equal(evt.event_name, 'ViewContent');
  assert.equal(evt.event_id, 'evt_view_12345678');
  assert.equal(evt.event_time, Math.floor(nowMs / 1000));
  assert.equal(evt.action_source, 'website');
  assert.equal(evt.event_source_url, `${STORE_URL}/product.html?id=prod-1&page=pdp&category=men&q=oud`);
  assert.deepEqual(evt.user_data, {
    country: [digest('eg')],
    client_ip_address: '41.44.10.20',
    client_user_agent: 'Mozilla/5.0 Rou7TestAgent',
    fbp: 'fb.1.1700000000.99887766',
    fbc: 'fb.1.1700000000.ClickId_123',
  });
  assert.deepEqual(evt.custom_data, {
    currency: 'EGP',
    value: 850.5,
    content_type: 'product',
    content_ids: ['prod-1'],
    contents: [{ id: 'prod-1', quantity: 1, item_price: 850.5 }],
    content_name: 'Oud Royal',
    content_category: 'men',
    num_items: 1,
  });
  assert.equal(Object.hasOwn(evt.custom_data, 'unknownSecret'), false);
  assert.equal(Object.hasOwn(evt.custom_data, 'cost_price'), false);

  // 2) All remaining allowlisted events + body _fbp/_fbc + malformed cookie ignored
  for (const [eventName, extraCustom] of [
    ['PageView', {}],
    ['AddToCart', { value: 500, content_type: 'product', content_ids: ['p1'], num_items: 1 }],
    ['InitiateCheckout', { value: 1000, content_type: 'product', content_ids: ['p1', 'p2'], num_items: 2 }],
    ['Search', { search_string: 'عود ملكي' }],
    ['Contact', { contact_channel: 'whatsapp', content_ids: ['p1'], value: 500 }],
  ]) {
    const evtRes = await service.run({
      method: 'POST',
      headers: { cookie: '_fbp=bad;value; _fbc=invalid!' },
      body: {
        eventName,
        eventId: `evt_${eventName}_123456`,
        eventSourceUrl: '/index.html?page=shop',
        fbp: 'fb.1.1700000001.BodyFbp99',
        fbc: 'fb.1.1700000001.BodyClick_99',
        customData: extraCustom,
      },
    });
    assert.equal(evtRes.statusCode, 200);
    assert.deepEqual(evtRes.body, { ok: true, forwarded: true });
    const latest = service.calls.at(-1).body.data[0];
    assert.equal(latest.event_name, eventName);
    assert.equal(latest.event_source_url, `${STORE_URL}/index.html?page=shop`);
    assert.equal(latest.user_data.fbp, 'fb.1.1700000001.BodyFbp99');
    assert.equal(latest.user_data.fbc, 'fb.1.1700000001.BodyClick_99');
  }

  // 3) Unset META_CAPI_TOKEN returns { ok: true, forwarded: false } without fetching
  let noTokenFetched = false;
  const noToken = commerceFixture({
    env: { META_PIXEL_ID: '123456789012345' },
    fetchImpl: async () => {
      noTokenFetched = true;
      return Response.json({ events_received: 1 });
    },
  });
  const noTokenRes = await noToken.run({
    method: 'POST',
    body: { eventName: 'PageView', eventId: 'evt_no_token_1234' },
  });
  assert.equal(noTokenRes.statusCode, 200);
  assert.deepEqual(noTokenRes.body, { ok: true, forwarded: false });
  assert.equal(noTokenFetched, false);

  // 4) Upstream Meta 500 returns { ok: true, forwarded: false } cleanly without leaking secrets
  const warnings = [];
  t.mock.method(console, 'warn', (...args) => warnings.push(args.join(' ')));
  const upstream500 = commerceFixture({
    env: { META_PIXEL_ID: '123456789012345', META_CAPI_TOKEN: capiToken },
    fetchImpl: async () => new Response('Meta down', { status: 500 }),
  });
  const failRes = await upstream500.run({
    method: 'POST',
    body: { eventName: 'PageView', eventId: 'evt_500_12345678' },
  });
  assert.equal(failRes.statusCode, 200);
  assert.deepEqual(failRes.body, { ok: true, forwarded: false });
  assert.equal(failRes.rawBody.includes(capiToken), false);
  assert.equal(warnings.some(msg => msg.includes(capiToken)), false);
});
