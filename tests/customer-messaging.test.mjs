import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import constants from '../constants.js';
import orderSecurity from '../order-security.js';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { callSupaRpc } = orderSecurity;

function makeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: key => map.delete(key),
    _map: map,
  };
}

function makeFakeElement(tagName, { classes = [], attrs = {} } = {}) {
  let innerHtmlWrites = 0;
  let text = '';
  const children = [];
  const classSet = new Set(classes);
  const attrMap = new Map(Object.entries(attrs));

  const element = {
    tagName: String(tagName || 'div').toUpperCase(),
    parentNode: null,
    children,
    dataset: {},
    classList: {
      add: (...names) => names.forEach(n => classSet.add(n)),
      remove: (...names) => names.forEach(n => classSet.delete(n)),
      toggle: (name, force) => {
        if (force === undefined) {
          if (classSet.has(name)) { classSet.delete(name); return false; }
          classSet.add(name); return true;
        }
        if (force) classSet.add(name);
        else classSet.delete(name);
        return Boolean(force);
      },
      contains: name => classSet.has(name),
    },
    get className() {
      return [...classSet].join(' ');
    },
    set className(value) {
      classSet.clear();
      String(value || '').split(/\s+/).filter(Boolean).forEach(n => classSet.add(n));
    },
    get textContent() {
      return text;
    },
    set textContent(value) {
      text = String(value ?? '');
    },
    get innerHTML() {
      return '';
    },
    set innerHTML(_value) {
      innerHtmlWrites += 1;
    },
    get _innerHtmlWrites() {
      return innerHtmlWrites;
    },
    setAttribute(name, value) {
      attrMap.set(name, String(value));
    },
    getAttribute(name) {
      return attrMap.has(name) ? attrMap.get(name) : null;
    },
    appendChild(child) {
      child.parentNode = element;
      children.push(child);
      return child;
    },
    insertBefore(child, ref) {
      child.parentNode = element;
      const idx = ref ? children.indexOf(ref) : -1;
      if (idx >= 0) children.splice(idx, 0, child);
      else children.push(child);
      return child;
    },
    removeChild(child) {
      const idx = children.indexOf(child);
      if (idx >= 0) {
        children.splice(idx, 1);
        child.parentNode = null;
      }
      return child;
    },
    remove() {
      element.parentNode?.removeChild(element);
    },
    querySelector(selector) {
      if (selector === '.account-unread-badge') {
        return children.find(child => child.classList.contains('account-unread-badge')) || null;
      }
      if (selector === 'svg') {
        return children.find(child => child.tagName === 'SVG') || null;
      }
      return null;
    },
  };
  return element;
}

function loadCustomerSession({
  initialStorage = {},
  fetchImpl = async () => { throw new Error('Unexpected fetch'); },
  nowMs = 1_800_000_000_000,
  withDom = true,
} = {}) {
  const source = fs.readFileSync(path.join(ROOT_DIR, 'customer-session.js'), 'utf8');
  const storage = makeStorage(initialStorage);
  const headerLink = makeFakeElement('a', { classes: ['icon-btn', 'account-header-link'] });
  const mobileLabel = makeFakeElement('span');
  const mobileChevron = makeFakeElement('svg');
  const mobileLink = makeFakeElement('a', { attrs: { href: 'account.html', 'data-account-link': 'mobile' } });
  mobileLink.appendChild(mobileLabel);
  mobileLink.appendChild(mobileChevron);
  const createdElements = [];
  const docListeners = new Map();
  const winListeners = new Map();

  const document = withDom ? {
    readyState: 'loading',
    addEventListener: (ev, fn) => docListeners.set(ev, fn),
    createElement: tag => {
      const el = makeFakeElement(tag);
      createdElements.push(el);
      return el;
    },
    querySelectorAll: selector => {
      const result = [];
      if (selector.includes('.account-header-link')) result.push(headerLink);
      if (selector.includes('[data-account-link="mobile"]') || selector.includes('a[href="account.html"]')) {
        result.push(mobileLink);
      }
      return result;
    },
  } : undefined;

  const FakeDate = class extends Date {
    static now() {
      return nowMs;
    }
  };

  const windowObj = {
    RoohConstants: {
      SUPABASE_URL: constants.SUPABASE_URL,
      SUPABASE_ANON: constants.SUPABASE_ANON,
    },
    addEventListener: (ev, fn) => winListeners.set(ev, fn),
  };

  const moduleObj = { exports: {} };
  const context = {
    Date: FakeDate,
    URL,
    TextDecoder,
    atob,
    AbortController,
    setTimeout,
    clearTimeout,
    Headers,
    Response,
    fetch: fetchImpl,
    localStorage: storage,
    window: windowObj,
    document,
    module: moduleObj,
    exports: moduleObj.exports,
  };
  context.globalThis = context;
  vm.runInNewContext(source, context);

  return {
    api: windowObj.RoohCustomerSession,
    exports: moduleObj.exports,
    storage,
    headerLink,
    mobileLink,
    mobileChevron,
    createdElements,
    docListeners,
    winListeners,
  };
}

test('customer-session refreshes expiring tokens once and rejects admin sessions', async () => {
  const nowMs = 1_800_000_000_000;
  const nowSec = Math.floor(nowMs / 1000);
  const confirmedUser = {
    id: 'cust-1',
    email: 'shopper@example.test',
    email_confirmed_at: '2026-01-01T00:00:00Z',
    app_metadata: {},
  };

  // 1) Expiring within 60s refreshes once (even across concurrent calls) and persists refreshed session
  const refreshCalls = [];
  const env1 = loadCustomerSession({
    nowMs,
    initialStorage: {
      'rou7-customer-session-v1': JSON.stringify({
        access_token: 'expiring-jwt',
        refresh_token: 'refresh-1',
        expires_at: nowSec + 30,
        user: confirmedUser,
      }),
    },
    fetchImpl: async (url, init) => {
      refreshCalls.push({ url, method: init.method, headers: init.headers, body: JSON.parse(init.body) });
      return Response.json({
        access_token: 'fresh-jwt',
        refresh_token: 'refresh-2',
        expires_in: 3600,
        user: confirmedUser,
      });
    },
  });

  assert.equal(env1.api.STORAGE_KEY, 'rou7-customer-session-v1');
  assert.equal(env1.exports.STORAGE_KEY, 'rou7-customer-session-v1');

  const [t1, t2] = await Promise.all([
    env1.api.getValidAccessToken(),
    env1.api.getValidAccessToken(),
  ]);
  const t3 = await env1.api.getValidAccessToken();
  assert.equal(t1, 'fresh-jwt');
  assert.equal(t2, 'fresh-jwt');
  assert.equal(t3, 'fresh-jwt');
  assert.equal(refreshCalls.length, 1);
  assert.equal(refreshCalls[0].url, `${constants.SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`);
  assert.equal(refreshCalls[0].method, 'POST');
  assert.equal(refreshCalls[0].headers.apikey, constants.SUPABASE_ANON);
  assert.deepEqual(refreshCalls[0].body, { refresh_token: 'refresh-1' });

  const persisted = JSON.parse(env1.storage.getItem('rou7-customer-session-v1'));
  assert.equal(persisted.access_token, 'fresh-jwt');
  assert.equal(persisted.refresh_token, 'refresh-2');
  assert.equal(persisted.expires_at, nowSec + 3600);

  // 2) Wrapped .currentSession structure is handled gracefully (including refresh persistence)
  const envWrapped = loadCustomerSession({
    nowMs,
    initialStorage: {
      'rou7-customer-session-v1': JSON.stringify({
        currentSession: {
          access_token: 'wrapped-stale-jwt',
          refresh_token: 'refresh-w',
          expires_at: nowSec + 10,
          user: confirmedUser,
        },
      }),
    },
    fetchImpl: async () => Response.json({
      access_token: 'wrapped-fresh-jwt',
      refresh_token: 'refresh-w2',
      expires_in: 3600,
    }),
  });
  assert.equal(await envWrapped.api.getValidAccessToken(), 'wrapped-fresh-jwt');
  const wrappedPersisted = JSON.parse(envWrapped.storage.getItem('rou7-customer-session-v1'));
  assert.equal(wrappedPersisted.currentSession.access_token, 'wrapped-fresh-jwt');

  // 3) Admin sessions (role='admin', roles=['Admin'], or JWT claim) and unconfirmed/anon users return null without refreshing
  const adminJwt = 'hdr.' + Buffer.from(JSON.stringify({ app_metadata: { role: 'admin' } })).toString('base64url') + '.sig';
  for (const [label, sessionPayload] of [
    ['role-admin', { access_token: 'must-not-leak', refresh_token: 'r1', expires_at: nowSec + 1800, user: { ...confirmedUser, app_metadata: { role: 'admin' } } }],
    ['roles-admin', { access_token: 'must-not-leak', refresh_token: 'r2', expires_at: nowSec + 1800, user: { ...confirmedUser, app_metadata: { roles: ['Admin'] } } }],
    ['jwt-admin', { access_token: adminJwt, refresh_token: 'r3', expires_at: nowSec + 1800, user: confirmedUser }],
    ['unconfirmed', { access_token: 'must-not-leak', refresh_token: 'r4', expires_at: nowSec + 1800, user: { ...confirmedUser, email_confirmed_at: null } }],
    ['anonymous', { access_token: 'must-not-leak', refresh_token: 'r5', expires_at: nowSec + 1800, user: { ...confirmedUser, is_anonymous: true } }],
  ]) {
    let called = false;
    const envBad = loadCustomerSession({
      nowMs,
      initialStorage: {
        'rou7-customer-session-v1': JSON.stringify(sessionPayload),
      },
      fetchImpl: async () => {
        called = true;
        return Response.json({});
      },
    });
    assert.equal(await envBad.api.getValidAccessToken(), null, `${label} should return null`);
    assert.equal(called, false, `${label} should not trigger refresh`);
  }

  // 4) Refresh 401/400 clears session and returns null
  for (const status of [400, 401]) {
    const envRejected = loadCustomerSession({
      nowMs,
      initialStorage: {
        'rou7-customer-session-v1': JSON.stringify({
          access_token: 'stale-jwt',
          refresh_token: 'revoked-refresh',
          expires_at: nowSec - 10,
          user: confirmedUser,
        }),
      },
      fetchImpl: async () => new Response(JSON.stringify({ error: 'invalid_grant' }), { status }),
    });
    assert.equal(await envRejected.api.getValidAccessToken(), null);
    assert.equal(envRejected.storage.getItem('rou7-customer-session-v1'), null);
  }

  // 5) Network error on refresh returns null cleanly without throwing so guest checkout still runs
  const envOffline = loadCustomerSession({
    nowMs,
    initialStorage: {
      'rou7-customer-session-v1': JSON.stringify({
        access_token: 'expired-jwt',
        refresh_token: 'refresh-offline',
        expires_at: nowSec - 10,
        user: confirmedUser,
      }),
    },
    fetchImpl: async () => { throw new Error('Network offline'); },
  });
  assert.equal(await envOffline.api.getValidAccessToken(), null);
  assert.ok(envOffline.storage.getItem('rou7-customer-session-v1'));
});

