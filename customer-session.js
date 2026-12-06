// ============================================================================
// ROU7 PERFUME — Shared Storefront Customer Session Helper (customer-session.js)
// Reads Supabase customer auth state from localStorage, refreshes expiring
// customer JWTs safely, and updates header/drawer unread inbox indicators.
// ============================================================================
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root && typeof root === 'object') {
    root.RoohCustomerSession = api;
  }
  if (typeof window !== 'undefined' && window && typeof window === 'object') {
    window.RoohCustomerSession = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  const STORAGE_KEY = 'rou7-customer-session-v1';
  const EXPIRY_SKEW_MS = 60 * 1000;
  const REQUEST_TIMEOUT_MS = 8000;

  let inFlightRefresh = null;
  let inFlightIndicator = null;
  let pendingIndicatorRefresh = false;
  let hasInitializedIndicator = false;

  function getConstants() {
    return root?.RoohConstants || (typeof window !== 'undefined' ? window.RoohConstants : null) || null;
  }

  function getSupabaseConfig() {
    const constants = getConstants();
    return {
      supabaseUrl: String(constants?.SUPABASE_URL || '').replace(/\/+$/, ''),
      supabaseAnon: String(constants?.SUPABASE_ANON || ''),
    };
  }

  function getStorage() {
    if (typeof localStorage !== 'undefined') return localStorage;
    return root?.localStorage || null;
  }

  function getFetch() {
    if (typeof fetch === 'function') return fetch.bind(globalThis);
    if (typeof root?.fetch === 'function') return root.fetch.bind(root);
    return null;
  }

  function getDocument() {
    if (typeof document !== 'undefined') return document;
    return root?.document || null;
  }

  function isAdminAppMetadata(appMeta) {
    if (!appMeta || typeof appMeta !== 'object') return false;
    if (String(appMeta.role || '').toLowerCase() === 'admin') return true;
    if (Array.isArray(appMeta.roles)) {
      return appMeta.roles.some(entry => String(entry || '').toLowerCase() === 'admin');
    }
    return false;
  }

  function decodeJwtPayload(token) {
    if (typeof token !== 'string') return null;
    const parts = token.split('.');
    if (parts.length !== 3 || !parts[1]) return null;
    try {
      const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
      let json = '';
      if (typeof atob === 'function') {
        const binary = atob(padded);
        json = typeof TextDecoder === 'function'
          ? new TextDecoder().decode(Uint8Array.from(binary, ch => ch.charCodeAt(0)))
          : binary;
      } else if (typeof Buffer === 'function') {
        json = Buffer.from(padded, 'base64').toString('utf8');
      } else {
        return null;
      }
      const parsed = JSON.parse(json);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch (_) {
      return null;
    }
  }

  function isAdminToken(token) {
    const payload = decodeJwtPayload(token);
    if (!payload) return false;
    if (payload.is_anonymous === true) return true;
    if (String(payload.role || '').toLowerCase() === 'service_role') return true;
    return isAdminAppMetadata(payload.app_metadata);
  }

  function isConfirmedCustomer(user) {
    if (!user || typeof user !== 'object') return false;
    if (user.is_anonymous === true) return false;
    if (isAdminAppMetadata(user.app_metadata)) return false;
    return Boolean(user.email_confirmed_at || user.confirmed_at);
  }

  function parseExpiryMs(session) {
    if (!session || typeof session !== 'object') return 0;
    const raw = session.expires_at;
    if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
      return raw > 1e12 ? raw : raw * 1000;
    }
    if (typeof raw === 'string' && raw.trim()) {
      const trimmed = raw.trim();
      if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
        const num = Number(trimmed);
        if (Number.isFinite(num) && num > 0) return num > 1e12 ? num : num * 1000;
      }
      const parsed = Date.parse(trimmed);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
    const jwtPayload = decodeJwtPayload(session.access_token);
    if (typeof jwtPayload?.exp === 'number' && Number.isFinite(jwtPayload.exp) && jwtPayload.exp > 0) {
      return jwtPayload.exp * 1000;
    }
    return 0;
  }

  function computeExpiresAtSeconds(payload, currentNowMs) {
    if (typeof payload?.expires_at === 'number' && Number.isFinite(payload.expires_at) && payload.expires_at > 0) {
      return payload.expires_at > 1e12 ? Math.floor(payload.expires_at / 1000) : Math.floor(payload.expires_at);
    }
    if (typeof payload?.expires_in === 'number' && Number.isFinite(payload.expires_in) && payload.expires_in > 0) {
      return Math.floor(currentNowMs / 1000) + Math.floor(payload.expires_in);
    }
    const jwtPayload = decodeJwtPayload(payload?.access_token);
    if (typeof jwtPayload?.exp === 'number' && Number.isFinite(jwtPayload.exp) && jwtPayload.exp > 0) {
      return Math.floor(jwtPayload.exp);
    }
    return Math.floor(currentNowMs / 1000) + 3600;
  }

  function readStoredEnvelope() {
    const storage = getStorage();
    if (!storage || typeof storage.getItem !== 'function') return null;
    try {
      const raw = storage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return null;
      const wrapped = Boolean(parsed.currentSession && typeof parsed.currentSession === 'object' && !parsed.access_token);
      const session = wrapped ? parsed.currentSession : parsed;
      if (!session || typeof session !== 'object') return null;
      return { parsed, wrapped, session };
    } catch (_) {
      return null;
    }
  }

  function writeStoredSession(envelope, nextSession) {
    const storage = getStorage();
    if (!storage || typeof storage.setItem !== 'function') return;
    try {
      const payload = envelope?.wrapped
        ? {
            ...envelope.parsed,
            currentSession: nextSession,
            ...(typeof nextSession.expires_at === 'number' ? { expiresAt: nextSession.expires_at } : {}),
          }
        : nextSession;
      storage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch (_) {}
  }

  function clearStoredSession() {
    const storage = getStorage();
    if (!storage || typeof storage.removeItem !== 'function') return;
    try {
      storage.removeItem(STORAGE_KEY);
    } catch (_) {}
  }

  async function refreshAccessToken(envelope, refreshToken) {
    const { supabaseUrl, supabaseAnon } = getSupabaseConfig();
    const fetchImpl = getFetch();
    if (!supabaseUrl || !supabaseAnon || !fetchImpl) return null;

    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS) : null;
    try {
      const res = await fetchImpl(`${supabaseUrl}/auth/v1/token?grant_type=refresh_token`, {
        method: 'POST',
        signal: controller ? controller.signal : undefined,
        headers: {
          'apikey': supabaseAnon,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ refresh_token: refreshToken }),
      });

      if (!res) return null;
      if (res.status === 400 || res.status === 401) {
        clearStoredSession();
        return null;
      }
      if (!res.ok) return null;

      const payload = await res.json().catch(() => null);
      if (!payload || typeof payload.access_token !== 'string' || !payload.access_token) {
        return null;
      }

      const nextUser = payload.user || envelope.session.user;
      if (!isConfirmedCustomer(nextUser) || isAdminToken(payload.access_token)) {
        clearStoredSession();
        return null;
      }

      const nextSession = {
        ...envelope.session,
        ...payload,
        access_token: payload.access_token,
        refresh_token: payload.refresh_token || refreshToken,
        expires_at: computeExpiresAtSeconds(payload, Date.now()),
        user: nextUser,
      };
      writeStoredSession(envelope, nextSession);
      return nextSession.access_token;
    } catch (_) {
      return null;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /**
   * Returns a non-admin confirmed customer JWT or null if absent/invalid/offline.
   */
  async function getValidAccessToken() {
    const envelope = readStoredEnvelope();
    if (!envelope) return null;
    const { session } = envelope;
    if (!isConfirmedCustomer(session.user) || isAdminToken(session.access_token)) {
      return null;
    }

    const expMs = parseExpiryMs(session);
    const needsRefresh = (expMs > 0 && Date.now() >= expMs - EXPIRY_SKEW_MS) || !session.access_token;

    if (!needsRefresh) {
      return typeof session.access_token === 'string' && session.access_token ? session.access_token : null;
    }

    const refreshToken = typeof session.refresh_token === 'string' ? session.refresh_token.trim() : '';
    if (!refreshToken) return null;

    if (inFlightRefresh && inFlightRefresh.refreshToken === refreshToken) {
      return inFlightRefresh.promise;
    }

    const promise = refreshAccessToken(envelope, refreshToken).finally(() => {
      if (inFlightRefresh && inFlightRefresh.promise === promise) {
        inFlightRefresh = null;
      }
    });
    inFlightRefresh = { refreshToken, promise };
    return promise;
  }

  function readHeader(headers, name) {
    if (!headers) return null;
    if (typeof headers.get === 'function') return headers.get(name);
    const lower = name.toLowerCase();
    for (const key of Object.keys(headers)) {
      if (key.toLowerCase() === lower) return headers[key];
    }
    return null;
  }

  async function fetchUnreadStatus(token) {
    const { supabaseUrl, supabaseAnon } = getSupabaseConfig();
    const fetchImpl = getFetch();
    if (!supabaseUrl || !supabaseAnon || !fetchImpl) {
      return { count: 0, unauthorized: false };
    }

    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS) : null;
    try {
      const res = await fetchImpl(`${supabaseUrl}/rest/v1/customer_messages?select=id&is_read=eq.false`, {
        method: 'GET',
        signal: controller ? controller.signal : undefined,
        headers: {
          'apikey': supabaseAnon,
          'Authorization': `Bearer ${token}`,
          'Range': '0-0',
          'Prefer': 'count=exact',
        },
      });
      if (!res) return { count: 0, unauthorized: false };
      if (res.status === 401) return { count: 0, unauthorized: true };
      if (!res.ok && res.status !== 416) return { count: 0, unauthorized: false };

      const contentRange = readHeader(res.headers, 'content-range');
      if (typeof contentRange === 'string') {
        const match = contentRange.match(/\/(\d+)\s*$/);
        if (match) {
          const total = Number(match[1]);
          return {
            count: Number.isFinite(total) && total >= 0 ? Math.trunc(total) : 0,
            unauthorized: false,
          };
        }
      }

      if (!res.ok) return { count: 0, unauthorized: false };
      const data = await res.json().catch(() => null);
      return { count: Array.isArray(data) ? data.length : 0, unauthorized: false };
    } catch (_) {
      return { count: 0, unauthorized: false };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /**
   * Queries unread customer_messages count for the active customer session.
   */
  async function getUnreadCount() {
    const token = await getValidAccessToken();
    if (!token) return 0;
    const { count } = await fetchUnreadStatus(token);
    return count;
  }

  function removeBadge(badge) {
    if (!badge) return;
    if (typeof badge.remove === 'function') badge.remove();
    else if (badge.parentNode && typeof badge.parentNode.removeChild === 'function') {
      badge.parentNode.removeChild(badge);
    }
  }

  function renderBadgeOnElement(doc, linkEl, count, isSignedIn) {
    if (!linkEl) return;
    if (linkEl.classList && typeof linkEl.classList.toggle === 'function') {
      linkEl.classList.toggle('is-signed-in', Boolean(isSignedIn));
    }
    const existing = typeof linkEl.querySelector === 'function'
      ? linkEl.querySelector('.account-unread-badge')
      : null;
    if (!isSignedIn || count <= 0) {
      removeBadge(existing);
      return;
    }
    let badge = existing;
    if (!badge) {
      badge = doc.createElement('span');
      badge.className = 'account-unread-badge';
      const chevron = typeof linkEl.querySelector === 'function' ? linkEl.querySelector('svg') : null;
      const isMobileMenuLink = Boolean(
        (typeof linkEl.getAttribute === 'function' && linkEl.getAttribute('data-account-link') === 'mobile')
        || linkEl.dataset?.accountLink === 'mobile'
      );
      if (isMobileMenuLink && chevron && typeof linkEl.insertBefore === 'function') {
        linkEl.insertBefore(badge, chevron);
      } else {
        linkEl.appendChild(badge);
      }
    }
    badge.textContent = count > 99 ? '99+' : String(count);
  }

  function updateAccountElements(count, isSignedIn) {
    const doc = getDocument();
    if (!doc || typeof doc.querySelectorAll !== 'function') return;
    const nav = root?.RoohStoreNavigation || (typeof window !== 'undefined' ? window.RoohStoreNavigation : null);
    const hasNavBadgeHook = Boolean(nav && typeof nav.setAccountBadge === 'function');
    const selectors = hasNavBadgeHook ? ['.account-header-link'] : ['.account-header-link', '[data-account-link="mobile"]'];
    const targets = new Set();
    for (const selector of selectors) {
      const nodes = doc.querySelectorAll(selector) || [];
      for (const node of nodes) targets.add(node);
    }
    for (const target of targets) {
      renderBadgeOnElement(doc, target, count, isSignedIn);
    }
    if (hasNavBadgeHook) {
      nav.setAccountBadge(isSignedIn ? count : 0, isSignedIn);
    }
  }

  /**
   * Refreshes signed-in and unread message badges on storefront navigation links.
   */
  async function refreshAccountIndicator() {
    hasInitializedIndicator = true;
    if (inFlightIndicator) {
      pendingIndicatorRefresh = true;
      return inFlightIndicator;
    }
    let currentRun;
    currentRun = (async () => {
      try {
        const token = await getValidAccessToken();
        if (!token) {
          updateAccountElements(0, false);
          return;
        }
        const { count, unauthorized } = await fetchUnreadStatus(token);
        if (unauthorized) {
          updateAccountElements(0, false);
          return;
        }
        updateAccountElements(count, true);
      } catch (_) {
        updateAccountElements(0, false);
      }
    })().finally(() => {
      if (inFlightIndicator === currentRun) {
        inFlightIndicator = null;
      }
      if (pendingIndicatorRefresh) {
        pendingIndicatorRefresh = false;
        return refreshAccountIndicator();
      }
    });
    inFlightIndicator = currentRun;
    return currentRun;
  }

  const doc = getDocument();
  if (doc && typeof doc.addEventListener === 'function') {
    doc.addEventListener('DOMContentLoaded', () => {
      if (!hasInitializedIndicator) void refreshAccountIndicator();
    });
  }
  const win = typeof window !== 'undefined' && window && typeof window === 'object' ? window : root;
  if (win && typeof win.addEventListener === 'function') {
    win.addEventListener('storage', event => {
      if (!event || event.key === STORAGE_KEY || event.key === null) {
        void refreshAccountIndicator();
      }
    });
    win.addEventListener('pageshow', event => {
      if (event && event.persisted) {
        void refreshAccountIndicator();
      }
    });
  }

  return {
    STORAGE_KEY,
    getValidAccessToken,
    getUnreadCount,
    refreshAccountIndicator,
  };
});
