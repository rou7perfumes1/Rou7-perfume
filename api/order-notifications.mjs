import { createHmac, timingSafeEqual } from 'node:crypto';
import webPush from 'web-push';
import constants from '../constants.js';
import { notificationSecret, whatsappConfig } from '../server/notification-config.mjs';

const ORDER_NUMBER = /^RO-[A-Z0-9]{4,32}$/;
const HEX_SIGNATURE = /^[a-f0-9]{64}$/;
const META_API = 'https://graph.facebook.com/v27.0';
const STORE_URL = 'https://rou7-perfumes.vercel.app';

function encodedBytes(value, size) {
  return typeof value === 'string' && /^[A-Za-z0-9_-]+$/.test(value) && Buffer.from(value, 'base64url').length === size;
}

function deviceEndpoint(value) {
  if (typeof value !== 'string' || value.length > 2048) return null;
  try {
    const url = new URL(value);
    const host = url.hostname;
    const allowed = (host === 'fcm.googleapis.com' && url.pathname.startsWith('/fcm/send/')) ||
      (host === 'updates.push.services.mozilla.com' && url.pathname.startsWith('/wpush/')) ||
      host.endsWith('.push.apple.com') || host.endsWith('.notify.windows.com');
    return allowed && url.protocol === 'https:' && !url.port && !url.username && !url.password && !url.hash
      ? url.href : null;
  } catch {
    return null;
  }
}

function deviceSubscription(value) {
  const endpoint = deviceEndpoint(value?.endpoint);
  const { p256dh, auth } = value?.keys || {};
  if (!endpoint || !encodedBytes(p256dh, 65) || !encodedBytes(auth, 16)) return null;
  return { endpoint, keys: { p256dh, auth } };
}

function response(res, status, data) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'private, no-store');
  res.end(JSON.stringify(data));
}

