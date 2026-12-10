import assert from 'node:assert/strict';
import { createECDH, createHash, createHmac, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import webPush from 'web-push';
import constants from '../constants.js';
import customerAccountsHandler from '../api/customer-accounts.mjs';
import { createOrderNotificationHandler } from '../api/order-notifications.mjs';
import * as notificationConfig from '../server/notification-config.mjs';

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
  assert.equal(shown[1].opts.data?.url, '/admin#orders');

  // 2) notificationclick with evil URL falls back to '/admin#orders'
  listeners.get('notificationclick')({
    notification: { close() {}, data: { url: 'https://evil.test' } },
    waitUntil: p => { pending = p; },
  });
  await pending;
  assert.equal(opened.at(-1), 'https://rou7.test/admin#orders');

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
  assert.equal(shown.at(-1).opts.data?.url, '/admin#orders');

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
  assert.equal(manifest.theme_color, '#DCE1DE');
  assert.equal(manifest.background_color, '#DCE1DE');
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length > 0);

  const vercel = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'vercel.json'), 'utf8'));
  const accountHeaders = vercel.headers.find(h => h.source === '/account.html')?.headers || [];
  const csp = accountHeaders.find(h => h.key === 'Content-Security-Policy')?.value || '';
  assert.match(csp, /connect-src 'self' https:\/\/qnqawxaktgbxewhwiikr\.supabase\.co wss:\/\/qnqawxaktgbxewhwiikr\.supabase\.co;/);
});

const telegramToken = '123456789:ABCDEFGHIJKLMNOPQRSTUVWXYZ_12345';
const telegramChatId = '-1001234567890';
const envWithTelegram = {
  ...env,
  TELEGRAM_BOT_TOKEN: telegramToken,
  TELEGRAM_CHAT_ID: telegramChatId,
};

function signAdminEvent(eventType, eventId, subjectId, hmacSecret = secret) {
  return createHmac('sha256', hmacSecret).update(`${eventType}:${eventId}:${subjectId}`).digest('hex');
}

function adminAlertFixture({
  admin = true,
  envOverrides = {},
  order = undefined,
  consent = false,
  adminSubscriptions = [{ ...subscription, language: 'ar' }],
  myPushTargets = [{ ...subscription, language: 'ar' }],
  adminEventRow = null,
  endpointStatuses = {},
  telegramStatus = 200,
  telegramOk = true,
  telegramResponse = null,
  telegramThrows = false,
} = {}) {
  const calls = [];
  const pushedPayloads = [];
  let orderClaimed = false;
  let eventClaimed = false;
  const fetchImpl = async (url, request = {}) => {
    const body = typeof request.body === 'string' ? JSON.parse(request.body) : request.body;
    calls.push({ url, method: request.method || 'GET', body, headers: request.headers || {} });
    if (url.endsWith('/is_rooh_admin')) return Response.json(admin);
    if (url.endsWith('/rooh_claim_order_notifications')) {
      if (orderClaimed) return Response.json(null);
      orderClaimed = true;
      return Response.json({
        subscriptions: adminSubscriptions,
        whatsapp: consent ? { phone: '01000000000', language: 'ar', amount: 1150 } : null,
        ...(order === undefined ? {} : { order }),
      });
    }
    if (url.endsWith('/rooh_finish_order_whatsapp')) return Response.json(true);
    if (url.startsWith('https://graph.facebook.com/')) return Response.json({ messages: [{ id: 'wamid.test' }] });
    if (url.endsWith('/rooh_claim_admin_alert_event')) {
      if (!adminEventRow || eventClaimed) return Response.json(null);
      eventClaimed = true;
      return Response.json(adminEventRow);
    }
    if (url.endsWith('/rooh_get_my_order_push_targets')) return Response.json(myPushTargets);
    if (url.endsWith('/rooh_expire_order_push')) return Response.json(null);
    if (url.startsWith('https://api.telegram.org/')) {
      if (telegramThrows) throw new Error(`Telegram fetch failed for https://api.telegram.org/bot${telegramToken}/sendMessage`);
      if (typeof telegramResponse === 'function') return telegramResponse();
      if (telegramStatus >= 300) return new Response(JSON.stringify({ ok: false }), { status: telegramStatus });
      return Response.json({ ok: telegramOk, result: { message_id: 99 } });
    }
    if (Object.hasOwn(endpointStatuses, url)) return new Response(null, { status: endpointStatuses[url] });
    if (url.startsWith('https://fcm.googleapis.com/')) return new Response(null, { status: 201 });
    throw new Error(`Unexpected outbound request: ${url}`);
  };
  const pushRequest = (targetDevice, payload, options) => {
    pushedPayloads.push({ endpoint: targetDevice.endpoint, payload: JSON.parse(payload) });
    return webPush.generateRequestDetails(targetDevice, payload, options);
  };
  const handler = createOrderNotificationHandler({
    env: { ...envWithTelegram, ...envOverrides },
    fetchImpl,
    pushRequest,
  });
  async function run(body, authorization, method = 'POST') {
    const res = { statusCode: 0, headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(data) { this.body = JSON.parse(data); } };
    await handler({ method, body, headers: { authorization } }, res);
    return res;
  }
  return { run, calls, pushedPayloads };
}

