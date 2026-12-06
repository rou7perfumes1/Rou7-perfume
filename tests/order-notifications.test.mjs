import assert from 'node:assert/strict';
import { createECDH, createHmac, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import webPush from 'web-push';
import constants from '../constants.js';
import customerAccountsHandler from '../api/customer-accounts.mjs';
import { createOrderNotificationHandler } from '../api/order-notifications.mjs';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const secret = 'a'.repeat(64);
const orderNumber = 'RO-C5C21DCC00';
const signedOrder = {
  action: 'order-created', orderNumber,
  signature: createHmac('sha256', secret).update(orderNumber).digest('hex'),
};
const authorized = 'Bearer example-mfa-admin-session';
const device = createECDH('prime256v1');
const subscription = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/test-device',
  keys: { p256dh: device.generateKeys().toString('base64url'), auth: randomBytes(16).toString('base64url') },
};
const applicationServer = createECDH('prime256v1');
const pushPublicKey = applicationServer.generateKeys().toString('base64url');
const env = {
  BOSTA_API_KEY: 'test',
  ORDER_NOTIFICATION_SECRET: secret,
  ORDER_PUSH_PUBLIC_KEY: pushPublicKey,
  ORDER_PUSH_PRIVATE_KEY: Buffer.from(applicationServer.getPrivateKey('hex').padStart(64, '0'), 'hex').toString('base64url'),
  WHATSAPP_ACCESS_TOKEN: 'mock-meta-token',
  WHATSAPP_PHONE_NUMBER_ID: '1234567890',
  WHATSAPP_ORDER_TEMPLATE: 'rou7_order_confirmation',
};

function fixture({ admin = true, whatsappFailure = false, consent = true } = {}) {
  const calls = [];
  let claimed = false;
  const fetchImpl = async (url, request) => {
    const body = typeof request.body === 'string' ? JSON.parse(request.body) : request.body;
    calls.push({ url, body, headers: request.headers });
    if (url.endsWith('/is_rooh_admin')) return Response.json(admin);
    if (url.endsWith('/rooh_save_order_push')) return Response.json(true);
    if (url.endsWith('/rooh_claim_order_notifications')) {
      if (claimed) return Response.json(null);
      claimed = true;
      return Response.json({
        subscriptions: [{ ...subscription, language: 'ar' }],
        whatsapp: consent ? { phone: '01000000000', language: 'ar', amount: 1100 } : null,
      });
    }
    if (url.startsWith('https://graph.facebook.com/')) {
      if (whatsappFailure) throw new Error('Private upstream timeout');
      return Response.json({ messages: [{ id: 'wamid.test' }] });
    }
    if (url.endsWith('/rooh_finish_order_whatsapp')) return Response.json(true);
    if (url === subscription.endpoint) return new Response(null, { status: 201 });
    throw new Error('Unexpected outbound request');
  };
  const handler = createOrderNotificationHandler({ env, fetchImpl });
  async function run(body, authorization, method = 'POST') {
    const res = { setHeader() {}, end(data) { this.body = JSON.parse(data); } };
    await handler({ method, body, headers: { authorization } }, res);
    return res;
  }
  return { run, calls };
}

test('a signed saved-order event sends encrypted device push and one WhatsApp confirmation', async () => {
  const service = fixture();
  assert.equal((await service.run(signedOrder)).statusCode, 200);
  assert.equal((await service.run(signedOrder)).statusCode, 200);
  const meta = service.calls.filter(call => call.url.startsWith('https://graph.facebook.com/'));
  assert.equal(meta.length, 1);
  assert.equal(meta[0].headers.Authorization, 'Bearer mock-meta-token');
  assert.deepEqual(meta[0].body, {
    messaging_product: 'whatsapp', to: '201000000000', type: 'template',
    template: {
      name: 'rou7_order_confirmation', language: { code: 'ar' },
      components: [{ type: 'body', parameters: [
        { type: 'text', text: orderNumber }, { type: 'text', text: '1100.00' },
      ] }],
    },
  });
  const pushes = service.calls.filter(call => call.url === subscription.endpoint);
  assert.equal(pushes.length, 1);
  assert.ok(Buffer.isBuffer(pushes[0].body));
  assert.equal(pushes[0].headers['Content-Encoding'], 'aes128gcm');
  assert.equal(service.calls.find(call => call.url.endsWith('/rooh_finish_order_whatsapp')).body.p_state, 'accepted');
});