test('customer-session updates header link badge from unread count without using innerHTML on server data', async () => {
  const nowMs = 1_800_000_000_000;
  const nowSec = Math.floor(nowMs / 1000);
  const confirmedUser = {
    id: 'cust-2',
    email: 'buyer@example.test',
    email_confirmed_at: '2026-01-01T00:00:00Z',
    app_metadata: {},
  };

  let unreadResponse = () => new Response(JSON.stringify([{ id: 'm1' }]), {
    status: 206,
    headers: { 'Content-Range': '0-0/3', 'Content-Type': 'application/json' },
  });
  const inboxCalls = [];

  const env = loadCustomerSession({
    nowMs,
    initialStorage: {
      'rou7-customer-session-v1': JSON.stringify({
        access_token: 'valid-customer-jwt',
        refresh_token: 'refresh-valid',
        expires_at: nowSec + 1800,
        user: confirmedUser,
      }),
    },
    fetchImpl: async (url, init) => {
      inboxCalls.push({ url, method: init.method, headers: init.headers });
      return unreadResponse();
    },
  });

  await env.api.refreshAccountIndicator();
  assert.equal(inboxCalls.length, 1);
  assert.equal(inboxCalls[0].method, 'GET');
  assert.equal(inboxCalls[0].url, `${constants.SUPABASE_URL}/rest/v1/customer_messages?select=id&is_read=eq.false`);
  assert.equal(inboxCalls[0].headers.Authorization, 'Bearer valid-customer-jwt');
  assert.equal(inboxCalls[0].headers.apikey, constants.SUPABASE_ANON);
  assert.equal(inboxCalls[0].headers.Range, '0-0');
  assert.equal(inboxCalls[0].headers.Prefer, 'count=exact');

  const headerBadge = env.headerLink.querySelector('.account-unread-badge');
  assert.ok(headerBadge, 'header link should have .account-unread-badge');
  assert.equal(headerBadge.textContent, '3');
  assert.equal(env.headerLink.classList.contains('is-signed-in'), true);
  assert.equal(env.headerLink._innerHtmlWrites, 0);
  assert.equal(headerBadge._innerHtmlWrites, 0);

  const mobileBadge = env.mobileLink.querySelector('.account-unread-badge');
  assert.ok(mobileBadge, 'mobile drawer account link should have .account-unread-badge');
  assert.equal(mobileBadge.textContent, '3');
  assert.equal(env.mobileLink.children.indexOf(mobileBadge) < env.mobileLink.children.indexOf(env.mobileChevron), true);
  assert.equal(env.mobileLink._innerHtmlWrites, 0);
  assert.equal(mobileBadge._innerHtmlWrites, 0);

  // Fallback to data.length when Content-Range header is absent in test doubles
  unreadResponse = () => Response.json([{ id: 'm1' }, { id: 'm2' }]);
  assert.equal(await env.api.getUnreadCount(), 2);

  // Count === 0 removes/hides badge cleanly while keeping signed-in state
  unreadResponse = () => new Response(JSON.stringify([]), {
    status: 200,
    headers: { 'Content-Range': '*/0', 'Content-Type': 'application/json' },
  });
  await env.api.refreshAccountIndicator();
  assert.equal(env.headerLink.querySelector('.account-unread-badge'), null);
  assert.equal(env.mobileLink.querySelector('.account-unread-badge'), null);
  assert.equal(env.headerLink.classList.contains('is-signed-in'), true);

  // Signing out clears signed-in state and removes any badge
  unreadResponse = () => new Response(JSON.stringify([{ id: 'm1' }]), {
    status: 206,
    headers: { 'Content-Range': '0-0/5' },
  });
  await env.api.refreshAccountIndicator();
  assert.equal(env.headerLink.querySelector('.account-unread-badge')?.textContent, '5');

  // Unread count > 99 caps display at '99+'
  unreadResponse = () => new Response(JSON.stringify([{ id: 'm1' }]), {
    status: 206,
    headers: { 'Content-Range': '0-0/105' },
  });
  await env.api.refreshAccountIndicator();
  assert.equal(env.headerLink.querySelector('.account-unread-badge')?.textContent, '99+');
  assert.equal(env.mobileLink.querySelector('.account-unread-badge')?.textContent, '99+');

  // HTTP 416 with Content-Range */0 resolves to 0 unread while preserving signed-in state
  unreadResponse = () => new Response(null, {
    status: 416,
    headers: { 'Content-Range': '*/0' },
  });
  await env.api.refreshAccountIndicator();
  assert.equal(env.headerLink.querySelector('.account-unread-badge'), null);
  assert.equal(env.mobileLink.querySelector('.account-unread-badge'), null);
  assert.equal(env.headerLink.classList.contains('is-signed-in'), true);

  // HTTP 401 on customer_messages clears .is-signed-in even when local expires_at hasn't elapsed
  unreadResponse = () => new Response(JSON.stringify([{ id: 'm1' }]), {
    status: 206,
    headers: { 'Content-Range': '0-0/2' },
  });
  await env.api.refreshAccountIndicator();
  assert.equal(env.headerLink.classList.contains('is-signed-in'), true);
  assert.equal(env.headerLink.querySelector('.account-unread-badge')?.textContent, '2');

  unreadResponse = () => new Response(JSON.stringify({ message: 'JWT revoked' }), { status: 401 });
  await env.api.refreshAccountIndicator();
  assert.equal(env.headerLink.classList.contains('is-signed-in'), false);
  assert.equal(env.mobileLink.classList.contains('is-signed-in'), false);
  assert.equal(env.headerLink.querySelector('.account-unread-badge'), null);
  assert.equal(env.mobileLink.querySelector('.account-unread-badge'), null);

  // Storage event refreshes indicator, including overlapping storage event while a refresh is in flight
  unreadResponse = () => new Response(JSON.stringify([{ id: 'm1' }]), {
    status: 206,
    headers: { 'Content-Range': '0-0/4' },
  });
  const storageHandler = env.winListeners.get('storage');
  assert.equal(typeof storageHandler, 'function');
  storageHandler({ key: env.api.STORAGE_KEY });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(env.headerLink.classList.contains('is-signed-in'), true);
  assert.equal(env.headerLink.querySelector('.account-unread-badge')?.textContent, '4');

  // Overlapping storage sign-out during an in-flight indicator fetch is never dropped
  let releaseFirstFetch;
  const firstGate = new Promise(resolve => { releaseFirstFetch = resolve; });
  let slowCalls = 0;
  const slowEnv = loadCustomerSession({
    nowMs,
    initialStorage: {
      'rou7-customer-session-v1': JSON.stringify({
        access_token: 'valid-customer-jwt',
        refresh_token: 'refresh-valid',
        expires_at: nowSec + 1800,
        user: confirmedUser,
      }),
    },
    fetchImpl: async () => {
      slowCalls += 1;
      if (slowCalls === 1) await firstGate;
      return new Response(JSON.stringify([{ id: 'm1' }]), {
        status: 206,
        headers: { 'Content-Range': '0-0/6' },
      });
    },
  });
  const inFlight = slowEnv.api.refreshAccountIndicator();
  slowEnv.storage.removeItem('rou7-customer-session-v1');
  slowEnv.winListeners.get('storage')({ key: slowEnv.api.STORAGE_KEY });
  releaseFirstFetch();
  await inFlight;
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(slowEnv.headerLink.classList.contains('is-signed-in'), false);
  assert.equal(slowEnv.headerLink.querySelector('.account-unread-badge'), null);

  // Signing out clears signed-in state and removes any badge on original env
  env.storage.removeItem('rou7-customer-session-v1');
  await env.api.refreshAccountIndicator();
  assert.equal(env.headerLink.querySelector('.account-unread-badge'), null);
  assert.equal(env.mobileLink.querySelector('.account-unread-badge'), null);
  assert.equal(env.headerLink.classList.contains('is-signed-in'), false);
});

test('store-navigation renders mobile drawer account badge cleanly via DOM APIs and preserves it across language switches', async () => {
  const source = fs.readFileSync(path.join(ROOT_DIR, 'store-navigation.js'), 'utf8');
  const htmlParser = html => {
    const anchors = [];
    const anchorRe = /<a\b([^>]*)>([\s\S]*?)<\/a>/g;
    let match;
    while ((match = anchorRe.exec(html)) !== null) {
      const attrs = match[1];
      const body = match[2];
      const attrMap = {};
      for (const a of attrs.matchAll(/([a-zA-Z0-9_-]+)="([^"]*)"/g)) {
        attrMap[a[1]] = a[2];
      }
      const el = makeFakeElement('a', { attrs: attrMap });
      const copyMatch = body.match(/data-navigation-copy="([^"]+)"[^>]*>([^<]*)</);
      if (copyMatch) {
        const span = makeFakeElement('span', { attrs: { 'data-navigation-copy': copyMatch[1] } });
        span.dataset.navigationCopy = copyMatch[1];
        span.textContent = copyMatch[2];
        el.appendChild(span);
      }
      if (body.includes('<svg')) {
        el.appendChild(makeFakeElement('svg'));
      }
      anchors.push(el);
    }
    return anchors;
  };

  let menuHtml = '';
  let menuAnchors = [];
  const menu = {
    open: false,
    addEventListener() {},
    set innerHTML(val) {
      menuHtml = val;
      menuAnchors = htmlParser(val);
    },
    get innerHTML() {
      return menuHtml;
    },
    querySelector(selector) {
      if (selector === '[data-account-link="mobile"]') {
        return menuAnchors.find(a => a.getAttribute('data-account-link') === 'mobile') || null;
      }
      return null;
    },
    querySelectorAll(selector) {
      if (selector === '[data-account-link="mobile"]') {
        return menuAnchors.filter(a => a.getAttribute('data-account-link') === 'mobile');
      }
      return [];
    },
  };
  const toggle = { addEventListener() {}, setAttribute() {} };
  const strip = { innerHTML: '' };
  const headerAccountLink = makeFakeElement('a', {
    classes: ['icon-btn', 'account-header-link'],
    attrs: { 'data-navigation-label': 'account' },
  });
  headerAccountLink.dataset.navigationLabel = 'account';

  let customerRefreshCalls = 0;
  const windowObj = {
    matchMedia: () => ({ addEventListener() {} }),
    RoohCustomerSession: {
      async getUnreadCount() { return 4; },
      async refreshAccountIndicator() {
        customerRefreshCalls += 1;
        windowObj.RoohStoreNavigation?.setAccountBadge?.(4, true);
      },
    },
  };

  const context = {
    window: windowObj,
    location: { assign() {} },
    document: {
      documentElement: { classList: makeFakeElement('html').classList },
      addEventListener() {},
      createElement: tag => makeFakeElement(tag),
      querySelector: selector => {
        if (selector === '#mobileMenu') return menu;
        if (selector === '#menuToggle') return toggle;
        if (selector === '#storeBenefits') return strip;
        if (selector === '#productHeaderSearch') return null;
        return null;
      },
      querySelectorAll: selector => {
        if (selector === '[data-navigation-copy]') {
          return menuAnchors.flatMap(a => a.children.filter(c => c.dataset?.navigationCopy));
        }
        if (selector === '[data-navigation-label]') {
          return [headerAccountLink];
        }
        if (selector === '.account-header-link') return [headerAccountLink];
        if (selector === '[data-account-link="mobile"]') return menu.querySelectorAll(selector);
        return [];
      },
    },
  };
  context.globalThis = context;
  vm.runInNewContext(source, context);
  await new Promise(resolve => setImmediate(resolve));

  const mobileAccountLink = menu.querySelector('[data-account-link="mobile"]');
  assert.ok(mobileAccountLink, 'mobile drawer should mark the account shortcut link');
  assert.equal(customerRefreshCalls, 1);
  assert.equal(mobileAccountLink.querySelector('.account-unread-badge')?.textContent, '4');
  assert.equal(mobileAccountLink._innerHtmlWrites, 0);

  windowObj.RoohStoreNavigation.setLanguage('en');
  assert.equal(mobileAccountLink.children[0].textContent, 'Login / Register');
  assert.equal(mobileAccountLink.querySelector('.account-unread-badge')?.textContent, '4');

  windowObj.RoohStoreNavigation.setAccountBadge(0, false);
  assert.equal(mobileAccountLink.querySelector('.account-unread-badge'), null);

  windowObj.RoohStoreNavigation.setAccountBadge(4, true);
  assert.equal(mobileAccountLink.querySelector('.account-unread-badge')?.textContent, '4');
  windowObj.RoohStoreNavigation.setAccountBadge(3, false);
  assert.equal(mobileAccountLink.querySelector('.account-unread-badge'), null);
  assert.equal(mobileAccountLink.classList.contains('is-signed-in'), false);
});