test('enriched order-created sends Shopify-style push payload with /admin#orders url and HTML-escaped Telegram message', async () => {
  const enDevice = createECDH('prime256v1');
  const enSubscription = {
    endpoint: 'https://fcm.googleapis.com/fcm/send/en-admin-device',
    keys: { p256dh: enDevice.generateKeys().toString('base64url'), auth: randomBytes(16).toString('base64url') },
    language: 'en',
  };
  const richOrder = {
    order_number: orderNumber,
    customer_name: '<script>alert("xss")</script> & Karim',
    phone: '01012345678',
    address: '12 Nile "Corniche" <Suite 4> & Maadi',
    total: 1050,
    shipping_fee: 100,
    is_registered_customer: true,
    items: [
      { name: 'عود <ملكي>', latin: 'Royal & "Oud"', selectedSize: '50ml', qty: 2, price: 525, is_custom_box: false, box_items: null },
      { name: 'بوكس خاص', latin: 'Custom Box', qty: 1, price: 0, is_custom_box: true, box_items: ['<b>Sandalwood</b>', 'Amber & "Musk"'] },
    ],
    created_at: '2026-12-06T20:00:00Z',
  };

  const service = adminAlertFixture({
    order: richOrder,
    adminSubscriptions: [{ ...subscription, language: 'ar' }, enSubscription],
  });
  const res = await service.run(signedOrder);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { ok: true });

  // Web Push checks (ar + en)
  assert.equal(service.pushedPayloads.length, 2);
  const arPush = service.pushedPayloads.find(p => p.endpoint === subscription.endpoint).payload;
  const enPush = service.pushedPayloads.find(p => p.endpoint === enSubscription.endpoint).payload;
  assert.equal(arPush.url, '/admin#orders');
  assert.equal(enPush.url, '/admin#orders');
  assert.equal(arPush.tag, orderNumber);
  assert.equal(enPush.tag, orderNumber);
  assert.match(enPush.title, /RO-C5C21DCC00/);
  assert.match(enPush.title, /1,?150/);
  assert.match(enPush.body, /3 items/);
  assert.match(arPush.title, /RO-C5C21DCC00/);
  assert.match(arPush.title, /1,?150/);

  // Telegram receipt checks
  const tgCalls = service.calls.filter(c => c.url === `https://api.telegram.org/bot${telegramToken}/sendMessage`);
  assert.equal(tgCalls.length, 1);
  const tgBody = tgCalls[0].body;
  assert.equal(tgBody.chat_id, telegramChatId);
  assert.equal(tgBody.parse_mode, 'HTML');
  assert.equal(tgBody.disable_web_page_preview, true);
  assert.equal(tgBody.text.includes('<script>'), false);
  assert.equal(tgBody.text.includes('<b>Sandalwood</b>'), false);
  assert.ok(tgBody.text.includes('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt; &amp; Karim'));
  assert.ok(tgBody.text.includes('12 Nile &quot;Corniche&quot; &lt;Suite 4&gt; &amp; Maadi'));
  assert.ok(tgBody.text.includes('&lt;b&gt;Sandalwood&lt;/b&gt;'));
  assert.ok(tgBody.text.includes('Amber &amp; &quot;Musk&quot;'));
  assert.ok(tgBody.text.length <= 3500);

  // Oversized order payload is clamped <= 3500 chars without unescaped HTML
  const hugeOrder = {
    ...richOrder,
    address: '<>&"'.repeat(1200),
    items: Array.from({ length: 25 }, (_, i) => ({
      name: `عطر رقم ${i + 1} <script>${'&"<>'.repeat(60)}`,
      selectedSize: '100ml',
      qty: 1,
      price: 500,
    })),
  };
  const hugeService = adminAlertFixture({ order: hugeOrder });
  assert.equal((await hugeService.run(signedOrder)).statusCode, 200);
  const hugeTg = hugeService.calls.find(c => c.url.startsWith('https://api.telegram.org/'));
  assert.ok(hugeTg.body.text.length <= 3500);
  assert.equal(hugeTg.body.text.includes('<script>'), false);

  // Fallback when job.order is absent preserves legacy wording
  const legacyService = adminAlertFixture({
    order: undefined,
    adminSubscriptions: [{ ...subscription, language: 'ar' }, enSubscription],
  });
  assert.equal((await legacyService.run(signedOrder)).statusCode, 200);
  const legacyAr = legacyService.pushedPayloads.find(p => p.endpoint === subscription.endpoint).payload;
  const legacyEn = legacyService.pushedPayloads.find(p => p.endpoint === enSubscription.endpoint).payload;
  assert.equal(legacyAr.title, 'طلب جديد على رُوح');
  assert.equal(legacyAr.body, 'افتح الطلبات لمراجعة الأوردر.');
  assert.equal(legacyAr.url, '/admin#orders');
  assert.equal(legacyEn.title, 'New order from Rou7');
  assert.equal(legacyEn.body, 'Open Orders to view it.');
  assert.equal(legacyEn.url, '/admin#orders');

  // Whitespace-only item.name falls back to item.latin and sub-1 qty guards to 1
  const fallbackNameService = adminAlertFixture({
    order: {
      order_number: orderNumber,
      customer_name: 'Hana',
      phone: '01012345678',
      address: 'Giza',
      total: 400,
      shipping_fee: 0,
      is_registered_customer: false,
      items: [
        { name: '   ', latin: 'Velvet Oud', selectedSize: '50ml', qty: 0.5, price: 400 },
      ],
    },
    adminSubscriptions: [{ ...subscription, language: 'en' }],
  });
  assert.equal((await fallbackNameService.run(signedOrder)).statusCode, 200);
  const fallbackPush = fallbackNameService.pushedPayloads[0].payload;
  assert.match(fallbackPush.body, /1 item/);
  const fallbackTg = fallbackNameService.calls.find(c => c.url.startsWith('https://api.telegram.org/'));
  assert.ok(fallbackTg.body.text.includes('• Velvet Oud (50ml) × 1 — 400 ج.م'));
});