test('order push works independently of customer consent or WhatsApp availability', async () => {
  const withoutConsent = fixture({ consent: false });
  assert.equal((await withoutConsent.run(signedOrder)).statusCode, 200);
  assert.ok(withoutConsent.calls.some(call => call.url === subscription.endpoint));
  assert.equal(withoutConsent.calls.some(call => call.url.startsWith('https://graph.facebook.com/')), false);
  const failed = fixture({ whatsappFailure: true });
  assert.equal((await failed.run(signedOrder)).statusCode, 200);
  assert.ok(failed.calls.some(call => call.url === subscription.endpoint));
  assert.equal(failed.calls.find(call => call.url.endsWith('/rooh_finish_order_whatsapp')).body.p_state, 'needs_review');
});

test('notifications require a signed order event or authenticated administrator registration', async () => {
  const service = fixture({ admin: false });
  assert.equal((await service.run({ ...signedOrder, signature: 'b'.repeat(64) })).statusCode, 403);
  assert.equal((await service.run({ action: 'subscribe', subscription })).statusCode, 401);
  assert.equal((await service.run({ action: 'subscribe', subscription }, authorized)).statusCode, 403);
  assert.ok(service.calls.every(call => call.url.endsWith('/is_rooh_admin')));
  const allowed = fixture();
  assert.equal((await allowed.run({ action: 'subscribe', subscription }, authorized)).statusCode, 200);
  assert.equal(allowed.calls.find(call => call.url.endsWith('/rooh_save_order_push')).body.p_endpoint, subscription.endpoint);
  const settings = await allowed.run(null, undefined, 'GET');
  assert.deepEqual(settings.body, { whatsapp: true });
});

function customerFixture({
  admin = false,
  userStatus = 200,
  user = { id: '11111111-1111-4111-8111-111111111111', email: 'shopper@example.test', email_confirmed_at: '2026-01-01T00:00:00Z', app_metadata: {} },
  targets = [],
  endpointStatuses = {},
  envOverrides = {},
  welcomePushThrows = false,
} = {}) {
  const calls = [];
  const pushedPayloads = [];
  const fetchImpl = async (url, request = {}) => {
    const body = typeof request.body === 'string' ? JSON.parse(request.body) : request.body;
    calls.push({ url, method: request.method || 'GET', body, headers: request.headers || {} });
    if (url === `${constants.SUPABASE_URL}/auth/v1/user`) {
      if (userStatus !== 200) return new Response(JSON.stringify({ message: 'Invalid JWT' }), { status: userStatus });
      return Response.json(user);
    }
    if (url.endsWith('/is_rooh_admin')) return Response.json(admin);
    if (url.endsWith('/rooh_save_customer_push')) return Response.json(true);
    if (url.endsWith('/rooh_remove_customer_push')) return Response.json(true);
    if (url.endsWith('/rooh_get_customer_push_targets')) return Response.json(targets);
    if (url.endsWith('/rooh_purge_stale_customer_push')) return Response.json(Array.isArray(body?.p_endpoints) ? body.p_endpoints.length : 0);
    if (welcomePushThrows && url === subscription.endpoint) throw new Error('Push endpoint timeout');
    if (Object.hasOwn(endpointStatuses, url)) return new Response(null, { status: endpointStatuses[url] });
    if (url === subscription.endpoint) return new Response(null, { status: 201 });
    throw new Error(`Unexpected outbound request: ${url}`);
  };
  const pushRequest = (device, payload, options) => {
    pushedPayloads.push({ endpoint: device.endpoint, payload: JSON.parse(payload) });
    return webPush.generateRequestDetails(device, payload, options);
  };
  const handler = createOrderNotificationHandler({ env: { ...env, ...envOverrides }, fetchImpl, pushRequest });
  async function run(body, authorization, method = 'POST') {
    const res = { statusCode: 0, headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(data) { this.body = JSON.parse(data); } };
    await handler({ method, body, headers: { authorization } }, res);
    return res;
  }
  return { run, calls, pushedPayloads };
}

