import assert from 'node:assert/strict';
import test from 'node:test';
import { buildAdsReport, cairoDayStart, createMetaAdsHandler, matchCampaign, matchOrders, parseInsight } from '../api/meta-ads.mjs';

const authorization = 'Bearer integration-test-session-token';
const campaigns = [
  { id: '1201', name: 'Lador Bakhur - Sales - Reel - Dec26' },
  { id: '1202', name: 'Black Cavalier Emerald - Sales - Reel - Dec26' },
];

test('a utm_campaign finds its Meta campaign by id or by the words of its name', () => {
  assert.equal(matchCampaign('lador_bakhur', campaigns), '1201');
  assert.equal(matchCampaign('black_cavalier_emerald', campaigns), '1202');
  assert.equal(matchCampaign('1202', campaigns), '1202');
  assert.equal(matchCampaign('sales', campaigns), null, 'a word in both names matches neither');
  assert.equal(matchCampaign('lador', [...campaigns, { id: '9', name: 'Lador Oud' }]), null);
  assert.equal(matchCampaign('', campaigns), null);
});

test('Cairo midnight follows Egyptian summer time', () => {
  assert.equal(cairoDayStart('2026-12-13').toISOString(), '2026-12-12T22:00:00.000Z');
  assert.equal(cairoDayStart('2026-07-01').toISOString(), '2026-06-30T21:00:00.000Z');
});

test('an Insights row counts a purchase once even when Meta lists it under several names', () => {
  const row = parseInsight({
    campaign_id: '1201', campaign_name: 'Lador', spend: '350.5', impressions: '10000', inline_link_clicks: '120',
    actions: [{ action_type: 'omni_purchase', value: '2' }, { action_type: 'purchase', value: '2' }, { action_type: 'offsite_conversion.fb_pixel_purchase', value: '2' }, { action_type: 'landing_page_view', value: '80' }],
    action_values: [{ action_type: 'omni_purchase', value: '5300' }, { action_type: 'purchase', value: '5300' }],
  });
  assert.equal(row.spend, 350.5);
  assert.equal(row.metaPurchases, 2);
  assert.equal(row.metaValue, 5300);
  assert.equal(row.landingViews, 80);
});

test('an ad visit order_placed event pairs with the nearest real order of the same total', () => {
  const events = [{ timestamp: '2026-12-12T15:39:00Z', order_value: 190 }];
  const orders = [
    { id: 'far', created_at: '2026-12-12T16:30:00Z', total: '190.00' },
    { id: 'near', created_at: '2026-12-12T15:38:59Z', total: '190.00' },
    { id: 'other-total', created_at: '2026-12-12T15:39:00Z', total: '2650.00' },
  ];
  assert.deepEqual(matchOrders(events, orders).map(p => p.order.id), ['near']);
});