test('telegram misconfiguration or API outage isolates Web Push and WhatsApp cleanly', async t => {
  assert.equal(typeof notificationConfig.telegramConfig, 'function');
  assert.equal(notificationConfig.telegramConfig({}), null);
  assert.equal(notificationConfig.telegramConfig({
    TELEGRAM_BOT_TOKEN: telegramToken,
    TELEGRAM_CHAT_ID: telegramChatId,
  }), null);
  assert.equal(notificationConfig.telegramConfig({
    ORDER_NOTIFICATION_SECRET: secret,
    TELEGRAM_BOT_TOKEN: 'invalid-token',
    TELEGRAM_CHAT_ID: telegramChatId,
  }), null);
  assert.equal(notificationConfig.telegramConfig({
    ORDER_NOTIFICATION_SECRET: secret,
    TELEGRAM_BOT_TOKEN: telegramToken,
    TELEGRAM_CHAT_ID: '@mychannel',
  }), null);
  assert.deepEqual(notificationConfig.telegramConfig({
    ORDER_NOTIFICATION_SECRET: secret,
    TELEGRAM_BOT_TOKEN: ` ${telegramToken} `,
    TELEGRAM_CHAT_ID: ` ${telegramChatId} `,
  }), { token: telegramToken, chatId: telegramChatId });

  const order = {
    order_number: orderNumber,
    customer_name: 'Nadia',
    phone: '01000000000',
    address: 'Cairo',
    total: 1050,
    shipping_fee: 100,
    is_registered_customer: false,
    items: [{ name: 'Amber', selectedSize: '50ml', qty: 1, price: 1050 }],
  };

  // Malformed Telegram env skips Telegram completely while Push + WhatsApp succeed
  const misconfigured = adminAlertFixture({
    order,
    consent: true,
    envOverrides: { TELEGRAM_BOT_TOKEN: 'bad-token', TELEGRAM_CHAT_ID: '123' },
  });
  assert.equal((await misconfigured.run(signedOrder)).statusCode, 200);
  assert.equal(misconfigured.calls.some(c => c.url.startsWith('https://api.telegram.org/')), false);
  assert.equal(misconfigured.pushedPayloads.length, 1);
  assert.equal(misconfigured.calls.some(c => c.url.startsWith('https://graph.facebook.com/')), true);

  // Telegram 500 or network error isolates Web Push + WhatsApp
  t.mock.method(console, 'warn', () => {});
  const tg500 = adminAlertFixture({ order, consent: true, telegramStatus: 500 });
  const res500 = await tg500.run(signedOrder);
  assert.equal(res500.statusCode, 200);
  assert.deepEqual(res500.body, { ok: true });
  assert.equal(tg500.pushedPayloads.length, 1);
  assert.equal(tg500.calls.find(c => c.url.endsWith('/rooh_finish_order_whatsapp')).body.p_state, 'accepted');

  const tgTimeout = adminAlertFixture({ order, consent: true, telegramThrows: true });
  const resTimeout = await tgTimeout.run(signedOrder);
  assert.equal(resTimeout.statusCode, 200);
  assert.deepEqual(resTimeout.body, { ok: true });
  assert.equal(tgTimeout.pushedPayloads.length, 1);
  assert.equal(tgTimeout.calls.find(c => c.url.endsWith('/rooh_finish_order_whatsapp')).body.p_state, 'accepted');
});