test('customer-accounts capability endpoint reports auth and push flags cleanly', () => {
  const keys = ['CUSTOMER_ACCOUNTS_ENABLED', 'CUSTOMER_GOOGLE_AUTH_ENABLED', 'CUSTOMER_EMAIL_AUTH_ENABLED', 'ORDER_NOTIFICATION_SECRET', 'ORDER_PUSH_PUBLIC_KEY', 'ORDER_PUSH_PRIVATE_KEY'];
  const backup = Object.fromEntries(keys.map(k => [k, process.env[k]]));
  const runGet = (method = 'GET') => {
    const res = { statusCode: 0, headers: {}, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end(data) { this.body = JSON.parse(data); } };
    customerAccountsHandler({ method }, res);
    return res;
  };
  try {
    process.env.CUSTOMER_ACCOUNTS_ENABLED = 'true';
    delete process.env.CUSTOMER_GOOGLE_AUTH_ENABLED;
    process.env.CUSTOMER_EMAIL_AUTH_ENABLED = 'true';
    process.env.ORDER_NOTIFICATION_SECRET = secret;
    process.env.ORDER_PUSH_PUBLIC_KEY = env.ORDER_PUSH_PUBLIC_KEY;
    process.env.ORDER_PUSH_PRIVATE_KEY = env.ORDER_PUSH_PRIVATE_KEY;
    const allEnabled = runGet();
    assert.equal(allEnabled.statusCode, 200);
    assert.deepEqual(allEnabled.body, { enabled: true, google: true, emailPassword: true, pushEnabled: true });

    process.env.CUSTOMER_GOOGLE_AUTH_ENABLED = 'false';
    process.env.CUSTOMER_EMAIL_AUTH_ENABLED = 'false';
    delete process.env.ORDER_NOTIFICATION_SECRET;
    const restricted = runGet();
    assert.deepEqual(restricted.body, { enabled: true, google: false, emailPassword: false, pushEnabled: false });

    // Malformed, padded, or wrong-length VAPID keys must report pushEnabled: false
    process.env.ORDER_NOTIFICATION_SECRET = secret;
    process.env.ORDER_PUSH_PUBLIC_KEY = `${env.ORDER_PUSH_PUBLIC_KEY.slice(0, -1)}=`;
    process.env.ORDER_PUSH_PRIVATE_KEY = env.ORDER_PUSH_PRIVATE_KEY;
    assert.equal(runGet().body.pushEnabled, false);

    process.env.ORDER_PUSH_PUBLIC_KEY = randomBytes(64).toString('base64url');
    assert.equal(runGet().body.pushEnabled, false);

    process.env.ORDER_PUSH_PUBLIC_KEY = env.ORDER_PUSH_PUBLIC_KEY;
    process.env.ORDER_PUSH_PRIVATE_KEY = randomBytes(31).toString('base64url');
    assert.equal(runGet().body.pushEnabled, false);

    process.env.ORDER_PUSH_PUBLIC_KEY = 'not-a-valid-vapid-key';
    process.env.ORDER_PUSH_PRIVATE_KEY = 'still-invalid';
    assert.equal(runGet().body.pushEnabled, false);

    process.env.ORDER_PUSH_PUBLIC_KEY = ` ${env.ORDER_PUSH_PUBLIC_KEY} `;
    process.env.ORDER_PUSH_PRIVATE_KEY = ` ${env.ORDER_PUSH_PRIVATE_KEY} `;
    assert.equal(runGet().body.pushEnabled, true);

    assert.equal(runGet('POST').statusCode, 405);
  } finally {
    for (const k of keys) {
      if (backup[k] === undefined) delete process.env[k];
      else process.env[k] = backup[k];
    }
  }
});

