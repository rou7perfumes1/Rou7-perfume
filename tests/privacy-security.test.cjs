'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');
const { createAdminAuth, SESSION_KEY } = require('../admin-auth.js');
const { fetchPublicCatalog, fetchPublicConfig, publishCatalogChanges, watchPublicUpdates } = require('../privacy-utils.js');
const { buildWhatsAppConfirmation } = require('../order-security.js');

const backend = 'https://db.example.test';

test('the public catalog stops at the public RPC when it is unavailable', async () => {
  const calls = [];
  const fetchImpl = async url => {
    calls.push(new URL(url).pathname);
    return { ok: false, status: 404 };
  };
  await assert.rejects(fetchPublicCatalog(backend, 'publishable', { fetchImpl }), /404/);
  assert.deepEqual(calls, ['/rest/v1/rpc/get_public_catalog']);
});

test('public storefront settings use only the allowlisted RPC', async () => {
  const calls = [];
  const fetchImpl = async url => {
    calls.push(new URL(url).pathname);
    return { ok: false, status: 404 };
  };
  await assert.rejects(fetchPublicConfig(backend, 'publishable', '__system_brands__', { fetchImpl }), /404/);
  await assert.rejects(fetchPublicConfig(backend, 'publishable', '__system_orders_meta__', { fetchImpl }), /Forbidden/);
  assert.deepEqual(calls, ['/rest/v1/rpc/get_public_config']);
});

test('a storefront tab rereads the saved areas without receiving admin data', async () => {
  const browser = new EventTarget();
  browser.document = new EventTarget();
  const refreshed = [];
  watchPublicUpdates({
    catalog: () => refreshed.push('catalog'),
    announcements: () => refreshed.push('announcements'),
    brands: () => refreshed.push('brands'),
  }, browser);
  let message;
  publishCatalogChanges([{ name: 'Test perfume', cost_price: 100 }, { name: '__system_brands__', notes: 'private' }], {
    setItem(key, newValue) { message = { key, newValue }; },
  });
  assert.deepEqual(Object.keys(JSON.parse(message.newValue)).sort(), ['scopes', 'stamp']);
  browser.dispatchEvent(Object.assign(new Event('storage'), message));
  await new Promise(setImmediate);
  assert.deepEqual(refreshed, ['catalog', 'brands']);
});

test('a refresh completing after sign-out cannot restore the admin session', async () => {
  const entries = new Map();
  const storage = {
    getItem: key => entries.get(key),
    setItem: (key, value) => entries.set(key, value),
    removeItem: key => entries.delete(key),
  };
  const user = { id: 'owner', app_metadata: { role: 'admin' } };
  let completeRefresh;
  const refresh = new Promise(resolve => { completeRefresh = resolve; });
  const auth = createAdminAuth({
    supabaseUrl: backend,
    supabaseAnon: 'publishable',
    storage,
    nowMs: () => 1700000000000,
    fetchImpl: async url => {
      if (url.includes('grant_type=refresh_token')) return refresh;
      if (url.endsWith('/auth/v1/user')) return { ok: true, json: async () => user };
      if (new URL(url).pathname === '/auth/v1/logout') return { ok: true };
      throw new Error('Unexpected authentication request');
    },
  });
  storage.setItem(SESSION_KEY, JSON.stringify({
    access_token: 'old-token', refresh_token: 'old-refresh', expires_at: 1699999999, user,
  }));
  const pendingToken = auth.getValidAccessToken();
  const rejected = assert.rejects(pendingToken, { code: 'SESSION_CHANGED' });
  await auth.signOut();
  completeRefresh({
    ok: true,
    json: async () => ({ access_token: 'renewed-token', expires_in: 3600 }),
  });
  await rejected;
  assert.equal(auth.getCurrentSession(), null);
  assert.equal(entries.has(SESSION_KEY), false);
});

test('an admin request does not receive authorization after sign-out', async () => {
  const user = { id: 'owner', app_metadata: { role: 'admin' } };
  const auth = createAdminAuth({
    supabaseUrl: backend,
    supabaseAnon: 'publishable',
    storage: null,
    fetchImpl: async url => {
      if (url.includes('grant_type=password')) {
        return { ok: true, json: async () => ({ access_token: 'test-token', expires_in: 3600 }) };
      }
      if (url.endsWith('/auth/v1/user')) return { ok: true, json: async () => user };
      if (new URL(url).pathname === '/auth/v1/logout') return { ok: true };
      throw new Error('Unexpected authentication request');
    },
  });
  await auth.signInWithPassword('owner@example.test', 'fixture-password');
  const pendingHeaders = auth.getAuthHeaders();
  const rejected = assert.rejects(pendingHeaders, { code: 'SESSION_CHANGED' });
  await auth.signOut();
  await rejected;
});