test('callSupaRpc uses optional customer accessToken as Bearer header and defaults to anon', async () => {
  const requests = [];
  const fetchImpl = async (url, init) => {
    requests.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    return Response.json({ order_number: 'RO-TEST01' });
  };

  await callSupaRpc('https://db.example.test', 'public-anon-key', 'create_public_order', { p_items: [] }, {
    fetchImpl,
    accessToken: 'customer-jwt-token',
  });
  await callSupaRpc('https://db.example.test', 'public-anon-key', 'create_public_order', { p_items: [] }, {
    fetchImpl,
    accessToken: null,
  });

  assert.equal(requests[0].headers.apikey, 'public-anon-key');
  assert.equal(requests[0].headers.Authorization, 'Bearer customer-jwt-token');
  assert.equal(requests[1].headers.apikey, 'public-anon-key');
  assert.equal(requests[1].headers.Authorization, 'Bearer public-anon-key');
});

test('storefront pages and checkout wiring preserve script-src self and optional customer token linking', () => {
  for (const htmlFile of ['index.html', 'product.html']) {
    const html = fs.readFileSync(path.join(ROOT_DIR, htmlFile), 'utf8');
    assert.match(html, /script-src 'self' https:\/\/connect\.facebook\.net;/, `${htmlFile} must maintain strict Meta-only script-src CSP`);
    assert.doesNotMatch(html, /script-src[^;]*'unsafe-inline'/, `${htmlFile} must never allow unsafe-inline scripts`);
    assert.match(
      html,
      /<script src="constants\.js" defer><\/script>\s*<script src="customer-session\.js" defer><\/script>/,
      `${htmlFile} must defer-load customer-session.js immediately after constants.js`
    );
  }

  const navCss = fs.readFileSync(path.join(ROOT_DIR, 'store-navigation.css'), 'utf8');
  assert.match(navCss, /\.account-unread-badge\b/);

  const appSource = fs.readFileSync(path.join(ROOT_DIR, 'app.js'), 'utf8');
  assert.match(appSource, /RoohCustomerSession\?\.getValidAccessToken\(\)/);
  assert.match(appSource, /headers\.Authorization\s*=\s*`Bearer \$\{options\.accessToken\.trim\(\)\}`/);
  assert.match(appSource, /callSupaRpc\(\s*SUPABASE_URL,\s*SUPABASE_ANON,\s*'create_public_order'[\s\S]*accessToken:\s*customerToken/);
  assert.match(appSource, /storeLayoutPreview/);
});

test('app.js checkout forwards verified customer JWT to /api/bosta and falls back cleanly on disabled shipping or 401', async () => {
  const noop = () => {};
  const nowSec = Math.floor(Date.now() / 1000);
  const confirmedUser = {
    id: 'cust-checkout',
    email: 'buyer@example.test',
    email_confirmed_at: '2026-01-01T00:00:00Z',
    app_metadata: {},
  };

  function runCheckoutFlow({ bostaResponse, rpcHandler, preview = false }) {
    const calls = [];
    let indicatorRefreshes = 0;
    const nodes = new Map();

    function makeNode(id) {
      const listeners = new Map();
      const children = [];
      const target = {
        id,
        value: '',
        textContent: '',
        innerHTML: '',
        hidden: false,
        disabled: false,
        checked: false,
        style: { setProperty: noop },
        dataset: {},
        children,
        classList: { add: noop, remove: noop, toggle: noop, contains: () => false },
        selectedOptions: [{ dataset: { locationNameAr: 'القاهرة' } }],
        elements: { namedItem: name => getNode(`field:${name}`) },
        addEventListener: (event, fn) => {
          if (!listeners.has(event)) listeners.set(event, []);
          listeners.get(event).push(fn);
        },
        dispatch: async (event, payload) => {
          for (const fn of listeners.get(event) || []) {
            await fn(payload);
          }
        },
        append: noop,
        appendChild: child => children.push(child),
        prepend: noop,
        replaceChildren: noop,
        removeAttribute: noop,
        setAttribute: noop,
        getAttribute: () => '',
        focus: noop,
        reset: noop,
        contains: () => false,
        closest: sel => getNode(`${id}:closest:${sel}`),
        querySelector: selector => getNode(`${id}:${selector}`),
        querySelectorAll: () => [],
      };
      return new Proxy(target, {
        get: (t, k) => (k in t ? t[k] : t),
      });
    }

    function getNode(selector) {
      if (!nodes.has(selector)) nodes.set(selector, makeNode(selector));
      return nodes.get(selector);
    }

    const form = getNode('#checkoutForm');
    form.elements = {
      name: Object.assign(getNode('field:name'), { value: 'Test Shopper' }),
      phone: Object.assign(getNode('field:phone'), { value: '01012345678' }),
      governorate: Object.assign(getNode('field:governorate'), {
        value: 'city-1',
        selectedOptions: [{ dataset: { locationNameAr: 'القاهرة' } }],
      }),
      district: Object.assign(getNode('field:district'), {
        value: 'dist-1',
        disabled: false,
        selectedOptions: [{ dataset: { locationNameAr: 'المعادي' } }],
      }),
      address: Object.assign(getNode('field:address'), { value: '12 Nile Corniche Street' }),
      whatsappOptIn: Object.assign(getNode('field:whatsappOptIn'), { checked: false }),
      namedItem: name => form.elements[name] || getNode(`field:${name}`),
    };

    const sessionStore = makeStorage({
      'rooh-cart': JSON.stringify([{ id: 'd6973def-50dd-4e75-8005-8ee22eb23872', qty: 1 }]),
      'rou7-customer-session-v1': JSON.stringify({
        access_token: 'checkout-customer-jwt',
        refresh_token: 'refresh-checkout',
        expires_at: nowSec + 3600,
        user: confirmedUser,
      }),
    });
    const sessionMem = makeStorage();

    const doc = {
      readyState: 'complete',
      documentElement: getNode('html'),
      body: getNode('body'),
      head: getNode('head'),
      addEventListener: noop,
      getElementById: getNode,
      querySelector: getNode,
      querySelectorAll: () => [],
      createElement: tag => makeNode(`tag:${tag}`),
      createDocumentFragment: () => makeNode('frag'),
    };

    const fetchImpl = async (url, init = {}) => {
      const href = String(url);
      const headers = init.headers || {};
      const body = typeof init.body === 'string' ? JSON.parse(init.body) : null;
      if (href.includes('/rest/v1/rpc/get_public_catalog')) return Response.json([]);
      if (href.includes('/rest/v1/rpc/get_public_config')) return Response.json({});
      if (href.includes('/api/bosta')) {
        if (body?.action === 'cities' || body?.action === 'districts') return Response.json([]);
        if (body?.action === 'checkout-quote') return Response.json({ fee: 100 });
        if (body?.action === 'checkout-place') {
          calls.push({ url: href, headers, body });
          return bostaResponse();
        }
      }
      if (href.includes('/rest/v1/rpc/create_public_order')) {
        calls.push({ url: href, headers, body });
        return rpcHandler(headers);
      }
      if (href.includes('/rest/v1/customer_messages')) {
        indicatorRefreshes += 1;
        return new Response(JSON.stringify([{ id: 'm1' }]), { status: 206, headers: { 'Content-Range': '0-0/1' } });
      }
      return Response.json({});
    };

    const ctx = {
      window: null,
      document: doc,
      navigator: { language: 'ar' },
      location: new URL(preview ? 'https://shop.example.test/index.html?storeLayoutPreview=draft' : 'https://shop.example.test/index.html'),
      history: { replaceState: noop },
      localStorage: sessionStore,
      sessionStorage: sessionMem,
      crypto: { randomUUID: () => '11111111-1111-4111-8111-111111111111' },
      fetch: fetchImpl,
      matchMedia: () => ({ matches: false, addEventListener: noop }),
      IntersectionObserver: class { observe() {} disconnect() {} },
      MutationObserver: class { observe() {} disconnect() {} },
      ResizeObserver: class { observe() {} disconnect() {} },
      Image: class { removeAttribute() {} setAttribute() {} },
      Option: class { constructor(t, v) { this.textContent = t; this.value = v; this.dataset = {}; } },
      requestAnimationFrame: noop,
      setTimeout: () => 0,
      clearTimeout: noop,
      setInterval: () => 0,
      clearInterval: noop,
      addEventListener: noop,
      URL,
      URLSearchParams,
      AbortController,
      Response,
      Headers,
      console: { warn: noop, error: noop, log: noop },
    };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    if (preview) {
      ctx.Rou7StoreLayout = {
        currentPage: () => 'checkout',
        preview: () => ({ layout: {} }),
        apply: noop,
        previewHref: href => href,
      };
    }

    for (const file of ['constants.js', 'customer-session.js', 'utils.js', 'privacy-utils.js', 'order-security.js', 'app.js']) {
      vm.runInNewContext(fs.readFileSync(path.join(ROOT_DIR, file), 'utf8'), ctx);
    }

    return {
      calls,
      getIndicatorRefreshes: () => indicatorRefreshes,
      submitBtn: getNode('#checkoutSubmit'),
      orderNumberNode: getNode('#orderNumber'),
      orderSuccessNode: getNode('#orderSuccess'),
      async submit() {
        await form.dispatch('submit', { preventDefault: noop, currentTarget: form });
      },
    };
  }

  // 1) Bosta checkout-place receives customer Bearer token and refreshes indicator
  const bostaFlow = runCheckoutFlow({
    bostaResponse: () => Response.json({ order_number: 'RO-BOSTA1', total: 1700, items: [{ qty: 1 }] }),
    rpcHandler: () => Response.json({}),
  });
  await bostaFlow.submit();
  assert.equal(bostaFlow.calls.length, 1);
  assert.equal(bostaFlow.calls[0].headers.Authorization, 'Bearer checkout-customer-jwt');
  assert.equal(bostaFlow.orderNumberNode.textContent, 'RO-BOSTA1');
  assert.equal(bostaFlow.orderSuccessNode.hidden, false);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(bostaFlow.getIndicatorRefreshes(), 1);

  // 2) Shipping disabled -> create_public_order receives customer token; 401 retries as anon guest cleanly
  let rpcAttempts = 0;
  const fallbackFlow = runCheckoutFlow({
    bostaResponse: () => new Response(JSON.stringify({ code: 'CHECKOUT_SHIPPING_DISABLED' }), { status: 503 }),
    rpcHandler: headers => {
      rpcAttempts += 1;
      if (rpcAttempts === 1) {
        assert.equal(headers.Authorization, 'Bearer checkout-customer-jwt');
        return new Response(JSON.stringify({ message: 'JWT expired' }), { status: 401 });
      }
      assert.equal(headers.Authorization, `Bearer ${constants.SUPABASE_ANON}`);
      return Response.json({ order_number: 'RO-GUEST1', total: 1600, items: [{ qty: 1 }] });
    },
  });
  await fallbackFlow.submit();
  assert.equal(rpcAttempts, 2);
  assert.equal(fallbackFlow.orderNumberNode.textContent, 'RO-GUEST1');

  // 3) storeLayoutPreview keeps checkout disabled and submits nothing
  const previewFlow = runCheckoutFlow({
    preview: true,
    bostaResponse: () => Response.json({ order_number: 'RO-NOPE' }),
    rpcHandler: () => Response.json({}),
  });
  assert.equal(previewFlow.submitBtn.disabled, true);
  await previewFlow.submit();
  assert.equal(previewFlow.calls.length, 0);
});

test('account.html preserves strict CSP, manifest, touch icon, and zero inline scripts or event attributes', () => {
  const html = fs.readFileSync(path.join(ROOT_DIR, 'account.html'), 'utf8');
  const css = fs.readFileSync(path.join(ROOT_DIR, 'customer-account.css'), 'utf8');
  const js = fs.readFileSync(path.join(ROOT_DIR, 'customer-account.js'), 'utf8');

  assert.match(html, /<link\s+rel="manifest"\s+href="\/account\.webmanifest">/);
  assert.match(html, /<link\s+rel="apple-touch-icon"\s+href="\/assets\/branding\/favicon\.png">/);
  assert.match(html, /id="accountGoogle"[^>]*hidden/);
  assert.match(html, /id="customerMessagesView"/);
  assert.match(html, /id="customerOrdersView"/);
  assert.match(html, /id="customerSettingsView"/);
  assert.match(html, /@supabase\/supabase-js@2\.120\.0/);
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/i, 'account.html must not contain inline scripts');
  assert.doesNotMatch(html, /\son[a-z]+\s*=/i, 'account.html must not contain inline event handlers');
  assert.doesNotMatch(html, /\sstyle\s*=/i, 'account.html must not contain inline style attributes');
  assert.doesNotMatch(js, /\.innerHTML\b/, 'customer-account.js must never assign innerHTML');
  assert.match(css, /\.account-google-btn\b/);
  assert.match(css, /\.customer-dashboard-tabs\b/);
});