test('admin-event verifies HMAC signature, delivers customer-signup/order-claimed/bosta-needs-review, purges 410 endpoints, and skips duplicates', async t => {
  const eventId = '22222222-2222-4222-8222-222222222222';
  const userId = '33333333-3333-4333-8333-333333333333';
  const validSignupReq = {
    action: 'admin-event',
    eventId,
    eventType: 'customer-signup',
    subjectId: userId,
    signature: signAdminEvent('customer-signup', eventId, userId),
  };

  // Validation failures return 403 INVALID_EVENT without hitting RPCs
  const invalidCheck = adminAlertFixture();
  assert.equal((await invalidCheck.run({ ...validSignupReq, eventId: 'not-a-uuid' })).statusCode, 403);
  assert.equal((await invalidCheck.run({ ...validSignupReq, eventType: 'newsletter-signup' })).statusCode, 403);
  assert.equal((await invalidCheck.run({ ...validSignupReq, subjectId: '   ' })).statusCode, 403);
  assert.equal((await invalidCheck.run({ ...validSignupReq, subjectId: 'x'.repeat(129) })).statusCode, 403);
  assert.equal((await invalidCheck.run({ ...validSignupReq, signature: 'f'.repeat(64) })).statusCode, 403);
  assert.equal((await invalidCheck.run({ action: 'admin-event', eventId, eventType: 'customer-signup', subjectId: userId })).statusCode, 403);
  assert.equal(invalidCheck.calls.length, 0);

  // customer-signup delivers to /admin#customers, escapes HTML, purges 410, and skips duplicate replay
  const goneDevice = createECDH('prime256v1');
  const goneSubscription = {
    endpoint: 'https://fcm.googleapis.com/fcm/send/admin-gone',
    keys: { p256dh: goneDevice.generateKeys().toString('base64url'), auth: randomBytes(16).toString('base64url') },
    language: 'en',
  };
  const signupService = adminAlertFixture({
    adminSubscriptions: [{ ...subscription, language: 'ar' }, goneSubscription],
    endpointStatuses: { [subscription.endpoint]: 201, [goneSubscription.endpoint]: 410 },
    adminEventRow: {
      event_id: eventId,
      event_type: 'customer-signup',
      subject_id: userId,
      payload: { email: 'vip<tag>@example.test', provider: 'google', confirmed_at: '2026-12-06T20:00:00Z' },
      subscriptions: [{ ...subscription, language: 'ar' }, goneSubscription],
    },
  });
  const firstSignup = await signupService.run(validSignupReq);
  assert.equal(firstSignup.statusCode, 200);
  assert.deepEqual(firstSignup.body, { ok: true });
  assert.equal(signupService.pushedPayloads.length, 2);
  for (const item of signupService.pushedPayloads) {
    assert.equal(item.payload.url, '/admin#customers');
  }
  const expireCall = signupService.calls.find(c => c.url.endsWith('/rooh_expire_order_push'));
  assert.deepEqual(expireCall.body, { p_secret: secret, p_endpoint: goneSubscription.endpoint });
  const signupTg = signupService.calls.find(c => c.url.startsWith('https://api.telegram.org/'));
  assert.equal(signupTg.body.parse_mode, 'HTML');
  assert.equal(signupTg.body.disable_web_page_preview, true);
  assert.ok(signupTg.body.text.includes('vip&lt;tag&gt;@example.test'));
  assert.ok(signupTg.body.text.includes('Google'));

  // Duplicate replay returns 200 { ok: true } no-op
  const replayRes = await signupService.run(validSignupReq);
  assert.equal(replayRes.statusCode, 200);
  assert.deepEqual(replayRes.body, { ok: true });
  assert.equal(signupService.pushedPayloads.length, 2);
  assert.equal(signupService.calls.filter(c => c.url.startsWith('https://api.telegram.org/')).length, 1);

  // order-claimed delivers to /admin#orders
  const claimEventId = '44444444-4444-4444-8444-444444444444';
  const claimService = adminAlertFixture({
    adminEventRow: {
      event_id: claimEventId,
      event_type: 'order-claimed',
      subject_id: orderNumber,
      payload: { order_number: orderNumber, email: 'buyer@example.test', customer_name: 'Omar <VIP>', total: 1200 },
      subscriptions: [{ ...subscription, language: 'en' }],
    },
  });
  const claimRes = await claimService.run({
    action: 'admin-event',
    eventId: claimEventId,
    eventType: 'order-claimed',
    subjectId: orderNumber,
    signature: signAdminEvent('order-claimed', claimEventId, orderNumber),
  });
  assert.equal(claimRes.statusCode, 200);
  assert.equal(claimService.pushedPayloads[0].payload.url, '/admin#orders');
  const claimTg = claimService.calls.find(c => c.url.startsWith('https://api.telegram.org/'));
  assert.ok(claimTg.body.text.includes('Omar &lt;VIP&gt;'));
  assert.ok(claimTg.body.text.includes(orderNumber));

  // bosta-needs-review (rejected + needs_review) delivers to /admin#orders even if Telegram errors
  t.mock.method(console, 'warn', () => {});
  const bostaEventId = '55555555-5555-4555-8555-555555555555';
  const bostaService = adminAlertFixture({
    adminEventRow: {
      event_id: bostaEventId,
      event_type: 'bosta-needs-review',
      subject_id: orderNumber,
      payload: { order_number: orderNumber, customer_name: 'Salma & Co', phone: '01099999999', total: 900, shipping_fee: 100, reason: 'rejected' },
      subscriptions: [{ ...subscription, language: 'ar' }],
    },
  });
  const bostaRes = await bostaService.run({
    action: 'admin-event',
    eventId: bostaEventId,
    eventType: 'bosta-needs-review',
    subjectId: orderNumber,
    signature: signAdminEvent('bosta-needs-review', bostaEventId, orderNumber),
  });
  assert.equal(bostaRes.statusCode, 200);
  assert.equal(bostaService.pushedPayloads[0].payload.url, '/admin#orders');
  const bostaTg = bostaService.calls.find(c => c.url.startsWith('https://api.telegram.org/'));
  assert.ok(bostaTg.body.text.includes('Salma &amp; Co'));
  assert.ok(bostaTg.body.text.includes('1,000'));

  const reviewEventId = '66666666-6666-4666-8666-666666666666';
  const reviewOutageService = adminAlertFixture({
    telegramStatus: 500,
    adminEventRow: {
      event_id: reviewEventId,
      event_type: 'bosta-needs-review',
      subject_id: orderNumber,
      payload: { order_number: orderNumber, customer_name: 'Laila', phone: '01122334455', total: 750, shipping_fee: 0, reason: 'needs_review' },
      subscriptions: [{ ...subscription, language: 'en' }],
    },
  });
  const reviewRes = await reviewOutageService.run({
    action: 'admin-event',
    eventId: reviewEventId,
    eventType: 'bosta-needs-review',
    subjectId: orderNumber,
    signature: signAdminEvent('bosta-needs-review', reviewEventId, orderNumber),
  });
  assert.equal(reviewRes.statusCode, 200);
  assert.equal(reviewOutageService.pushedPayloads.length, 1);
  assert.equal(reviewOutageService.pushedPayloads[0].payload.url, '/admin#orders');
  assert.match(reviewOutageService.pushedPayloads[0].payload.title, /needs review/);

  const blankProviderEventId = '77777777-7777-4777-8777-777777777777';
  const blankProviderService = adminAlertFixture({
    adminSubscriptions: [{ ...subscription, language: 'en' }],
    adminEventRow: {
      event_id: blankProviderEventId,
      event_type: 'customer-signup',
      subject_id: userId,
      payload: { email: 'blank@example.test', provider: '   ' },
      subscriptions: [{ ...subscription, language: 'en' }],
    },
  });
  assert.equal((await blankProviderService.run({
    action: 'admin-event',
    eventId: blankProviderEventId,
    eventType: 'customer-signup',
    subjectId: userId,
    signature: signAdminEvent('customer-signup', blankProviderEventId, userId),
  })).statusCode, 200);
  assert.equal(blankProviderService.pushedPayloads[0].payload.body, 'blank@example.test (Email)');
  const blankProviderTg = blankProviderService.calls.find(c => c.url.startsWith('https://api.telegram.org/'));
  assert.ok(blankProviderTg.body.text.includes('<b>طريقة التسجيل:</b> Email'));
});

