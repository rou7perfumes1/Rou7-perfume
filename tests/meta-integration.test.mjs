import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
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

function catalogFixture({
  products = [],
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
  assert.equal(items.length, 4);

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

  // 5) Remote HTTP 500 or corrupt buffer -> falls back cleanly to logo-light.png JPEG
  const remote500Res = await service.run({ url: `/api/meta-catalog?image=${remoteFailId}&idx=0` });
  assert.equal(remote500Res.statusCode, 200);
  assert.equal(remote500Res.headers['content-type'], 'image/jpeg');
  const remote500Meta = await sharp(remote500Res.rawBuffer).metadata();
  assert.equal(remote500Meta.format, 'jpeg');
  assert.equal(remote500Meta.width, 800);
  assert.equal(remote500Meta.height, 800);

  const corruptRes = await service.run({ url: `/api/meta-catalog?image=${corruptId}&idx=0` });
  assert.equal(corruptRes.statusCode, 200);
  assert.equal(corruptRes.headers['content-type'], 'image/jpeg');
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

  // 8 MB cap (header & stream) and insecure http:// scheme fall back cleanly to 800x800 JPEG
  for (const id of [bigHeaderId, bigStreamId, httpSchemeId]) {
    const imgRes = await service.run({ url: `/api/meta-catalog?image=${id}` });
    assert.equal(imgRes.statusCode, 200);
    assert.equal(imgRes.headers['content-type'], 'image/jpeg');
    const meta = await sharp(imgRes.rawBuffer).metadata();
    assert.equal(meta.format, 'jpeg');
    assert.equal(meta.width, 800);
    assert.equal(meta.height, 800);
  }
  assert.ok(streamChunksPulled <= 4, `Expected stream to abort at >8MB, pulled ${streamChunksPulled} chunks`);

  // Upstream catalog outage -> 503 with private, no-store (never empty 200 XML)
  const outageHandler = createMetaCatalogHandler({
    fetchImpl: async () => new Response('DB unavailable', { status: 500 }),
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
});

test('vercel.json configures /catalog.xml and /catalog-image/:id.jpg rewrites, assets bundling, and storefront-only Meta CSP', () => {
  const vercel = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'vercel.json'), 'utf8'));

  assert.deepEqual(vercel.rewrites, [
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
