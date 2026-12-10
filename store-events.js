/**
 * ROU7 PERFUME — Storefront Meta Pixel & Conversions API Event Bridge
 * Coordinates first-party /api/commerce-events CAPI dispatch with Meta Pixel (fbq)
 * via shared UUID event IDs, preserves _fbc/_fbp attribution, and tracks WhatsApp clicks.
 */
(() => {
  'use strict';

  try {
    const searchParams = new URLSearchParams(location.search || '');
    if (
      searchParams.has('layout-preview')
      || /\/(?:admin|account)(?:\.html)?\/?$/.test(location.pathname || '')
    ) {
      return;
    }
  } catch (_) {}

  const MAX_QUEUE = 30;
  const CHECKOUT_DEDUP_KEY = 'rooh-meta-checkout-pending';
  const CHECKOUT_DEDUP_TTL_MS = 15000;
  const COOKIE_MAX_AGE_SEC = 7776000;
  const FBP_PATTERN = /^fb\.[0-9]+\.[0-9]+\.[A-Za-z0-9_-]{1,64}$/;
  const FBC_PATTERN = /^fb\.[0-9]+\.[0-9]+\.[A-Za-z0-9._-]{1,256}$/;
  const FBCLID_PATTERN = /^[A-Za-z0-9._-]{1,256}$/;
  const CONTENT_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
  const CONTACT_CHANNEL_PATTERN = /^[A-Za-z0-9_-]{1,40}$/;
  const ALLOWED_CAPI_EVENTS = new Set([
    'PageView',
    'ViewContent',
    'AddToCart',
    'InitiateCheckout',
    'Search',
    'Contact',
  ]);
  const WHATSAPP_TRIGGER_SELECTOR = '#whatsappFloat, #pdpWaBtn, #whatsappOrderBtn, #btnCustomPerfumeOrder, a[href*="wa.me/"], a[href*="api.whatsapp.com/"]';

  let state = 'loading';
  let config = { enabled: false, pixelId: '', capiEnabled: false, currency: 'EGP' };
  let fbqBootstrapped = false;
  let activeProduct = null;
  let memFbp = '';
  let memFbc = '';
  const eventQueue = [];

  function createEventId() {
    try {
      if (typeof globalThis.crypto?.randomUUID === 'function') {
        return globalThis.crypto.randomUUID();
      }
    } catch (_) {}
    const rnd = () => Math.floor((1 + Math.random()) * 0x10000).toString(16).slice(1);
    const variant = (8 + Math.floor(Math.random() * 4)).toString(16);
    return `${rnd()}${rnd()}-${rnd()}-4${rnd().slice(1)}-${variant}${rnd().slice(1)}-${rnd()}${rnd()}${rnd()}`;
  }

  function readCookie(name) {
    try {
      const raw = typeof document !== 'undefined' ? String(document.cookie || '') : '';
      if (!raw) return '';
      const prefix = `${name}=`;
      for (const part of raw.split(';')) {
        const trimmed = part.trim();
        if (!trimmed.startsWith(prefix)) continue;
        const val = trimmed.slice(prefix.length).trim();
        try {
          return decodeURIComponent(val);
        } catch (_) {
          return val;
        }
      }
    } catch (_) {}
    return '';
  }

  function writeCookie(name, value) {
    try {
      if (typeof document === 'undefined') return;
      const secure = location?.protocol === 'https:' ? '; Secure' : '';
      document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=${COOKIE_MAX_AGE_SEC}; SameSite=Lax${secure}`;
    } catch (_) {}
  }

  function randomFbpDigits() {
    try {
      if (typeof globalThis.crypto?.getRandomValues === 'function') {
        const arr = new Uint32Array(2);
        globalThis.crypto.getRandomValues(arr);
        const num = ((BigInt(arr[0]) << 32n) | BigInt(arr[1])) % 9000000000n + 1000000000n;
        return num.toString();
      }
    } catch (_) {}
    return String(Math.floor(1000000000 + Math.random() * 9000000000));
  }

  function syncMetaIdentifiers() {
    try {
      const params = new URLSearchParams(location.search || '');
      const rawFbclid = params.get('fbclid');
      const fbclid = typeof rawFbclid === 'string' ? rawFbclid.trim() : '';
      if (fbclid && FBCLID_PATTERN.test(fbclid)) {
        const existingCookieFbc = readCookie('_fbc');
        const existingSuffix = existingCookieFbc.split('.').slice(3).join('.');
        if (FBC_PATTERN.test(existingCookieFbc) && existingSuffix === fbclid) {
          memFbc = existingCookieFbc;
        } else {
          const nextFbc = `fb.1.${Date.now()}.${fbclid}`;
          if (FBC_PATTERN.test(nextFbc)) {
            memFbc = nextFbc;
            writeCookie('_fbc', nextFbc);
          }
        }
      } else {
        const cookieFbc = readCookie('_fbc');
        if (FBC_PATTERN.test(cookieFbc)) memFbc = cookieFbc;
      }
    } catch (_) {}

    const cookieFbp = readCookie('_fbp');
    if (FBP_PATTERN.test(cookieFbp)) {
      memFbp = cookieFbp;
    } else if (!FBP_PATTERN.test(memFbp)) {
      const nextFbp = `fb.1.${Date.now()}.${randomFbpDigits()}`;
      if (FBP_PATTERN.test(nextFbp)) {
        memFbp = nextFbp;
        writeCookie('_fbp', nextFbp);
      }
    }
  }

  function getFbp() {
    const cookieFbp = readCookie('_fbp');
    if (FBP_PATTERN.test(cookieFbp)) {
      memFbp = cookieFbp;
      return cookieFbp;
    }
    return FBP_PATTERN.test(memFbp) ? memFbp : undefined;
  }

  function getFbc() {
    const cookieFbc = readCookie('_fbc');
    if (FBC_PATTERN.test(cookieFbc)) {
      memFbc = cookieFbc;
      return cookieFbc;
    }
    return FBC_PATTERN.test(memFbc) ? memFbc : undefined;
  }

  function sanitizeId(raw) {
    const id = typeof raw === 'string' || typeof raw === 'number' ? String(raw).trim() : '';
    return CONTENT_ID_PATTERN.test(id) ? id : '';
  }

  function toPositiveAmount(value) {
    if (value === null || value === undefined || value === '') return undefined;
    const num = Number(value);
    if (!Number.isFinite(num) || num < 0) return undefined;
    return Number(num.toFixed(2));
  }

  function cleanText(value, maxLen) {
    if (typeof value !== 'string') return '';
    return value.replace(/[\r\n\t\0-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLen);
  }

  function buildEventSourceUrl() {
    const pathname = typeof location?.pathname === 'string' && location.pathname.startsWith('/')
      ? location.pathname
      : '/';
    const search = typeof location?.search === 'string' ? location.search : '';
    return `${pathname}${search}`;
  }

  function buildItemsPayload(items) {
    const ids = [];
    const seen = new Set();
    const contents = [];
    let numItems = 0;
    let totalValue = 0;
    let hasValue = false;
    if (!Array.isArray(items)) return { content_ids: [], contents: [], num_items: 0, total_value: undefined };

    for (const item of items) {
      if (!item || typeof item !== 'object') continue;
      const rawQty = Number(item.qty ?? item.quantity);
      const qty = Number.isFinite(rawQty) && Math.trunc(rawQty) >= 1 ? Math.min(1000, Math.trunc(rawQty)) : 1;
      numItems += qty;

      const itemPrice = toPositiveAmount(item.item_price ?? item.price);
      if (itemPrice !== undefined) {
        totalValue += itemPrice * qty;
        hasValue = true;
      }

      const expandedBoxIds = item.is_custom_box && Array.isArray(item.perfume_ids)
        ? item.perfume_ids.map(sanitizeId).filter(Boolean)
        : [];

      if (expandedBoxIds.length > 0) {
        for (const pid of expandedBoxIds) {
          if (!seen.has(pid) && ids.length < 50) {
            seen.add(pid);
            ids.push(pid);
          }
          if (contents.length < 50) contents.push({ id: pid, quantity: qty });
        }
        continue;
      }

      const pid = sanitizeId(item.meta_content_id || item.id);
      if (!pid || item.is_custom_box || /^gift_tier_/i.test(pid)) continue;
      if (!seen.has(pid) && ids.length < 50) {
        seen.add(pid);
        ids.push(pid);
      }
      if (contents.length < 50) {
        contents.push({
          id: pid,
          quantity: qty,
          ...(itemPrice !== undefined ? { item_price: itemPrice } : {}),
        });
      }
    }
    return {
      content_ids: ids,
      contents,
      num_items: numItems,
      total_value: hasValue ? Number(totalValue.toFixed(2)) : undefined,
    };
  }

  function buildCheckoutCustomData(cartSummary = {}) {
    const hasExplicitIds = Array.isArray(cartSummary?.content_ids) && cartSummary.content_ids.length > 0;
    const hasExplicitContents = Array.isArray(cartSummary?.contents) && cartSummary.contents.length > 0;
    const built = Array.isArray(cartSummary?.items) ? buildItemsPayload(cartSummary.items) : null;

    const contentIds = hasExplicitIds
      ? cartSummary.content_ids.map(sanitizeId).filter(Boolean).slice(0, 50)
      : (built?.content_ids || []);

    const contents = hasExplicitContents
      ? cartSummary.contents
          .map(entry => {
            const id = sanitizeId(entry?.id);
            if (!id) return null;
            const rawQty = Number(entry?.quantity ?? entry?.qty);
            const qty = Number.isFinite(rawQty) && Math.trunc(rawQty) >= 1 ? Math.min(1000, Math.trunc(rawQty)) : 1;
            const itemPrice = toPositiveAmount(entry?.item_price ?? entry?.price);
            return { id, quantity: qty, ...(itemPrice !== undefined ? { item_price: itemPrice } : {}) };
          })
          .filter(Boolean)
          .slice(0, 50)
      : (built?.contents || []);

    const rawNum = cartSummary?.num_items ?? built?.num_items;
    const numItems = Number.isFinite(Number(rawNum)) && Math.trunc(Number(rawNum)) >= 0
      ? Math.min(1000, Math.trunc(Number(rawNum)))
      : undefined;
    const value = toPositiveAmount(cartSummary?.value !== undefined ? cartSummary.value : built?.total_value);

    return {
      ...(value !== undefined ? { value } : {}),
      ...(contentIds.length ? { content_type: 'product', content_ids: contentIds } : {}),
      ...(contents.length ? { contents } : {}),
      ...(numItems !== undefined ? { num_items: numItems } : {}),
    };
  }

  function ensureFbqBootstrap() {
    if (!config.enabled || !config.pixelId || fbqBootstrapped) return;
    fbqBootstrapped = true;
    try {
      if (typeof window.fbq !== 'function') {
        const stub = function() {
          if (stub.callMethod) {
            stub.callMethod.apply(stub, arguments);
          } else {
            stub.queue.push(arguments);
          }
        };
        if (!window._fbq) window._fbq = stub;
        stub.push = stub;
        stub.loaded = true;
        stub.version = '2.0';
        stub.queue = [];
        window.fbq = stub;
      }
      window.fbq.disablePushState = true;
      window.fbq('init', config.pixelId);

      if (typeof document?.createElement === 'function') {
        const script = document.createElement('script');
        script.async = true;
        script.src = 'https://connect.facebook.net/en_US/fbevents.js';
        script.onerror = () => {};
        const target = document.head || document.body || document.documentElement;
        target?.appendChild?.(script);
      }
    } catch (_) {}
  }

  function dispatchEntry(entry) {
    if (state !== 'ready' || !config.enabled || !config.pixelId) return;
    ensureFbqBootstrap();

    const eventId = entry.eventId || createEventId();
    const customData = { currency: config.currency || 'EGP', ...(entry.customData || {}) };

    try {
      if (typeof window.fbq === 'function') {
        // Manual advanced matching: the Pixel hashes these in the browser before sending.
        if (entry.userData) window.fbq('init', config.pixelId, entry.userData);
        window.fbq('track', entry.eventName, customData, { eventID: eventId });
      }
    } catch (_) {}

    if (entry.browserOnly === true || entry.eventName === 'Purchase') return;
    if (!ALLOWED_CAPI_EVENTS.has(entry.eventName)) return;
    if (config.capiEnabled === false) return;

    const fbp = getFbp();
    const fbc = getFbc();
    const payload = {
      eventName: entry.eventName,
      eventId,
      eventSourceUrl: entry.eventSourceUrl || buildEventSourceUrl(),
      ...(fbp ? { fbp } : {}),
      ...(fbc ? { fbc } : {}),
      customData,
    };

    try {
      const req = typeof fetch === 'function'
        ? fetch('/api/commerce-events', {
            method: 'POST',
            keepalive: true,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          })
        : null;
      if (req && typeof req.catch === 'function') req.catch(() => {});
    } catch (_) {}
  }

  function enqueueOrDispatch(entry) {
    if (state === 'disabled') return;
    if (state === 'ready') {
      dispatchEntry(entry);
      return;
    }
    if (eventQueue.length >= MAX_QUEUE) return;
    eventQueue.push({
      ...entry,
      eventId: entry.eventId || createEventId(),
      eventSourceUrl: entry.eventSourceUrl || buildEventSourceUrl(),
    });
  }

  function setActiveProduct(productMeta) {
    if (!productMeta || typeof productMeta !== 'object') {
      activeProduct = null;
      return;
    }
    const id = sanitizeId(productMeta.id);
    if (!id) {
      activeProduct = null;
      return;
    }
    activeProduct = {
      id,
      name: cleanText(productMeta.name || '', 200),
      category: cleanText(productMeta.category || '', 100),
      price: toPositiveAmount(productMeta.price),
    };
  }

  function trackPageView() {
    enqueueOrDispatch({
      eventName: 'PageView',
      customData: {},
    });
  }

  function trackViewContent(item = {}) {
    if (!item || typeof item !== 'object') return;
    const id = sanitizeId(item.id);
    const value = toPositiveAmount(item.price ?? item.value);
    const name = cleanText(item.name || item.content_name || '', 200);
    const category = cleanText(item.category || item.content_category || '', 100);
    const customData = {
      ...(value !== undefined ? { value } : {}),
      ...(id ? {
        content_type: 'product',
        content_ids: [id],
        contents: [{ id, quantity: 1, ...(value !== undefined ? { item_price: value } : {}) }],
      } : {}),
      ...(name ? { content_name: name } : {}),
      ...(category ? { content_category: category } : {}),
    };
    enqueueOrDispatch({ eventName: 'ViewContent', customData });
  }

  function trackAddToCart(item = {}) {
    if (!item || typeof item !== 'object') return;
    const id = sanitizeId(item.id);
    const rawQty = Number(item.qty ?? item.quantity ?? 1);
    const qty = Number.isFinite(rawQty) && Math.trunc(rawQty) >= 1 ? Math.min(1000, Math.trunc(rawQty)) : 1;
    const unitPrice = toPositiveAmount(item.price ?? item.unitPrice ?? item.item_price);
    const totalValue = unitPrice !== undefined ? Number((unitPrice * qty).toFixed(2)) : toPositiveAmount(item.value);
    const name = cleanText(item.name || item.content_name || '', 200);
    const category = cleanText(item.category || item.content_category || '', 100);

    const customData = {
      ...(totalValue !== undefined ? { value: totalValue } : {}),
      ...(id ? {
        content_type: 'product',
        content_ids: [id],
        contents: [{ id, quantity: qty, ...(unitPrice !== undefined ? { item_price: unitPrice } : {}) }],
      } : {}),
      num_items: qty,
      ...(name ? { content_name: name } : {}),
      ...(category ? { content_category: category } : {}),
    };
    enqueueOrDispatch({ eventName: 'AddToCart', customData });
  }

  function trackSearch(query) {
    const cleaned = cleanText(String(query ?? ''), 200);
    if (cleaned.length < 2) return;
    enqueueOrDispatch({
      eventName: 'Search',
      customData: { search_string: cleaned },
    });
  }

  function markCheckoutTransition(cartSummary = {}) {
    const eventId = createEventId();
    const dispatched = state === 'ready';
    try {
      sessionStorage.setItem(CHECKOUT_DEDUP_KEY, JSON.stringify({ eventId, ts: Date.now(), dispatched }));
    } catch (_) {}
    enqueueOrDispatch({
      eventName: 'InitiateCheckout',
      eventId,
      customData: buildCheckoutCustomData(cartSummary),
    });
  }

  function trackCheckoutPageLoad(cartSummary = {}) {
    let suppressDuplicate = false;
    try {
      const raw = sessionStorage.getItem(CHECKOUT_DEDUP_KEY);
      if (raw) {
        sessionStorage.removeItem(CHECKOUT_DEDUP_KEY);
        const parsed = JSON.parse(raw);
        const ts = Number(parsed?.ts);
        const age = Date.now() - ts;
        if (parsed?.dispatched === true && Number.isFinite(ts) && age >= -1000 && age <= CHECKOUT_DEDUP_TTL_MS) {
          suppressDuplicate = true;
        }
      }
    } catch (_) {}
    if (suppressDuplicate) return;

    enqueueOrDispatch({
      eventName: 'InitiateCheckout',
      eventId: createEventId(),
      customData: buildCheckoutCustomData(cartSummary),
    });
  }

  // Buyer details for Meta matching, in the Pixel's advanced matching format (country code on the phone, lowercase names).
  function purchaseUserData(customer) {
    const userData = { country: 'eg' };
    const digits = String(customer?.phone || '').replace(/\D/g, '');
    if (/^01[0125]\d{8}$/.test(digits)) userData.ph = `2${digits}`;
    const names = String(customer?.name || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (names.length) userData.fn = names[0];
    if (names.length > 1) userData.ln = names[names.length - 1];
    return userData;
  }

  function trackPurchase({ orderNumber, total, items, customer } = {}) {
    const orderId = cleanText(String(orderNumber || ''), 64);
    if (!orderId) return;
    const subtotal = toPositiveAmount(total) ?? 0;
    const built = buildItemsPayload(items);
    const customData = {
      value: subtotal,
      order_id: orderId,
      ...(built.content_ids.length ? { content_type: 'product', content_ids: built.content_ids } : {}),
      ...(built.contents.length ? { contents: built.contents } : {}),
      num_items: built.num_items,
    };
    enqueueOrDispatch({
      eventName: 'Purchase',
      eventId: `pur_${orderId}`,
      browserOnly: true,
      userData: purchaseUserData(customer),
      customData,
    });
  }

  function trackContact(meta = {}) {
    const rawChannel = typeof meta?.contact_channel === 'string' ? meta.contact_channel.trim() : 'whatsapp';
    const contactChannel = CONTACT_CHANNEL_PATTERN.test(rawChannel) ? rawChannel : 'whatsapp';

    const customIds = Array.isArray(meta?.content_ids) && meta.content_ids.length
      ? meta.content_ids.map(sanitizeId).filter(Boolean).slice(0, 50)
      : (activeProduct?.id ? [activeProduct.id] : []);
    const customName = cleanText(meta?.content_name || activeProduct?.name || '', 200);
    const customCategory = cleanText(meta?.content_category || activeProduct?.category || '', 100);
    const customValue = toPositiveAmount(meta?.value !== undefined ? meta.value : activeProduct?.price);

    const customData = {
      contact_channel: contactChannel,
      ...(customIds.length ? { content_type: 'product', content_ids: customIds } : {}),
      ...(customName ? { content_name: customName } : {}),
      ...(customCategory ? { content_category: customCategory } : {}),
      ...(customValue !== undefined ? { value: customValue } : {}),
    };
    enqueueOrDispatch({ eventName: 'Contact', customData });
  }

  function matchWhatsAppTarget(target) {
    if (!target) return null;
    if (typeof target.closest === 'function') {
      const matched = target.closest(WHATSAPP_TRIGGER_SELECTOR);
      if (matched) return matched;
    }
    const id = String(target.id || '');
    if (id === 'whatsappFloat' || id === 'pdpWaBtn' || id === 'whatsappOrderBtn' || id === 'btnCustomPerfumeOrder') {
      return target;
    }
    const href = String(target.href || target.getAttribute?.('href') || '');
    if (href.includes('wa.me/') || href.includes('api.whatsapp.com/')) {
      return target;
    }
    return null;
  }

  async function loadConfig() {
    try {
      const fetchOpts = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
        ? { signal: AbortSignal.timeout(5000) }
        : undefined;
      const res = await fetch('/api/commerce-events', fetchOpts);
      const data = res && res.ok ? await res.json().catch(() => null) : null;
      if (!data || !data.enabled || !data.pixelId) {
        state = 'disabled';
        eventQueue.length = 0;
        return;
      }
      config = {
        enabled: true,
        pixelId: String(data.pixelId).trim(),
        capiEnabled: data.capiEnabled !== false,
        currency: typeof data.currency === 'string' && data.currency.trim() ? data.currency.trim() : 'EGP',
      };
      state = 'ready';
      ensureFbqBootstrap();
      const pending = eventQueue.splice(0, MAX_QUEUE);
      for (const entry of pending) {
        dispatchEntry(entry);
      }
    } catch (_) {
      state = 'disabled';
      eventQueue.length = 0;
    }
  }

  syncMetaIdentifiers();

  try {
    document?.addEventListener?.('click', event => {
      const waTrigger = matchWhatsAppTarget(event?.target);
      if (!waTrigger) return;
      trackContact({ contact_channel: 'whatsapp' });
    });
  } catch (_) {}

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener?.('DOMContentLoaded', trackPageView, { once: true });
    } else {
      trackPageView();
    }
  }

  void loadConfig();

  window.RoohMeta = {
    setActiveProduct,
    trackPageView,
    trackViewContent,
    trackAddToCart,
    trackSearch,
    markCheckoutTransition,
    trackCheckoutPageLoad,
    trackPurchase,
    trackContact,
  };
})();