test('settings reports telegramConfigured boolean and test-alert requires admin AAL2 without leaking secrets', async t => {
  // 401 & 403 checks
  const unauth = adminAlertFixture();
  assert.equal((await unauth.run({ action: 'settings' })).statusCode, 401);
  assert.equal((await unauth.run({ action: 'test-alert' })).statusCode, 401);

  const nonAdmin = adminAlertFixture({ admin: false });
  assert.equal((await nonAdmin.run({ action: 'settings' }, authorized)).statusCode, 403);
  assert.equal((await nonAdmin.run({ action: 'test-alert' }, authorized)).statusCode, 403);
  assert.equal(nonAdmin.calls.some(c => c.url.endsWith('/rooh_get_my_order_push_targets')), false);
  assert.equal(nonAdmin.calls.some(c => c.url.startsWith('https://api.telegram.org/')), false);

  // settings without exposing token/chatId
  const configured = adminAlertFixture();
  const settingsRes = await configured.run({ action: 'settings' }, authorized);
  assert.equal(settingsRes.statusCode, 200);
  assert.deepEqual(settingsRes.body, { publicKey: pushPublicKey, telegramConfigured: true });
  assert.equal(JSON.stringify(settingsRes.body).includes(telegramToken), false);
  assert.equal(JSON.stringify(settingsRes.body).includes(telegramChatId), false);

  const withoutTg = adminAlertFixture({ envOverrides: { TELEGRAM_BOT_TOKEN: '', TELEGRAM_CHAT_ID: '' } });
  const noTgSettings = await withoutTg.run({ action: 'settings' }, authorized);
  assert.equal(noTgSettings.statusCode, 200);
  assert.deepEqual(noTgSettings.body, { publicKey: pushPublicKey, telegramConfigured: false });

  // test-alert with 1 healthy device + 1 gone 410 device + Telegram sent
  const goneDevice = createECDH('prime256v1');
  const goneSubscription = {
    endpoint: 'https://fcm.googleapis.com/fcm/send/my-gone-device',
    keys: { p256dh: goneDevice.generateKeys().toString('base64url'), auth: randomBytes(16).toString('base64url') },
    language: 'ar',
  };
  const testSent = adminAlertFixture({
    myPushTargets: [{ ...subscription, language: 'ar' }, goneSubscription],
    endpointStatuses: { [subscription.endpoint]: 201, [goneSubscription.endpoint]: 410 },
  });
  const sentRes = await testSent.run({ action: 'test-alert', language: 'ar' }, authorized);
  assert.equal(sentRes.statusCode, 200);
  assert.deepEqual(sentRes.body, { ok: true, push: { sent: 1, failed: 0 }, telegram: 'sent' });
  assert.equal(JSON.stringify(sentRes.body).includes(telegramToken), false);
  assert.equal(JSON.stringify(sentRes.body).includes(telegramChatId), false);

  const targetsCall = testSent.calls.find(c => c.url.endsWith('/rooh_get_my_order_push_targets'));
  assert.equal(targetsCall.headers.Authorization, authorized);
  const expireCall = testSent.calls.find(c => c.url.endsWith('/rooh_expire_order_push'));
  assert.deepEqual(expireCall.body, { p_secret: secret, p_endpoint: goneSubscription.endpoint });
  assert.equal(expireCall.headers.Authorization, `Bearer ${constants.SUPABASE_ANON}`);

  // test-alert when Telegram not configured
  const noTgRes = await withoutTg.run({ action: 'test-alert', language: 'en' }, authorized);
  assert.equal(noTgRes.statusCode, 200);
  assert.deepEqual(noTgRes.body, { ok: true, push: { sent: 1, failed: 0 }, telegram: 'not_configured' });

  // test-alert when Telegram fails & push endpoint rejects with 500
  t.mock.method(console, 'warn', () => {});
  const failedBoth = adminAlertFixture({
    myPushTargets: [{ ...subscription, language: 'en' }],
    endpointStatuses: { [subscription.endpoint]: 500 },
    telegramStatus: 500,
  });
  const failedRes = await failedBoth.run({ action: 'test-alert', language: 'en' }, authorized);
  assert.equal(failedRes.statusCode, 200);
  assert.deepEqual(failedRes.body, { ok: true, push: { sent: 0, failed: 1 }, telegram: 'failed' });
  assert.equal(JSON.stringify(failedRes.body).includes(telegramToken), false);

  // test-alert when Telegram throws network timeout and 404 endpoint expires cleanly
  const timeoutAnd404 = adminAlertFixture({
    myPushTargets: [{ ...subscription, language: 'ar' }, goneSubscription],
    endpointStatuses: { [subscription.endpoint]: 201, [goneSubscription.endpoint]: 404 },
    telegramThrows: true,
  });
  const timeoutRes = await timeoutAnd404.run({ action: 'test-alert', language: 'ar' }, authorized);
  assert.equal(timeoutRes.statusCode, 200);
  assert.deepEqual(timeoutRes.body, { ok: true, push: { sent: 1, failed: 0 }, telegram: 'failed' });
  assert.equal(timeoutAnd404.calls.some(c => c.url.endsWith('/rooh_expire_order_push') && c.body.p_endpoint === goneSubscription.endpoint), true);
});