test('an enrolled administrator needs a verified code before using any admin API', async () => {
  const firstFactor = '00000000-0000-4000-8000-000000000001';
  const user = {
    id: 'owner',
    app_metadata: { role: 'admin' },
    factors: [
      { id: firstFactor, status: 'verified', factor_type: 'totp' },
      { id: 'unverified', status: 'unverified', factor_type: 'totp' },
    ],
  };
  const calls = [];
  const token = aal => 'header.' + Buffer.from(JSON.stringify({ aal })).toString('base64url') + '.signature';
  const auth = createAdminAuth({
    supabaseUrl: backend,
    supabaseAnon: 'publishable',
    storage: null,
    fetchImpl: async (url, options) => {
      const route = new URL(url);
      calls.push({ path: route.pathname, body: JSON.parse(options.body || 'null') });
      if (route.searchParams.get('grant_type') === 'password') {
        return { ok: true, json: async () => ({ access_token: token('aal1'), refresh_token: 'first-refresh', expires_in: 3600 }) };
      }
      if (route.pathname === '/auth/v1/user') return { ok: true, json: async () => user };
      if (route.pathname.endsWith('/challenge')) return { ok: true, json: async () => ({ id: 'challenge' }) };
      if (route.pathname.endsWith('/verify')) {
        return { ok: true, json: async () => ({ access_token: token('aal2'), refresh_token: 'second-refresh', expires_in: 3600 }) };
      }
      throw new Error('Unexpected authentication request');
    },
  });
  const result = await auth.signInWithPassword('owner@example.test', 'fixture-password');
  assert.deepEqual(result.mfaFactors.map(factor => factor.id), [firstFactor]);
  assert.equal((await auth.restoreAndVerifySession()).authenticated, false);
  await assert.rejects(auth.getAuthHeaders(), { code: 'MFA_REQUIRED' });
  await assert.rejects(auth.verifyTotp(firstFactor, 'bad'), { code: 'INVALID_MFA_CODE' });
  const verified = await auth.verifyTotp(firstFactor, '123456');
  assert.equal(verified.user.id, user.id);
  assert.equal((await auth.getAuthHeaders()).Authorization, 'Bearer ' + token('aal2'));
  assert.deepEqual(calls.filter(call => call.path.endsWith('/verify'))[0].body, {
    challenge_id: 'challenge',
    code: '123456',
  });
});

test('analytics send only storefront activity to the store database', async () => {
  const calls = [];
  const browserCache = new Map([['rooh-traffic-events', '[{"ip":"private"}]']]);
  const source = fs.readFileSync(require.resolve('../analytics.js'), 'utf8');
  const location = new URL('https://store.example.test/index.html?page=checkout&extra=private');
  const session = new Map();
  const storage = map => ({
    getItem: key => map.get(key),
    setItem: (key, value) => map.set(key, value),
    removeItem: key => map.delete(key),
  });
  const window = { location, RoohConstants: { SUPABASE_URL: backend, SUPABASE_ANON: 'publishable' } };
  vm.runInNewContext(source, {
    window, location, URL, URLSearchParams,
    document: { readyState: 'loading', addEventListener() {}, title: 'checkout', referrer: 'https://ref.example/?extra=private' },
    navigator: { userAgent: 'private', language: 'en' },
    screen: { width: 800, height: 600 },
    localStorage: storage(browserCache),
    sessionStorage: storage(session),
    crypto: { randomUUID: () => 'test-session' },
    fetch: async (url, init) => {
      calls.push({ url, init });
      return { ok: false, status: 503 };
    },
    console: { warn() {} },
  });
  await window.RoohAnalytics.trackOrderPlaced(950, [{ id: 123, qty: 2, card_message: 'private', name: 'Test' }]);
  assert.deepEqual(calls.map(call => call.url), [backend + '/rest/v1/traffic_events']);
  const sent = JSON.parse(calls[0].init.body);
  assert.equal(sent.event_type, 'order_placed');
  assert.equal(sent.order_value, 950);
  assert.deepEqual(sent.items, [{ id: 123, qty: 2 }]);
  assert.equal(sent.path, '/index.html');
  for (const field of ['ip', 'country', 'city', 'region', 'isp', 'url', 'referrer', 'userAgent', 'language', 'screenWidth', 'screenHeight', 'order_id']) {
    assert.equal(Object.hasOwn(sent, field), false, field);
  }
  // Visit detail: the referring site (no path or query), a device class, and a random browser id.
  assert.deepEqual({ source: sent.source, campaign: sent.campaign, device: sent.device, is_returning: sent.is_returning },
    { source: 'other', campaign: 'ref.example', device: 'tablet', is_returning: false });
  // The old event cache is gone; the only thing kept in the browser is that random id.
  assert.deepEqual([...browserCache.keys()], ['rooh-visitor']);
  assert.match(browserCache.get('rooh-visitor'), /^v_test-session$/);
  assert.equal(sent.visitor_id, browserCache.get('rooh-visitor'));
});

test('WhatsApp confirmation contains the order reference for each language', () => {
  assert.equal(buildWhatsAppConfirmation('RO-123456', 'en'), 'Hello Rou7, I would like to confirm order #RO-123456.');
  assert.equal(buildWhatsAppConfirmation('RO-123456', 'ar'), 'مرحباً رُوح، أود تأكيد طلبي رقم #RO-123456.');
});

test('supabase/traffic-events.sql defines all storefront and admin analytics columns with anon insert-only RLS', () => {
  const path = require('node:path');
  const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'traffic-events.sql'), 'utf8');
  for (const col of ['event_type', 'session_id', '"timestamp"', 'path', 'product_id', 'product_name', 'product_price', 'price', 'quantity', 'cart_value', 'item_count', 'order_value', 'items']) {
    assert.ok(sql.includes(col), `traffic-events.sql must include ${col}`);
  }
  assert.match(sql, /enable row level security/i);
  assert.match(sql, /grant insert\s*\([\s\S]*?\)\s*on public\.traffic_events to anon/i);
  assert.doesNotMatch(sql, /grant\s+select\b[^;]*to\s+anon/i);
  assert.match(sql, /public\.is_rooh_admin\(\)/);
});