test('the report: ROAS, ROI after cost of goods, CPA and break-even CPA per campaign, cancelled orders left out', () => {
  const r = buildAdsReport({
    from: '2026-12-12', to: '2026-12-13',
    insights: [
      parseInsight({ campaign_id: '1201', campaign_name: campaigns[0].name, spend: '700', impressions: '20000', inline_link_clicks: '200' }),
      parseInsight({ campaign_id: '1202', campaign_name: campaigns[1].name, spend: '500', impressions: '10000', inline_link_clicks: '50' }),
    ],
    status: { 1201: { name: campaigns[0].name, status: 'ACTIVE', dailyBudget: 350 } },
    daily: [{ day: '2026-12-12', spend: 600 }, { day: '2026-12-13', spend: 600 }],
    events: [
      { session_id: 's1', event_type: 'page_view', campaign: 'lador_bakhur', timestamp: '2026-12-12T10:00:00Z' },
      { session_id: 's1', event_type: 'add_to_cart', campaign: 'lador_bakhur', timestamp: '2026-12-12T10:02:00Z' },
      { session_id: 's1', event_type: 'order_placed', campaign: 'lador_bakhur', order_value: 2650, timestamp: '2026-12-12T10:05:00Z' },
      { session_id: 's2', event_type: 'order_placed', campaign: 'lador_bakhur', order_value: 2650, timestamp: '2026-12-13T09:00:00Z' },
      { session_id: 's3', event_type: 'page_view', campaign: 'black_cavalier_emerald', timestamp: '2026-12-13T09:00:00Z' },
      { session_id: 's4', event_type: 'page_view', campaign: 'mystery', timestamp: '2026-12-13T09:00:00Z' },
    ],
    orders: [
      { id: 'o1', order_number: 'RO-1', created_at: '2026-12-12T10:05:01Z', status: 'confirmed', total: 2650, items: [{ name: 'لادور', qty: 1 }] },
      { id: 'o2', order_number: 'RO-2', created_at: '2026-12-13T09:00:01Z', status: 'cancelled', total: 2650, items: [] },
    ],
    movements: [{ order_id: 'o1', cost: 1900 }],
  });
  const lador = r.campaigns.find(c => c.id === '1201');
  assert.equal(lador.status, 'ACTIVE');
  assert.equal(lador.store.visits, 2);
  assert.equal(lador.store.addToCart, 1);
  assert.equal(lador.store.orders, 1);
  assert.equal(lador.store.cancelled, 1);
  assert.equal(lador.store.revenue, 2650);
  assert.equal(lador.store.cost, 1900);
  assert.equal(lador.roas.toFixed(2), '3.79');
  assert.equal(lador.netProfit, 50); // 2650 - 1900 - 700
  assert.equal(lador.roi.toFixed(1), '7.1');
  assert.equal(lador.cpa, 700);
  assert.equal(lador.breakevenCpa, 750);
  assert.equal(lador.ctr, 1);
  assert.equal(lador.cpc, 3.5);
  const emerald = r.campaigns.find(c => c.id === '1202');
  assert.equal(emerald.store.visits, 1);
  assert.equal(emerald.roi, -100);
  assert.equal(r.campaigns.find(c => c.id === 'other').store.visits, 1, 'an unknown utm_campaign gets its own row');
  assert.equal(r.total.spend, 1200);
  assert.equal(r.total.netProfit, 2650 - 1900 - 1200);
  assert.equal(r.total.reach, null);
  assert.equal(r.activeTotal.spend, 700, 'only the running campaign counts in the active total');
  assert.equal(r.pausedTotal.spend, 500);
  assert.equal(lador.active, true);
  assert.equal(emerald.active, false);
  assert.deepEqual(r.days.map(d => [d.day, d.spend, d.revenue]), [['2026-12-12', 600, 2650], ['2026-12-13', 600, 0]]);
  assert.deepEqual(r.orders.map(o => [o.order_number, o.cost, o.campaign]), [['RO-1', 1900, campaigns[0].name]]);
});