test('test-alert returns telegram: failed for HTTP 200 non-JSON or empty-object Telegram responses', async () => {
  const nonJsonService = adminAlertFixture({
    myPushTargets: [{ ...subscription, language: 'ar' }],
    endpointStatuses: { [subscription.endpoint]: 201 },
    telegramResponse: () => new Response('<html>Bad Gateway</html>', { status: 200, headers: { 'Content-Type': 'text/html' } }),
  });
  const nonJsonRes = await nonJsonService.run({ action: 'test-alert', language: 'ar' }, authorized);
  assert.equal(nonJsonRes.statusCode, 200);
  assert.deepEqual(nonJsonRes.body, { ok: true, push: { sent: 1, failed: 0 }, telegram: 'failed' });

  const emptyObjService = adminAlertFixture({
    myPushTargets: [{ ...subscription, language: 'en' }],
    endpointStatuses: { [subscription.endpoint]: 201 },
    telegramResponse: () => Response.json({}),
  });
  const emptyObjRes = await emptyObjService.run({ action: 'test-alert', language: 'en' }, authorized);
  assert.equal(emptyObjRes.statusCode, 200);
  assert.deepEqual(emptyObjRes.body, { ok: true, push: { sent: 1, failed: 0 }, telegram: 'failed' });
});