test('customer dashboard renders orders & messages safely via textContent (XSS-safe), filters categories, claims guest orders, and cleans up push on signOut', async () => {
  const accountJs = fs.readFileSync(path.join(ROOT_DIR, 'customer-account.js'), 'utf8');

  function setupAccountVm({
    url = 'https://shop.example.test/account.html',
    capabilities = { enabled: true, google: true, emailPassword: true, pushEnabled: true },
    user = { id: 'cust-99', email: 'vip@example.test', email_confirmed_at: '2026-01-01T00:00:00Z', app_metadata: {} },
    initialOrders = [],
    initialMessages = [],
    pushSupported = true,
    userAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
    unsubscribeFails = false,
    unsubscribeTimeoutError = false,
    deferDashboardFetches = false,
  } = {}) {
    const rpcCalls = [];
    const pushCalls = [];
    const actionOrder = [];
    const createdNodes = [];
    const abortTimeouts = [];
    let innerHtmlWriteCount = 0;
    const nodes = new Map();
    const realtimeHandlers = [];
    let activeChannel = null;
    let swSubscription = null;
    let resolveOrdersFetch = () => {};
    let resolveMessagesFetch = () => {};
    const ordersGate = deferDashboardFetches ? new Promise(resolve => { resolveOrdersFetch = resolve; }) : Promise.resolve();
    const messagesGate = deferDashboardFetches ? new Promise(resolve => { resolveMessagesFetch = resolve; }) : Promise.resolve();

    function makeNode(selector, tagName = 'div') {
      const listeners = new Map();
      const children = [];
      const attrs = new Map();
      const classSet = new Set();
      let text = '';
      const node = {
        selector,
        tagName: tagName.toUpperCase(),
        value: '',
        hidden: false,
        disabled: false,
        required: false,
        minLength: 0,
        autocomplete: '',
        dataset: {},
        children,
        classList: {
          add: (...names) => names.forEach(n => classSet.add(n)),
          remove: (...names) => names.forEach(n => classSet.delete(n)),
          toggle: (name, force) => {
            if (force === undefined) {
              if (classSet.has(name)) { classSet.delete(name); return false; }
              classSet.add(name); return true;
            }
            if (force) classSet.add(name);
            else classSet.delete(name);
            return Boolean(force);
          },
          contains: name => classSet.has(name),
        },
        get className() { return [...classSet].join(' '); },
        set className(val) {
          classSet.clear();
          String(val || '').split(/\s+/).filter(Boolean).forEach(c => classSet.add(c));
        },
        get textContent() { return text; },
        set textContent(val) { text = String(val ?? ''); },
        get innerHTML() { return ''; },
        set innerHTML(_val) { innerHtmlWriteCount += 1; },
        addEventListener: (ev, fn) => {
          if (!listeners.has(ev)) listeners.set(ev, []);
          listeners.get(ev).push(fn);
        },
        dispatch: async (ev, payload = {}) => {
          for (const fn of listeners.get(ev) || []) {
            await fn({ preventDefault() {}, currentTarget: node, target: node, ...payload });
          }
        },
        setAttribute: (k, v) => attrs.set(k, String(v)),
        getAttribute: k => (attrs.has(k) ? attrs.get(k) : null),
        removeAttribute: k => attrs.delete(k),
        appendChild: child => {
          child.parentNode = node;
          children.push(child);
          return child;
        },
        replaceChildren: (...items) => {
          children.length = 0;
          for (const item of items) {
            if (item && typeof item === 'object') {
              item.parentNode = node;
              children.push(item);
            }
          }
        },
        reset: () => {
          for (const key of Object.keys(node.elements || {})) {
            if (node.elements[key] && 'value' in node.elements[key]) node.elements[key].value = '';
          }
        },
        focus: () => {},
        scrollIntoView: () => {},
      };
      return node;
    }

    function getNode(selector) {
      if (!nodes.has(selector)) nodes.set(selector, makeNode(selector));
      return nodes.get(selector);
    }

    const form = getNode('#customerAccountForm');
    form.elements = { email: getNode('auth:email'), password: getNode('auth:password') };

    const claimForm = getNode('#claimOrderForm');
    claimForm.elements = { orderNumber: getNode('#claimOrderNumber'), phone: getNode('#claimOrderPhone') };

    const tabMessages = Object.assign(getNode('#tabMessages'), { dataset: { dashboardTab: 'messages' } });
    const tabOrders = Object.assign(getNode('#tabOrders'), { dataset: { dashboardTab: 'orders' } });
    const tabSettings = Object.assign(getNode('#tabSettings'), { dataset: { dashboardTab: 'settings' } });
    const filterAll = Object.assign(getNode('#filterAll'), { dataset: { messageFilter: 'all' } });
    const filterOrder = Object.assign(getNode('#filterOrderUpdate'), { dataset: { messageFilter: 'order_update' } });
    const filterPromo = Object.assign(getNode('#filterPromo'), { dataset: { messageFilter: 'promo' } });

    const doc = {
      title: '',
      documentElement: { lang: 'ar', dir: 'rtl' },
      createElement: tag => {
        const el = makeNode(`created:${tag}`, tag);
        createdNodes.push(el);
        return el;
      },
      querySelector: selector => getNode(selector),
      querySelectorAll: selector => {
        if (selector === '[data-dashboard-tab]') return [tabMessages, tabOrders, tabSettings];
        if (selector === '[data-message-filter]') return [filterAll, filterOrder, filterPromo];
        return [];
      },
    };

    const ordersState = [...initialOrders];
    const messagesState = [...initialMessages];

    const client = {
      auth: {
        getUser: async () => ({ data: { user } }),
        getSession: async () => ({ data: { session: user ? { access_token: 'customer-access-token', user } : null } }),
        onAuthStateChange() {},
        signInWithPassword: async () => {
          actionOrder.push('signIn:password');
          return { data: { user }, error: null };
        },
        signOut: async data => {
          actionOrder.push(`signOut:${data.scope}`);
          return {};
        },
      },
      from: table => ({
        select: () => ({
          order: () => ({
            limit: async () => {
              assert.equal(table, 'customer_messages');
              await messagesGate;
              return { data: [...messagesState], error: null };
            },
          }),
        }),
      }),
      rpc: async (name, params = {}) => {
        rpcCalls.push({ name, params });
        if (name === 'get_customer_orders') {
          await ordersGate;
          return { data: [...ordersState], error: null };
        }
        if (name === 'claim_customer_order') {
          if (params.p_order_number === 'RO-CLAIM1' && params.p_phone === '01012345678') {
            ordersState.unshift({
              id: 'ord-claimed',
              order_number: 'RO-CLAIM1',
              status: 'confirmed',
              items: [{ id: 'p1', name: 'عطر رُوح', latin: 'Rou7 Signature', qty: 1, price: 1500, selectedSize: '50ml' }],
              total: 1500,
              bosta_checkout_fee: 100,
              bosta_tracking_number: 'BST-777',
              created_at: '2026-12-05T10:00:00Z',
              customer_name: 'Claimed Buyer',
              phone: '01012345678',
              address: 'Cairo',
            });
            messagesState.unshift({
              id: 'msg-claim',
              order_id: 'ord-claimed',
              order_number: 'RO-CLAIM1',
              category: 'order_update',
              title: 'Order linked',
              body: 'Order RO-CLAIM1 is now linked.',
              is_read: false,
              read_at: null,
              created_at: '2026-12-06T12:00:00Z',
            });
            return { data: { linked: true, order_number: 'RO-CLAIM1' }, error: null };
          }
          return { data: { linked: false }, error: null };
        }
        if (name === 'mark_customer_messages_read') {
          const ids = Array.isArray(params.p_message_ids) ? new Set(params.p_message_ids) : null;
          let count = 0;
          for (const msg of messagesState) {
            if (!msg.is_read && (!ids || ids.has(msg.id))) {
              msg.is_read = true;
              msg.read_at = '2026-12-06T12:05:00Z';
              count += 1;
            }
          }
          return { data: count, error: null };
        }
        return { data: null, error: null };
      },
      channel: name => {
        activeChannel = {
          name,
          on(_type, filter, handler) {
            realtimeHandlers.push({ filter, handler });
            return activeChannel;
          },
          subscribe() {
            return activeChannel;
          },
          unsubscribe: async () => {},
        };
        return activeChannel;
      },
      removeChannel: async () => {},
    };

    const swRegistration = {
      pushManager: {
        getSubscription: async () => swSubscription,
        subscribe: async opts => {
          assert.equal(opts.userVisibleOnly, true);
          assert.equal(opts.applicationServerKey, 'BPubKey123');
          swSubscription = {
            endpoint: 'https://fcm.googleapis.com/fcm/send/device-1',
            toJSON: () => ({
              endpoint: 'https://fcm.googleapis.com/fcm/send/device-1',
              keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
            }),
            unsubscribe: async () => {
              actionOrder.push('sw:unsubscribe');
              swSubscription = null;
              return true;
            },
          };
          return swSubscription;
        },
      },
    };

    const fetchImpl = async (target, init = {}) => {
      const href = String(target);
      if (href === '/api/customer-accounts') {
        return Response.json(capabilities);
      }
      if (href === '/api/order-notifications') {
        const body = JSON.parse(init.body || '{}');
        pushCalls.push({ headers: init.headers, body });
        actionOrder.push(`push:${body.action}`);
        if (body.action === 'customer-settings') {
          return Response.json({ enabled: true, publicKey: 'BPubKey123' });
        }
        if (body.action === 'customer-subscribe') {
          return Response.json({ ok: true, testAccepted: true });
        }
        if (body.action === 'customer-unsubscribe') {
          if (unsubscribeTimeoutError) {
            throw Object.assign(new Error('The operation timed out'), { name: 'TimeoutError' });
          }
          if (unsubscribeFails) return new Response('fail', { status: 503 });
          return Response.json({ ok: true });
        }
      }
      throw new Error(`Unexpected fetch: ${href}`);
    };

    const winObj = {
      RoohConstants: { SUPABASE_URL: 'https://auth.example.test', SUPABASE_ANON: 'public-key' },
      supabase: { createClient: () => client },
      addEventListener() {},
      ...(pushSupported ? { PushManager: class {} } : {}),
    };

    const navObj = {
      userAgent,
      platform: 'Win32',
      maxTouchPoints: 0,
      ...(pushSupported ? {
        serviceWorker: {
          register: async () => swRegistration,
          ready: Promise.resolve(swRegistration),
          getRegistration: async () => swRegistration,
        },
      } : {}),
    };

    const TrackedAbortSignal = {
      timeout(ms) {
        abortTimeouts.push(ms);
        return AbortSignal.timeout(ms);
      },
    };

    const ctx = {
      URL, URLSearchParams, AbortSignal: TrackedAbortSignal, Response, Intl,
      setTimeout, clearTimeout,
      location: { href: url },
      history: { replaceState() {} },
      localStorage: { getItem: () => 'en', setItem() {} },
      fetch: fetchImpl,
      navigator: navObj,
      window: winObj,
      document: doc,
      ...(pushSupported ? { Notification: { permission: 'default' } } : {}),
    };
    winObj.window = winObj;
    vm.runInNewContext(accountJs, ctx);

    return {
      getNode,
      form,
      tabMessages,
      tabOrders,
      tabSettings,
      filterAll,
      filterOrder,
      filterPromo,
      claimForm,
      rpcCalls,
      pushCalls,
      abortTimeouts,
      actionOrder,
      createdNodes,
      realtimeHandlers,
      resolveOrdersFetch,
      resolveMessagesFetch,
      getChannelName: () => activeChannel?.name,
      getInnerHtmlWrites: () => innerHtmlWriteCount,
      ready: () => new Promise(resolve => setImmediate(resolve)),
    };
  }

  function collectSubtreeText(node) {
    return [node.textContent, ...(node.children || []).map(collectSubtreeText)].join(' ');
  }
  function collectSubtreeTags(node) {
    return [node.tagName, ...(node.children || []).flatMap(collectSubtreeTags)];
  }

  // 1) XSS safety, category filtering, Realtime insert, mark read, claim order, and Web Push cleanup on signOut
  const xssTitle = '<img src=x onerror=alert(1)>';
  const xssBody = '<script>alert("xss")</script> Order update!';
  const app = setupAccountVm({
    url: 'https://shop.example.test/account.html#orders',
    initialOrders: [
      {
        id: 'ord-1',
        order_number: 'RO-1001',
        status: 'shipped',
        items: [{ id: 'p1', name: 'عطر', latin: 'Oud <img src=x>', qty: 2, price: 800, selectedSize: '50ml' }],
        total: 1600,
        bosta_checkout_fee: 100,
        bosta_tracking_number: 'TRK-901',
        created_at: '2026-12-01T08:00:00Z',
        customer_name: '<b>Guest</b>',
        phone: '01000000001',
        address: '<svg onload=alert(1)> Maadi',
      },
    ],
    initialMessages: [
      {
        id: 'm1',
        order_id: 'ord-1',
        order_number: 'RO-1001',
        category: 'order_update',
        title: xssTitle,
        body: xssBody,
        is_read: false,
        read_at: null,
        created_at: '2026-12-01T09:00:00Z',
      },
      {
        id: 'm2',
        order_id: null,
        order_number: null,
        category: 'promo',
        title: 'Winter Offer',
        body: '20% off signature scents',
        is_read: true,
        read_at: '2026-12-01T10:00:00Z',
        created_at: '2026-12-01T07:00:00Z',
      },
    ],
  });
  await app.ready();
  await app.ready();

  // Hash #orders selects Orders tab initially
  assert.equal(app.getNode('#customerOrdersView').hidden, false);
  assert.equal(app.getNode('#customerMessagesView').hidden, true);
  assert.equal(app.getNode('#customerSettingsView').hidden, true);

  // Orders & messages rendered strictly with textContent (zero innerHTML, zero injected img/script/svg tags)
  assert.equal(app.getInnerHtmlWrites(), 0);
  const ordersText = collectSubtreeText(app.getNode('#customerOrdersList'));
  assert.ok(ordersText.includes('RO-1001'));
  assert.ok(ordersText.includes('TRK-901'));
  assert.ok(ordersText.includes('<svg onload=alert(1)> Maadi'));
  assert.ok(!collectSubtreeTags(app.getNode('#customerOrdersList')).includes('SVG'));

  // Switch to Messages tab and verify XSS payload is rendered verbatim as textContent
  await app.tabMessages.dispatch('click');
  assert.equal(app.getNode('#customerMessagesView').hidden, false);
  const msgList = app.getNode('#customerMessagesList');
  assert.equal(msgList.children.length, 2);
  const msgText = collectSubtreeText(msgList);
  assert.ok(msgText.includes(xssTitle));
  assert.ok(msgText.includes(xssBody));
  assert.ok(!collectSubtreeTags(msgList).includes('IMG'));
  assert.ok(!collectSubtreeTags(msgList).includes('SCRIPT'));
  assert.equal(app.getNode('#customerUnreadBadge').textContent, '1');

  // Category filter chips
  await app.filterPromo.dispatch('click');
  assert.equal(msgList.children.length, 1);
  assert.ok(collectSubtreeText(msgList).includes('Winter Offer'));

  await app.filterOrder.dispatch('click');
  assert.equal(msgList.children.length, 1);
  assert.ok(collectSubtreeText(msgList).includes(xssTitle));

  await app.filterAll.dispatch('click');
  assert.equal(msgList.children.length, 2);

  // Realtime INSERT increments unread count and adds message; UPDATE updates read state
  assert.equal(app.getChannelName(), 'customer-inbox-cust-99');
  const insertSub = app.realtimeHandlers.find(h => h.filter?.event === 'INSERT');
  const updateSub = app.realtimeHandlers.find(h => h.filter?.event === 'UPDATE');
  assert.ok(insertSub, 'Realtime subscription should listen for INSERT');
  assert.ok(updateSub, 'Realtime subscription should listen for UPDATE');
  insertSub.handler({
    new: {
      id: 'm3',
      order_id: null,
      order_number: null,
      category: 'announcement',
      title: 'Store Notice',
      body: 'Live arrival!',
      is_read: false,
      read_at: null,
      created_at: '2026-12-06T12:10:00Z',
    },
  });
  assert.equal(msgList.children.length, 3);
  assert.equal(app.getNode('#customerUnreadBadge').textContent, '2');

  updateSub.handler({
    new: { id: 'm3', is_read: true, read_at: '2026-12-06T12:11:00Z' },
  });
  assert.equal(app.getNode('#customerUnreadBadge').textContent, '1');

  // Mark all read RPC
  await app.getNode('#markAllMessagesRead').dispatch('click');
  await app.ready();
  assert.ok(app.rpcCalls.some(c => c.name === 'mark_customer_messages_read' && c.params.p_message_ids === null));
  assert.equal(app.getNode('#customerUnreadBadge').hidden, true);

  // Clicking order link inside a message switches to Orders tab cleanly
  const orderJumpBtn = app.createdNodes.find(n => n.className === 'message-order-link');
  assert.ok(orderJumpBtn, 'message referencing an order should render order jump button');
  await orderJumpBtn.dispatch('click');
  assert.equal(app.getNode('#customerOrdersView').hidden, false);
  assert.equal(app.getNode('#customerMessagesView').hidden, true);

  // Claim guest order form
  await app.tabOrders.dispatch('click');
  await app.getNode('#claimOrderToggle').dispatch('click');
  assert.equal(app.claimForm.hidden, false);
  app.claimForm.elements.orderNumber.value = 'RO-CLAIM1';
  app.claimForm.elements.phone.value = '01012345678';
  await app.claimForm.dispatch('submit');
  await app.ready();
  assert.ok(app.rpcCalls.some(c => c.name === 'claim_customer_order' && c.params.p_order_number === 'RO-CLAIM1' && c.params.p_phone === '01012345678'));
  assert.ok(collectSubtreeText(app.getNode('#customerOrdersList')).includes('RO-CLAIM1'));

  // Push settings & subscribe
  await app.tabSettings.dispatch('click');
  assert.equal(app.pushCalls[0].headers.Authorization, 'Bearer customer-access-token');
  assert.equal(app.pushCalls[0].body.action, 'customer-settings');
  await app.getNode('#customerPushBtn').dispatch('click');
  await app.ready();
  assert.equal(app.pushCalls[1].body.action, 'customer-subscribe');
  assert.equal(app.pushCalls[1].body.language, 'en');

  // Sign out unsubscribes push BEFORE calling auth.signOut({ scope: 'local' })
  await app.getNode('#customerSignOut').dispatch('click');
  await app.ready();
  const unsubIdx = app.actionOrder.indexOf('push:customer-unsubscribe');
  const swUnsubIdx = app.actionOrder.indexOf('sw:unsubscribe');
  const signOutIdx = app.actionOrder.indexOf('signOut:local');
  assert.ok(unsubIdx >= 0 && swUnsubIdx > unsubIdx && signOutIdx > swUnsubIdx, `Expected customer-unsubscribe -> sw:unsubscribe -> signOut:local, got ${JSON.stringify(app.actionOrder)}`);

  // 2) iOS Add-to-Home-Screen guidance only appears when emailPassword === true, and failing push cleanup never blocks signOut
  const iosEmail = setupAccountVm({
    capabilities: { enabled: true, google: true, emailPassword: true, pushEnabled: true },
    pushSupported: false,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)',
  });
  await iosEmail.ready();
  assert.equal(iosEmail.getNode('#customerIosPushGuide').hidden, false);

  const iosGoogleOnly = setupAccountVm({
    capabilities: { enabled: true, google: true, emailPassword: false, pushEnabled: true },
    pushSupported: false,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)',
  });
  await iosGoogleOnly.ready();
  assert.equal(iosGoogleOnly.getNode('#customerIosPushGuide').hidden, true);

  const failingPushSignout = setupAccountVm({ unsubscribeFails: true });
  await failingPushSignout.ready();
  await failingPushSignout.getNode('#customerPushBtn').dispatch('click');
  await failingPushSignout.ready();
  await failingPushSignout.getNode('#customerSignOut').dispatch('click');
  await failingPushSignout.ready();
  assert.ok(failingPushSignout.actionOrder.includes('signOut:local'), 'signOut must succeed even when customer-unsubscribe fails');

  // 3) Initial loading state prevents empty-state flash before fetches settle,
  //    cleanupPushBeforeSignOut uses 2500ms timeout, and clearDashboardState resets tab & filter
  const loadingAndReset = setupAccountVm({
    url: 'https://shop.example.test/account.html#orders',
    deferDashboardFetches: true,
    unsubscribeTimeoutError: true,
  });
  await loadingAndReset.ready();
  await loadingAndReset.ready();
  assert.equal(loadingAndReset.getNode('#customerMessagesEmpty').hidden, true, 'messages empty state must stay hidden while loading');
  assert.equal(loadingAndReset.getNode('#customerOrdersEmpty').hidden, true, 'orders empty state must stay hidden while loading');

  loadingAndReset.resolveOrdersFetch();
  loadingAndReset.resolveMessagesFetch();
  await loadingAndReset.ready();
  await loadingAndReset.ready();
  assert.equal(loadingAndReset.getNode('#customerMessagesEmpty').hidden, false);
  assert.equal(loadingAndReset.getNode('#customerOrdersEmpty').hidden, false);

  await loadingAndReset.filterPromo.dispatch('click');
  assert.equal(loadingAndReset.filterPromo.getAttribute('aria-pressed'), 'true');

  await loadingAndReset.getNode('#customerPushBtn').dispatch('click');
  await loadingAndReset.ready();
  loadingAndReset.abortTimeouts.length = 0;
  await loadingAndReset.getNode('#customerSignOut').dispatch('click');
  await loadingAndReset.ready();
  assert.ok(loadingAndReset.abortTimeouts.includes(2500), `Expected 2500ms timeout for sign-out push cleanup, got ${JSON.stringify(loadingAndReset.abortTimeouts)}`);
  assert.ok(loadingAndReset.actionOrder.includes('signOut:local'));

  // Re-login after clearDashboardState() must start on messages tab and 'all' filter
  loadingAndReset.form.elements.email.value = 'vip@example.test';
  loadingAndReset.form.elements.password.value = 'example-password';
  await loadingAndReset.form.dispatch('submit');
  await loadingAndReset.ready();
  await loadingAndReset.ready();
  assert.equal(loadingAndReset.getNode('#customerMessagesView').hidden, false);
  assert.equal(loadingAndReset.getNode('#customerOrdersView').hidden, true);
  assert.equal(loadingAndReset.getNode('#customerSettingsView').hidden, true);
  assert.equal(loadingAndReset.filterAll.getAttribute('aria-pressed'), 'true');
  assert.equal(loadingAndReset.filterPromo.getAttribute('aria-pressed'), 'false');
});

