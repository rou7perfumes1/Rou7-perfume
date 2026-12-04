import assert from 'node:assert/strict';
import { createECDH, createHmac, randomBytes } from 'node:crypto';
import test from 'node:test';
import { createOrderNotificationHandler } from '../api/order-notifications.mjs';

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
