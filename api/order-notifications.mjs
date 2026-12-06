import { createHmac, timingSafeEqual } from 'node:crypto';
import webPush from 'web-push';
import constants from '../constants.js';
import { notificationSecret, whatsappConfig } from '../server/notification-config.mjs';

const ORDER_NUMBER = /^RO-[A-Z0-9]{4,32}$/;
const HEX_SIGNATURE = /^[a-f0-9]{64}$/;
const BEARER_TOKEN = /^Bearer [A-Za-z0-9._-]{20,4096}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CUSTOMER_PUSH_URL = /^\/(?:account\.html)(?:[?#][A-Za-z0-9_=&%-]*)?$/;
const PUSH_TAG = /^[A-Za-z0-9._:-]{1,64}$/;
const CUSTOMER_ACTIONS = new Set(['customer-settings', 'customer-subscribe', 'customer-unsubscribe']);
const META_API = 'https://graph.facebook.com/v27.0';
const STORE_URL = 'https://rou7-perfumes.vercel.app';

function isAdminUser(user) {
  const role = user?.app_metadata?.role;
  const roles = user?.app_metadata?.roles;
  return String(role || '').toLowerCase() === 'admin'
    || (Array.isArray(roles) && roles.some(entry => String(entry || '').toLowerCase() === 'admin'));
}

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

  async function verifyCustomer(authorization) {
    const result = await fetchImpl(`${constants.SUPABASE_URL}/auth/v1/user`, {
      method: 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
      headers: { apikey: constants.SUPABASE_ANON, Authorization: authorization },
    });
    if (result.status === 401) return { status: 401, code: 'SIGN_IN_REQUIRED' };
    if (result.status === 403) return { status: 403, code: 'CUSTOMER_REQUIRED' };
    if (!result.ok) throw new Error('Customer auth unavailable');
    const user = await result.json().catch(() => null);
    if (!user?.id) return { status: 401, code: 'SIGN_IN_REQUIRED' };
    if (!user.email_confirmed_at || user.is_anonymous === true || isAdminUser(user)) {
      return { status: 403, code: 'CUSTOMER_REQUIRED' };
    }
    return { status: 200, user };
  }

  async function subscribeDevice(res, authorization, input, rpcName, welcomePayload) {
    if (!push) return response(res, 503, { code: 'PUSH_NOT_CONFIGURED' });
    const subscription = deviceSubscription(input.subscription);
    if (!subscription) return response(res, 422, { code: 'UNSUPPORTED_DEVICE' });
    const language = input.language === 'en' ? 'en' : 'ar';
    await rpc(rpcName, {
      p_endpoint: subscription.endpoint, p_keys: subscription.keys, p_language: language,
    }, authorization);
    const status = await sendPush(subscription, welcomePayload).catch(() => 0);
    return response(res, 200, { ok: true, testAccepted: status >= 200 && status < 300 });
  }

  async function unsubscribeDevice(res, authorization, input, rpcName) {
    const endpoint = deviceEndpoint(input.endpoint);
    if (!endpoint) return response(res, 422, { code: 'INVALID_REQUEST' });
    await rpc(rpcName, { p_endpoint: endpoint }, authorization);
    return response(res, 200, { ok: true });
  }

  async function sendCustomerNotifications(res, authorization, input) {
    if (!secret) return response(res, 503, { code: 'NOTIFICATIONS_UNAVAILABLE' });
    if (!push) return response(res, 503, { code: 'PUSH_NOT_CONFIGURED' });
    const broadcast = input.broadcast === true;
    const userId = typeof input.userId === 'string' ? input.userId.trim() : '';
    const title = typeof input.title === 'string' ? input.title.trim() : '';
    const body = typeof input.body === 'string' ? input.body.trim() : '';
    if ((!broadcast && !UUID.test(userId)) || !title || title.length > 160 || !body || body.length > 2000) {
      return response(res, 422, { code: 'INVALID_REQUEST' });
    }
    const url = typeof input.url === 'string' && CUSTOMER_PUSH_URL.test(input.url)
      ? input.url
      : '/account.html#messages';
    const tag = typeof input.tag === 'string' && PUSH_TAG.test(input.tag) ? input.tag : 'rou7-customer-message';
    const targets = await rpc('rooh_get_customer_push_targets', {
      p_secret: secret,
      p_user_id: broadcast ? null : userId,
      p_broadcast: broadcast,
    }, authorization);
    if (!Array.isArray(targets) || !targets.length) {
      return response(res, 200, { ok: true, sent: 0, failed: 0, purged: 0 });
    }
    const stale = [];
    let sent = 0;
    let failed = 0;
    const results = await Promise.allSettled(targets.map(async target => {
      const lang = input.lang === 'en' ? 'en' : (input.lang === 'ar' ? 'ar' : (target.language === 'en' ? 'en' : 'ar'));
      const status = await sendPush(target, { title, body, lang, tag, url });
      if (status === 404 || status === 410) {
        stale.push(target.endpoint);
        return;
      }
      if (!status || status >= 300) throw new Error('Customer push rejected');
      sent += 1;
    }));
    for (const result of results) {
      if (result.status === 'rejected') {
        failed += 1;
        console.warn('A customer notification could not be completed');
      }
    }
    let purged = 0;
    if (stale.length) {
      const purgedCount = await rpc('rooh_purge_stale_customer_push', {
        p_secret: secret,
        p_endpoints: stale,
      }, authorization);
      purged = Number.isInteger(purgedCount) ? purgedCount : stale.length;
    }
    return response(res, 200, { ok: true, sent, failed, purged });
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
    if (typeof authorization !== 'string' || !BEARER_TOKEN.test(authorization)) {
      return response(res, 401, { code: 'SIGN_IN_REQUIRED' });
    }
    try {
      if (CUSTOMER_ACTIONS.has(input.action)) {
        const verified = await verifyCustomer(authorization);
        if (verified.status !== 200) return response(res, verified.status, { code: verified.code });
        if (input.action === 'customer-settings') {
          return response(res, 200, { enabled: Boolean(push), publicKey: push?.publicKey || '' });
        }
        if (input.action === 'customer-subscribe') {
          const en = input.language === 'en';
          return await subscribeDevice(res, authorization, input, 'rooh_save_customer_push', {
            title: en ? 'Rou7 account alerts' : 'إشعارات حسابك في رُوح',
            body: en ? 'This device is ready to receive order updates and messages.' : 'الجهاز ده جاهز لاستقبال تحديثات الطلبات والرسائل.',
            lang: en ? 'en' : 'ar',
            tag: 'rou7-customer-alerts-enabled',
            url: '/account.html#messages',
          });
        }
        return await unsubscribeDevice(res, authorization, input, 'rooh_remove_customer_push');
      }

      if (await rpc('is_rooh_admin', {}, authorization) !== true) return response(res, 403, { code: 'ADMIN_REQUIRED' });
      if (input.action === 'settings') return response(res, 200, { publicKey: push?.publicKey || null });
      if (input.action === 'subscribe') {
        const en = input.language === 'en';
        return await subscribeDevice(res, authorization, input, 'rooh_save_order_push', {
          title: en ? 'Rou7 order alerts' : 'إشعارات طلبات رُوح',
          body: en ? 'This device is ready to receive order alerts.' : 'الجهاز ده جاهز لاستقبال إشعارات الطلبات.',
          lang: en ? 'en' : 'ar',
          tag: 'rou7-order-alerts-enabled',
        });
      }
      if (input.action === 'unsubscribe') {
        return await unsubscribeDevice(res, authorization, input, 'rooh_remove_order_push');
      }
      if (input.action === 'customer-notify') {
        return await sendCustomerNotifications(res, authorization, input);
      }
      return response(res, 400, { code: 'INVALID_REQUEST' });
    } catch {
      return response(res, 503, { code: 'NOTIFICATIONS_UNAVAILABLE' });
    }
  };
}

export default createOrderNotificationHandler();