function loadAdminMessagingUtils() {
  const filePath = path.join(ROOT_DIR, 'admin-messaging-utils.js');
  const source = fs.readFileSync(filePath, 'utf8');
  const moduleObj = { exports: {} };
  const windowObj = {};
  const context = {
    URL,
    AbortSignal,
    setTimeout,
    clearTimeout,
    window: windowObj,
    module: moduleObj,
    exports: moduleObj.exports,
  };
  context.globalThis = context;
  vm.runInNewContext(source, context);
  return { api: windowObj.RoohAdminMessaging, exports: moduleObj.exports };
}

test('admin status change dispatches customer-notify Web Push only when order.user_id exists', async () => {
  const { api, exports } = loadAdminMessagingUtils();
  assert.equal(typeof api?.buildCustomerStatusPushPayload, 'function');
  assert.equal(typeof api?.dispatchCustomerNotify, 'function');
  assert.equal(typeof api?.sendCustomerOrderStatusPush, 'function');
  assert.equal(exports, api);

  const registeredOrder = {
    id: '00000000-0000-4000-8000-000000000101',
    order_number: 'RO-5511',
    user_id: '11111111-1111-4111-8111-111111111111',
    status: 'pending',
    bosta_tracking_number: 'BST-909',
  };

  // Arabic & English localized payloads include order number, tracking number, safe URL, and lang
  const shippedAr = api.buildCustomerStatusPushPayload({ order: registeredOrder, status: 'shipped', lang: 'ar' });
  assert.equal(shippedAr.action, 'customer-notify');
  assert.equal(shippedAr.userId, registeredOrder.user_id);
  assert.equal(shippedAr.url, '/account.html#orders');
  assert.equal(shippedAr.lang, 'ar');
  assert.match(shippedAr.title, /RO-5511/);
  assert.match(shippedAr.body, /BST-909/);

  const deliveredEn = api.buildCustomerStatusPushPayload({ order: registeredOrder, status: 'delivered', lang: 'en' });
  assert.equal(deliveredEn.lang, 'en');
  assert.equal(deliveredEn.url, '/account.html#orders');
  assert.match(deliveredEn.title, /RO-5511/);
  assert.match(deliveredEn.body, /delivered/i);

  // Pending status and guest orders produce null payload
  assert.equal(api.buildCustomerStatusPushPayload({ order: registeredOrder, status: 'pending', lang: 'ar' }), null);
  assert.equal(api.buildCustomerStatusPushPayload({ order: { ...registeredOrder, user_id: null }, status: 'confirmed', lang: 'ar' }), null);

  // Order with user_id triggers POST /api/order-notifications with admin Bearer headers
  const calls = [];
  let headerCalls = 0;
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, method: init.method, headers: init.headers, body: JSON.parse(init.body || '{}') });
    return Response.json({ ok: true, sent: 1, failed: 0, purged: 0 });
  };
  const getAdminHeaders = async (extra = {}) => {
    headerCalls += 1;
    return { ...extra, apikey: constants.SUPABASE_ANON, Authorization: 'Bearer admin-aal2-jwt' };
  };

  const sentRes = await api.sendCustomerOrderStatusPush(registeredOrder, 'confirmed', {
    lang: 'en',
    getAdminHeaders,
    fetchImpl,
  });
  assert.equal(sentRes.ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/order-notifications');
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].headers.Authorization, 'Bearer admin-aal2-jwt');
  assert.equal(calls[0].body.action, 'customer-notify');
  assert.equal(calls[0].body.userId, registeredOrder.user_id);
  assert.equal(calls[0].body.url, '/account.html#orders');
  assert.equal(calls[0].body.lang, 'en');

  // Guest order (user_id: null) skips customer-notify and getAdminHeaders completely
  const guestRes = await api.sendCustomerOrderStatusPush(
    { id: 'ord-guest', order_number: 'RO-GUEST', user_id: null, status: 'pending' },
    'shipped',
    { lang: 'ar', getAdminHeaders, fetchImpl }
  );
  assert.equal(guestRes.skipped, true);
  assert.equal(calls.length, 1);
  assert.equal(headerCalls, 1);

  // Push errors are swallowed gently so status save feedback remains successful
  const failRes = await api.sendCustomerOrderStatusPush(registeredOrder, 'cancelled', {
    lang: 'ar',
    getAdminHeaders,
    fetchImpl: async () => new Response(JSON.stringify({ code: 'PUSH_NOT_CONFIGURED' }), { status: 503 }),
  });
  assert.equal(failRes.ok, false);
  assert.equal(failRes.status, 503);
});