export function createOrderNotificationHandler({
  env = process.env, fetchImpl = globalThis.fetch, pushRequest = webPush.generateRequestDetails,
} = {}) {
  const secret = notificationSecret(env);
  const whatsapp = whatsappConfig(env);
  const push = secret && encodedBytes(env.ORDER_PUSH_PUBLIC_KEY, 65) && encodedBytes(env.ORDER_PUSH_PRIVATE_KEY, 32)
    ? { subject: STORE_URL, publicKey: env.ORDER_PUSH_PUBLIC_KEY, privateKey: env.ORDER_PUSH_PRIVATE_KEY }
    : null;
  const anonAuthorization = `Bearer ${constants.SUPABASE_ANON}`;

  async function rpc(name, body, authorization = anonAuthorization) {
    const result = await fetchImpl(`${constants.SUPABASE_URL}/rest/v1/rpc/${name}`, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
      headers: { apikey: constants.SUPABASE_ANON, Authorization: authorization, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!result.ok) throw new Error('Notification storage unavailable');
    return result.json();
  }

  async function sendPush(subscription, payload) {
    const device = deviceSubscription(subscription);
    if (!device) return false;
    const request = pushRequest(device, JSON.stringify(payload), {
      vapidDetails: push, TTL: 3600, urgency: 'high',
    });
    const result = await fetchImpl(request.endpoint, {
      method: request.method, headers: request.headers, body: request.body,
      redirect: 'error', signal: AbortSignal.timeout(5000),
    });
    return result.status;
  }

  async function sendWhatsApp(orderNumber, order) {
    const phone = String(order.phone || '');
    const amount = Number(order.amount);
    if (!/^01[0125]\d{8}$/.test(phone) || !Number.isFinite(amount) || amount <= 0) return 'failed';
    try {
      const result = await fetchImpl(`${META_API}/${whatsapp.phoneId}/messages`, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
        headers: { Authorization: `Bearer ${whatsapp.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: `20${phone.slice(1)}`,
          type: 'template',
          template: {
            name: whatsapp.template, language: { code: order.language },
            components: [{ type: 'body', parameters: [
              { type: 'text', text: orderNumber },
              { type: 'text', text: amount.toFixed(2) },
            ] }],
          },
        }),
      });
      if (result.status >= 400 && result.status < 500 && result.status !== 408) return 'failed';
      const data = await result.json().catch(() => null);
      return result.ok && data?.messages?.[0]?.id ? 'accepted' : 'needs_review';
    } catch {
      return 'needs_review';
    }
  }

  async function runOrder(orderNumber) {
    const job = await rpc('rooh_claim_order_notifications', { p_secret: secret, p_order: orderNumber });
    if (!job) return;

    const tasks = [];
    if (push && Array.isArray(job.subscriptions)) {
      for (const subscription of job.subscriptions) {
        const en = subscription.language === 'en';
        tasks.push((async () => {
          const status = await sendPush(subscription, {
            title: en ? 'New order from Rou7' : 'طلب جديد على رُوح',
            body: en ? 'Open Orders to view it.' : 'افتح الطلبات لمراجعة الأوردر.',
            lang: en ? 'en' : 'ar',
            tag: orderNumber,
          });
          if (status === 404 || status === 410) {
            await rpc('rooh_expire_order_push', { p_secret: secret, p_endpoint: subscription.endpoint });
          } else if (!status || status >= 300) {
            throw new Error('Order push rejected');
          }
        })());
      }
    }
    if (job.whatsapp) tasks.push((async () => {
      const state = whatsapp ? await sendWhatsApp(orderNumber, job.whatsapp) : 'failed';
      await rpc('rooh_finish_order_whatsapp', { p_secret: secret, p_order: orderNumber, p_state: state });
    })());

    for (const result of await Promise.allSettled(tasks)) {
      if (result.status === 'rejected') console.warn('An order notification could not be completed');
    }
  }

  return async function handler(req, res) {
    if (req.method === 'GET') {
      return response(res, 200, { whatsapp: Boolean(whatsapp && env.BOSTA_API_KEY) });
    }
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      return response(res, 405, { code: 'METHOD_NOT_ALLOWED' });
    }
    let input;
    try { input = typeof req.body === 'string' ? JSON.parse(req.body) : req.body; } catch {}
    if (!input || typeof input !== 'object' || Array.isArray(input)) return response(res, 400, { code: 'INVALID_REQUEST' });

    if (input.action === 'order-created') {
      const { orderNumber, signature } = input;
      if (!secret || typeof orderNumber !== 'string' || !ORDER_NUMBER.test(orderNumber) ||
          typeof signature !== 'string' || !HEX_SIGNATURE.test(signature) ||
          !timingSafeEqual(createHmac('sha256', secret).update(orderNumber).digest(), Buffer.from(signature, 'hex'))) {
        return response(res, 403, { code: 'INVALID_EVENT' });
      }
      try {
        await runOrder(orderNumber);
        return response(res, 200, { ok: true });
      } catch {
        return response(res, 503, { code: 'NOTIFICATIONS_UNAVAILABLE' });
      }
    }

    const authorization = req.headers.authorization;
    if (typeof authorization !== 'string' || !/^Bearer [A-Za-z0-9._-]{20,4096}$/.test(authorization)) {
      return response(res, 401, { code: 'SIGN_IN_REQUIRED' });
    }
    try {
      if (await rpc('is_rooh_admin', {}, authorization) !== true) return response(res, 403, { code: 'ADMIN_REQUIRED' });
      if (input.action === 'settings') return response(res, 200, { publicKey: push?.publicKey || null });
      if (input.action === 'subscribe') {
        if (!push) return response(res, 503, { code: 'PUSH_NOT_CONFIGURED' });
        const subscription = deviceSubscription(input.subscription);
        if (!subscription) return response(res, 422, { code: 'UNSUPPORTED_DEVICE' });
        const en = input.language === 'en';
        await rpc('rooh_save_order_push', {
          p_endpoint: subscription.endpoint, p_keys: subscription.keys, p_language: en ? 'en' : 'ar',
        }, authorization);
        const status = await sendPush(subscription, {
          title: en ? 'Rou7 order alerts' : 'إشعارات طلبات رُوح',
          body: en ? 'This device is ready to receive order alerts.' : 'الجهاز ده جاهز لاستقبال إشعارات الطلبات.',
          lang: en ? 'en' : 'ar',
          tag: 'rou7-order-alerts-enabled',
        }).catch(() => 0);
        return response(res, 200, { ok: true, testAccepted: status >= 200 && status < 300 });
      }
      if (input.action === 'unsubscribe') {
        const endpoint = deviceEndpoint(input.endpoint);
        if (!endpoint) return response(res, 422, { code: 'INVALID_REQUEST' });
        await rpc('rooh_remove_order_push', { p_endpoint: endpoint }, authorization);
        return response(res, 200, { ok: true });
      }
      return response(res, 400, { code: 'INVALID_REQUEST' });
    } catch {
      return response(res, 503, { code: 'NOTIFICATIONS_UNAVAILABLE' });
    }
  };
}

export default createOrderNotificationHandler();