function fixture({ admin = true, token = 'meta-token', metaError } = {}) {
  const calls = [];
  const fetchImpl = async (rawUrl, init) => {
    const url = new URL(rawUrl);
    calls.push({ url, init });
    if (url.pathname.endsWith('/rpc/is_rooh_admin')) return Response.json(admin);
    if (url.hostname === 'graph.facebook.com') {
      if (metaError) return Response.json({ error: metaError }, { status: 400 });
      if (url.pathname.endsWith('/campaigns')) return Response.json({ data: [{ id: '1201', name: campaigns[0].name, effective_status: 'ACTIVE', daily_budget: '35000' }] });
      if (url.searchParams.get('time_increment') === '1') return Response.json({ data: [{ date_start: '2026-12-13', spend: '300' }] });
      return Response.json({ data: [{ campaign_id: '1201', campaign_name: campaigns[0].name, spend: '300', impressions: '9000', inline_link_clicks: '90' }] });
    }
    if (url.pathname === '/rest/v1/traffic_events') {
      return Response.json([
        { session_id: 's1', event_type: 'page_view', campaign: 'lador_bakhur', timestamp: '2026-12-13T08:00:00Z' },
        { session_id: 's1', event_type: 'order_placed', campaign: 'lador_bakhur', order_value: 2650, timestamp: '2026-12-13T08:10:00Z' },
      ]);
    }
    if (url.pathname === '/rest/v1/orders') return Response.json([{ id: 'o1', order_number: 'RO-1', created_at: '2026-12-13T08:10:01Z', status: 'pending', total: 2650, items: [] }]);
    if (url.pathname === '/rest/v1/stock_movements') return Response.json([{ order_id: 'o1', cost: 1900 }]);
    if (url.pathname === '/rest/v1/products') return Response.json([]);
    throw new Error(`unexpected ${url}`);
  };
  const handler = createMetaAdsHandler({ fetchImpl, env: token ? { META_ADS_TOKEN: token, META_APP_SECRET: 'secret' } : {}, now: () => new Date('2026-12-13T12:00:00Z') });
  return { calls, handler };
}

async function call(handler, { headers = { authorization }, method = 'POST', body = { from: '2026-12-13', to: '2026-12-13' } } = {}) {
  const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(text) { this.body = JSON.parse(text); } };
  await handler({ method, headers, body }, res);
  return res;
}

test('the API answers admins only, before touching Meta', async () => {
  const anon = fixture();
  assert.equal((await call(anon.handler, { headers: {} })).statusCode, 401);
  const staff = fixture({ admin: false });
  const res = await call(staff.handler);
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.code, 'ADMIN_REQUIRED');
  assert.ok(!staff.calls.some(c => c.url.hostname === 'graph.facebook.com'));
  assert.equal((await call(fixture().handler, { method: 'GET' })).statusCode, 405);
});

test('without a token the page is told to connect Meta', async () => {
  const res = await call(fixture({ token: '' }).handler);
  assert.equal(res.statusCode, 503);
  assert.equal(res.body.code, 'META_NOT_CONFIGURED');
});

test('the token travels in a header with appsecret_proof, never in the response', async () => {
  const { calls, handler } = fixture();
  const res = await call(handler);
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['Cache-Control'], 'private, no-store');
  const meta = calls.filter(c => c.url.hostname === 'graph.facebook.com');
  assert.equal(meta.length, 3);
  for (const c of meta) {
    assert.equal(c.init.headers.Authorization, 'Bearer meta-token');
    assert.equal(c.url.searchParams.has('access_token'), false);
    assert.match(c.url.searchParams.get('appsecret_proof'), /^[0-9a-f]{64}$/);
    assert.match(c.url.pathname, /^\/v\d+\.0\/act_1512959780025195\//);
  }
  assert.doesNotMatch(JSON.stringify(res.body), /meta-token/);
  const store = calls.filter(c => c.url.pathname.startsWith('/rest/v1/') && !c.url.pathname.includes('/rpc/'));
  assert.ok(store.every(c => c.init.headers.Authorization === authorization), 'store reads use the admin session');
  const lador = res.body.campaigns[0];
  assert.equal(lador.dailyBudget, 350);
  assert.equal(lador.store.orders, 1);
  assert.equal(lador.netProfit, 2650 - 1900 - 300);
  assert.equal(res.body.total.roas.toFixed(2), '8.83');
});

test('an expired token and a missing permission come back as clear codes', async () => {
  assert.equal((await call(fixture({ metaError: { code: 190, message: 'private' } }).handler)).body.code, 'META_TOKEN_INVALID');
  assert.equal((await call(fixture({ metaError: { code: 200 } }).handler)).body.code, 'META_PERMISSION');
  assert.equal((await call(fixture({ metaError: { code: 17 } }).handler)).body.code, 'META_RATE_LIMIT');
});