test('order-notification-sw.js SAFE_NOTIFICATION_URL allows /admin#orders and /admin#customers', async () => {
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

  let pending;
  for (const safeAdminUrl of ['/admin#orders', '/admin#customers']) {
    listeners.get('push')({
      data: { json: () => ({ title: 'Admin alert', body: 'Details', url: safeAdminUrl }) },
      waitUntil: p => { pending = p; },
    });
    await pending;
    assert.equal(shown.at(-1).opts.data?.url, safeAdminUrl);

    openTabs = [];
    listeners.get('notificationclick')({
      notification: { close() {}, data: { url: safeAdminUrl } },
      waitUntil: p => { pending = p; },
    });
    await pending;
    assert.equal(opened.at(-1), `https://rou7.test${safeAdminUrl}`);
  }

  openTabs = [{
    url: 'https://rou7.test/admin',
    navigate: async href => navigated.push(href),
    focus: async () => focused.push('admin-focused'),
  }];
  listeners.get('notificationclick')({
    notification: { close() {}, data: { url: '/admin#customers' } },
    waitUntil: p => { pending = p; },
  });
  await pending;
  assert.equal(navigated.at(-1), 'https://rou7.test/admin#customers');
  assert.equal(focused.at(-1), 'admin-focused');

  listeners.get('push')({
    data: { json: () => ({ title: 'Evil', body: 'Bad', url: '/admin.html?next=https://evil.test' }) },
    waitUntil: p => { pending = p; },
  });
  await pending;
  assert.equal(shown.at(-1).opts.data?.url, '/admin#orders');
});

test('subscribe and customer-subscribe accept modern Chrome /wp/ FCM endpoints while rejecting unknown FCM paths', async () => {
  const modernChromeSub = {
    endpoint: 'https://fcm.googleapis.com/wp/dG9rZW4tdjE',
    keys: subscription.keys,
  };
  const unknownFcmSub = {
    endpoint: 'https://fcm.googleapis.com/other/not-push',
    keys: subscription.keys,
  };

  const adminService = fixture();
  assert.equal((await adminService.run({ action: 'subscribe', subscription: unknownFcmSub }, authorized)).statusCode, 422);
  assert.equal((await adminService.run({ action: 'subscribe', subscription: modernChromeSub }, authorized)).statusCode, 200);
  assert.equal(
    adminService.calls.find(c => c.url.endsWith('/rooh_save_order_push'))?.body?.p_endpoint,
    modernChromeSub.endpoint
  );

  const custService = customerFixture({ endpointStatuses: { [modernChromeSub.endpoint]: 201 } });
  const customerJwt = 'Bearer customer-valid-session-jwt-token';
  assert.equal((await custService.run({ action: 'customer-subscribe', subscription: unknownFcmSub }, customerJwt)).statusCode, 422);
  assert.equal((await custService.run({ action: 'customer-subscribe', subscription: modernChromeSub }, customerJwt)).statusCode, 200);
  assert.equal(
    custService.calls.find(c => c.url.endsWith('/rooh_save_customer_push'))?.body?.p_endpoint,
    modernChromeSub.endpoint
  );
});