test('customer push settings, subscribe, and unsubscribe require confirmed non-admin customer', async () => {
  const customerJwt = 'Bearer customer-valid-session-jwt-token';
  const adminJwt = 'Bearer admin-session-jwt-token-in-customer-endpoint';

  // 401 without Authorization or invalid JWT
  const noAuth = customerFixture();
  assert.equal((await noAuth.run({ action: 'customer-settings' })).statusCode, 401);
  assert.equal((await noAuth.run({ action: 'customer-subscribe', subscription })).statusCode, 401);
  assert.equal((await noAuth.run({ action: 'customer-unsubscribe', endpoint: subscription.endpoint })).statusCode, 401);

  const expired = customerFixture({ userStatus: 401 });
  assert.equal((await expired.run({ action: 'customer-settings' }, customerJwt)).statusCode, 401);

  // 403 for admin JWT or unconfirmed email
  const adminUser = customerFixture({
    user: { id: 'admin-1', email_confirmed_at: '2026-01-01T00:00:00Z', app_metadata: { roles: ['Admin'] } },
  });
  assert.equal((await adminUser.run({ action: 'customer-settings' }, adminJwt)).statusCode, 403);
  assert.equal((await adminUser.run({ action: 'customer-subscribe', subscription }, adminJwt)).statusCode, 403);
  assert.equal((await adminUser.run({ action: 'customer-unsubscribe', endpoint: subscription.endpoint }, adminJwt)).statusCode, 403);
  assert.equal(adminUser.calls.some(c => c.url.includes('rooh_save_customer_push') || c.url.includes('rooh_remove_customer_push')), false);

  const unconfirmed = customerFixture({
    user: { id: 'unconfirmed-1', email_confirmed_at: null, app_metadata: {} },
  });
  assert.equal((await unconfirmed.run({ action: 'customer-subscribe', subscription }, customerJwt)).statusCode, 403);

  // 200 for verified customer saving/removing device via customer RPCs
  const unconfigured = customerFixture({ envOverrides: { ORDER_PUSH_PUBLIC_KEY: '', ORDER_PUSH_PRIVATE_KEY: '' } });
  const unconfSettings = await unconfigured.run({ action: 'customer-settings' }, customerJwt);
  assert.equal(unconfSettings.statusCode, 200);
  assert.deepEqual(unconfSettings.body, { enabled: false, publicKey: '' });

  const paddedVapid = customerFixture({
    envOverrides: { ORDER_PUSH_PUBLIC_KEY: `${env.ORDER_PUSH_PUBLIC_KEY.slice(0, -1)}=` },
  });
  const paddedSettings = await paddedVapid.run({ action: 'customer-settings' }, customerJwt);
  assert.equal(paddedSettings.statusCode, 200);
  assert.deepEqual(paddedSettings.body, { enabled: false, publicKey: '' });

  const allowed = customerFixture();
  const settings = await allowed.run({ action: 'customer-settings' }, customerJwt);
  assert.equal(settings.statusCode, 200);
  assert.deepEqual(settings.body, { enabled: true, publicKey: pushPublicKey });
  const authCall = allowed.calls.find(c => c.url === `${constants.SUPABASE_URL}/auth/v1/user`);
  assert.equal(authCall.headers.apikey, constants.SUPABASE_ANON);
  assert.equal(authCall.headers.Authorization, customerJwt);

  const subRes = await allowed.run({ action: 'customer-subscribe', subscription, language: 'en' }, customerJwt);
  assert.equal(subRes.statusCode, 200);
  assert.deepEqual(subRes.body, { ok: true, testAccepted: true });
  const saveRpc = allowed.calls.find(c => c.url.endsWith('/rooh_save_customer_push'));
  assert.equal(saveRpc.headers.Authorization, customerJwt);
  assert.deepEqual(saveRpc.body, {
    p_endpoint: subscription.endpoint,
    p_keys: subscription.keys,
    p_language: 'en',
  });
  assert.equal(allowed.pushedPayloads[0].payload.url, '/account.html#messages');

  // Welcome push failure still returns 200 with testAccepted: false
  const pushFails = customerFixture({ welcomePushThrows: true });
  const subFailRes = await pushFails.run({ action: 'customer-subscribe', subscription, language: 'ar' }, customerJwt);
  assert.equal(subFailRes.statusCode, 200);
  assert.deepEqual(subFailRes.body, { ok: true, testAccepted: false });

  // Unsubscribe calls rooh_remove_customer_push with caller JWT
  const unsubRes = await allowed.run({ action: 'customer-unsubscribe', endpoint: subscription.endpoint }, customerJwt);
  assert.equal(unsubRes.statusCode, 200);
  assert.deepEqual(unsubRes.body, { ok: true });
  const removeRpc = allowed.calls.find(c => c.url.endsWith('/rooh_remove_customer_push'));
  assert.equal(removeRpc.headers.Authorization, customerJwt);
  assert.deepEqual(removeRpc.body, { p_endpoint: subscription.endpoint });
});