test('admin customer message dispatch sends RPC payload first and triggers broadcast/targeted Web Push only when opted', async () => {
  const { api } = loadAdminMessagingUtils();
  assert.equal(typeof api?.sendAdminCustomerMessage, 'function');
  assert.equal(typeof api?.filterCustomers, 'function');

  const customerA = '11111111-1111-4111-8111-111111111111';
  const orderA = '22222222-2222-4222-8222-222222222222';
  const trace = [];

  const getAdminHeaders = async (extra = {}) => ({
    ...extra,
    apikey: constants.SUPABASE_ANON,
    Authorization: 'Bearer admin-aal2-jwt',
  });

  const makeFetch = ({ rpcStatus = 200, rpcBody = { sent: 1, userIds: [customerA] } } = {}) => async (url, init = {}) => {
    const body = JSON.parse(init.body || '{}');
    trace.push({ url, method: init.method, headers: init.headers, body });
    if (String(url).endsWith('/rest/v1/rpc/rooh_admin_send_customer_message')) {
      return new Response(JSON.stringify(rpcBody), { status: rpcStatus, headers: { 'Content-Type': 'application/json' } });
    }
    if (url === '/api/order-notifications') {
      return Response.json({ ok: true, sent: rpcBody.sent || 1, failed: 0, purged: 0 });
    }
    throw new Error(`Unexpected fetch: ${url}`);
  };

  // 1) Targeted without push -> RPC only, never calls /api/order-notifications
  trace.length = 0;
  const noPushRes = await api.sendAdminCustomerMessage({
    supabaseUrl: 'https://db.example.test',
    getAdminHeaders,
    fetchImpl: makeFetch(),
    lang: 'ar',
    sendPush: false,
    input: {
      userId: customerA,
      broadcast: false,
      orderId: orderA,
      category: 'support',
      title: 'متابعة طلبك',
      body: 'شكراً لتواصلك مع رُوح.',
    },
  });
  assert.equal(noPushRes.sent, 1);
  assert.equal(noPushRes.pushResult, null);
  assert.equal(trace.length, 1);
  assert.equal(trace[0].url, 'https://db.example.test/rest/v1/rpc/rooh_admin_send_customer_message');
  assert.deepEqual(trace[0].body, {
    p_user_id: customerA,
    p_broadcast: false,
    p_order_id: orderA,
    p_category: 'support',
    p_title: 'متابعة طلبك',
    p_body: 'شكراً لتواصلك مع رُوح.',
  });

  // 2) Targeted with push opted -> RPC first, then customer-notify targeted push with url '/account.html#messages' and lang
  trace.length = 0;
  const targetedPushRes = await api.sendAdminCustomerMessage({
    supabaseUrl: 'https://db.example.test',
    getAdminHeaders,
    fetchImpl: makeFetch(),
    lang: 'en',
    sendPush: true,
    input: {
      userId: customerA,
      broadcast: false,
      orderId: null,
      category: 'order_update',
      title: 'Order ready',
      body: 'Your fragrance package is ready for pickup.',
    },
  });
  assert.equal(targetedPushRes.sent, 1);
  assert.equal(targetedPushRes.pushResult.ok, true);
  assert.equal(trace.length, 2);
  assert.equal(trace[0].url, 'https://db.example.test/rest/v1/rpc/rooh_admin_send_customer_message');
  assert.equal(trace[1].url, '/api/order-notifications');
  assert.deepEqual(trace[1].body, {
    action: 'customer-notify',
    userId: customerA,
    title: 'Order ready',
    body: 'Your fragrance package is ready for pickup.',
    url: '/account.html#messages',
    lang: 'en',
    tag: 'rou7-customer-message',
  });

  // 3) Broadcast with push opted -> p_broadcast=true, p_user_id=null, p_order_id=null, then broadcast customer-notify
  trace.length = 0;
  const broadcastRes = await api.sendAdminCustomerMessage({
    supabaseUrl: 'https://db.example.test',
    getAdminHeaders,
    fetchImpl: makeFetch({ rpcBody: { sent: 3, userIds: [customerA] } }),
    lang: 'ar',
    sendPush: true,
    input: {
      userId: customerA,
      broadcast: true,
      orderId: orderA,
      category: 'promo',
      title: 'عرض الشتاء',
      body: 'خصم خاص ٢٠٪ على المجموعة.',
    },
  });
  assert.equal(broadcastRes.sent, 3);
  assert.equal(trace.length, 2);
  assert.deepEqual(trace[0].body, {
    p_user_id: null,
    p_broadcast: true,
    p_order_id: null,
    p_category: 'promo',
    p_title: 'عرض الشتاء',
    p_body: 'خصم خاص ٢٠٪ على المجموعة.',
  });
  assert.equal(trace[1].body.action, 'customer-notify');
  assert.equal(trace[1].body.broadcast, true);
  assert.equal(Object.hasOwn(trace[1].body, 'userId'), false);
  assert.equal(trace[1].body.url, '/account.html#messages');
  assert.equal(trace[1].body.lang, 'ar');

  // 4) RPC error stops before calling /api/order-notifications and extracts domain code before P0001
  trace.length = 0;
  await assert.rejects(
    api.sendAdminCustomerMessage({
      supabaseUrl: 'https://db.example.test',
      getAdminHeaders,
      fetchImpl: makeFetch({ rpcStatus: 400, rpcBody: { code: 'P0001', message: 'ADMIN_REQUIRED' } }),
      lang: 'ar',
      sendPush: true,
      input: { userId: customerA, broadcast: false, category: 'support', title: 'Test', body: 'Body' },
    }),
    err => err.code === 'ADMIN_REQUIRED'
  );
  assert.equal(trace.length, 1);

  await assert.rejects(
    api.sendAdminCustomerMessage({
      supabaseUrl: 'https://db.example.test',
      getAdminHeaders,
      fetchImpl: makeFetch({ rpcStatus: 403, rpcBody: { code: 'P0001', message: 'NOTIFICATION_ACCESS_REQUIRED' } }),
      lang: 'ar',
      sendPush: false,
      input: { userId: customerA, broadcast: false, category: 'support', title: 'Test', body: 'Body' },
    }),
    err => err.code === 'NOTIFICATION_ACCESS_REQUIRED'
  );

  // 5) Customer filter matches email or full_name cleanly
  const filtered = api.filterCustomers([
    { id: 'u1', email: 'nour@example.test', full_name: 'Nour Hassan' },
    { id: 'u2', email: 'omar@example.test', full_name: 'Omar Ali' },
  ], 'nour');
  assert.deepEqual(filtered.map(c => c.id), ['u1']);
});

