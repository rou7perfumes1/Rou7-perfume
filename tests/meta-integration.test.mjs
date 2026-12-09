import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import sharp from 'sharp';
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
import { createMetaCatalogHandler } from '../api/meta-catalog.mjs';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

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
      // a decant size: Meta knows it by its variant content id
      { id: prodA, meta_content_id: `${prodA}_10ml`, qty: 1, price: 250 },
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
  assert.deepEqual(payload.custom_data.content_ids, [prodA, `${prodA}_10ml`, prodB, prodC]);
  assert.equal(payload.custom_data.num_items, 5);
  assert.deepEqual(payload.custom_data.contents, [
    { id: prodA, quantity: 2, item_price: 500 },
    { id: `${prodA}_10ml`, quantity: 1, item_price: 250 },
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

  // Synthetic gift_tier_* and empty is_custom_box items are excluded from content_ids/contents
  const syntheticPayload = buildMetaPurchasePayload('RO-100004', {
    total: 7200,
    items: [
      { id: 'gift_tier_2', is_custom_box: true, perfume_ids: [], qty: 1, price: 2800 },
      { id: 'gift_tier_3', qty: 1, price: 3900 },
      { id: prodA, qty: 1, price: 500 },
    ],
  }, nowMs);
  assert.deepEqual(syntheticPayload.custom_data.content_ids, [prodA]);
  assert.deepEqual(syntheticPayload.custom_data.contents, [{ id: prodA, quantity: 1, item_price: 500 }]);
  assert.equal(syntheticPayload.custom_data.num_items, 3);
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

  let failBodyCancelled = false;
  const httpFail = await sendMetaCapiEvents([sampleEvent], {
    pixelId: '123456789012345',
    capiToken: token,
    testEventCode: '',
  }, async () => ({
    ok: false,
    status: 500,
    body: {
      cancel: async () => {
        failBodyCancelled = true;
      },
    },
  }));
  assert.equal(httpFail.ok, false);
  assert.equal(failBodyCancelled, true);

  const networkFail = await sendMetaCapiEvents([sampleEvent], {
    pixelId: '123456789012345',
    capiToken: token,
    testEventCode: '',
  }, async () => {
    throw new Error(`Fetch timeout for access_token=${token}`);
  });
  assert.equal(networkFail.ok, false);
  assert.equal(warnings.some(msg => msg.includes(token)), false);

  const jsonErrFail = await sendMetaCapiEvents([sampleEvent], {
    pixelId: '123456789012345',
    capiToken: token,
    testEventCode: '',
  }, async () => new Response(JSON.stringify({
    error: { code: 100, error_subcode: 2804019, type: 'OAuthException', message: `Invalid param near ${token}` },
  }), { status: 400 }));
  assert.equal(jsonErrFail.ok, false);
  assert.equal(jsonErrFail.status, 400);
  assert.equal(warnings.some(msg => msg.includes('code=100') && msg.includes('subcode=2804019')), true);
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

function catalogFixture({
  products = [],
  feedVariants = null,
  announcements = null,
  brands = null,
  fetchImpl,
  readLocalFile = readFile,
  sharpImpl = sharp,
  rootDir = ROOT_DIR,
} = {}) {
  const rpcCalls = [];
  const defaultFetch = async (url, init = {}) => {
    const parsed = new URL(url);
    const body = init.body ? JSON.parse(init.body) : null;
    rpcCalls.push({ pathname: parsed.pathname, url, init, body });

    if (parsed.pathname === '/rest/v1/rpc/get_public_catalog') {
      return Response.json(products);
    }
    if (parsed.pathname === '/rest/v1/rpc/get_meta_feed_variants' && feedVariants) {
      return Response.json(feedVariants);
    }
    if (parsed.pathname === '/rest/v1/rpc/get_public_config') {
      if (body?.p_name === '__system_announcements__') {
        return Response.json(announcements ? { found: true, data: announcements } : { found: false });
      }
      if (body?.p_name === '__system_brands__') {
        return Response.json(brands ? { found: true, data: brands } : { found: false });
      }
      return Response.json({ found: false }, { status: 404 });
    }
    if (fetchImpl) {
      return fetchImpl(url, init);
    }
    return new Response('Not Found', { status: 404 });
  };

  const handler = createMetaCatalogHandler({
    fetchImpl: defaultFetch,
    readLocalFile,
    sharpImpl,
    rootDir,
  });

  async function run({ method = 'GET', url = '/api/meta-catalog', query } = {}) {
    const chunks = [];
    const res = {
      statusCode: 0,
      headers: {},
      setHeader(name, value) {
        this.headers[name.toLowerCase()] = value;
      },
      end(data) {
        if (data !== undefined && data !== null) {
          chunks.push(Buffer.isBuffer(data) ? data : Buffer.from(String(data), 'utf8'));
        }
        this.rawBuffer = Buffer.concat(chunks);
        this.rawBody = this.rawBuffer.toString('utf8');
      },
    };
    await handler({ method, url, ...(query ? { query } : {}) }, res);
    return res;
  }

  return { run, rpcCalls };
}

test('GET /api/meta-catalog emits UTF-8 RSS 2.0 XML with spotlight pricing, resolved brands, XML escaping, and zero leaks', async () => {
  const prodSpotlight = '11111111-1111-4111-8111-111111111111';
  const prodGallery = '22222222-2222-4222-8222-222222222222';
  const prodGiftBox = '33333333-3333-4333-8333-333333333333';
  const prodNoImage = '44444444-4444-4444-8444-444444444444';

  const service = catalogFixture({
    announcements: {
      spotlight_active: true,
      spotlight_perfume_id: prodSpotlight,
      spotlight_price: 1450,
    },
    brands: [
      { id: 'ibraq', name_ar: 'إبراق', name_en: 'Ibraq' },
      { id: 'rou7', name_ar: 'رُوح', name_en: 'Rou7' },
    ],
    products: [
      { id: 'sys-1', name: '__system_announcements__', price: 0, in_stock: false, notes: '{"secret_internal":true}' },
      { id: 'sys-2', name: '__system_orders_meta__', price: 0, in_stock: false },
      { id: 'gift_tier_2', name: 'Royal Duo Tier', price: 2800, category: 'gifts', in_stock: true },
      { id: 'gift_tier_3', name: 'Elite Trio Tier', price: 3900, category: 'gifts', in_stock: true },
      { id: 'gift_tier_4', name: 'Masterpiece Tier', price: 4900, category: 'gifts', in_stock: true },
      {
        id: prodSpotlight,
        name: 'عود ملكي <script>&"\'',
        latin: 'Royal Oud & Amber',
        brand: 'ibraq',
        category: 'men',
        price: 2000,
        in_stock: true,
        stock_quantity: 5,
        image_url: 'assets/products/2-pn.webp',
        cost_price: 777,
        supplier_source: 'SecretSupplierA',
        supplier: 'HiddenVendorA',
        notes: JSON.stringify({
          desc: 'عطر فاخر <script>alert(1)</script> & "notes" \'ok\'',
          sizes: [
            { size: '100 مل', price: 2000, sale_price: 1800 },
            { size: '10 مل', price: 350, sale_price: null },
          ],
          cost_price: 777,
          supplier_source: 'SecretSupplierB',
          supplier: 'HiddenVendorB',
        }),
      },
      {
        id: prodGallery,
        name: 'مسك الختام',
        latin: 'Musk Finale',
        brand: 'Brand <X> & "Y"',
        category: 'women',
        price: 1600,
        in_stock: true,
        stock_quantity: 0,
        image_url: 'https://fimgs.net/mdimg/perfume/375x500.1.jpg',
        notes: JSON.stringify({
          sizes: [{ size: '50 مل', price: 1600, sale_price: null }],
          cost_price: 650,
          supplier_source: 'SecretSupplierNoDesc',
          images: [
            'https://fimgs.net/mdimg/perfume/375x500.1.jpg',
            'https://fimgs.net/mdimg/perfume/375x500.2.jpg',
            'https://qnqawxaktgbxewhwiikr.supabase.co/storage/v1/object/public/products/3.webp',
            'assets/products/2-pn.webp',
            'assets/branding/logo-light.png',
            'https://fimgs.net/mdimg/perfume/375x500.6-ignored.jpg',
          ],
        }),
      },
      {
        id: prodGiftBox,
        name: 'بوكس الهدايا',
        latin: 'Rou7 Gift Box',
        brand: 'rou7',
        category: 'unisex',
        price: 2900,
        in_stock: false,
        notes: JSON.stringify({
          is_custom_box: true,
          desc: 'تغليف ملكي للهدايا',
          images: ['assets/branding/2.svg'],
        }),
      },
      {
        id: prodNoImage,
        name: 'عطر بلا صورة',
        latin: 'Minimal Scent',
        brand: '',
        category: 'unisex',
        price: 1200,
        in_stock: true,
      },
      {
        id: '55555555-5555-4555-8555-555555555555',
        name: 'عطر صور متطابقة',
        latin: 'Dedup Images',
        brand: 'rou7',
        category: 'unisex',
        price: 1100,
        in_stock: true,
        image_url: './assets/products/2-pn.webp',
        notes: JSON.stringify({
          images: ['assets/products/2-pn.webp', 'assets/branding/logo-light.png'],
        }),
      },
    ],
  });

  const res = await service.run({ method: 'GET', url: '/api/meta-catalog' });
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['content-type'], 'application/xml; charset=utf-8');
  assert.equal(res.headers['cache-control'], 'public, max-age=300, stale-while-revalidate=60');

  // Must invoke get_public_catalog(false) + __system_announcements__ + __system_brands__
  const catalogRpc = service.rpcCalls.find(c => c.pathname === '/rest/v1/rpc/get_public_catalog');
  assert.deepEqual(catalogRpc?.body, { p_in_stock_only: false });
  assert.ok(service.rpcCalls.some(c => c.body?.p_name === '__system_announcements__'));
  assert.ok(service.rpcCalls.some(c => c.body?.p_name === '__system_brands__'));

  const xml = res.rawBody;
  assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8"\?>/);
  assert.match(xml, /<rss version="2\.0" xmlns:g="http:\/\/base\.google\.com\/ns\/1\.0">/);

  // Zero internal/synthetic/wholesale leakage
  for (const forbidden of [
    '__system_announcements__',
    '__system_orders_meta__',
    'secret_internal',
    'gift_tier_2',
    'gift_tier_3',
    'gift_tier_4',
    'cost_price',
    'supplier_source',
    'SecretSupplier',
    'HiddenVendor',
    '<script>',
    '375x500.6-ignored.jpg',
  ]) {
    assert.equal(xml.includes(forbidden), false, `Forbidden string leaked into XML: ${forbidden}`);
  }

  // Extract items cleanly
  const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(m => m[1]);
  assert.equal(items.length, 5);

  const itemSpotlight = items[0];
  assert.match(itemSpotlight, new RegExp(`<g:id>${prodSpotlight}</g:id>`));
  assert.match(itemSpotlight, /<g:title>عود ملكي &lt;script&gt;&amp;&quot;&apos; - Royal Oud &amp; Amber<\/g:title>/);
  assert.match(itemSpotlight, /<g:description>عطر فاخر &lt;script&gt;alert\(1\)&lt;\/script&gt; &amp; &quot;notes&quot; &apos;ok&apos;<\/g:description>/);
  assert.match(itemSpotlight, new RegExp(`<g:link>https://rou7-perfumes\\.vercel\\.app/product\\.html\\?id=${prodSpotlight}</g:link>`));
  assert.match(itemSpotlight, new RegExp(`<g:image_link>https://rou7-perfumes\\.vercel\\.app/catalog-image/${prodSpotlight}\\.jpg</g:image_link>`));
  assert.match(itemSpotlight, /<g:availability>in stock<\/g:availability>/);
  assert.match(itemSpotlight, /<g:price>2000\.00 EGP<\/g:price>/);
  assert.match(itemSpotlight, /<g:sale_price>1450\.00 EGP<\/g:sale_price>/);
  assert.match(itemSpotlight, /<g:brand>Ibraq<\/g:brand>/);
  assert.match(itemSpotlight, /<g:google_product_category>Health &amp; Beauty &gt; Personal Care &gt; Cosmetics &gt; Perfume &amp; Cologne<\/g:google_product_category>/);
  assert.match(itemSpotlight, /<g:custom_label_0>men<\/g:custom_label_0>/);

  const itemGallery = items[1];
  assert.match(itemGallery, new RegExp(`<g:id>${prodGallery}</g:id>`));
  assert.match(itemGallery, /<g:availability>out of stock<\/g:availability>/);
  assert.match(itemGallery, /<g:price>1600\.00 EGP<\/g:price>/);
  assert.equal(itemGallery.includes('<g:sale_price>'), false);
  assert.match(itemGallery, /<g:brand>Brand &lt;X&gt; &amp; &quot;Y&quot;<\/g:brand>/);
  assert.match(itemGallery, /<g:custom_label_0>women<\/g:custom_label_0>/);
  const additionalImages = [...itemGallery.matchAll(/<g:additional_image_link>(.*?)<\/g:additional_image_link>/g)].map(m => m[1]);
  assert.deepEqual(additionalImages, [
    `https://rou7-perfumes.vercel.app/catalog-image/${prodGallery}.jpg?idx=1`,
    `https://rou7-perfumes.vercel.app/catalog-image/${prodGallery}.jpg?idx=2`,
    `https://rou7-perfumes.vercel.app/catalog-image/${prodGallery}.jpg?idx=3`,
    `https://rou7-perfumes.vercel.app/catalog-image/${prodGallery}.jpg?idx=4`,
  ]);

  const itemGiftBox = items[2];
  assert.match(itemGiftBox, /<g:availability>out of stock<\/g:availability>/);
  assert.match(itemGiftBox, /<g:brand>Rou7<\/g:brand>/);
  assert.match(itemGiftBox, /<g:custom_label_0>gifts<\/g:custom_label_0>/);

  const itemNoImage = items[3];
  assert.match(itemNoImage, /<g:image_link>https:\/\/rou7-perfumes\.vercel\.app\/assets\/branding\/logo-light\.png<\/g:image_link>/);
  assert.match(itemNoImage, /<g:custom_label_0>unisex<\/g:custom_label_0>/);

  // ./assets/... and assets/... resolve to the same canonical path and must not duplicate
  const itemDedup = items[4];
  const dedupAdditional = [...itemDedup.matchAll(/<g:additional_image_link>(.*?)<\/g:additional_image_link>/g)].map(m => m[1]);
  assert.deepEqual(dedupAdditional, [
    'https://rou7-perfumes.vercel.app/catalog-image/55555555-5555-4555-8555-555555555555.jpg?idx=1',
  ]);

  // Non-GET/HEAD rejected cleanly
  const postRes = await service.run({ method: 'POST', url: '/api/meta-catalog' });
  assert.equal(postRes.statusCode, 405);
});

test('GET /api/meta-catalog?image=<id> converts valid local/allowlisted media to 800x800 JPEG and blocks SSRF/traversal', async () => {
  const sampleWebpId = '11111111-1111-4111-8111-111111111111';
  const traversalId = '22222222-2222-4222-8222-222222222222';
  const ssrfId = '33333333-3333-4333-8333-333333333333';
  const fimgsId = '44444444-4444-4444-8444-444444444444';
  const remoteFailId = '55555555-5555-4555-8555-555555555555';
  const corruptId = '66666666-6666-4666-8666-666666666666';

  const tinyPng = await sharp({
    create: { width: 120, height: 240, channels: 4, background: { r: 180, g: 120, b: 60, alpha: 1 } },
  }).png().toBuffer();

  const localReads = [];
  const remoteCalls = [];

  const service = catalogFixture({
    products: [
      { id: sampleWebpId, name: 'Local WebP', price: 1000, image_url: 'assets/products/2-pn.webp' },
      { id: traversalId, name: 'Traversal Attack', price: 1000, image_url: 'assets/../api/bosta.mjs' },
      { id: ssrfId, name: 'SSRF Attack', price: 1000, image_url: 'https://evil.example/a.png' },
      {
        id: fimgsId,
        name: 'Allowlisted Remote',
        price: 1000,
        image_url: 'https://fimgs.net/mdimg/perfume/375x500.100.jpg',
        notes: JSON.stringify({
          images: [
            'https://fimgs.net/mdimg/perfume/375x500.100.jpg',
            'https://qnqawxaktgbxewhwiikr.supabase.co/storage/v1/object/public/products/bottle.png',
          ],
        }),
      },
      { id: remoteFailId, name: 'Remote 500', price: 1000, image_url: 'https://fimgs.net/mdimg/perfume/fail.jpg' },
      { id: corruptId, name: 'Corrupt Buffer', price: 1000, image_url: 'https://fimgs.net/mdimg/perfume/corrupt.jpg' },
    ],
    readLocalFile: async filePath => {
      localReads.push(filePath);
      return readFile(filePath);
    },
    fetchImpl: async (url, init) => {
      remoteCalls.push({ url, init });
      if (url === 'https://fimgs.net/mdimg/perfume/375x500.100.jpg' ||
          url === 'https://qnqawxaktgbxewhwiikr.supabase.co/storage/v1/object/public/products/bottle.png') {
        return new Response(tinyPng, { status: 200, headers: { 'content-type': 'image/png' } });
      }
      if (url === 'https://fimgs.net/mdimg/perfume/fail.jpg') {
        return new Response('Upstream error', { status: 500 });
      }
      if (url === 'https://fimgs.net/mdimg/perfume/corrupt.jpg') {
        return new Response(Buffer.from('not-a-valid-image'), { status: 200 });
      }
      return new Response('Not Found', { status: 404 });
    },
  });

  // 1) Unknown / missing product ID -> 404
  const unknownRes = await service.run({ url: '/api/meta-catalog?image=unknown-id-999&idx=0' });
  assert.equal(unknownRes.statusCode, 404);
  const badIdRes = await service.run({ url: '/api/meta-catalog?image=..%2Fapi%2Fbosta.mjs' });
  assert.equal(badIdRes.statusCode, 404);

  // 2) Valid local WebP -> 800x800 JPEG + 24h Cache-Control
  const webpRes = await service.run({ url: `/api/meta-catalog?image=${sampleWebpId}&idx=0` });
  assert.equal(webpRes.statusCode, 200);
  assert.equal(webpRes.headers['content-type'], 'image/jpeg');
  assert.equal(webpRes.headers['cache-control'], 'public, max-age=86400, s-maxage=86400, stale-while-revalidate=604800');
  const webpMeta = await sharp(webpRes.rawBuffer).metadata();
  assert.equal(webpMeta.format, 'jpeg');
  assert.equal(webpMeta.width, 800);
  assert.equal(webpMeta.height, 800);

  // 3) Valid allowlisted fimgs.net (idx=0) & Supabase Storage (idx=1) -> 800x800 JPEG with redirect: 'error'
  const fimgsRes = await service.run({ url: `/api/meta-catalog?image=${fimgsId}&idx=0` });
  assert.equal(fimgsRes.statusCode, 200);
  assert.equal(fimgsRes.headers['content-type'], 'image/jpeg');
  assert.equal(fimgsRes.headers['cache-control'], 'public, max-age=86400, s-maxage=86400, stale-while-revalidate=604800');
  const fimgsMeta = await sharp(fimgsRes.rawBuffer).metadata();
  assert.equal(fimgsMeta.format, 'jpeg');
  assert.equal(fimgsMeta.width, 800);
  assert.equal(fimgsMeta.height, 800);
  assert.equal(remoteCalls[0].init.redirect, 'error');

  const supaRes = await service.run({ url: `/api/meta-catalog?image=${fimgsId}&idx=1` });
  assert.equal(supaRes.statusCode, 200);
  assert.equal(remoteCalls[1].url, 'https://qnqawxaktgbxewhwiikr.supabase.co/storage/v1/object/public/products/bottle.png');
  assert.equal(remoteCalls[1].init.redirect, 'error');

  // 4) Traversal (assets/../api/bosta.mjs) & disallowed host (evil.example) -> NO outside read, NO fetch, falls back to logo-light.png JPEG
  const remoteCountBefore = remoteCalls.length;
  const travRes = await service.run({ url: `/api/meta-catalog?image=${traversalId}&idx=0` });
  assert.equal(travRes.statusCode, 200);
  assert.equal(travRes.headers['content-type'], 'image/jpeg');
  const travMeta = await sharp(travRes.rawBuffer).metadata();
  assert.equal(travMeta.format, 'jpeg');
  assert.equal(travMeta.width, 800);
  assert.equal(travMeta.height, 800);
  assert.equal(localReads.some(p => p.toLowerCase().includes('bosta.mjs')), false);
  assert.equal(remoteCalls.length, remoteCountBefore);

  const ssrfRes = await service.run({ url: `/api/meta-catalog?image=${ssrfId}&idx=0` });
  assert.equal(ssrfRes.statusCode, 200);
  assert.equal(ssrfRes.headers['content-type'], 'image/jpeg');
  assert.equal(remoteCalls.some(c => c.url.includes('evil.example')), false);

  // 5) Remote HTTP 500 or corrupt buffer -> falls back cleanly to logo-light.png JPEG with 300s fallback cache
  const remote500Res = await service.run({ url: `/api/meta-catalog?image=${remoteFailId}&idx=0` });
  assert.equal(remote500Res.statusCode, 200);
  assert.equal(remote500Res.headers['content-type'], 'image/jpeg');
  assert.equal(remote500Res.headers['cache-control'], 'public, max-age=300, stale-while-revalidate=60');
  const remote500Meta = await sharp(remote500Res.rawBuffer).metadata();
  assert.equal(remote500Meta.format, 'jpeg');
  assert.equal(remote500Meta.width, 800);
  assert.equal(remote500Meta.height, 800);

  const corruptRes = await service.run({ url: `/api/meta-catalog?image=${corruptId}&idx=0` });
  assert.equal(corruptRes.statusCode, 200);
  assert.equal(corruptRes.headers['content-type'], 'image/jpeg');
  assert.equal(corruptRes.headers['cache-control'], 'public, max-age=300, stale-while-revalidate=60');
  const corruptMeta = await sharp(corruptRes.rawBuffer).metadata();
  assert.equal(corruptMeta.format, 'jpeg');
  assert.equal(corruptMeta.width, 800);
  assert.equal(corruptMeta.height, 800);
});

test('GET/HEAD /api/meta-catalog enforces 8 MB remote cap, supports HEAD, rejects gift_tier images, and fails safe on catalog outage', async () => {
  const bigHeaderId = '77777777-7777-4777-8777-777777777777';
  const bigStreamId = '88888888-8888-4888-8888-888888888888';
  const httpSchemeId = '99999999-9999-4999-8999-999999999999';
  const defaultSpotlightId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

  let streamChunksPulled = 0;
  const service = catalogFixture({
    announcements: {
      spotlight_active: true,
      spotlight_perfume_id: '',
      spotlight_price: 1100,
    },
    products: [
      { id: 'gift_tier_2', name: 'Gift Tier 2', price: 2800, in_stock: true, image_url: 'assets/branding/2.svg' },
      { id: defaultSpotlightId, name: 'First Available', price: 1500, in_stock: true, image_url: 'assets/products/2-pn.webp' },
      { id: bigHeaderId, name: 'Big Header', price: 1500, in_stock: true, image_url: 'https://fimgs.net/mdimg/perfume/big-header.jpg' },
      { id: bigStreamId, name: 'Big Stream', price: 1500, in_stock: true, image_url: 'https://fimgs.net/mdimg/perfume/big-stream.jpg' },
      { id: httpSchemeId, name: 'HTTP Scheme', price: 1500, in_stock: true, image_url: 'http://fimgs.net/mdimg/perfume/insecure.jpg' },
    ],
    fetchImpl: async url => {
      if (url === 'https://fimgs.net/mdimg/perfume/big-header.jpg') {
        return new Response('oversized', { status: 200, headers: { 'content-length': String(9 * 1024 * 1024) } });
      }
      if (url === 'https://fimgs.net/mdimg/perfume/big-stream.jpg') {
        const stream = new ReadableStream({
          pull(controller) {
            streamChunksPulled += 1;
            controller.enqueue(new Uint8Array(3 * 1024 * 1024));
            if (streamChunksPulled >= 10) controller.close();
          },
        });
        return new Response(stream, { status: 200 });
      }
      return new Response('Not Found', { status: 404 });
    },
  });

  // Fallback spotlight picks first in-stock non-gift_tier product
  const xmlRes = await service.run({ method: 'GET', url: '/api/meta-catalog' });
  assert.equal(xmlRes.statusCode, 200);
  const firstItem = xmlRes.rawBody.match(/<item>([\s\S]*?)<\/item>/)?.[1] || '';
  assert.match(firstItem, new RegExp(`<g:id>${defaultSpotlightId}</g:id>`));
  assert.match(firstItem, /<g:sale_price>1100\.00 EGP<\/g:sale_price>/);

  // HEAD returns 200 + headers + empty body
  const headXml = await service.run({ method: 'HEAD', url: '/api/meta-catalog' });
  assert.equal(headXml.statusCode, 200);
  assert.equal(headXml.headers['content-type'], 'application/xml; charset=utf-8');
  assert.equal(headXml.rawBuffer.length, 0);

  const headImg = await service.run({ method: 'HEAD', url: `/api/meta-catalog?image=${defaultSpotlightId}` });
  assert.equal(headImg.statusCode, 200);
  assert.equal(headImg.headers['content-type'], 'image/jpeg');
  assert.equal(headImg.rawBuffer.length, 0);

  // Synthetic gift_tier_2 image route returns 404
  const giftImg = await service.run({ url: '/api/meta-catalog?image=gift_tier_2' });
  assert.equal(giftImg.statusCode, 404);

  // 8 MB cap (header & stream) and insecure http:// scheme fall back cleanly to 800x800 JPEG with 300s fallback cache
  for (const id of [bigHeaderId, bigStreamId, httpSchemeId]) {
    const imgRes = await service.run({ url: `/api/meta-catalog?image=${id}` });
    assert.equal(imgRes.statusCode, 200);
    assert.equal(imgRes.headers['content-type'], 'image/jpeg');
    assert.equal(imgRes.headers['cache-control'], 'public, max-age=300, stale-while-revalidate=60');
    const meta = await sharp(imgRes.rawBuffer).metadata();
    assert.equal(meta.format, 'jpeg');
    assert.equal(meta.width, 800);
    assert.equal(meta.height, 800);
  }
  assert.ok(streamChunksPulled <= 4, `Expected stream to abort at >8MB, pulled ${streamChunksPulled} chunks`);

  // Missing image (source === null) & out-of-range idx use 300s fallback cache; EXIF orientation rotates properly; unconsumed bodies cancel
  const missingImgId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const exifRotatedId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  const bigContentLenId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  const failRemoteImgId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

  const redTopBlueBottomExif6 = await sharp({
    create: { width: 120, height: 60, channels: 3, background: { r: 255, g: 0, b: 0 } },
  })
    .composite([{
      input: await sharp({ create: { width: 120, height: 30, channels: 3, background: { r: 0, g: 0, b: 255 } } }).png().toBuffer(),
      top: 30,
      left: 0,
    }])
    .jpeg()
    .withMetadata({ orientation: 6 })
    .toBuffer();

  let cancelledBigHeader = false;
  let cancelledRemoteError = false;
  let cancelledRpcError = false;

  const extraCatalog = catalogFixture({
    products: [
      { id: missingImgId, name: 'No Image', price: 900, in_stock: true },
      { id: defaultSpotlightId, name: 'One Image', price: 1500, in_stock: true, image_url: 'assets/products/2-pn.webp' },
      { id: exifRotatedId, name: 'EXIF Photo', price: 1200, in_stock: true, image_url: 'https://fimgs.net/mdimg/perfume/exif6.jpg' },
      { id: bigContentLenId, name: 'Big Content Len', price: 1200, in_stock: true, image_url: 'https://fimgs.net/mdimg/perfume/big-len.jpg' },
      { id: failRemoteImgId, name: 'Fail Remote', price: 1200, in_stock: true, image_url: 'https://fimgs.net/mdimg/perfume/err-500.jpg' },
    ],
    fetchImpl: async url => {
      if (url === 'https://fimgs.net/mdimg/perfume/exif6.jpg') {
        return new Response(redTopBlueBottomExif6, { status: 200, headers: { 'content-type': 'image/jpeg' } });
      }
      if (url === 'https://fimgs.net/mdimg/perfume/big-len.jpg') {
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'content-length': String(10 * 1024 * 1024) }),
          body: { cancel: async () => { cancelledBigHeader = true; } },
        };
      }
      if (url === 'https://fimgs.net/mdimg/perfume/err-500.jpg') {
        return {
          ok: false,
          status: 500,
          headers: new Headers(),
          body: { cancel: async () => { cancelledRemoteError = true; } },
        };
      }
      return new Response('Not Found', { status: 404 });
    },
  });

  const nullImgRes = await extraCatalog.run({ url: `/api/meta-catalog?image=${missingImgId}` });
  assert.equal(nullImgRes.statusCode, 200);
  assert.equal(nullImgRes.headers['cache-control'], 'public, max-age=300, stale-while-revalidate=60');

  const outOfRangeRes = await extraCatalog.run({ url: `/api/meta-catalog?image=${defaultSpotlightId}&idx=3` });
  assert.equal(outOfRangeRes.statusCode, 200);
  assert.equal(outOfRangeRes.headers['cache-control'], 'public, max-age=300, stale-while-revalidate=60');

  const exifRes = await extraCatalog.run({ url: `/api/meta-catalog?image=${exifRotatedId}` });
  assert.equal(exifRes.statusCode, 200);
  const { data: exifRaw, info: exifInfo } = await sharp(exifRes.rawBuffer).raw().toBuffer({ resolveWithObject: true });
  // Orientation 6 (90° CW): top red becomes right half (x > 400), bottom blue becomes left half (x < 400)
  const samplePixel = (x, y) => {
    const off = (y * exifInfo.width + x) * exifInfo.channels;
    return [exifRaw[off], exifRaw[off + 1], exifRaw[off + 2]];
  };
  const leftPx = samplePixel(300, 400);
  const rightPx = samplePixel(500, 400);
  assert.ok(leftPx[2] > 180 && leftPx[0] < 80, `Expected blue on left after EXIF 6 rotation, got ${leftPx}`);
  assert.ok(rightPx[0] > 180 && rightPx[2] < 80, `Expected red on right after EXIF 6 rotation, got ${rightPx}`);

  const bigLenRes = await extraCatalog.run({ url: `/api/meta-catalog?image=${bigContentLenId}` });
  assert.equal(bigLenRes.statusCode, 200);
  assert.equal(bigLenRes.headers['cache-control'], 'public, max-age=300, stale-while-revalidate=60');
  assert.equal(cancelledBigHeader, true);

  const errRemoteRes = await extraCatalog.run({ url: `/api/meta-catalog?image=${failRemoteImgId}` });
  assert.equal(errRemoteRes.statusCode, 200);
  assert.equal(errRemoteRes.headers['cache-control'], 'public, max-age=300, stale-while-revalidate=60');
  assert.equal(cancelledRemoteError, true);

  // Upstream catalog outage -> 503 with private, no-store (never empty 200 XML) and drains/cancels RPC body
  const outageHandler = createMetaCatalogHandler({
    fetchImpl: async () => ({
      ok: false,
      status: 500,
      headers: new Headers(),
      body: { cancel: async () => { cancelledRpcError = true; } },
    }),
    readLocalFile: readFile,
    sharpImpl: sharp,
    rootDir: ROOT_DIR,
  });
  const outageRes = {
    statusCode: 0,
    headers: {},
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    end(data) { this.rawBody = data ? String(data) : ''; },
  };
  await outageHandler({ method: 'GET', url: '/api/meta-catalog' }, outageRes);
  assert.equal(outageRes.statusCode, 503);
  assert.equal(outageRes.headers['cache-control'], 'private, no-store');
  assert.equal(cancelledRpcError, true);
});