test('customer-notify requires admin AAL2 and secret, fans out Web Push with safe URL, and purges 410 endpoints', async () => {
  const userId = '11111111-1111-4111-8111-111111111111';
  const payload = { action: 'customer-notify', userId, title: 'تحديث طلبك', body: 'تم شحن طلبك', url: '/account.html#messages' };

  // 401 without auth
  const noAuth = customerFixture({ admin: true });
  assert.equal((await noAuth.run(payload)).statusCode, 401);

  // 403 when admin=false
  const nonAdmin = customerFixture({ admin: false });
  assert.equal((await nonAdmin.run(payload, authorized)).statusCode, 403);
  assert.equal(nonAdmin.calls.some(c => c.url.endsWith('/rooh_get_customer_push_targets')), false);

  // 503 when notificationSecret missing
  const noSecret = customerFixture({ admin: true, envOverrides: { ORDER_NOTIFICATION_SECRET: '' } });
  assert.equal((await noSecret.run(payload, authorized)).statusCode, 503);

  // 200 sends encrypted push with url:'/account.html#messages' and purges 410 gone endpoint
  const goneDevice = createECDH('prime256v1');
  const goneSubscription = {
    endpoint: 'https://fcm.googleapis.com/fcm/send/gone-device',
    keys: { p256dh: goneDevice.generateKeys().toString('base64url'), auth: randomBytes(16).toString('base64url') },
    language: 'ar',
  };
  const service = customerFixture({
    admin: true,
    targets: [{ ...subscription, language: 'ar' }, goneSubscription],
    endpointStatuses: {
      [subscription.endpoint]: 201,
      [goneSubscription.endpoint]: 410,
    },
  });
  const res = await service.run({ ...payload, url: 'https://evil.test/phish' }, authorized);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.sent, 1);
  assert.equal(res.body.purged, 1);

  const targetsCall = service.calls.find(c => c.url.endsWith('/rooh_get_customer_push_targets'));
  assert.equal(targetsCall.headers.Authorization, authorized);
  assert.deepEqual(targetsCall.body, { p_secret: secret, p_user_id: userId, p_broadcast: false });

  assert.equal(service.pushedPayloads.length, 2);
  for (const item of service.pushedPayloads) {
    assert.equal(item.payload.url, '/account.html#messages');
    assert.equal(item.payload.title, 'تحديث طلبك');
    assert.equal(item.payload.body, 'تم شحن طلبك');
  }
  const pushReq = service.calls.find(c => c.url === subscription.endpoint);
  assert.ok(Buffer.isBuffer(pushReq.body));
  assert.equal(pushReq.headers['Content-Encoding'], 'aes128gcm');

  const purgeCall = service.calls.find(c => c.url.endsWith('/rooh_purge_stale_customer_push'));
  assert.equal(purgeCall.headers.Authorization, authorized);
  assert.deepEqual(purgeCall.body, { p_secret: secret, p_endpoints: [goneSubscription.endpoint] });

  // Broadcast passes p_user_id: null and p_broadcast: true and preserves safe /account.html#orders URL
  const broadcastService = customerFixture({
    admin: true,
    targets: [{ ...subscription, language: 'en' }],
    endpointStatuses: { [subscription.endpoint]: 201 },
  });
  const broadcastRes = await broadcastService.run({
    action: 'customer-notify', broadcast: true, title: 'Promo', body: 'New collection', url: '/account.html#orders',
  }, authorized);
  assert.equal(broadcastRes.statusCode, 200);
  assert.deepEqual(broadcastService.calls.find(c => c.url.endsWith('/rooh_get_customer_push_targets')).body, {
    p_secret: secret, p_user_id: null, p_broadcast: true,
  });
  assert.equal(broadcastService.pushedPayloads[0].payload.url, '/account.html#orders');
});

