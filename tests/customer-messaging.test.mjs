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
    assert.match(html, /script-src 'self';/, `${htmlFile} must maintain strict script-src 'self' CSP`);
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