test('vercel.json configures /catalog.xml and /catalog-image/:id.jpg rewrites, assets bundling, and storefront-only Meta CSP', () => {
  const vercel = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'vercel.json'), 'utf8'));

  assert.deepEqual(vercel.rewrites, [
    { source: '/admin', destination: '/admin/index.html' },
    { source: '/catalog.xml', destination: '/api/meta-catalog' },
    { source: '/catalog-image/:id.jpg', destination: '/api/meta-catalog?image=:id' },
  ]);

  assert.equal(vercel.functions?.['api/meta-catalog.mjs']?.includeFiles, 'assets/**');

  const wildcardHeaders = vercel.headers.find(h => h.source === '/(.*)')?.headers || [];
  const wildcardCsp = wildcardHeaders.find(h => h.key === 'Content-Security-Policy')?.value || '';
  assert.match(wildcardCsp, /script-src 'self' https:\/\/connect\.facebook\.net;/);
  assert.match(wildcardCsp, /connect-src 'self' https:\/\/qnqawxaktgbxewhwiikr\.supabase\.co https:\/\/www\.facebook\.com https:\/\/connect\.facebook\.net;/);

  const adminHeaders = vercel.headers.find(h => h.source === '/admin(.*)')?.headers || [];
  const adminCsp = adminHeaders.find(h => h.key === 'Content-Security-Policy')?.value || '';
  const adminRobots = adminHeaders.find(h => h.key === 'X-Robots-Tag')?.value || '';
  const adminReferrer = adminHeaders.find(h => h.key === 'Referrer-Policy')?.value || '';
  assert.equal(adminRobots, 'noindex, nofollow');
  assert.equal(adminReferrer, 'no-referrer');
  assert.equal(adminCsp.includes('facebook.net'), false);
  assert.equal(adminCsp.includes('facebook.com'), false);

  const accountHeaders = vercel.headers.find(h => h.source === '/account.html')?.headers || [];
  const accountCsp = accountHeaders.find(h => h.key === 'Content-Security-Policy')?.value || '';
  const accountRobots = accountHeaders.find(h => h.key === 'X-Robots-Tag')?.value || '';
  const accountReferrer = accountHeaders.find(h => h.key === 'Referrer-Policy')?.value || '';
  assert.equal(accountRobots, 'noindex, nofollow');
  assert.equal(accountReferrer, 'no-referrer');
  assert.equal(accountCsp.includes('facebook.net'), false);
  assert.equal(accountCsp.includes('facebook.com'), false);
});