test('customer-notify returns 200 with purged: 0 when stale endpoint purge fails after push delivery', async t => {
  const warnMock = t.mock.method(console, 'warn', () => {});
  const goneDevice = createECDH('prime256v1');
  const goneSubscription = {
    endpoint: 'https://fcm.googleapis.com/fcm/send/gone-purge-fail',
    keys: { p256dh: goneDevice.generateKeys().toString('base64url'), auth: randomBytes(16).toString('base64url') },
    language: 'ar',
  };
  const fetchImpl = async (url) => {
    if (url.endsWith('/is_rooh_admin')) return Response.json(true);
    if (url.endsWith('/rooh_get_customer_push_targets')) {
      return Response.json([{ ...subscription, language: 'ar' }, goneSubscription]);
    }
    if (url === subscription.endpoint) return new Response(null, { status: 201 });
    if (url === goneSubscription.endpoint) return new Response(null, { status: 410 });
    if (url.endsWith('/rooh_purge_stale_customer_push')) {
      return new Response(JSON.stringify({ message: 'Transient DB outage' }), { status: 503 });
    }
    throw new Error(`Unexpected outbound request: ${url}`);
  };
  const handler = createOrderNotificationHandler({ env, fetchImpl });
  const res = { statusCode: 0, headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(data) { this.body = JSON.parse(data); } };
  await handler({
    method: 'POST',
    body: { action: 'customer-notify', broadcast: true, title: 'Alert', body: 'Status update' },
    headers: { authorization: authorized },
  }, res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { ok: true, sent: 1, failed: 0, purged: 0 });
  assert.equal(warnMock.mock.callCount(), 1);
});

