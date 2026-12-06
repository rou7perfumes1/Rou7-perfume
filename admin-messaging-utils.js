// ============================================================================
// ROU7 PERFUME — Admin Customer Messaging & Push Helpers (admin-messaging-utils.js)
// Shared pure helpers for order-status Web Push payloads, RPC dispatch, and
// customer directory filtering. Loaded before admin.js and testable in Node.
// ============================================================================
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root && typeof root === 'object') {
    root.RoohAdminMessaging = api;
  }
  if (typeof window !== 'undefined' && window && typeof window === 'object') {
    window.RoohAdminMessaging = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const ALLOWED_CATEGORIES = ['order_update', 'support', 'promo', 'announcement'];
  const ALLOWED_CATEGORY_SET = new Set(ALLOWED_CATEGORIES);
  const MAX_TITLE_LENGTH = 160;
  const MAX_BODY_LENGTH = 2000;
  const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const CUSTOMER_PUSH_URL_PATTERN = /^\/(?:account\.html)(?:[?#][A-Za-z0-9_=&%-]*)?$/;
  const PUSH_TAG_PATTERN = /^[A-Za-z0-9._:-]{1,64}$/;

  const STATUS_PUSH_TEMPLATES = {
    confirmed: {
      ar: {
        title: 'تم تأكيد طلبك {ref}',
        body: 'تم تأكيد طلبك رقم {ref} وجارٍ تجهيزه للشحن.',
        trackingPrefix: ' رقم التتبع: ',
      },
      en: {
        title: 'Order {ref} confirmed',
        body: 'Your order {ref} is confirmed and being prepared for shipment.',
        trackingPrefix: ' Tracking: ',
      },
    },
    processing: {
      ar: {
        title: 'جاري تجهيز طلبك {ref}',
        body: 'بدأنا تجهيز طلبك رقم {ref} وسيتم تحديثك فور شحنه.',
        trackingPrefix: ' رقم التتبع: ',
      },
      en: {
        title: 'Preparing your order {ref}',
        body: 'We are preparing your order {ref} and will update you once shipped.',
        trackingPrefix: ' Tracking: ',
      },
    },
    shipped: {
      ar: {
        title: 'تم شحن طلبك {ref}',
        body: 'خرج طلبك رقم {ref} مع شركة الشحن وهو في الطريق إليك.',
        trackingPrefix: ' رقم التتبع: ',
      },
      en: {
        title: 'Order {ref} shipped',
        body: 'Your order {ref} is on the way with the courier.',
        trackingPrefix: ' Tracking: ',
      },
    },
    delivered: {
      ar: {
        title: 'تم تسليم طلبك {ref}',
        body: 'تم تسليم طلبك رقم {ref} بنجاح. نتمنى لك تجربة عطرية مميزة مع رُوح.',
        trackingPrefix: '',
      },
      en: {
        title: 'Order {ref} delivered',
        body: 'Your order {ref} has been delivered. Enjoy your Rou7 fragrance!',
        trackingPrefix: '',
      },
    },
    cancelled: {
      ar: {
        title: 'تم إلغاء طلبك {ref}',
        body: 'تم إلغاء الطلب رقم {ref}. إذا كان لديك أي استفسار يمكنك مراسلتنا.',
        trackingPrefix: '',
      },
      en: {
        title: 'Order {ref} cancelled',
        body: 'Your order {ref} has been cancelled. Reach out if you have any questions.',
        trackingPrefix: '',
      },
    },
  };

  const CATEGORY_META = {
    order_update: { ar: 'تحديث طلب', en: 'Order update', tone: 'order' },
    support: { ar: 'رسالة دعم', en: 'Support', tone: 'support' },
    promo: { ar: 'عرض خاص', en: 'Special offer', tone: 'promo' },
    announcement: { ar: 'إعلان عام', en: 'Announcement', tone: 'announcement' },
  };

  function normalizeLang(lang) {
    return lang === 'en' ? 'en' : 'ar';
  }

  function resolveFetch(fetchImpl) {
    if (typeof fetchImpl === 'function') return fetchImpl;
    if (typeof fetch === 'function') return fetch.bind(globalThis);
    return null;
  }

  function createTimeoutSignal(signal, timeoutMs) {
    if (signal) return signal;
    if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
      return AbortSignal.timeout(timeoutMs);
    }
    return undefined;
  }

  function sanitizePushTag(rawTag, fallback = 'rou7-customer-message') {
    const cleaned = String(rawTag || '').trim().replace(/[^A-Za-z0-9._:-]/g, '-').slice(0, 64);
    return PUSH_TAG_PATTERN.test(cleaned) ? cleaned : fallback;
  }

  function createCodedError(code, message, status = 0) {
    const err = new Error(message || code);
    err.code = code;
    if (status) err.status = status;
    return err;
  }

  /**
   * Builds a localized customer-notify Web Push payload for an order status change.
   * Returns null for guest orders (no user_id) or non-notifying statuses (e.g. pending).
   */
  function buildCustomerStatusPushPayload({ order, status, lang } = {}) {
    const userId = typeof order?.user_id === 'string' ? order.user_id.trim() : '';
    if (!userId) return null;

    const normalizedStatus = String(status || order?.status || '').trim().toLowerCase();
    const localeTemplates = STATUS_PUSH_TEMPLATES[normalizedStatus];
    if (!localeTemplates) return null;

    const language = normalizeLang(lang);
    const tpl = localeTemplates[language];
    const orderRef = String(order?.order_number || order?.id || '').trim() || 'RO';
    const tracking = String(order?.bosta_tracking_number || '').trim();

    const title = tpl.title.replace(/\{ref\}/g, orderRef).slice(0, MAX_TITLE_LENGTH).trim();
    const baseBody = tpl.body.replace(/\{ref\}/g, orderRef);
    const body = (tracking && tpl.trackingPrefix ? `${baseBody}${tpl.trackingPrefix}${tracking}` : baseBody)
      .slice(0, MAX_BODY_LENGTH)
      .trim();

    return {
      action: 'customer-notify',
      userId,
      title,
      body,
      url: '/account.html#orders',
      tag: sanitizePushTag(`rou7-order-${orderRef}`, 'rou7-order-update'),
      lang: language,
    };
  }

  /**
   * Best-effort dispatcher for POST /api/order-notifications { action: 'customer-notify', ... }.
   * Never throws so calling workflows (like order status updates) can keep their primary save status.
   */
  async function dispatchCustomerNotify(payload, { getAdminHeaders, fetchImpl, signal, timeoutMs = 10000 } = {}) {
    if (!payload || typeof payload !== 'object') {
      return { ok: false, skipped: true, reason: 'invalid_payload' };
    }

    const broadcast = payload.broadcast === true;
    const userId = typeof payload.userId === 'string' ? payload.userId.trim() : '';
    const title = typeof payload.title === 'string' ? payload.title.trim().slice(0, MAX_TITLE_LENGTH) : '';
    const body = typeof payload.body === 'string' ? payload.body.trim().slice(0, MAX_BODY_LENGTH) : '';

    if ((!broadcast && !userId) || !title || !body) {
      return { ok: false, skipped: true, reason: 'missing_fields' };
    }

    const fetcher = resolveFetch(fetchImpl);
    if (typeof getAdminHeaders !== 'function' || !fetcher) {
      return { ok: false, skipped: true, reason: 'transport_unavailable' };
    }

    const url = typeof payload.url === 'string' && CUSTOMER_PUSH_URL_PATTERN.test(payload.url)
      ? payload.url
      : '/account.html#messages';
    const lang = normalizeLang(payload.lang);
    const tag = sanitizePushTag(payload.tag, 'rou7-customer-message');

    const requestBody = {
      action: 'customer-notify',
      ...(broadcast ? { broadcast: true } : { userId }),
      title,
      body,
      url,
      lang,
      tag,
    };

    try {
      const headers = await getAdminHeaders({ 'Content-Type': 'application/json' });
      const res = await fetcher('/api/order-notifications', {
        method: 'POST',
        cache: 'no-store',
        headers,
        body: JSON.stringify(requestBody),
        signal: createTimeoutSignal(signal, timeoutMs),
      });
      const data = await res?.json?.().catch(() => null);
      if (!res || !res.ok) {
        return {
          ok: false,
          status: res?.status || 0,
          code: data?.code || 'PUSH_FAILED',
        };
      }
      return {
        ok: true,
        sent: Number(data?.sent || 0),
        failed: Number(data?.failed || 0),
        purged: Number(data?.purged || 0),
      };
    } catch (err) {
      return {
        ok: false,
        status: 0,
        code: err?.code || 'PUSH_ERROR',
        error: err?.message || 'Push notification failed',
      };
    }
  }

  /**
   * Sends a best-effort Web Push notification when a registered customer's order status changes.
   * Skips guest orders (user_id == null) before requesting admin headers.
   */
  async function sendCustomerOrderStatusPush(order, newStatus, { lang, getAdminHeaders, fetchImpl, signal } = {}) {
    if (!order || typeof order.user_id !== 'string' || !order.user_id.trim()) {
      return { ok: false, skipped: true, reason: 'guest_order' };
    }
    const payload = buildCustomerStatusPushPayload({ order, status: newStatus, lang });
    if (!payload) {
      return { ok: false, skipped: true, reason: 'no_push_for_status' };
    }
    return dispatchCustomerNotify(payload, { getAdminHeaders, fetchImpl, signal });
  }

  /**
   * Validates admin composer input before invoking rooh_admin_send_customer_message.
   */
  function validateAdminMessageInput(input) {
    const broadcast = Boolean(input?.broadcast);
    const userId = broadcast ? '' : (typeof input?.userId === 'string' ? input.userId.trim() : '');
    const rawOrderId = !broadcast && typeof input?.orderId === 'string' ? input.orderId.trim() : '';
    const category = typeof input?.category === 'string' ? input.category.trim() : '';
    const title = typeof input?.title === 'string' ? input.title.trim() : '';
    const body = typeof input?.body === 'string' ? input.body.trim() : '';

    if (!ALLOWED_CATEGORY_SET.has(category)) {
      return { ok: false, code: 'INVALID_CATEGORY' };
    }
    if (!title || title.length > MAX_TITLE_LENGTH) {
      return { ok: false, code: 'INVALID_TITLE' };
    }
    if (!body || body.length > MAX_BODY_LENGTH) {
      return { ok: false, code: 'INVALID_BODY' };
    }
    if (!broadcast && !UUID_PATTERN.test(userId)) {
      return { ok: false, code: 'INVALID_RECIPIENT' };
    }
    if (rawOrderId && !UUID_PATTERN.test(rawOrderId)) {
      return { ok: false, code: 'INVALID_ORDER' };
    }

    return {
      ok: true,
      data: {
        broadcast,
        userId: broadcast ? null : userId,
        orderId: broadcast ? null : (rawOrderId || null),
        category,
        title,
        body,
      },
    };
  }

  /**
   * Persists an admin customer message (direct or broadcast) via rooh_admin_send_customer_message,
   * then optionally dispatches a customer-notify Web Push when opted in.
   */
  async function sendAdminCustomerMessage({
    supabaseUrl,
    getAdminHeaders,
    fetchImpl,
    onAuthError,
    input,
    sendPush = false,
    lang = 'ar',
    timeoutMs = 10000,
  } = {}) {
    const validation = validateAdminMessageInput(input);
    if (!validation.ok) {
      throw createCodedError(validation.code, validation.code);
    }

    const baseUrl = String(supabaseUrl || '').replace(/\/+$/, '');
    const fetcher = resolveFetch(fetchImpl);
    if (!baseUrl || typeof getAdminHeaders !== 'function' || !fetcher) {
      throw createCodedError('CONFIG_MISSING', 'Messaging transport unavailable');
    }

    const { data } = validation;
    const headers = await getAdminHeaders({ 'Content-Type': 'application/json' });
    const res = await fetcher(`${baseUrl}/rest/v1/rpc/rooh_admin_send_customer_message`, {
      method: 'POST',
      cache: 'no-store',
      headers,
      signal: createTimeoutSignal(undefined, timeoutMs),
      body: JSON.stringify({
        p_user_id: data.userId,
        p_broadcast: data.broadcast,
        p_order_id: data.orderId,
        p_category: data.category,
        p_title: data.title,
        p_body: data.body,
      }),
    });

    if (res.status === 401 || res.status === 403) {
      onAuthError?.(res.status, headers.Authorization);
    }

    const rawText = await res.text().catch(() => '');
    let parsed = null;
    if (rawText) {
      try { parsed = JSON.parse(rawText); } catch (_) {}
    }

    if (!res.ok) {
      const msg = parsed?.message || parsed?.error || rawText || `Message RPC failed (${res.status})`;
      const code = parsed?.code || (/ADMIN_REQUIRED|INVALID_RECIPIENT|INVALID_ORDER|INVALID_CATEGORY|INVALID_TITLE|INVALID_BODY/.test(msg)
        ? msg.match(/ADMIN_REQUIRED|INVALID_RECIPIENT|INVALID_ORDER|INVALID_CATEGORY|INVALID_TITLE|INVALID_BODY/)[0]
        : 'SEND_FAILED');
      throw createCodedError(code, msg, res.status);
    }

    const sent = Number(parsed?.sent || 0);
    const userIds = Array.isArray(parsed?.userIds) ? parsed.userIds : [];
    let pushResult = null;

    if (sendPush === true && sent > 0) {
      pushResult = await dispatchCustomerNotify({
        broadcast: data.broadcast,
        ...(data.broadcast ? {} : { userId: data.userId }),
        title: data.title,
        body: data.body,
        url: '/account.html#messages',
        tag: data.category === 'promo' ? 'rou7-promo' : 'rou7-customer-message',
        lang: normalizeLang(lang),
      }, { getAdminHeaders, fetchImpl });
    }

    return { sent, userIds, pushResult };
  }

  function filterCustomers(customers, query) {
    const list = Array.isArray(customers) ? customers : [];
    const q = String(query || '').trim().toLowerCase();
    if (!q) return list;
    return list.filter(customer => {
      if (!customer || typeof customer !== 'object') return false;
      const email = String(customer.email || '').toLowerCase();
      const name = String(customer.full_name || '').toLowerCase();
      const id = String(customer.id || '').toLowerCase();
      return email.includes(q) || name.includes(q) || id.includes(q);
    });
  }

  function getCategoryMeta(category, lang) {
    const key = String(category || '').toLowerCase();
    const entry = CATEGORY_META[key] || { ar: key || 'رسالة', en: key || 'Message', tone: 'support' };
    return {
      label: normalizeLang(lang) === 'en' ? entry.en : entry.ar,
      tone: entry.tone,
    };
  }

  return {
    ALLOWED_CATEGORIES,
    MAX_TITLE_LENGTH,
    MAX_BODY_LENGTH,
    buildCustomerStatusPushPayload,
    dispatchCustomerNotify,
    sendCustomerOrderStatusPush,
    validateAdminMessageInput,
    sendAdminCustomerMessage,
    filterCustomers,
    getCategoryMeta,
  };
});