test('admin.html preserves strict CSP and mounts #customer-messages-panel and admin-messaging-utils.js', () => {
  const html = fs.readFileSync(path.join(ROOT_DIR, 'admin.html'), 'utf8');
  const css = fs.readFileSync(path.join(ROOT_DIR, 'admin.css'), 'utf8');

  assert.match(html, /script-src 'self' https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase\/supabase-js@2\.120\.0\/dist\/umd\/supabase\.js;/);
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/i, 'admin.html must not contain inline scripts');
  assert.doesNotMatch(html, /\son[a-z]+\s*=/i, 'admin.html must not contain inline event handlers');
  assert.match(html, /<script src="admin-messaging-utils\.js"><\/script>\s*<script src="admin\.js/);
  assert.match(html, /<a class="side-link" href="#customer-messages-panel">[\s\S]*id="customerMsgBadge"/);
  assert.match(html, /<section[^>]*id="customer-messages-panel"[\s\S]*<footer class="admin-footer">/);

  for (const id of [
    'customerSearchInput',
    'customerRecipientSelect',
    'customerMsgBroadcast',
    'customerOrderRefBadge',
    'customerMsgCategory',
    'customerMsgTitle',
    'customerMsgBody',
    'customerMsgSendPush',
    'customerMsgStatus',
    'customerMessagesTable',
  ]) {
    assert.match(html, new RegExp(`id="${id}"`), `admin.html must include #${id}`);
  }

  assert.match(css, /\.customer-messages-panel\b/);
  assert.match(css, /\.order-account-pill\b/);
  assert.match(css, /\.btn-order-message\b/);
  const promoRule = css.match(/\.cust-msg-cat-pill\.is-promo\s*\{[^}]+\}/)?.[0] || '';
  const unreadRule = css.match(/\.cust-msg-read-pill\.is-unread\s*\{[^}]+\}/)?.[0] || '';
  assert.doesNotMatch(promoRule, /var\(--color-accent-dark\)/);
  assert.doesNotMatch(unreadRule, /var\(--color-accent-dark\)/);
});