test('service worker notificationclick allowlists only safe same-origin pages', async () => {
  const swCode = fs.readFileSync(path.join(ROOT_DIR, 'order-notification-sw.js'), 'utf8');
  const listeners = new Map();
  const shown = [];
  const opened = [];
  const navigated = [];
  const focused = [];
  let openTabs = [];

  vm.runInNewContext(swCode, {
    URL,
    self: {
      location: { origin: 'https://rou7.test' },
      registration: {
        showNotification: async (title, opts) => shown.push({ title, opts }),
      },
      addEventListener: (event, fn) => listeners.set(event, fn),
    },
    clients: {
      matchAll: async () => openTabs,
      openWindow: async href => opened.push(href),
    },
  });

  // 1) push stores safe url in notification.data and blocks evil URL
  let pending;
  listeners.get('push')({
    data: { json: () => ({ title: 'Hi', body: 'Msg', url: '/account.html#messages' }) },
    waitUntil: p => { pending = p; },
  });
  await pending;
  assert.equal(shown[0].opts.data?.url, '/account.html#messages');

  listeners.get('push')({
    data: { json: () => ({ title: 'Evil', body: 'Msg', url: 'https://evil.test' }) },
    waitUntil: p => { pending = p; },
  });
  await pending;
  assert.equal(shown[1].opts.data?.url, '/admin.html#orders');

  // 2) notificationclick with evil URL falls back to '/admin.html#orders'
  listeners.get('notificationclick')({
    notification: { close() {}, data: { url: 'https://evil.test' } },
    waitUntil: p => { pending = p; },
  });
  await pending;
  assert.equal(opened.at(-1), 'https://rou7.test/admin.html#orders');

  // 3) notificationclick with '/account.html#messages' opens '/account.html#messages'
  listeners.get('notificationclick')({
    notification: { close() {}, data: { url: '/account.html#messages' } },
    waitUntil: p => { pending = p; },
  });
  await pending;
  assert.equal(opened.at(-1), 'https://rou7.test/account.html#messages');

  // 4) existing same-origin tab navigates & focuses
  openTabs = [{
    url: 'https://rou7.test/account.html',
    navigate: async href => navigated.push(href),
    focus: async () => focused.push('focused'),
  }];
  listeners.get('notificationclick')({
    notification: { close() {}, data: { url: '/account.html#orders' } },
    waitUntil: p => { pending = p; },
  });
  await pending;
  assert.equal(navigated.at(-1), 'https://rou7.test/account.html#orders');
  assert.equal(focused.at(-1), 'focused');

  // 5) query + hash URLs are allowlisted while external query/URL payloads remain blocked
  listeners.get('push')({
    data: { json: () => ({ title: 'QueryHash', body: 'Msg', url: '/account.html?tab=orders#orders' }) },
    waitUntil: p => { pending = p; },
  });
  await pending;
  assert.equal(shown.at(-1).opts.data?.url, '/account.html?tab=orders#orders');

  listeners.get('push')({
    data: { json: () => ({ title: 'EvilQuery', body: 'Msg', url: '/account.html?next=https://evil.test' }) },
    waitUntil: p => { pending = p; },
  });
  await pending;
  assert.equal(shown.at(-1).opts.data?.url, '/admin.html#orders');

  // 6) navigate() failure on existing tab still calls focus()
  openTabs = [{
    url: 'https://rou7.test/account.html',
    navigate: async () => { throw new Error('Cannot navigate existing client'); },
    focus: async () => focused.push('focused-after-nav-error'),
  }];
  listeners.get('notificationclick')({
    notification: { close() {}, data: { url: '/account.html?tab=orders#orders' } },
    waitUntil: p => { pending = p; },
  });
  await pending;
  assert.equal(focused.at(-1), 'focused-after-nav-error');
});

test('account.webmanifest and vercel.json Realtime CSP are configured cleanly', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'account.webmanifest'), 'utf8'));
  assert.equal(manifest.id, '/account.html');
  assert.equal(manifest.start_url, '/account.html');
  assert.equal(manifest.scope, '/account.html');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.lang, 'ar');
  assert.equal(manifest.dir, 'rtl');
  assert.equal(manifest.theme_color, '#f9f3e7');
  assert.equal(manifest.background_color, '#faf3e6');
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length > 0);

  const vercel = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'vercel.json'), 'utf8'));
  const accountHeaders = vercel.headers.find(h => h.source === '/account.html')?.headers || [];
  const csp = accountHeaders.find(h => h.key === 'Content-Security-Policy')?.value || '';
  assert.match(csp, /connect-src 'self' https:\/\/qnqawxaktgbxewhwiikr\.supabase\.co wss:\/\/qnqawxaktgbxewhwiikr\.supabase\.co;/);
});
