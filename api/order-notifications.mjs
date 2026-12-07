import { createHmac, timingSafeEqual } from 'node:crypto';
import webPush from 'web-push';
import constants from '../constants.js';
import {
  buildMetaPurchasePayload,
  metaAdsConfig,
  sendMetaCapiEvents,
} from '../server/meta-config.mjs';
import {
  BEARER_TOKEN,
  encodedBytes,
  isAdminUser,
  notificationSecret,
  pushVapidKeys,
  telegramConfig,
  whatsappConfig,
} from '../server/notification-config.mjs';

const ORDER_NUMBER = /^RO-[A-Z0-9]{4,32}$/;
const HEX_SIGNATURE = /^[a-f0-9]{64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CUSTOMER_PUSH_URL = /^\/(?:account\.html)(?:[?#][A-Za-z0-9_=&%-]*)?$/;
const PUSH_TAG = /^[A-Za-z0-9._:-]{1,64}$/;
const CUSTOMER_ACTIONS = new Set(['customer-settings', 'customer-subscribe', 'customer-unsubscribe']);
const ADMIN_EVENT_TYPES = new Set(['customer-signup', 'order-claimed', 'bosta-needs-review']);
const META_API = 'https://graph.facebook.com/v27.0';
const TELEGRAM_API = 'https://api.telegram.org';
const TELEGRAM_MAX_LENGTH = 3500;
const STORE_URL = 'https://rou7-perfumes.vercel.app';

function deviceEndpoint(value) {
  if (typeof value !== 'string' || value.length > 2048) return null;
  try {
    const url = new URL(value);
    const host = url.hostname;
    const allowed = (host === 'fcm.googleapis.com' && (url.pathname.startsWith('/fcm/send/') || url.pathname.startsWith('/wp/'))) ||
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

function escapeTelegramHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function clampText(value, max = 300, { singleLine = true } = {}) {
  const raw = String(value ?? '');
  const normalized = singleLine
    ? raw.replace(/\s+/g, ' ').trim()
    : raw.replace(/\r\n?/g, '\n').trim();
  if (normalized.length <= max) return normalized;
  let slice = normalized.slice(0, Math.max(0, max - 1));
  const lastCode = slice.charCodeAt(slice.length - 1);
  if (lastCode >= 0xD800 && lastCode <= 0xDBFF) slice = slice.slice(0, -1);
  return `${slice.trimEnd()}…`;
}

function clampTelegramHtml(html, maxLen = TELEGRAM_MAX_LENGTH) {
  const source = String(html ?? '');
  if (source.length <= maxLen) return source;
  const closingTags = slice => {
    const stack = [];
    const pattern = /<\/?(b|i|code|pre|a)(?:\s+href="[^"]*")?>/g;
    let match;
    while ((match = pattern.exec(slice)) !== null) {
      const [full, tag] = match;
      if (full.startsWith('</')) {
        const idx = stack.lastIndexOf(tag);
        if (idx !== -1) stack.splice(idx, 1);
      } else {
        stack.push(tag);
      }
    }
    return stack.reverse().map(tag => `</${tag}>`).join('');
  };
  let cut = maxLen - 1;
  while (cut > 0) {
    let prefix = source.slice(0, cut);
    const lastCode = prefix.charCodeAt(prefix.length - 1);
    if (lastCode >= 0xD800 && lastCode <= 0xDBFF) prefix = prefix.slice(0, -1);
    prefix = prefix.replace(/<[^>]*$/, '').replace(/&[A-Za-z0-9#]*$/, '').trimEnd();
    const closing = closingTags(prefix);
    const candidate = `${prefix}…${closing}`;
    if (candidate.length <= maxLen) return candidate;
    cut = Math.max(0, prefix.length - (candidate.length - maxLen) - 1);
  }
  return '…';
}

function formatAmount(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return '0';
  const rounded = Math.round(num * 100) / 100;
  return rounded.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

function safeTag(prefix, value, fallback) {
  const raw = `${prefix}${String(value || fallback || '').trim()}`.slice(0, 64);
  return PUSH_TAG.test(raw) ? raw : `${prefix}${fallback}`;
}

function providerLabel(value) {
  const label = clampText(value, 30);
  const normalized = label.toLowerCase();
  if (normalized === 'google') return 'Google';
  if (normalized === 'email') return 'Email';
  return label || 'Email';
}

function safeItemQuantity(value) {
  const qty = Number(value);
  const safeQty = Number.isFinite(qty) && Math.trunc(qty) >= 1 ? Math.trunc(qty) : 1;
  return safeQty;
}

function orderMetrics(order) {
  const subtotal = Number(order?.total);
  const shipping = Number(order?.shipping_fee);
  const safeSubtotal = Number.isFinite(subtotal) ? subtotal : 0;
  const safeShipping = Number.isFinite(shipping) && shipping > 0 ? shipping : 0;
  const items = Array.isArray(order?.items) ? order.items : [];
  const itemCount = items.reduce((sum, item) => sum + safeItemQuantity(item?.qty), 0);
  return { subtotal: safeSubtotal, shipping: safeShipping, grandTotal: safeSubtotal + safeShipping, items, itemCount };
}

function buildOrderPushPayload(orderNumber, order, en) {
  if (!order || typeof order !== 'object') {
    return {
      title: en ? 'New order from Rou7' : 'طلب جديد على رُوح',
      body: en ? 'Open Orders to view it.' : 'افتح الطلبات لمراجعة الأوردر.',
      lang: en ? 'en' : 'ar',
      tag: orderNumber,
      url: '/admin.html#orders',
    };
  }
  const { shipping, grandTotal, itemCount } = orderMetrics(order);
  const amountText = formatAmount(grandTotal);
  const shippingText = shipping > 0 ? formatAmount(shipping) : '';
  const customerName = clampText(order.customer_name || '', 80) || (en ? 'Customer' : 'عميل');
  const countEn = `${itemCount} ${itemCount === 1 ? 'item' : 'items'}`;
  const countAr = itemCount === 1 ? 'منتج واحد' : `${itemCount} ${itemCount <= 10 ? 'منتجات' : 'منتج'}`;
  return {
    title: en ? `New order ${orderNumber} · ${amountText} EGP` : `طلب جديد ${orderNumber} · ${amountText} ج.م`,
    body: en
      ? `${customerName} · ${countEn}${shippingText ? ` · incl. ${shippingText} EGP shipping` : ''}`
      : `${customerName} · ${countAr}${shippingText ? ` · شامل ${shippingText} ج.م شحن` : ''}`,
    lang: en ? 'en' : 'ar',
    tag: orderNumber,
    url: '/admin.html#orders',
  };
}

function formatOrderItemLine(item) {
  const safeQty = safeItemQuantity(item?.qty);
  const title = clampText(item?.name, 120) || clampText(item?.latin, 120) || 'منتج';
  const size = clampText(item?.selectedSize || item?.selected_size || '', 30);
  const sizePart = size ? ` (${escapeTelegramHtml(size)})` : '';
  const priceNum = Number(item?.price);
  const pricePart = Number.isFinite(priceNum) && priceNum > 0
    ? ` — ${escapeTelegramHtml(formatAmount(priceNum * safeQty))} ج.م`
    : '';
  let line = `• ${escapeTelegramHtml(title)}${sizePart} × ${safeQty}${pricePart}`;
  if (item?.is_custom_box && Array.isArray(item.box_items) && item.box_items.length) {
    const boxNames = item.box_items
      .map(entry => clampText(typeof entry === 'string' ? entry : entry?.name || '', 50))
      .filter(Boolean);
    if (boxNames.length) {
      line += `\n  └ ${escapeTelegramHtml(clampText(boxNames.join(' + '), 220))}`;
    }
  }
  return line;
}

function formatOrderReceiptHtml(order, fallbackOrderNumber) {
  const orderNumber = clampText(order?.order_number || fallbackOrderNumber || '', 40);
  if (!order || typeof order !== 'object') {
    return clampTelegramHtml([
      `🛍️ <b>طلب جديد على رُوح — #${escapeTelegramHtml(orderNumber)}</b>`,
      `<a href="${STORE_URL}/admin.html#orders">فتح الطلبات في لوحة الإدارة</a>`,
    ].join('\n'));
  }
  const { subtotal, shipping, grandTotal, items } = orderMetrics(order);
  const customerName = clampText(order.customer_name || '', 120) || 'عميل';
  const customerKind = order.is_registered_customer ? 'حساب مسجّل' : 'زائر';
  const phone = clampText(order.phone || '', 40) || '—';
  const address = clampText(order.address || '', 400, { singleLine: false }) || '—';
  const totalLine = shipping > 0
    ? `<b>الإجمالي المطلوب:</b> ${escapeTelegramHtml(formatAmount(grandTotal))} ج.م (المنتجات ${escapeTelegramHtml(formatAmount(subtotal))} + الشحن ${escapeTelegramHtml(formatAmount(shipping))} ج.م)`
    : `<b>الإجمالي المطلوب:</b> ${escapeTelegramHtml(formatAmount(grandTotal))} ج.م`;

  const lines = [
    `🛍️ <b>طلب جديد على رُوح — #${escapeTelegramHtml(orderNumber)}</b>`,
    totalLine,
    `<b>العميل:</b> ${escapeTelegramHtml(customerName)} (${customerKind})`,
    `<b>الهاتف:</b> <code>${escapeTelegramHtml(phone)}</code>`,
    `<b>العنوان:</b> ${escapeTelegramHtml(address)}`,
  ];
  const footer = `<a href="${STORE_URL}/admin.html#orders">فتح الطلبات في لوحة الإدارة</a>`;

  if (items.length) {
    lines.push('<b>المنتجات:</b>');
    const maxBeforeFooter = TELEGRAM_MAX_LENGTH - footer.length - 80;
    let omitted = 0;
    for (let i = 0; i < items.length; i += 1) {
      const line = formatOrderItemLine(items[i]);
      if (lines.join('\n').length + 1 + line.length > maxBeforeFooter) {
        omitted = items.length - i;
        break;
      }
      lines.push(line);
    }
    if (omitted > 0) lines.push(`<i>… (+${omitted} عناصر أخرى)</i>`);
  }

  lines.push(footer);
  return clampTelegramHtml(lines.join('\n'));
}

function buildAdminEventPushPayload(eventType, subjectId, payload, en) {
  if (eventType === 'customer-signup') {
    const email = clampText(payload?.email || '', 120) || (en ? 'Customer' : 'عميل جديد');
    return {
      title: en ? 'New customer account' : 'عميل جديد سجّل حسابه',
      body: `${email} (${providerLabel(payload?.provider)})`,
      lang: en ? 'en' : 'ar',
      tag: safeTag('rou7-signup-', subjectId, 'event'),
      url: '/admin.html#customer-messages-panel',
    };
  }
  if (eventType === 'order-claimed') {
    const orderNum = clampText(payload?.order_number || subjectId || '', 40);
    const customer = clampText(payload?.customer_name || payload?.email || '', 80) || (en ? 'Customer' : 'عميل');
    const amount = formatAmount(payload?.total);
    return {
      title: en ? `Order linked · ${orderNum}` : `ربط طلب بحساب عميل · ${orderNum}`,
      body: en ? `${customer} · ${amount} EGP` : `${customer} · ${amount} ج.م`,
      lang: en ? 'en' : 'ar',
      tag: safeTag('rou7-claimed-', orderNum, 'event'),
      url: '/admin.html#orders',
    };
  }
  const orderNum = clampText(payload?.order_number || subjectId || '', 40);
  const customer = clampText(payload?.customer_name || '', 80) || (en ? 'Customer' : 'عميل');
  const amount = formatAmount((Number(payload?.total) || 0) + (Number(payload?.shipping_fee) || 0));
  const rejected = payload?.reason === 'rejected';
  return {
    title: rejected
      ? (en ? `Bosta auto-shipment rejected · ${orderNum}` : `تعذر الشحن التلقائي لبوسطة · ${orderNum}`)
      : (en ? `Bosta shipment needs review · ${orderNum}` : `شحنة بوسطة تحتاج مراجعة · ${orderNum}`),
    body: rejected
      ? (en ? `${customer} · Manual review required (${amount} EGP)` : `${customer} · يحتاج مراجعة يدوية (${amount} ج.م)`)
      : (en ? `${customer} · Open Orders to check (${amount} EGP)` : `${customer} · راجع الطلب في الإدارة (${amount} ج.م)`),
    lang: en ? 'en' : 'ar',
    tag: safeTag('rou7-bosta-', orderNum, 'review'),
    url: '/admin.html#orders',
  };
}

function formatAdminEventTelegramHtml(eventType, subjectId, payload) {
  if (eventType === 'customer-signup') {
    const email = clampText(payload?.email || '', 160) || '—';
    return clampTelegramHtml([
      '👤 <b>تسجيل عميل جديد على رُوح</b>',
      `<b>البريد:</b> <code>${escapeTelegramHtml(email)}</code>`,
      `<b>طريقة التسجيل:</b> ${escapeTelegramHtml(providerLabel(payload?.provider))}`,
      `<a href="${STORE_URL}/admin.html#customer-messages-panel">عرض العملاء والرسائل</a>`,
    ].join('\n'));
  }
  if (eventType === 'order-claimed') {
    const orderNum = clampText(payload?.order_number || subjectId || '', 40);
    const customer = clampText(payload?.customer_name || '', 120) || '—';
    const email = clampText(payload?.email || '', 160) || '—';
    const amount = formatAmount(payload?.total);
    return clampTelegramHtml([
      `🔗 <b>ربط طلب بحساب عميل — #${escapeTelegramHtml(orderNum)}</b>`,
      `<b>العميل:</b> ${escapeTelegramHtml(customer)}`,
      `<b>البريد:</b> <code>${escapeTelegramHtml(email)}</code>`,
      `<b>الإجمالي:</b> ${escapeTelegramHtml(amount)} ج.م`,
      `<a href="${STORE_URL}/admin.html#orders">فتح الطلبات في لوحة الإدارة</a>`,
    ].join('\n'));
  }
  const orderNum = clampText(payload?.order_number || subjectId || '', 40);
  const customer = clampText(payload?.customer_name || '', 120) || '—';
  const phone = clampText(payload?.phone || '', 40) || '—';
  const amount = formatAmount((Number(payload?.total) || 0) + (Number(payload?.shipping_fee) || 0));
  const rejected = payload?.reason === 'rejected';
  return clampTelegramHtml([
    `⚠️ <b>${rejected ? 'تعذر إنشاء شحنة بوسطة تلقائيًا' : 'شحنة بوسطة تحتاج مراجعة'} — #${escapeTelegramHtml(orderNum)}</b>`,
    `<b>السبب:</b> ${rejected ? 'تم حفظ الطلب بدون بوليصة شحن تلقائية' : 'حالة الشحنة غير مؤكدة (needs_review)'}`,
    `<b>العميل:</b> ${escapeTelegramHtml(customer)}`,
    `<b>الهاتف:</b> <code>${escapeTelegramHtml(phone)}</code>`,
    `<b>الإجمالي:</b> ${escapeTelegramHtml(amount)} ج.م`,
    `<a href="${STORE_URL}/admin.html#orders">مراجعة الطلب الآن</a>`,
  ].join('\n'));
}

function formatTestAlertTelegramHtml(en) {
  return en
    ? [
        '🧪 <b>Rou7 Admin Alerts Test</b>',
        'Telegram alerts are connected and working cleanly.',
        `<a href="${STORE_URL}/admin.html#orders">Open Admin Dashboard</a>`,
      ].join('\n')
    : [
        '🧪 <b>اختبار تنبيهات رُوح</b>',
        'إشعارات تيليجرام متصلة وتعمل بنجاح من لوحة الإدارة.',
        `<a href="${STORE_URL}/admin.html#orders">فتح لوحة الإدارة</a>`,
      ].join('\n');
}

export function createOrderNotificationHandler({
  env = process.env, fetchImpl = globalThis.fetch, pushRequest = webPush.generateRequestDetails,
} = {}) {
  const secret = notificationSecret(env);
  const whatsapp = whatsappConfig(env);
  const telegram = telegramConfig(env);
  const metaConfig = metaAdsConfig(env);
  const vapidKeys = pushVapidKeys(env);
  const push = vapidKeys ? { subject: STORE_URL, ...vapidKeys } : null;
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

  async function fanOutAdminPush(subscriptions, buildPayload) {
    if (!push || !Array.isArray(subscriptions) || !subscriptions.length) {
      return { sent: 0, failed: 0 };
    }
    let sent = 0;
    let failed = 0;
    const results = await Promise.allSettled(subscriptions.map(async subscription => {
      const status = await sendPush(subscription, buildPayload(subscription));
      if (status === 404 || status === 410) {
        try {
          await rpc('rooh_expire_order_push', { p_secret: secret, p_endpoint: subscription.endpoint });
        } catch {
          console.warn('Could not expire stale order push subscription');
        }
        return;
      }
      if (!status || status >= 300) throw new Error('Order push rejected');
      sent += 1;
    }));
    for (const result of results) {
      if (result.status === 'rejected') {
        failed += 1;
        console.warn('An order notification could not be completed');
      }
    }
    return { sent, failed };
  }

  async function sendTelegramAlert(html, { warnOnFailure = false } = {}) {
    if (!telegram) return 'not_configured';
    const text = clampTelegramHtml(html, TELEGRAM_MAX_LENGTH);
    try {
      const result = await fetchImpl(`${TELEGRAM_API}/bot${telegram.token}/sendMessage`, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: telegram.chatId,
          text,
          parse_mode: 'HTML',
          disable_web_page_preview: true,
        }),
      });
      if (!result.ok) {
        if (warnOnFailure) console.warn('A Telegram notification could not be completed');
        return 'failed';
      }
      const data = await result.json().catch(() => null);
      if (data?.ok !== true) {
        if (warnOnFailure) console.warn('A Telegram notification could not be completed');
        return 'failed';
      }
      return 'sent';
    } catch {
      if (warnOnFailure) console.warn('A Telegram notification could not be completed');
      return 'failed';
    }
  }

  function verifyEventSignature(message, signature) {
    return Boolean(secret)
      && typeof signature === 'string'
      && HEX_SIGNATURE.test(signature)
      && timingSafeEqual(createHmac('sha256', secret).update(message).digest(), Buffer.from(signature, 'hex'));
  }

  async function runOrder(orderNumber) {
    const job = await rpc('rooh_claim_order_notifications', { p_secret: secret, p_order: orderNumber });
    if (!job) return;

    const tasks = [];
    if (push && Array.isArray(job.subscriptions) && job.subscriptions.length) {
      tasks.push(fanOutAdminPush(
        job.subscriptions,
        subscription => buildOrderPushPayload(orderNumber, job.order, subscription.language === 'en'),
      ));
    }
    if (telegram) {
      tasks.push(sendTelegramAlert(formatOrderReceiptHtml(job.order, orderNumber), { warnOnFailure: true }));
    }
    if (job.whatsapp) tasks.push((async () => {
      const state = whatsapp ? await sendWhatsApp(orderNumber, job.whatsapp) : 'failed';
      await rpc('rooh_finish_order_whatsapp', { p_secret: secret, p_order: orderNumber, p_state: state });
    })());
    if (metaConfig?.pixelId && metaConfig?.capiToken && job.order) {
      tasks.push(sendMetaCapiEvents([buildMetaPurchasePayload(orderNumber, job.order)], metaConfig, fetchImpl));
    }

    for (const result of await Promise.allSettled(tasks)) {
      if (result.status === 'rejected') console.warn('An order notification could not be completed');
    }
  }

  async function runAdminEvent(eventId) {
    const event = await rpc('rooh_claim_admin_alert_event', { p_secret: secret, p_event_id: eventId });
    if (!event) return;

    const eventType = event.event_type;
    const subjectId = event.subject_id;
    const payload = event.payload && typeof event.payload === 'object' ? event.payload : {};
    if (!ADMIN_EVENT_TYPES.has(eventType)) return;

    const tasks = [];
    if (push && Array.isArray(event.subscriptions) && event.subscriptions.length) {
      tasks.push(fanOutAdminPush(
        event.subscriptions,
        subscription => buildAdminEventPushPayload(eventType, subjectId, payload, subscription.language === 'en'),
      ));
    }
    if (telegram) {
      tasks.push(sendTelegramAlert(formatAdminEventTelegramHtml(eventType, subjectId, payload), { warnOnFailure: true }));
    }

    for (const result of await Promise.allSettled(tasks)) {
      if (result.status === 'rejected') console.warn('An admin notification could not be completed');
    }
  }

  async function handleAdminTestAlert(res, authorization, input) {
    const targets = await rpc('rooh_get_my_order_push_targets', {}, authorization);
    const enTest = input.language === 'en';
    const [pushResult, telegramResult] = await Promise.all([
      fanOutAdminPush(targets, subscription => {
        const en = subscription.language === 'en';
        return {
          title: en ? 'Rou7 test alert' : 'اختبار إشعارات رُوح',
          body: en ? 'Your admin push alerts are working.' : 'إشعارات لوحة الإدارة تعمل بنجاح.',
          lang: en ? 'en' : 'ar',
          tag: 'rou7-admin-test-alert',
          url: '/admin.html#orders',
        };
      }),
      sendTelegramAlert(formatTestAlertTelegramHtml(enTest)),
    ]);
    return response(res, 200, { ok: true, push: pushResult, telegram: telegramResult });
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
      try {
        const purgedCount = await rpc('rooh_purge_stale_customer_push', {
          p_secret: secret,
          p_endpoints: stale,
        }, authorization);
        purged = Number.isInteger(purgedCount) ? purgedCount : stale.length;
      } catch {
        console.warn('Could not purge stale customer push subscriptions');
      }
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
      if (typeof orderNumber !== 'string' || !ORDER_NUMBER.test(orderNumber) || !verifyEventSignature(orderNumber, signature)) {
        return response(res, 403, { code: 'INVALID_EVENT' });
      }
      try {
        await runOrder(orderNumber);
        return response(res, 200, { ok: true });
      } catch {
        return response(res, 503, { code: 'NOTIFICATIONS_UNAVAILABLE' });
      }
    }

    if (input.action === 'admin-event') {
      const { eventId, eventType, subjectId, signature } = input;
      if (typeof eventId !== 'string' || !UUID.test(eventId) ||
          typeof eventType !== 'string' || !ADMIN_EVENT_TYPES.has(eventType) ||
          typeof subjectId !== 'string' || !subjectId.trim() || subjectId.length > 128 ||
          !verifyEventSignature(`${eventType}:${eventId}:${subjectId}`, signature)) {
        return response(res, 403, { code: 'INVALID_EVENT' });
      }
      try {
        await runAdminEvent(eventId);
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
      if (input.action === 'settings') {
        return response(res, 200, { publicKey: push?.publicKey || null, telegramConfigured: Boolean(telegram) });
      }
      if (input.action === 'test-alert') {
        return await handleAdminTestAlert(res, authorization, input);
      }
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