test('admin.js integrates customer messaging composer, order row jump, automatic status push, and XSS-safe rendering', async () => {
  const adminAuthSrc = fs.readFileSync(path.join(ROOT_DIR, 'admin-auth.js'), 'utf8');
  const messagingUtilsSrc = fs.readFileSync(path.join(ROOT_DIR, 'admin-messaging-utils.js'), 'utf8');
  const adminJsSrc = fs.readFileSync(path.join(ROOT_DIR, 'admin.js'), 'utf8');

  const customerId = '11111111-1111-4111-8111-111111111111';
  const registeredOrderId = '22222222-2222-4222-8222-222222222222';
  const guestOrderId = '33333333-3333-4333-8333-333333333333';
  const xssName = '<img src=x onerror=alert(1)> VIP';
  const xssBody = '<script>alert("xss")</script> Message body';

  const nodes = new Map();
  let tableInnerHtmlWrites = 0;
  let selectInnerHtmlWrites = 0;

  function makeNode(selector, tagName = 'div') {
    const listeners = new Map();
    const children = [];
    const attrs = new Map();
    const classSet = new Set();
    let text = '';
    let html = '';
    const node = {
      selector,
      tagName: tagName.toUpperCase(),
      value: '',
      type: 'text',
      hidden: false,
      disabled: false,
      checked: false,
      open: false,
      style: { setProperty() {} },
      dataset: {},
      children,
      options: children,
      classList: {
        add: (...names) => names.forEach(n => classSet.add(n)),
        remove: (...names) => names.forEach(n => classSet.delete(n)),
        toggle: (name, force) => {
          if (force === undefined) {
            if (classSet.has(name)) { classSet.delete(name); return false; }
            classSet.add(name); return true;
          }
          if (force) classSet.add(name);
          else classSet.delete(name);
          return Boolean(force);
        },
        contains: name => classSet.has(name),
      },
      get className() { return [...classSet].join(' '); },
      set className(val) {
        classSet.clear();
        String(val || '').split(/\s+/).filter(Boolean).forEach(n => classSet.add(n));
      },
      get textContent() { return text; },
      set textContent(val) { text = String(val ?? ''); },
      get innerHTML() { return html; },
      set innerHTML(val) {
        if (selector === '#customerMessagesTable') tableInnerHtmlWrites += 1;
        if (selector === '#customerRecipientSelect') selectInnerHtmlWrites += 1;
        html = String(val ?? '');
      },
      get childNodes() { return children; },
      addEventListener: (ev, fn) => {
        if (!listeners.has(ev)) listeners.set(ev, []);
        listeners.get(ev).push(fn);
      },
      dispatch: async (ev, payload = {}) => {
        for (const fn of listeners.get(ev) || []) {
          await fn({ preventDefault() {}, currentTarget: node, target: node, ...payload });
        }
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: k => (attrs.has(k) ? attrs.get(k) : null),
      removeAttribute: k => attrs.delete(k),
      appendChild: child => {
        if (child && typeof child === 'object') {
          child.parentNode = node;
          children.push(child);
        }
        return child;
      },
      append: (...items) => {
        for (const item of items) {
          if (item && typeof item === 'object') {
            item.parentNode = node;
            children.push(item);
          }
        }
      },
      before() {},
      replaceChildren: (...items) => {
        children.length = 0;
        for (const item of items) {
          if (item && typeof item === 'object') {
            item.parentNode = node;
            children.push(item);
          }
        }
      },
      insertAdjacentText() {},
      focus() {},
      select() {},
      scrollIntoView() {},
      close() { node.open = false; },
      showModal() { node.open = true; },
      reset() {},
      closest: () => null,
      querySelector: sel => getNode(`${selector}:${sel}`),
      querySelectorAll: () => [],
    };
    return node;
  }

  function getNode(selector) {
    if (!nodes.has(selector)) nodes.set(selector, makeNode(selector));
    return nodes.get(selector);
  }

  const aal2Jwt = 'hdr.' + Buffer.from(JSON.stringify({ aal: 'aal2' })).toString('base64url') + '.sig';
  const sessionStore = makeStorage({
    'rooh-admin-session': JSON.stringify({
      access_token: aal2Jwt,
      refresh_token: 'admin-refresh',
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: 'admin-1', email: 'admin@rou7.test', app_metadata: { role: 'admin' } },
    }),
  });
  const localStore = makeStorage({ 'rooh-lang': 'ar' });

  const ordersDb = [
    {
      id: registeredOrderId,
      order_number: 'RO-REG1',
      user_id: customerId,
      customer_name: 'Registered Buyer',
      phone: '01011111111',
      total: 1600,
      status: 'pending',
      items: [{ name: 'Nude Coral', qty: 1 }],
      bosta_tracking_number: 'BST-444',
      created_at: '2026-12-05T10:00:00Z',
    },
    {
      id: guestOrderId,
      order_number: 'RO-GUEST1',
      user_id: null,
      customer_name: 'Guest Buyer',
      phone: '01022222222',
      total: 800,
      status: 'pending',
      items: [{ name: 'Ibraq', qty: 1 }],
      created_at: '2026-12-05T09:00:00Z',
    },
  ];
  const messagesDb = [
    {
      id: 'msg-init-1',
      user_id: customerId,
      order_id: registeredOrderId,
      order_number: 'RO-REG1',
      category: 'order_update',
      title: xssName,
      body: xssBody,
      is_read: false,
      created_at: '2026-12-05T10:05:00Z',
    },
  ];
  const customersDb = [
    {
      id: customerId,
      email: 'vip@example.test',
      full_name: xssName,
      created_at: '2026-12-01T00:00:00Z',
      last_sign_in_at: '2026-12-05T10:00:00Z',
      order_count: 1,
      unread_count: 1,
    },
  ];

  const apiCalls = [];
  const abortTimeouts = [];
  const realtimeHandlers = [];
  let failOrderPush = false;
  let broadcastSentOverride = null;
  let failListCustomers = false;
  const fetchImpl = async (url, init = {}) => {
    const href = String(url);
    const method = init.method || 'GET';
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : null;
    apiCalls.push({ url: href, method, headers: init.headers || {}, body, hasSignal: Boolean(init.signal) });

    if (href.endsWith('/auth/v1/user')) {
      return Response.json({ id: 'admin-1', email: 'admin@rou7.test', app_metadata: { role: 'admin' } });
    }
    if (href.includes('/rest/v1/orders')) {
      if (method === 'PATCH') {
        const idMatch = href.match(/id=eq\.([^&]+)/);
        const order = ordersDb.find(o => o.id === decodeURIComponent(idMatch?.[1] || ''));
        if (order && body?.status) order.status = body.status;
        return Response.json(order ? [{ ...order }] : []);
      }
      return Response.json(ordersDb);
    }
    if (href.includes('/rest/v1/products')) {
      return Response.json([]);
    }
    if (href.includes('/rest/v1/customer_messages')) {
      return Response.json(messagesDb);
    }
    if (href.endsWith('/rest/v1/rpc/rooh_admin_list_customers')) {
      if (failListCustomers) return new Response(JSON.stringify({ message: 'Customers RPC unavailable' }), { status: 503 });
      return Response.json(customersDb);
    }
    if (href.endsWith('/rest/v1/rpc/rooh_admin_send_customer_message')) {
      if (broadcastSentOverride !== null && body.p_broadcast) {
        const sent = broadcastSentOverride;
        broadcastSentOverride = null;
        return Response.json({ sent, userIds: [] });
      }
      const nextMsg = {
        id: `msg-${messagesDb.length + 1}`,
        user_id: body.p_user_id || customerId,
        order_id: body.p_order_id || null,
        order_number: body.p_order_id === registeredOrderId ? 'RO-REG1' : null,
        category: body.p_category,
        title: body.p_title,
        body: body.p_body,
        is_read: false,
        created_at: '2026-12-06T12:00:00Z',
      };
      messagesDb.unshift(nextMsg);
      return Response.json({ sent: 1, userIds: [customerId] });
    }
    if (href === '/api/order-notifications') {
      if (failOrderPush) return new Response(JSON.stringify({ code: 'PUSH_NOT_CONFIGURED' }), { status: 503 });
      return Response.json({ ok: true, sent: 1, failed: 0, purged: 0 });
    }
    return Response.json({});
  };

  // Pre-seed essential form controls so ID lookups align
  getNode('#customerRecipientSelect').tagName = 'SELECT';
  getNode('#customerMsgCategory').value = 'order_update';
  getNode('#adminMenuDialog');

  const bodyEl = getNode('body');
  const docEl = { lang: 'ar', dir: 'rtl', classList: makeNode('html').classList };
  const doc = {
    readyState: 'complete',
    documentElement: docEl,
    body: bodyEl,
    getElementById: id => getNode(`#${id}`),
    querySelector: sel => getNode(sel),
    querySelectorAll: sel => {
      if (sel === '#adminMenuDialog' || sel === '.admin-sidebar') return [];
      return [];
    },
    createElement: tag => makeNode(`created:${tag}`, tag),
    addEventListener() {},
  };

  const TrackedAbortSignal = {
    timeout(ms) {
      abortTimeouts.push(ms);
      return AbortSignal.timeout(ms);
    },
  };

  const mockSupabaseChannel = {
    on(_type, filter, cb) {
      realtimeHandlers.push({ filter, cb });
      return mockSupabaseChannel;
    },
    subscribe() {
      return mockSupabaseChannel;
    },
  };

  const ctx = {
    URL, URLSearchParams, AbortController, AbortSignal: TrackedAbortSignal, Response, Headers, Intl,
    Option: class { constructor(text, value) { this.textContent = text; this.value = value; } },
    setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {},
    atob, btoa,
    localStorage: localStore,
    sessionStorage: sessionStore,
    fetch: fetchImpl,
    navigator: { userAgent: 'Mozilla/5.0', platform: 'Win32', maxTouchPoints: 0 },
    location: new URL('https://shop.example.test/admin.html'),
    history: { replaceState() {} },
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    addEventListener() {},
    removeEventListener() {},
    requestAnimationFrame: fn => fn?.(),
    supabase: {
      createClient: () => ({
        realtime: { setAuth() {} },
        channel: () => mockSupabaseChannel,
        removeAllChannels() {},
      }),
    },
    document: doc,
    window: null,
    console: { warn() {}, error() {}, log() {} },
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;

  for (const file of ['constants.js', 'utils.js', 'privacy-utils.js', 'perfume-i18n.js', 'admin-auth.js', 'admin-messaging-utils.js', 'admin.js']) {
    vm.runInNewContext(fs.readFileSync(path.join(ROOT_DIR, file), 'utf8'), ctx);
  }

  await new Promise(resolve => setImmediate(resolve));
  await new Promise(resolve => setImmediate(resolve));
  await new Promise(resolve => setImmediate(resolve));

  // Verify initial unlock loaded customers (with 8000ms timeout signal) and customer_messages
  const initCustomerCalls = apiCalls.filter(c => c.url.endsWith('/rest/v1/rpc/rooh_admin_list_customers'));
  assert.ok(initCustomerCalls.length > 0);
  assert.equal(initCustomerCalls[0].hasSignal, true, 'fetchCustomers must pass AbortSignal.timeout(8000)');
  assert.ok(abortTimeouts.includes(8000));
  assert.ok(apiCalls.some(c => c.url.includes('/rest/v1/customer_messages?select=')));
  assert.equal(tableInnerHtmlWrites, 0, 'customerMessagesTable must render via DOM APIs, never innerHTML');
  assert.equal(selectInnerHtmlWrites, 0, 'customerRecipientSelect must render via DOM APIs, never innerHTML');

  // Verify ordersTable renders account pill + message jump ONLY for registered order
  const ordersHtml = getNode('#ordersTable').innerHTML;
  assert.match(ordersHtml, new RegExp(`data-message-order="${registeredOrderId}"`));
  assert.doesNotMatch(ordersHtml, new RegExp(`data-message-order="${guestOrderId}"`));
  assert.match(ordersHtml, /order-account-pill/);

  // Verify XSS payload rendered safely as textContent inside #customerMessagesTable
  function collectSubtreeText(node) {
    return [node.textContent, ...(node.children || []).map(collectSubtreeText)].join(' ');
  }
  function collectSubtreeTags(node) {
    return [node.tagName, ...(node.children || []).flatMap(collectSubtreeTags)];
  }
  const logText = collectSubtreeText(getNode('#customerMessagesTable'));
  assert.ok(logText.includes(xssName));
  assert.ok(logText.includes(xssBody));
  assert.ok(!collectSubtreeTags(getNode('#customerMessagesTable')).includes('IMG'));
  assert.ok(!collectSubtreeTags(getNode('#customerMessagesTable')).includes('SCRIPT'));

  // Status change on registered order dispatches customer-notify push, and push failure keeps save feedback successful
  failOrderPush = true;
  const regSelect = makeNode('status-select-reg', 'select');
  regSelect.dataset.statusId = registeredOrderId;
  regSelect.value = 'shipped';
  await getNode('#ordersTable').dispatch('change', {
    target: { closest: sel => (sel === '.status-select' ? regSelect : null) },
  });
  await new Promise(resolve => setImmediate(resolve));
  const regPushCalls = apiCalls.filter(c => c.url === '/api/order-notifications' && c.body?.action === 'customer-notify');
  assert.equal(regPushCalls.length, 1);
  assert.equal(regPushCalls[0].body.userId, customerId);
  assert.equal(regPushCalls[0].body.url, '/account.html#orders');
  assert.equal(regPushCalls[0].body.lang, 'ar');
  assert.equal(getNode('#orderStatusFeedback').classList.contains('error'), false);
  assert.match(getNode('#orderStatusFeedback').textContent, /تم حفظ حالة الطلب/);

  // Status change on guest order does NOT call customer-notify
  failOrderPush = false;
  const guestSelect = makeNode('status-select-guest', 'select');
  guestSelect.dataset.statusId = guestOrderId;
  guestSelect.value = 'confirmed';
  await getNode('#ordersTable').dispatch('change', {
    target: { closest: sel => (sel === '.status-select' ? guestSelect : null) },
  });
  await new Promise(resolve => setImmediate(resolve));
  const afterGuestPushCalls = apiCalls.filter(c => c.url === '/api/order-notifications' && c.body?.action === 'customer-notify');
  assert.equal(afterGuestPushCalls.length, 1);

  // Clicking [data-message-order] selects customer & order reference
  const msgBtn = makeNode('msg-btn', 'button');
  msgBtn.dataset.messageOrder = registeredOrderId;
  await getNode('#ordersTable').dispatch('click', {
    target: { closest: sel => (sel === '[data-message-order]' ? msgBtn : null) },
  });
  assert.equal(getNode('#customerRecipientSelect').value, customerId);
  assert.equal(getNode('#customerMsgBroadcast').checked, false);
  assert.equal(getNode('#customerOrderRefBadge').hidden, false);
  assert.match(getNode('#customerOrderRefText').textContent, /RO-REG1/);

  // Switch language to English and submit composer form with Push opted
  await getNode('#adminLangToggle').dispatch('click');
  assert.equal(docEl.lang, 'en');
  assert.match(getNode('#customerOrderRefText').textContent, /Linked to order: #RO-REG1/);
  getNode('#customerMsgCategory').value = 'order_update';
  getNode('#customerMsgTitle').value = 'Order update note';
  getNode('#customerMsgBody').value = 'Your package arrives tomorrow.';
  getNode('#customerMsgSendPush').checked = true;
  await getNode('#customerMessageForm').dispatch('submit');
  await new Promise(resolve => setImmediate(resolve));
  await new Promise(resolve => setImmediate(resolve));

  const sendRpc = apiCalls.find(c => c.url.endsWith('/rest/v1/rpc/rooh_admin_send_customer_message'));
  assert.ok(sendRpc, 'Composer submit must invoke rooh_admin_send_customer_message');
  assert.equal(sendRpc.body.p_user_id, customerId);
  assert.equal(sendRpc.body.p_order_id, registeredOrderId);
  assert.equal(getNode('#customerOrderRefBadge').hidden, true);
  assert.equal(getNode('#customerMsgStatus').classList.contains('error'), false);

  const composerPush = apiCalls.filter(c => c.url === '/api/order-notifications' && c.body?.url === '/account.html#messages');
  assert.equal(composerPush.length, 1);
  assert.equal(composerPush[0].body.lang, 'en');
  assert.equal(composerPush[0].body.userId, customerId);

  // Broadcast toggle disables recipient select, clears linked order, and submits broadcast message + push
  await getNode('#ordersTable').dispatch('click', {
    target: { closest: sel => (sel === '[data-message-order]' ? msgBtn : null) },
  });
  assert.equal(getNode('#customerOrderRefBadge').hidden, false);
  getNode('#customerMsgBroadcast').checked = true;
  await getNode('#customerMsgBroadcast').dispatch('change');
  assert.equal(getNode('#customerRecipientSelect').disabled, true);
  assert.equal(getNode('#customerSearchInput').disabled, true);
  assert.equal(getNode('#customerOrderRefBadge').hidden, true);

  getNode('#customerMsgCategory').value = 'promo';
  getNode('#customerMsgTitle').value = 'Weekend VIP Offer';
  getNode('#customerMsgBody').value = 'Enjoy 15% off today.';
  getNode('#customerMsgSendPush').checked = true;
  await getNode('#customerMessageForm').dispatch('submit');
  await new Promise(resolve => setImmediate(resolve));
  await new Promise(resolve => setImmediate(resolve));

  const rpcCalls = apiCalls.filter(c => c.url.endsWith('/rest/v1/rpc/rooh_admin_send_customer_message'));
  assert.equal(rpcCalls.length, 2);
  assert.deepEqual(rpcCalls[1].body, {
    p_user_id: null,
    p_broadcast: true,
    p_order_id: null,
    p_category: 'promo',
    p_title: 'Weekend VIP Offer',
    p_body: 'Enjoy 15% off today.',
  });
  const broadcastPushes = apiCalls.filter(c => c.url === '/api/order-notifications' && c.body?.broadcast === true);
  assert.equal(broadcastPushes.length, 1);
  assert.equal(broadcastPushes[0].body.url, '/account.html#messages');
  assert.equal(broadcastPushes[0].body.lang, 'en');

  // Clear order ref button detaches linked order when in direct mode
  getNode('#customerMsgBroadcast').checked = false;
  await getNode('#customerMsgBroadcast').dispatch('change');
  await getNode('#ordersTable').dispatch('click', {
    target: { closest: sel => (sel === '[data-message-order]' ? msgBtn : null) },
  });
  assert.equal(getNode('#customerOrderRefBadge').hidden, false);
  await getNode('#clearCustomerOrderRef').dispatch('click');
  assert.equal(getNode('#customerOrderRefBadge').hidden, true);

  // 0-recipient broadcast with Send Push checked must NOT show false browser-push failure
  const pushCountBeforeZero = apiCalls.filter(c => c.url === '/api/order-notifications').length;
  broadcastSentOverride = 0;
  getNode('#customerMsgBroadcast').checked = true;
  await getNode('#customerMsgBroadcast').dispatch('change');
  getNode('#customerMsgCategory').value = 'announcement';
  getNode('#customerMsgTitle').value = 'Zero recipients notice';
  getNode('#customerMsgBody').value = 'No opted-in recipients yet.';
  getNode('#customerMsgSendPush').checked = true;
  await getNode('#customerMessageForm').dispatch('submit');
  await new Promise(resolve => setImmediate(resolve));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(apiCalls.filter(c => c.url === '/api/order-notifications').length, pushCountBeforeZero);
  assert.doesNotMatch(getNode('#customerMsgStatus').textContent, /browser push could not be sent|تعذر إرسال إشعار المتصفح/i);

  // Manual refresh shows an error status when fetchCustomers fails even if fetchMessages succeeds
  failListCustomers = true;
  await getNode('#refreshCustomerMessagesBtn').dispatch('click');
  await new Promise(resolve => setImmediate(resolve));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(getNode('#customerMsgStatus').classList.contains('error'), true);
  assert.ok(getNode('#customerMsgStatus').textContent.length > 0);
  failListCustomers = false;

  // Realtime customer_messages updates are debounced (~250ms) so bursts coalesce into 1 fetch
  const custMsgRealtime = realtimeHandlers.find(h => h.filter?.table === 'customer_messages');
  assert.ok(custMsgRealtime, 'Realtime subscription should listen for customer_messages');
  const custFetchCountBefore = apiCalls.filter(c => c.url.endsWith('/rest/v1/rpc/rooh_admin_list_customers')).length;
  for (let i = 0; i < 5; i += 1) custMsgRealtime.cb({ new: { id: `rt-${i}` } });
  assert.equal(
    apiCalls.filter(c => c.url.endsWith('/rest/v1/rpc/rooh_admin_list_customers')).length,
    custFetchCountBefore,
    'Realtime customer_messages bursts must be debounced rather than firing synchronously'
  );
  await new Promise(resolve => setTimeout(resolve, 320));
  assert.equal(
    apiCalls.filter(c => c.url.endsWith('/rest/v1/rpc/rooh_admin_list_customers')).length,
    custFetchCountBefore + 1,
    '5 rapid Realtime customer_messages events must coalesce into 1 refresh'
  );

  assert.equal(tableInnerHtmlWrites, 0);
  assert.equal(selectInnerHtmlWrites, 0);
});
