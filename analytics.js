/**
 * ROU7 PERFUME — Storefront activity
 * Sends only the fields used by aggregate reports.
 */
(() => {
  'use strict';

  try { localStorage.removeItem('rooh-traffic-events'); } catch (_) {}
  if (new URLSearchParams(location.search).has('layout-preview') || /\/admin(?:\.html)?\/?$/.test(location.pathname)) return;

  const { SUPABASE_URL, SUPABASE_ANON } = window.RoohConstants || {};
  if (!SUPABASE_URL || !SUPABASE_ANON) return;

  const sessionKey = 'rooh-analytics-session';
  let sessionId;

  function getSessionId() {
    if (sessionId) return sessionId;
    try { sessionId = sessionStorage.getItem(sessionKey); } catch (_) {}
    if (!sessionId) {
      sessionId = 'sess_' + (globalThis.crypto?.randomUUID?.() || Date.now() + '_' + Math.random().toString(36).slice(2));
      try { sessionStorage.setItem(sessionKey, sessionId); } catch (_) {}
    }
    return sessionId;
  }

  async function sendEvent(eventType, payload = {}) {
    const event = {
      event_type: eventType,
      session_id: getSessionId(),
      timestamp: new Date().toISOString(),
      path: location.pathname,
      ...payload,
    };
    try {
      await fetch(SUPABASE_URL + '/rest/v1/traffic_events', {
        method: 'POST',
        headers: {
          apikey: SUPABASE_ANON,
          Authorization: 'Bearer ' + SUPABASE_ANON,
          'Content-Type': 'application/json',
          Prefer: 'return=minimal',
        },
        referrerPolicy: 'no-referrer',
        body: JSON.stringify(event),
      });
    } catch (_) {
      // Analytics must not interfere with browsing or checkout.
    }
  }

  function trackPageView() {
    return sendEvent('page_view');
  }

  function trackProductView(productId, productName, productPrice) {
    return sendEvent('product_view', {
      product_id: productId,
      product_name: productName,
      product_price: productPrice,
    });
  }

  function trackCheckoutVisit(cartValue, itemCount) {
    return sendEvent('checkout_visit', { cart_value: cartValue, item_count: itemCount });
  }

  function trackAddToCart(productId, productName, price, quantity) {
    return sendEvent('add_to_cart', {
      product_id: productId,
      product_name: productName,
      price,
      quantity,
    });
  }

  function trackOrderPlaced(orderValue, items) {
    return sendEvent('order_placed', {
      order_value: orderValue,
      items: items.map(({ id, qty }) => ({ id, qty })),
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', trackPageView);
  } else {
    trackPageView();
  }

  window.RoohAnalytics = {
    trackPageView,
    trackProductView,
    trackCheckoutVisit,
    trackAddToCart,
    trackOrderPlaced,
  };
})();