function loadStoreEventsSandbox({
  url = 'https://rou7-perfumes.vercel.app/product.html?id=prod-1&fbclid=TestClick123',
  readyState = 'loading',
  configResponse = { enabled: true, pixelId: '123456789012345', capiEnabled: true, currency: 'EGP' },
  deferConfig = false,
  failFbeventsScript = true,
  initialSessionStorage = {},
  initialCookies = '',
  nowRef = { current: 1700000000000 },
  getRandomValues,
} = {}) {
  const source = fs.readFileSync(path.join(ROOT_DIR, 'store-events.js'), 'utf8');
  const postCalls = [];
  const getCalls = [];
  const appendedScripts = [];
  const docListeners = new Map();
  const fbqCalls = [];
  let resolveConfig;

  let cookieJar = initialCookies;
  const sessionMap = new Map(Object.entries(initialSessionStorage));
  const sessionStorageMock = {
    getItem: k => (sessionMap.has(k) ? sessionMap.get(k) : null),
    setItem: (k, v) => sessionMap.set(k, String(v)),
    removeItem: k => sessionMap.delete(k),
  };

  const doc = {
    readyState,
    cookie: initialCookies,
    head: {
      appendChild(el) {
        appendedScripts.push(el);
        if (el?.src?.includes('connect.facebook.net') && failFbeventsScript) {
          el.onerror?.(new Error('Blocked by AdBlocker'));
        }
        return el;
      },
    },
    body: { appendChild(el) { appendedScripts.push(el); return el; } },
    createElement(tag) {
      return { tagName: tag.toUpperCase(), async: false, src: '', onerror: null, onload: null };
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
  };

  Object.defineProperty(doc, 'cookie', {
    get() { return cookieJar; },
    set(val) {
      const pair = String(val).split(';')[0].trim();
      const eq = pair.indexOf('=');
      if (eq <= 0) return;
      const key = pair.slice(0, eq).trim();
      const parts = cookieJar ? cookieJar.split(';').map(s => s.trim()).filter(Boolean).filter(p => !p.startsWith(`${key}=`)) : [];
      parts.push(pair);
      cookieJar = parts.join('; ');
    },
  });

  const fetchImpl = async (targetUrl, init = {}) => {
    const href = String(targetUrl);
    if (href === '/api/commerce-events' && (!init.method || init.method === 'GET')) {
      getCalls.push({ url: href, init });
      if (deferConfig) {
        return new Promise(resolve => {
          resolveConfig = cfg => resolve(Response.json(cfg));
        });
      }
      return Response.json(configResponse);
    }
    if (href === '/api/commerce-events' && init.method === 'POST') {
      postCalls.push({ url: href, init, body: JSON.parse(init.body) });
      return Response.json({ ok: true, forwarded: true });
    }
    throw new Error(`Unexpected fetch in store-events sandbox: ${href}`);
  };

  class MockDate extends Date {
    constructor(...args) {
      super(args.length ? args[0] : nowRef.current);
    }
    static now() {
      return nowRef.current;
    }
  }

  const parsedUrl = new URL(url);
  const ctx = {
    URL,
    URLSearchParams,
    Date: MockDate,
    AbortSignal,
    Response,
    crypto: {
      randomUUID,
      ...(typeof getRandomValues === 'function' ? { getRandomValues } : {}),
    },
    setTimeout,
    clearTimeout,
    fetch: fetchImpl,
    location: parsedUrl,
    document: doc,
    sessionStorage: sessionStorageMock,
    console: { warn() {}, error() {}, log() {} },
    window: null,
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;

  vm.runInNewContext(source, ctx);

  // Wrap any fbq created by store-events.js so we observe every fbq invocation
  if (typeof ctx.fbq === 'function') {
    const origFbq = ctx.fbq;
    const spyFbq = function(...args) {
      fbqCalls.push(args);
      return origFbq.apply(this, args);
    };
    Object.assign(spyFbq, origFbq);
    Object.defineProperty(spyFbq, 'disablePushState', {
      get: () => origFbq.disablePushState,
      set: v => { origFbq.disablePushState = v; },
      enumerable: true,
      configurable: true,
    });
    ctx.fbq = spyFbq;
  }

  return {
    ctx,
    postCalls,
    getCalls,
    appendedScripts,
    fbqCalls,
    sessionMap,
    getCookie: () => cookieJar,
    dispatchClick(target) {
      for (const fn of docListeners.get('click') || []) {
        fn({ target });
      }
    },
    dispatchDomReady() {
      doc.readyState = 'interactive';
      for (const fn of docListeners.get('DOMContentLoaded') || []) {
        fn({});
      }
    },
    resolveConfig(cfg = configResponse) {
      resolveConfig?.(cfg);
    },
    async settle() {
      for (let i = 0; i < 8; i += 1) {
        await new Promise(resolve => setImmediate(resolve));
      }
    },
  };
}

test('store-events.js queues early events (<= 30), persists _fbc/_fbp despite AdBlocker, and flushes with UUID eventIds', async () => {
  const sandbox = loadStoreEventsSandbox({
    url: 'https://rou7-perfumes.vercel.app/product.html?id=prod-1&fbclid=TestClick123',
    readyState: 'loading',
    deferConfig: true,
    failFbeventsScript: true,
  });

  // Queue ViewContent + AddToCart + 32 Search calls before config resolves (should cap at 30)
  sandbox.ctx.RoohMeta.trackViewContent({ id: 'prod-1', name: 'Royal Oud', category: 'men', price: 1450 });
  sandbox.ctx.RoohMeta.trackAddToCart({ id: 'prod-1', name: 'Royal Oud', category: 'men', price: 1450, qty: 2 });
  for (let i = 0; i < 32; i += 1) {
    sandbox.ctx.RoohMeta.trackSearch(`scent ${i}`);
  }
  assert.equal(sandbox.postCalls.length, 0, 'Events must wait in queue until GET /api/commerce-events resolves');

  // Verify _fbc & _fbp persisted immediately from ?fbclid=TestClick123 even before fbevents.js loads
  assert.match(sandbox.getCookie(), /_fbc=fb\.1\.\d+\.TestClick123/);
  assert.match(sandbox.getCookie(), /_fbp=fb\.1\.\d+\.[A-Za-z0-9_-]+/);

  sandbox.resolveConfig();
  await sandbox.settle();

  // fbevents.js injected with disablePushState = true even if blocked by AdBlocker
  assert.equal(sandbox.appendedScripts.length, 1);
  assert.equal(sandbox.appendedScripts[0].src, 'https://connect.facebook.net/en_US/fbevents.js');
  assert.equal(sandbox.ctx.fbq.disablePushState, true);

  // Bounded queue capped at 30 events
  assert.equal(sandbox.postCalls.length, 30);
  const viewCall = sandbox.postCalls[0];
  assert.equal(viewCall.body.eventName, 'ViewContent');
  assert.match(viewCall.body.eventId, /^[0-9a-f-]{36}$/i);
  assert.equal(viewCall.body.eventSourceUrl, '/product.html?id=prod-1&fbclid=TestClick123');
  assert.match(viewCall.body.fbc, /^fb\.1\.\d+\.TestClick123$/);
  assert.match(viewCall.body.fbp, /^fb\.1\.\d+\.[A-Za-z0-9_-]+$/);
  assert.equal(viewCall.body.customData.value, 1450);
  assert.deepEqual(viewCall.body.customData.content_ids, ['prod-1']);

  const addCall = sandbox.postCalls[1];
  assert.equal(addCall.body.eventName, 'AddToCart');
  assert.equal(addCall.body.customData.value, 2900);
  assert.equal(addCall.body.customData.num_items, 2);

  // Skips cleanly on ?layout-preview and /admin
  const previewSandbox = loadStoreEventsSandbox({ url: 'https://rou7-perfumes.vercel.app/index.html?layout-preview=tok12345' });
  await previewSandbox.settle();
  assert.equal(previewSandbox.getCalls.length, 0);
  assert.equal(previewSandbox.appendedScripts.length, 0);

  const adminSandbox = loadStoreEventsSandbox({ url: 'https://rou7-perfumes.vercel.app/admin.html' });
  await adminSandbox.settle();
  assert.equal(adminSandbox.getCalls.length, 0);
  assert.equal(adminSandbox.appendedScripts.length, 0);
});

test('store-events.js deduplicates InitiateCheckout within 15s, sends keepalive WhatsApp Contact, and keeps Purchase browser-only', async () => {
  const nowRef = { current: 1700000000000 };
  const summary = {
    value: 1450,
    num_items: 1,
    content_ids: ['prod-1'],
    contents: [{ id: 'prod-1', quantity: 1, item_price: 1450 }],
  };

  // 1) markCheckoutTransition followed within 15s by trackCheckoutPageLoad -> 1 InitiateCheckout total
  const sandbox = loadStoreEventsSandbox({
    url: 'https://rou7-perfumes.vercel.app/index.html?page=checkout',
    readyState: 'loading',
    nowRef,
  });
  await sandbox.settle();

  sandbox.ctx.RoohMeta.markCheckoutTransition(summary);
  nowRef.current += 5000;
  sandbox.ctx.RoohMeta.trackCheckoutPageLoad(summary);
  await sandbox.settle();

  const checkoutPosts = sandbox.postCalls.filter(c => c.body.eventName === 'InitiateCheckout');
  assert.equal(checkoutPosts.length, 1);
  assert.equal(checkoutPosts[0].init.keepalive, true);

  // 2) After 15s expiry, trackCheckoutPageLoad fires again
  sandbox.ctx.RoohMeta.markCheckoutTransition(summary);
  nowRef.current += 16000;
  sandbox.ctx.RoohMeta.trackCheckoutPageLoad(summary);
  await sandbox.settle();
  assert.equal(sandbox.postCalls.filter(c => c.body.eventName === 'InitiateCheckout').length, 3);

  // 3) Direct trackCheckoutPageLoad without prior transition (using items array) fires 1 call with computed value
  const directSandbox = loadStoreEventsSandbox({
    url: 'https://rou7-perfumes.vercel.app/index.html?page=checkout',
    readyState: 'loading',
    nowRef,
  });
  await directSandbox.settle();
  directSandbox.ctx.RoohMeta.trackCheckoutPageLoad({ items: [{ id: 'prod-1', qty: 2, price: 725 }] });
  await directSandbox.settle();
  const directPosts = directSandbox.postCalls.filter(c => c.body.eventName === 'InitiateCheckout');
  assert.equal(directPosts.length, 1);
  assert.equal(directPosts[0].body.customData.value, 1450);
  assert.equal(directPosts[0].body.customData.num_items, 2);
  assert.deepEqual(directPosts[0].body.customData.content_ids, ['prod-1']);

  // 4) Delegated WhatsApp clicks (#whatsappFloat without PDP vs #pdpWaBtn with active PDP)
  const floatTarget = {
    id: 'whatsappFloat',
    closest: sel => (sel.includes('#whatsappFloat') ? floatTarget : null),
  };
  sandbox.dispatchClick(floatTarget);
  await sandbox.settle();

  const contactPostsAfterFloat = sandbox.postCalls.filter(c => c.body.eventName === 'Contact');
  assert.equal(contactPostsAfterFloat.length, 1);
  assert.equal(contactPostsAfterFloat[0].init.keepalive, true);
  assert.equal(contactPostsAfterFloat[0].body.customData.contact_channel, 'whatsapp');
  assert.equal(contactPostsAfterFloat[0].body.customData.content_ids, undefined);

  sandbox.ctx.RoohMeta.setActiveProduct({ id: 'prod-9', name: 'Amber Musk', category: 'women', price: 1200 });
  const pdpWaTarget = {
    id: 'pdpWaBtn',
    closest: sel => (sel.includes('#pdpWaBtn') ? pdpWaTarget : null),
  };
  sandbox.dispatchClick(pdpWaTarget);
  await sandbox.settle();

  const contactPostsAfterPdp = sandbox.postCalls.filter(c => c.body.eventName === 'Contact');
  assert.equal(contactPostsAfterPdp.length, 2);
  assert.equal(contactPostsAfterPdp[1].init.keepalive, true);
  assert.equal(contactPostsAfterPdp[1].body.customData.contact_channel, 'whatsapp');
  assert.deepEqual(contactPostsAfterPdp[1].body.customData.content_ids, ['prod-9']);
  assert.equal(contactPostsAfterPdp[1].body.customData.content_name, 'Amber Musk');
  assert.equal(contactPostsAfterPdp[1].body.customData.value, 1200);

  // 5) Browser trackPurchase calls fbq('track', 'Purchase', ..., { eventID: 'pur_RO-...' }) and NEVER POSTs to /api/commerce-events
  const postsBeforePurchase = sandbox.postCalls.length;
  const queuedEvents = [];
  sandbox.ctx.fbq = (...args) => queuedEvents.push(args);
  sandbox.ctx.RoohMeta.trackPurchase({
    orderNumber: 'RO-555111',
    total: 1850,
    items: [{ id: 'prod-9', qty: 1, price: 1200 }, { id: 'prod-1', qty: 1, price: 650 }],
  });
  await sandbox.settle();

  assert.equal(sandbox.postCalls.length, postsBeforePurchase, 'trackPurchase must NEVER POST to /api/commerce-events');
  assert.equal(sandbox.postCalls.some(c => c.body.eventName === 'Purchase'), false);
  const purCall = queuedEvents.find(args => args[0] === 'track' && args[1] === 'Purchase');
  assert.ok(purCall);
  assert.equal(purCall[2].value, 1850);
  assert.equal(purCall[2].currency, 'EGP');
  assert.deepEqual(Array.from(purCall[2].content_ids), ['prod-9', 'prod-1']);
  assert.deepEqual(JSON.parse(JSON.stringify(purCall[3])), { eventID: 'pur_RO-555111' });
});

test('store-events.js preserves InitiateCheckout across pre-config redirects, filters gift_tier_*, and spans full 10-digit _fbp', async () => {
  const nowRef = { current: 1700000000000 };
  const summary = {
    items: [
      { id: 'gift_tier_2', is_custom_box: true, perfume_ids: [], qty: 1, price: 2800 },
      { id: 'gift_tier_3', qty: 1, price: 3900 },
      { id: 'prod-1', qty: 1, price: 500 },
    ],
  };

  // 1) Click checkout while /api/commerce-events config is still loading -> page 2 still dispatches InitiateCheckout 1x
  const page1Pending = loadStoreEventsSandbox({
    url: 'https://rou7-perfumes.vercel.app/product.html?id=prod-1',
    readyState: 'complete',
    deferConfig: true,
    nowRef,
  });
  page1Pending.ctx.RoohMeta.markCheckoutTransition(summary);
  assert.equal(page1Pending.postCalls.length, 0);

  const page2AfterPending = loadStoreEventsSandbox({
    url: 'https://rou7-perfumes.vercel.app/index.html?page=checkout',
    readyState: 'loading',
    initialSessionStorage: Object.fromEntries(page1Pending.sessionMap),
    nowRef,
  });
  await page2AfterPending.settle();
  page2AfterPending.ctx.RoohMeta.trackCheckoutPageLoad(summary);
  await page2AfterPending.settle();

  const checkoutCalls = page2AfterPending.postCalls.filter(c => c.body.eventName === 'InitiateCheckout');
  assert.equal(checkoutCalls.length, 1, 'Pre-config checkout redirect must dispatch InitiateCheckout 1x on checkout page');
  assert.deepEqual(checkoutCalls[0].body.customData.content_ids, ['prod-1']);
  assert.equal(checkoutCalls[0].body.customData.value, 7200);
  assert.equal(checkoutCalls[0].body.customData.num_items, 3);

  // 2) When config is ready during markCheckoutTransition, cross-page trackCheckoutPageLoad suppresses duplicate (1x total)
  const page1Ready = loadStoreEventsSandbox({
    url: 'https://rou7-perfumes.vercel.app/product.html?id=prod-1',
    readyState: 'complete',
    nowRef,
  });
  await page1Ready.settle();
  page1Ready.ctx.RoohMeta.markCheckoutTransition(summary);
  await page1Ready.settle();
  assert.equal(page1Ready.postCalls.filter(c => c.body.eventName === 'InitiateCheckout').length, 1);

  const page2AfterReady = loadStoreEventsSandbox({
    url: 'https://rou7-perfumes.vercel.app/index.html?page=checkout',
    readyState: 'loading',
    initialSessionStorage: Object.fromEntries(page1Ready.sessionMap),
    nowRef,
  });
  await page2AfterReady.settle();
  page2AfterReady.ctx.RoohMeta.trackCheckoutPageLoad(summary);
  await page2AfterReady.settle();
  assert.equal(page2AfterReady.postCalls.filter(c => c.body.eventName === 'InitiateCheckout').length, 0);

  // 3) Pure synthetic gift_tier_* / empty custom box skips content_ids/contents in trackPurchase & checkout
  const fbqCalls = [];
  page2AfterReady.ctx.fbq = (...args) => fbqCalls.push(args);
  page2AfterReady.ctx.RoohMeta.trackPurchase({
    orderNumber: 'RO-777111',
    total: 2800,
    items: [{ id: 'gift_tier_2', is_custom_box: true, perfume_ids: [], qty: 1, price: 2800 }],
  });
  const purCall = fbqCalls.find(args => args[0] === 'track' && args[1] === 'Purchase');
  assert.ok(purCall);
  assert.equal(purCall[2].content_ids, undefined);
  assert.equal(purCall[2].contents, undefined);
  assert.equal(purCall[2].num_items, 1);

  // 4) Uniform 64-bit _fbp generation can span full 1000000000..9999999999 (> 5294967295)
  const fbpSandbox = loadStoreEventsSandbox({
    url: 'https://rou7-perfumes.vercel.app/index.html',
    getRandomValues: arr => {
      arr[0] = 0x7ce66c51;
      arr[1] = 0xf5cb4800;
      return arr;
    },
  });
  const fbpDigits = fbpSandbox.getCookie().match(/_fbp=fb\.1\.\d+\.(\d+)/)?.[1] || '';
  assert.match(fbpDigits, /^\d{10}$/);
  assert.equal(fbpDigits, '5618405888');
  assert.ok(Number(fbpDigits) > 5294967295);
});

test('app.js #searchClose cancels pending metaSearchTimer and resets lastMetaTrackedQuery', async () => {
  const noop = () => {};
  const nodes = new Map();
  const timers = new Map();
  const clearedIds = [];
  const trackedSearches = [];
  let nextTimerId = 1;

  function makeNode(id) {
    const listeners = new Map();
    const classSet = new Set();
    const target = {
      id,
      value: '',
      textContent: '',
      innerHTML: '',
      hidden: false,
      disabled: false,
      style: { setProperty: noop },
      dataset: {},
      children: [],
      classList: {
        add: (...names) => names.forEach(n => classSet.add(n)),
        remove: (...names) => names.forEach(n => classSet.delete(n)),
        toggle: (n, force) => (force ? classSet.add(n) : classSet.delete(n)),
        contains: n => classSet.has(n),
      },
      addEventListener: (event, fn) => {
        if (!listeners.has(event)) listeners.set(event, []);
        listeners.get(event).push(fn);
      },
      dispatch: async (event, payload = {}) => {
        for (const fn of listeners.get(event) || []) {
          await fn({ preventDefault: noop, currentTarget: target, target, ...payload });
        }
      },
      append: noop,
      appendChild: noop,
      prepend: noop,
      replaceChildren: noop,
      removeAttribute: noop,
      setAttribute: noop,
      getAttribute: () => '',
      focus: noop,
      scrollIntoView: noop,
      contains: () => false,
      closest: () => null,
      querySelector: sel => getNode(`${id}:${sel}`),
      querySelectorAll: () => [],
    };
    return target;
  }

  function getNode(selector) {
    if (!nodes.has(selector)) nodes.set(selector, makeNode(selector));
    return nodes.get(selector);
  }

  const storage = {
    getItem: () => null,
    setItem: noop,
    removeItem: noop,
  };

  const doc = {
    readyState: 'complete',
    documentElement: getNode('html'),
    body: getNode('body'),
    head: getNode('head'),
    addEventListener: noop,
    getElementById: id => getNode(`#${id}`),
    querySelector: sel => getNode(sel),
    querySelectorAll: () => [],
    createElement: tag => makeNode(`tag:${tag}`),
    createDocumentFragment: () => makeNode('frag'),
  };

  const ctx = {
    window: null,
    document: doc,
    navigator: { language: 'en' },
    location: new URL('https://rou7-perfumes.vercel.app/index.html?page=shop'),
    history: { replaceState: noop },
    localStorage: storage,
    sessionStorage: storage,
    crypto: { randomUUID: () => '11111111-1111-4111-8111-111111111111' },
    fetch: async url => {
      const href = String(url);
      if (href.includes('/rest/v1/rpc/get_public_catalog')) return Response.json([]);
      if (href.includes('/rest/v1/rpc/get_public_config')) return Response.json({});
      return Response.json({});
    },
    matchMedia: () => ({ matches: false, addEventListener: noop }),
    IntersectionObserver: class { observe() {} disconnect() {} },
    MutationObserver: class { observe() {} disconnect() {} },
    ResizeObserver: class { observe() {} disconnect() {} },
    Image: class { removeAttribute() {} setAttribute() {} },
    Option: class { constructor(t, v) { this.textContent = t; this.value = v; this.dataset = {}; } },
    requestAnimationFrame: noop,
    setTimeout: (fn, delay) => {
      const id = nextTimerId++;
      timers.set(id, { fn, delay });
      return id;
    },
    clearTimeout: id => {
      if (id !== null && id !== undefined) {
        clearedIds.push(id);
        timers.delete(id);
      }
    },
    setInterval: () => 0,
    clearInterval: noop,
    addEventListener: noop,
    URL,
    URLSearchParams,
    AbortController,
    Response,
    Headers,
    RoohMeta: { trackSearch: q => trackedSearches.push(q) },
    console: { warn: noop, error: noop, log: noop },
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;

  for (const file of ['constants.js', 'customer-session.js', 'utils.js', 'privacy-utils.js', 'order-security.js', 'app.js']) {
    vm.runInNewContext(fs.readFileSync(path.join(ROOT_DIR, file), 'utf8'), ctx);
  }

  const searchInput = getNode('#searchInput');
  const searchClose = getNode('#searchClose');

  // Typing schedules 800ms debounce timer; clicking #searchClose cancels it before firing
  searchInput.value = 'royal oud';
  await searchInput.dispatch('input', { target: searchInput });
  assert.ok(timers.size >= 1);
  await searchClose.dispatch('click');
  for (const [, entry] of timers) {
    if (entry.delay === 800) entry.fn();
  }
  assert.deepEqual(trackedSearches, [], '#searchClose must cancel pending 800ms metaSearchTimer');

  // Flush 'royal oud' via Enter, then click #searchClose, then re-flush 'royal oud' -> must track twice because lastMetaTrackedQuery reset
  searchInput.value = 'royal oud';
  await searchInput.dispatch('keydown', { key: 'Enter', target: searchInput });
  assert.deepEqual(trackedSearches, ['royal oud']);
  await searchClose.dispatch('click');
  searchInput.value = 'royal oud';
  await searchInput.dispatch('keydown', { key: 'Enter', target: searchInput });
  assert.deepEqual(trackedSearches, ['royal oud', 'royal oud'], '#searchClose must reset lastMetaTrackedQuery');
});

test('index.html & product.html match vercel.json Meta CSP symmetrically, wire storefront/admin integrations, and document setup in README.md', () => {
  const vercel = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'vercel.json'), 'utf8'));
  const wildcardCsp = vercel.headers.find(h => h.source === '/(.*)')?.headers.find(h => h.key === 'Content-Security-Policy')?.value || '';
  const vercelScriptSrc = wildcardCsp.match(/script-src ([^;]+);/)?.[1];
  const vercelConnectSrc = wildcardCsp.match(/connect-src ([^;]+);/)?.[1];

  for (const [fileName, nextScript] of [['index.html', 'app.js'], ['product.html', 'product.js']]) {
    const html = fs.readFileSync(path.join(ROOT_DIR, fileName), 'utf8');
    const metaCsp = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/)?.[1] || '';
    assert.equal(metaCsp.match(/script-src ([^;]+);/)?.[1], vercelScriptSrc, `${fileName} script-src must match vercel.json`);
    assert.equal(metaCsp.match(/connect-src ([^;]+);/)?.[1], vercelConnectSrc, `${fileName} connect-src must match vercel.json`);
    assert.equal(metaCsp.includes('frame-ancestors'), false, `${fileName} meta CSP must omit frame-ancestors`);
    assert.match(html, new RegExp(`<script src="analytics\\.js(?:\\?v=[\\w-]+)?" defer><\\/script>\\s*<script src="store-events\\.js" defer><\\/script>[\\s\\S]*<script src="${nextScript}`));
  }

  const layoutSrc = fs.readFileSync(path.join(ROOT_DIR, 'store-layout.js'), 'utf8');
  assert.match(layoutSrc, /Meta Pixel/);
  assert.match(layoutSrc, /Conversions API/);
  assert.match(layoutSrc, /WhatsApp/);

  const adminHtml = fs.readFileSync(path.join(ROOT_DIR, 'admin.html'), 'utf8');
  assert.match(adminHtml, /id="traffic-panel"[\s\S]*id="metaIntegrationCard"/);
  assert.match(adminHtml, /id="metaPixelStatusPill"/);
  assert.match(adminHtml, /id="metaCapiStatusPill"/);
  assert.match(adminHtml, /id="metaWhatsappStatusPill"/);
  assert.match(adminHtml, /id="copyMetaCatalogUrlBtn"/);
  assert.doesNotMatch(adminHtml, /store-events\.js/);

  const adminJs = fs.readFileSync(path.join(ROOT_DIR, 'admin.js'), 'utf8');
  assert.match(adminJs, /\/api\/commerce-events/);
  assert.match(adminJs, /\/api\/order-notifications/);
  assert.match(adminJs, /https:\/\/rou7-perfumes\.vercel\.app\/catalog\.xml/);

  const appSrc = fs.readFileSync(path.join(ROOT_DIR, 'app.js'), 'utf8');
  assert.match(appSrc, /resolveSpotlightTargetId/);
  assert.match(appSrc, /RoohMeta\?\.trackAddToCart/);
  assert.match(appSrc, /RoohMeta\?\.trackSearch/);
  assert.match(appSrc, /RoohMeta\?\.markCheckoutTransition/);
  assert.match(appSrc, /RoohMeta\?\.trackCheckoutPageLoad/);
  assert.match(appSrc, /RoohMeta\?\.trackPurchase/);

  const productSrc = fs.readFileSync(path.join(ROOT_DIR, 'product.js'), 'utf8');
  assert.match(productSrc, /resolveSpotlightTargetId/);
  assert.match(productSrc, /RoohMeta\?\.setActiveProduct/);
  assert.match(productSrc, /RoohMeta\?\.trackViewContent/);
  assert.match(productSrc, /RoohMeta\?\.trackAddToCart/);
  assert.match(productSrc, /RoohMeta\?\.markCheckoutTransition/);

  const readme = fs.readFileSync(path.join(ROOT_DIR, 'README.md'), 'utf8');
  for (const token of ['META_PIXEL_ID', 'META_CAPI_TOKEN', 'META_TEST_EVENT_CODE', '/catalog.xml', 'TXT', 'AddToCart', 'Purchase']) {
    assert.ok(readme.includes(token), `README.md must document ${token}`);
  }
});

