/**
 * ROU7 PERFUME — Storefront activity
 * Sends only the fields used by aggregate reports.
 */

// Where a visit came from, read once at the start of a session: the link's utm tags first,
// then the page that sent the visitor. Meta ad links tagged utm_medium=paid (or cpc/ads) count as ads.
function roohTrafficSource(search, referrer, ownHost) {
  const params = new URLSearchParams(search || '');
  const utm = (params.get('utm_source') || '').toLowerCase();
  const medium = (params.get('utm_medium') || '').toLowerCase();
  const campaign = (params.get('utm_campaign') || '').trim().slice(0, 100) || null;
  let host = '';
  try { host = referrer ? new URL(referrer).hostname.toLowerCase() : ''; } catch (_) {}
  if (host && ownHost && host === String(ownHost).toLowerCase()) host = '';
  const from = `${utm} ${host}`;
  const word = (text, words) => text.split(/[^a-z0-9]+/).some(w => words.includes(w));
  const paid = /paid|cpc|ppc/.test(medium) || word(medium, ['ad', 'ads']);
  let source;
  if ((/facebook|instagram|meta/.test(utm) || word(utm, ['fb', 'ig'])) && paid) source = 'meta_ad';
  else if (/instagram/.test(from) || word(utm, ['ig'])) source = 'instagram';
  else if (/facebook|fb\.com|fb\.me/.test(from) || word(utm, ['fb', 'meta']) || params.has('fbclid')) source = 'facebook';
  else if (/google/.test(from) || params.has('gclid')) source = 'google';
  else if (/tiktok/.test(from)) source = 'tiktok';
  else if (/whatsapp|wa\.me/.test(from)) source = 'whatsapp';
  else if (utm || host) source = 'other';
  else source = 'direct';
  return { source, campaign: campaign || (source === 'other' && host ? host.slice(0, 100) : null) };
}

const roohDevice = width => (width < 768 ? 'mobile' : width < 1100 ? 'tablet' : 'desktop');

if (typeof module !== 'undefined' && module.exports) module.exports = { roohTrafficSource, roohDevice };

(() => {
  'use strict';
  if (typeof window === 'undefined') return;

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

  // Read once per session: source, device, and a first-party random browser id (no personal data)
  // so a visitor coming back on another day is recognised.
  const visitKey = 'rooh-analytics-visit';
  let visit;
  function getVisit() {
    if (visit) return visit;
    try { visit = JSON.parse(sessionStorage.getItem(visitKey) || 'null'); } catch (_) {}
    if (!visit) {
      let visitorId = null;
      let returning = false;
      try {
        visitorId = localStorage.getItem('rooh-visitor');
        returning = Boolean(visitorId);
        if (!visitorId) {
          visitorId = 'v_' + (globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2));
          localStorage.setItem('rooh-visitor', visitorId);
        }
      } catch (_) {}
      // The screen, not the window: a desktop browser in half a screen is still a desktop.
      const width = globalThis.screen?.width > 0 ? globalThis.screen.width : globalThis.innerWidth > 0 ? globalThis.innerWidth : 1024;
      visit = { ...roohTrafficSource(location.search, document.referrer, location.hostname), device: roohDevice(width), visitor_id: visitorId, is_returning: returning };
      try { sessionStorage.setItem(visitKey, JSON.stringify(visit)); } catch (_) {}
    }
    return visit;
  }

  async function sendEvent(eventType, payload = {}) {
    const event = {
      event_type: eventType,
      session_id: getSessionId(),
      timestamp: new Date().toISOString(),
      path: location.pathname,
      ...getVisit(),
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