test('order-created dispatches server-verified Meta CAPI Purchase in parallel and isolates Meta failures', async t => {
  const pixelId = '123456789012345';
  const capiToken = 'EAABsbCS1iHgBAZ_order_capi_token_987654321';
  const prodA = '11111111-1111-4111-8111-111111111111';
  const prodB = '22222222-2222-4222-8222-222222222222';
  const order = {
    order_number: orderNumber,
    customer_name: 'Karim Mansour',
    phone: '01000603308',
    address: 'القاهرة، مدينة نصر، شارع الطيران',
    total: 1850,
    shipping_fee: 100,
    created_at: new Date().toISOString(),
    items: [
      { id: prodA, name: 'عطر الروح', qty: 2, price: 650 },
      { id: prodB, name: 'بوكس الهدايا', qty: 1, price: 550 },
    ],
  };

  function runCapiOrderFixture({ metaMode = 'ok', includeMetaEnv = true } = {}) {
    const calls = [];
    let claimed = false;
    const fetchImpl = async (url, request = {}) => {
      const body = typeof request.body === 'string' ? JSON.parse(request.body) : request.body;
      calls.push({ url, method: request.method || 'GET', body, headers: request.headers || {} });
      if (url.endsWith('/rooh_claim_order_notifications')) {
        if (claimed) return Response.json(null);
        claimed = true;
        return Response.json({
          subscriptions: [{ ...subscription, language: 'ar' }],
          whatsapp: { phone: '01000603308', language: 'ar', amount: 1950 },
          order,
        });
      }
      if (url.startsWith(`https://graph.facebook.com/v27.0/${pixelId}/events`)) {
        if (metaMode === '500') return new Response('Meta upstream 500', { status: 500 });
        if (metaMode === 'throw') throw new Error(`CAPI timeout access_token=${capiToken}`);
        return Response.json({ events_received: 1 });
      }
      if (url.startsWith('https://graph.facebook.com/') && url.endsWith('/messages')) {
        return Response.json({ messages: [{ id: 'wamid.capi-test' }] });
      }
      if (url.endsWith('/rooh_finish_order_whatsapp')) return Response.json(true);
      if (url.startsWith('https://api.telegram.org/')) return Response.json({ ok: true, result: { message_id: 101 } });
      if (url === subscription.endpoint) return new Response(null, { status: 201 });
      throw new Error(`Unexpected outbound request: ${url}`);
    };
    const handler = createOrderNotificationHandler({
      env: {
        ...envWithTelegram,
        ...(includeMetaEnv ? { META_PIXEL_ID: pixelId, META_CAPI_TOKEN: capiToken, META_TEST_EVENT_CODE: 'TEST_PUR' } : {}),
      },
      fetchImpl,
    });
    return {
      calls,
      async run() {
        const res = { statusCode: 0, setHeader() {}, end(data) { this.rawBody = data; this.body = JSON.parse(data); } };
        await handler({ method: 'POST', body: signedOrder, headers: {} }, res);
        return res;
      },
    };
  }

  // 1) Configured: Web Push + Telegram + WhatsApp + Meta CAPI Purchase all fire in parallel
  const okFixture = runCapiOrderFixture({ metaMode: 'ok' });
  const okRes = await okFixture.run();
  assert.equal(okRes.statusCode, 200);
  assert.deepEqual(okRes.body, { ok: true });

  assert.equal(okFixture.calls.some(c => c.url === subscription.endpoint), true);
  assert.equal(okFixture.calls.some(c => c.url.startsWith('https://api.telegram.org/')), true);
  assert.equal(okFixture.calls.some(c => c.url.endsWith('/messages')), true);
  assert.equal(okFixture.calls.find(c => c.url.endsWith('/rooh_finish_order_whatsapp'))?.body?.p_state, 'accepted');

  const capiCalls = okFixture.calls.filter(c => c.url.startsWith(`https://graph.facebook.com/v27.0/${pixelId}/events`));
  assert.equal(capiCalls.length, 1);
  assert.equal(capiCalls[0].body.test_event_code, 'TEST_PUR');
  const purchaseEvent = capiCalls[0].body.data[0];
  assert.equal(purchaseEvent.event_name, 'Purchase');
  assert.equal(purchaseEvent.event_id, `pur_${orderNumber}`);
  assert.equal(purchaseEvent.custom_data.currency, 'EGP');
  assert.equal(purchaseEvent.custom_data.value, 1850); // merchandise subtotal only, excluding shipping_fee (100)
  assert.deepEqual(purchaseEvent.custom_data.content_ids, [prodA, prodB]);
  assert.deepEqual(purchaseEvent.user_data.ph, [createHash('sha256').update('201000603308', 'utf8').digest('hex')]);

  // 2) Meta CAPI 500 or thrown network error never fails order-created or blocks Push/Telegram/WhatsApp, and never leaks token
  const warnings = [];
  t.mock.method(console, 'warn', (...args) => warnings.push(args.join(' ')));

  for (const mode of ['500', 'throw']) {
    const failFixture = runCapiOrderFixture({ metaMode: mode });
    const failRes = await failFixture.run();
    assert.equal(failRes.statusCode, 200);
    assert.deepEqual(failRes.body, { ok: true });
    assert.equal(failRes.rawBody.includes(capiToken), false);
    assert.equal(failFixture.calls.some(c => c.url === subscription.endpoint), true);
    assert.equal(failFixture.calls.some(c => c.url.startsWith('https://api.telegram.org/')), true);
    assert.equal(failFixture.calls.find(c => c.url.endsWith('/rooh_finish_order_whatsapp'))?.body?.p_state, 'accepted');
  }
  assert.equal(warnings.some(msg => msg.includes(capiToken)), false);

  // 3) Unconfigured META_PIXEL_ID makes zero Meta CAPI requests
  const unconfigured = runCapiOrderFixture({ includeMetaEnv: false });
  const unconfiguredRes = await unconfigured.run();
  assert.equal(unconfiguredRes.statusCode, 200);
  assert.equal(unconfigured.calls.some(c => c.url.includes('/events')), false);
});