function loadAdminSandbox({
  lang = 'ar',
  metaHandler = async () => Response.json({ enabled: true, pixelId: '987654321098765', capiEnabled: true, currency: 'EGP' }),
  waHandler = async () => Response.json({ whatsapp: false }),
  writeTextImpl,
  execCommandImpl,
} = {}) {
  const nodes = new Map();
  const innerHtmlWrites = new Map();
  const copiedValues = [];

  function makeNode(selector, tagName = 'div') {
    const listeners = new Map();
    const children = [];
    const attrs = new Map();
    const classSet = new Set();
    let text = '';
    let html = '';
    const node = {
      selector,
      tagName: tagName.toUpperCase(),
      value: '',
      type: 'text',
      hidden: false,
      disabled: false,
      checked: false,
      open: false,
      selectCount: 0,
      style: { setProperty() {} },
      dataset: {},
      children,
      options: children,
      classList: {
        add: (...names) => names.forEach(n => classSet.add(n)),
        remove: (...names) => names.forEach(n => classSet.delete(n)),
        toggle: (name, force) => {
          if (force === undefined) {
            if (classSet.has(name)) { classSet.delete(name); return false; }
            classSet.add(name); return true;
          }
          if (force) classSet.add(name);
          else classSet.delete(name);
          return Boolean(force);
        },
        contains: name => classSet.has(name),
      },
      get textContent() { return text; },
      set textContent(val) { text = String(val ?? ''); },
      get innerHTML() { return html; },
      set innerHTML(val) {
        innerHtmlWrites.set(selector, (innerHtmlWrites.get(selector) || 0) + 1);
        html = String(val ?? '');
      },
      get childNodes() { return children; },
      addEventListener: (ev, fn) => {
        if (!listeners.has(ev)) listeners.set(ev, []);
        listeners.get(ev).push(fn);
      },
      dispatch: async (ev, payload = {}) => {
        for (const fn of listeners.get(ev) || []) {
          await fn({ preventDefault() {}, currentTarget: node, target: node, ...payload });
        }
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: k => (attrs.has(k) ? attrs.get(k) : null),
      removeAttribute: k => attrs.delete(k),
      appendChild: child => { children.push(child); return child; },
      append: (...items) => children.push(...items),
      before() {},
      replaceChildren: (...items) => { children.length = 0; children.push(...items); },
      insertAdjacentText() {},
      focus() {},
      select() { node.selectCount += 1; },
      scrollIntoView() {},
      close() { node.open = false; },
      showModal() { node.open = true; },
      reset() {},
      closest: () => null,
      querySelector: sel => getNode(`${selector}:${sel}`),
      querySelectorAll: () => [],
    };
    return node;
  }

  function getNode(selector) {
    if (!nodes.has(selector)) nodes.set(selector, makeNode(selector));
    return nodes.get(selector);
  }

  function makeStorage(initial = {}) {
    const map = new Map(Object.entries(initial));
    return {
      getItem: k => (map.has(k) ? map.get(k) : null),
      setItem: (k, v) => map.set(k, String(v)),
      removeItem: k => map.delete(k),
    };
  }

  const aal2Jwt = 'hdr.' + Buffer.from(JSON.stringify({ aal: 'aal2' })).toString('base64url') + '.sig';
  const sessionStore = makeStorage({
    'rooh-admin-session': JSON.stringify({
      access_token: aal2Jwt,
      refresh_token: 'admin-refresh',
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: 'admin-1', email: 'admin@rou7.test', app_metadata: { role: 'admin' } },
    }),
  });
  const localStore = makeStorage({ 'rooh-lang': lang });

  const fetchImpl = async (url, init = {}) => {
    const href = String(url);
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : null;
    if (href.endsWith('/auth/v1/user')) return Response.json({ id: 'admin-1', email: 'admin@rou7.test', app_metadata: { role: 'admin' } });
    if (href.includes('/rest/v1/orders') || href.includes('/rest/v1/products') || href.includes('/rest/v1/customer_messages') || href.endsWith('/rest/v1/rpc/rooh_admin_list_customers')) {
      return Response.json([]);
    }
    if (href === '/api/order-notifications' && (!init.method || init.method === 'GET')) {
      return waHandler(url, init);
    }
    if (href === '/api/order-notifications' && body?.action === 'settings') {
      return Response.json({ publicKey: null, telegramConfigured: false });
    }
    if (href === '/api/commerce-events' && (!init.method || init.method === 'GET')) {
      return metaHandler(url, init);
    }
    return Response.json({});
  };

  getNode('#customerRecipientSelect').tagName = 'SELECT';
  getNode('#customerMsgCategory').value = 'order_update';
  getNode('#adminMenuDialog');

  const bodyEl = getNode('body');
  const docEl = { lang, dir: lang === 'en' ? 'ltr' : 'rtl', classList: makeNode('html').classList };
  const doc = {
    readyState: 'complete',
    documentElement: docEl,
    body: bodyEl,
    getElementById: id => getNode(`#${id}`),
    querySelector: sel => getNode(sel),
    querySelectorAll: sel => (sel === '.js-admin-logout' ? [getNode('#adminLogoutBtn')] : []),
    createElement: tag => makeNode(`created:${tag}`, tag),
    addEventListener() {},
    ...(execCommandImpl ? { execCommand: execCommandImpl } : {}),
  };

  const ctx = {
    URL, URLSearchParams, AbortController, AbortSignal, Response, Headers, Intl, Uint8Array,
    Option: class { constructor(text, value) { this.textContent = text; this.value = value; } },
    setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {},
    atob, btoa,
    localStorage: localStore,
    sessionStorage: sessionStore,
    fetch: fetchImpl,
    navigator: {
      userAgent: 'Mozilla/5.0',
      platform: 'Win32',
      maxTouchPoints: 0,
      clipboard: {
        writeText: writeTextImpl || (async val => { copiedValues.push(val); }),
      },
    },
    location: new URL('https://shop.example.test/admin.html'),
    history: { replaceState() {} },
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    addEventListener() {},
    removeEventListener() {},
    requestAnimationFrame: fn => fn?.(),
    document: doc,
    window: null,
    console: { warn() {}, error() {}, log() {} },
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;

  for (const file of ['constants.js', 'utils.js', 'privacy-utils.js', 'perfume-i18n.js', 'admin-auth.js', 'admin-messaging-utils.js', 'admin.js']) {
    vm.runInNewContext(fs.readFileSync(path.join(ROOT_DIR, file), 'utf8'), ctx);
  }

  return {
    getNode,
    innerHtmlWrites,
    copiedValues,
    async settle() {
      for (let i = 0; i < 8; i += 1) await new Promise(resolve => setImmediate(resolve));
    },
  };
}

test('admin.js renders Meta & WhatsApp readiness pills via textContent, copies catalog URL, translates, and resets on lock', async () => {
  const { getNode, innerHtmlWrites, copiedValues, settle } = loadAdminSandbox({ lang: 'ar' });
  await settle();

  const pixelPill = getNode('#metaPixelStatusPill');
  const capiPill = getNode('#metaCapiStatusPill');
  const waPill = getNode('#metaWhatsappStatusPill');

  assert.equal(pixelPill.textContent, 'Meta Pixel: مفعّل (987654321098765)');
  assert.equal(pixelPill.classList.contains('is-ready'), true);
  assert.equal(capiPill.textContent, 'Conversions API: مفعّل');
  assert.equal(capiPill.classList.contains('is-ready'), true);
  assert.equal(waPill.textContent, 'WhatsApp Cloud API: اختياري (غير مفعّل)');
  assert.equal(waPill.classList.contains('is-unconfigured'), true);
  assert.equal(getNode('#metaCatalogFeedUrl').value, 'https://rou7-perfumes.vercel.app/catalog.xml');

  // Switch to English & verify translation
  await getNode('#adminLangToggle').dispatch('click');
  assert.equal(pixelPill.textContent, 'Meta Pixel: Active (987654321098765)');
  assert.equal(capiPill.textContent, 'Conversions API: Active');
  assert.equal(waPill.textContent, 'WhatsApp Cloud API: Optional (Not configured)');

  // Copy Catalog URL button
  await getNode('#copyMetaCatalogUrlBtn').dispatch('click');
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(copiedValues, ['https://rou7-perfumes.vercel.app/catalog.xml']);
  assert.equal(getNode('#copyMetaCatalogUrlBtn').textContent, '✓ Copied');
  assert.equal(getNode('#metaCatalogCopyStatus').hidden, false);

  // Zero innerHTML writes on Meta integration status nodes
  for (const id of ['#metaPixelStatusPill', '#metaCapiStatusPill', '#metaWhatsappStatusPill', '#metaIntegrationTitle', '#metaIntegrationSub', '#copyMetaCatalogUrlBtn', '#metaCatalogCopyStatus']) {
    assert.equal(innerHtmlWrites.get(id) || 0, 0, `${id} must render via textContent only`);
  }

  // Sign out resets pills cleanly
  await getNode('#adminLogoutBtn').dispatch('click');
  assert.equal(pixelPill.textContent, 'Meta Pixel: …');
  assert.equal(pixelPill.classList.contains('is-ready'), false);
  assert.equal(getNode('#metaCatalogCopyStatus').hidden, true);
});

test('admin.js isolates partial Meta/WhatsApp status errors and never falsely marks failed clipboard copy as copied', async () => {
  // 1) Meta 200 OK while WhatsApp 500 -> Meta stays Active, WhatsApp reports Unavailable (never Not configured)
  const waFailAdmin = loadAdminSandbox({
    lang: 'en',
    metaHandler: async () => Response.json({ enabled: true, pixelId: '987654321098765', capiEnabled: true, currency: 'EGP' }),
    waHandler: async () => new Response('WA down', { status: 500 }),
  });
  await waFailAdmin.settle();
  assert.equal(waFailAdmin.getNode('#metaPixelStatusPill').textContent, 'Meta Pixel: Active (987654321098765)');
  assert.equal(waFailAdmin.getNode('#metaPixelStatusPill').classList.contains('is-ready'), true);
  assert.equal(waFailAdmin.getNode('#metaCapiStatusPill').textContent, 'Conversions API: Active');
  assert.equal(waFailAdmin.getNode('#metaCapiStatusPill').classList.contains('is-ready'), true);
  assert.equal(waFailAdmin.getNode('#metaWhatsappStatusPill').textContent, 'WhatsApp Cloud API: Unavailable');
  assert.equal(waFailAdmin.getNode('#metaWhatsappStatusPill').classList.contains('is-ready'), false);
  assert.equal(waFailAdmin.getNode('#metaWhatsappStatusPill').classList.contains('is-unconfigured'), true);

  // 2) Meta rejects while WhatsApp 200 active -> Meta reports Unavailable, WhatsApp stays Active
  const metaRejectAdmin = loadAdminSandbox({
    lang: 'en',
    metaHandler: async () => { throw new Error('Network error'); },
    waHandler: async () => Response.json({ whatsapp: true }),
    writeTextImpl: async () => { throw new Error('Clipboard blocked'); },
    execCommandImpl: () => false,
  });
  await metaRejectAdmin.settle();
  assert.equal(metaRejectAdmin.getNode('#metaPixelStatusPill').textContent, 'Meta Pixel: Unavailable');
  assert.equal(metaRejectAdmin.getNode('#metaPixelStatusPill').classList.contains('is-unconfigured'), true);
  assert.equal(metaRejectAdmin.getNode('#metaCapiStatusPill').textContent, 'Conversions API: Unavailable');
  assert.equal(metaRejectAdmin.getNode('#metaCapiStatusPill').classList.contains('is-unconfigured'), true);
  assert.equal(metaRejectAdmin.getNode('#metaWhatsappStatusPill').textContent, 'WhatsApp Cloud API: Active');
  assert.equal(metaRejectAdmin.getNode('#metaWhatsappStatusPill').classList.contains('is-ready'), true);

  // Switch to Arabic and verify independent localized Unavailable vs Active states
  await metaRejectAdmin.getNode('#adminLangToggle').dispatch('click');
  assert.equal(metaRejectAdmin.getNode('#metaPixelStatusPill').textContent, 'Meta Pixel: تعذر الفحص');
  assert.equal(metaRejectAdmin.getNode('#metaWhatsappStatusPill').textContent, 'WhatsApp Cloud API: مفعّل');

  // 3) Clipboard failure + execCommand(false) keeps input selected & shows gentle manual-copy hint (no "✓ Copied" lie)
  await metaRejectAdmin.getNode('#adminLangToggle').dispatch('click'); // back to EN
  await metaRejectAdmin.getNode('#copyMetaCatalogUrlBtn').dispatch('click');
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(metaRejectAdmin.getNode('#metaCatalogFeedUrl').selectCount >= 1);
  assert.equal(metaRejectAdmin.getNode('#copyMetaCatalogUrlBtn').textContent, 'Copy Catalog URL');
  assert.equal(metaRejectAdmin.getNode('#metaCatalogCopyStatus').hidden, false);
  assert.match(metaRejectAdmin.getNode('#metaCatalogCopyStatus').textContent, /Ctrl\+C/i);
  assert.equal(metaRejectAdmin.getNode('#toast').textContent.includes('Catalog URL copied'), false);
  await metaRejectAdmin.getNode('#adminLogoutBtn').dispatch('click');
  assert.equal(metaRejectAdmin.getNode('#metaCatalogCopyStatus').hidden, true);

  // 4) execCommand fallback returning true still marks copied cleanly
  const execFallbackAdmin = loadAdminSandbox({
    lang: 'en',
    writeTextImpl: async () => { throw new Error('Clipboard API blocked'); },
    execCommandImpl: () => true,
  });
  await execFallbackAdmin.settle();
  await execFallbackAdmin.getNode('#copyMetaCatalogUrlBtn').dispatch('click');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(execFallbackAdmin.getNode('#copyMetaCatalogUrlBtn').textContent, '✓ Copied');
  assert.equal(execFallbackAdmin.getNode('#metaCatalogCopyStatus').textContent, 'Catalog URL copied.');
  await execFallbackAdmin.getNode('#adminLogoutBtn').dispatch('click');
});

test('GET /api/meta-catalog emits one item per size, grouped by product, with the ids the store sends to Meta', async () => {
  const pid = '55555555-5555-4555-8555-555555555555';
  const service = catalogFixture({
    products: [{
      id: pid, name: 'عود', latin: 'Oud', price: 3000, in_stock: true,
      notes: JSON.stringify({ sizes: [{ size: '100 مل', price: 3000 }, { size: '10 مل', price: 450 }, { size: '5 مل', price: 250 }] }),
      // 5 مل is hidden: the public catalog does not send it
      variants: [
        { label: '100 مل', size_ml: 100, kind: 'full', price: 3000, meta_content_id: pid },
        { label: '10 مل', size_ml: 10, kind: 'decant', price: 450, meta_content_id: `${pid}_10ml` },
      ],
    }],
  });
  const xml = (await service.run()).rawBody;
  const items = xml.split('<item>').slice(1);
  assert.equal(items.length, 2);
  assert.match(items[0], new RegExp(`<g:id>${pid}</g:id>`));
  assert.match(items[0], /<g:title>عود - Oud<\/g:title>/, 'base item keeps its title');
  assert.match(items[0], /<g:price>3000\.00 EGP<\/g:price>/);
  assert.match(items[1], new RegExp(`<g:id>${pid}_10ml</g:id>`));
  assert.match(items[1], /<g:title>عود - Oud 10 ml<\/g:title>/);
  assert.match(items[1], /<g:price>450\.00 EGP<\/g:price>/);
  for (const [item, size] of [[items[0], '100 ml'], [items[1], '10 ml']]) {
    assert.match(item, new RegExp(`<g:item_group_id>${pid}</g:item_group_id>`));
    assert.match(item, new RegExp(`<g:size>${size}</g:size>`));
  }
  assert.ok(!xml.includes('_5ml'));
});

test('GET /api/meta-catalog keeps hidden and low-ml sizes in the feed as out of stock', async () => {
  const pid = '66666666-6666-4666-8666-666666666666';
  const service = catalogFixture({
    products: [{
      id: pid, name: 'عود', latin: 'Oud', price: 3000, in_stock: true,
      notes: JSON.stringify({ sizes: [{ size: '100 مل', price: 3000 }, { size: '10 مل', price: 450 }] }),
      // the base size is hidden, so the public catalog sends only 10 مل
      variants: [{ label: '10 مل', size_ml: 10, kind: 'decant', price: 450, meta_content_id: `${pid}_10ml` }],
    }],
    feedVariants: [
      { product_id: pid, label: '100 مل', size_ml: 100, meta_content_id: pid, sellable: false },
      { product_id: pid, label: '10 مل', size_ml: 10, meta_content_id: `${pid}_10ml`, sellable: true },
    ],
  });
  const items = (await service.run()).rawBody.split('<item>').slice(1);
  assert.equal(items.length, 2, 'the hidden base size keeps its item');
  assert.match(items[0], new RegExp(`<g:id>${pid}</g:id>`));
  assert.match(items[0], /<g:availability>out of stock<\/g:availability>/);
  assert.match(items[1], /<g:availability>in stock<\/g:availability>/);
});
