const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const script = fs.readFileSync(path.join(__dirname, '../customer-account.js'), 'utf8');
const email = 'shopper@example.test';
const customer = { email, email_confirmed_at: '2026-01-01T00:00:00Z', app_metadata: {} };

function screen({ enabled = true, capabilities = null, url = 'https://shop.example.test/account.html', user = null, methods = {} } = {}) {
  const calls = [];
  const nodes = new Map();
  function node(selector) {
    if (!nodes.has(selector)) {
      const events = new Map();
      nodes.set(selector, {
        value: '', textContent: '', hidden: false, disabled: false, dataset: {},
        addEventListener: (event, handler) => events.set(event, handler),
        setAttribute() {},
        fire: event => events.get(event)?.({ preventDefault() {} }),
      });
    }
    return nodes.get(selector);
  }
  const form = node('#customerAccountForm');
  form.elements = { email: node('email'), password: node('password') };
  const register = node('register');
  register.dataset.accountMode = 'register';
  const auth = {
    getUser: async () => ({ data: { user } }),
    getSession: async () => ({ data: { session: user ? { access_token: 'customer-token', user } : null } }),
    onAuthStateChange() {},
    signUp: async data => { calls.push(['signup', data]); return { data: { user } }; },
    signOut: async data => { calls.push(['signout', data.scope]); return {}; },
    signInWithPassword: async data => { calls.push(['login', data.email]); return { data: { user: customer } }; },
    signInWithOAuth: async data => { calls.push(['oauth', data]); return { data: { url: 'https://auth.example.test/authorize' } }; },
    exchangeCodeForSession: async code => { calls.push(['exchange', code]); return { data: { user: customer } }; },
    updateUser: async data => { calls.push(['update', data.password.length]); return {}; },
    ...methods,
  };
  vm.runInNewContext(script, {
    URL, URLSearchParams, AbortSignal,
    setTimeout,
    location: { href: url },
    history: { replaceState: (_data, _title, href) => calls.push(['clean-url', href]) },
    localStorage: { getItem: () => 'en', setItem() {} },
    fetch: async () => ({ ok: true, json: async () => (capabilities || { enabled }) }),
    window: {
      RoohConstants: { SUPABASE_URL: 'https://auth.example.test', SUPABASE_ANON: 'public-key' },
      supabase: { createClient: (_url, _key, options) => {
        calls.push(['storage', options.auth.storageKey]);
        return { auth };
      } },
    },
    document: {
      querySelector: node,
      querySelectorAll: selector => selector === '[data-account-mode]' ? [register] : [],
      documentElement: {},
    },
  });
  return { node, form, register, calls, ready: () => new Promise(resolve => setImmediate(resolve)) };
}

test('the account page is unavailable while customer enrollment is switched off', async () => {
  const page = screen({ enabled: false });
  await page.ready();
  assert.equal(page.node('#accountSubmit').disabled, true);
  assert.match(page.node('#accountFeedback').textContent, /track your order as a guest/);
  assert.deepEqual(page.calls, []);
});

test('customer registration uses email confirmation and separate session storage', async () => {
  const page = screen();
  await page.ready();
  page.register.fire('click');
  page.form.elements.email.value = email;
  page.form.elements.password.value = 'example-password';
  await page.form.fire('submit');
  await page.ready();
  const signup = page.calls.find(call => call[0] === 'signup')[1];
  assert.equal(signup.email, email);
  assert.equal(signup.options.emailRedirectTo, 'https://shop.example.test/account.html');
  assert.deepEqual(page.calls[0], ['storage', 'rou7-customer-session-v1']);
  assert.match(page.node('#accountFeedback').textContent, /confirmation link/);
  assert.equal(page.node('#customerProfile').hidden, true);
});

test('customer sign-in displays the verified email and supports local session sign-out', async () => {
  const page = screen();
  await page.ready();
  page.form.elements.email.value = email;
  page.form.elements.password.value = 'example-password';
  page.form.fire('submit');
  await page.ready();
  assert.equal(page.node('#customerProfile').hidden, false);
  assert.equal(page.node('#customerEmail').textContent, email);
  await page.node('#customerSignOut').fire('click');
  assert.deepEqual(page.calls.at(-1), ['signout', 'local']);
  assert.equal(page.node('#customerEmail').textContent, '');
});

test('staff accounts are directed away from the customer profile', async () => {
  const page = screen({ user: { ...customer, app_metadata: { roles: ['admin'] } } });
  await page.ready();
  assert.equal(page.node('#customerProfile').hidden, true);
  assert.deepEqual(page.calls.at(-1), ['signout', 'local']);
  assert.match(page.node('#accountFeedback').textContent, /staff accounts/);
});

test('a PKCE recovery link is removed from the address and revokes sessions after reset', async () => {
  const page = screen({ url: 'https://shop.example.test/account.html?mode=recovery&code=fixture' });
  await page.ready();
  assert.deepEqual(page.calls[0], ['clean-url', '/account.html']);
  assert.ok(page.calls.some(call => call[0] === 'exchange' && call[1] === 'fixture'));
  assert.equal(page.node('#accountEmailField').hidden, true);
  page.form.elements.password.value = 'new-example-password';
  page.form.fire('submit');
  await page.ready();
  assert.deepEqual(page.calls.at(-1), ['signout', 'global']);
  assert.match(page.node('#accountFeedback').textContent, /Password saved/);
});

test('Google OAuth button invokes signInWithOAuth with /account.html redirect and OAuth ?code= callback signs customer in', async () => {
  const page = screen({ capabilities: { enabled: true, google: true, emailPassword: true, pushEnabled: false } });
  await page.ready();
  assert.equal(page.node('#accountGoogle').hidden, false);
  assert.equal(page.node('#accountGoogle').disabled, false);

  await page.node('#accountGoogle').fire('click');
  await page.ready();
  const oauthCall = page.calls.find(call => call[0] === 'oauth');
  assert.ok(oauthCall, 'clicking #accountGoogle should invoke signInWithOAuth');
  assert.deepEqual(JSON.parse(JSON.stringify(oauthCall[1])), {
    provider: 'google',
    options: { redirectTo: 'https://shop.example.test/account.html' },
  });

  const callbackPage = screen({
    url: 'https://shop.example.test/account.html?code=oauth-code',
    capabilities: { enabled: true, google: true, emailPassword: false, pushEnabled: false },
  });
  await callbackPage.ready();
  assert.deepEqual(callbackPage.calls[0], ['clean-url', '/account.html']);
  assert.ok(callbackPage.calls.some(call => call[0] === 'exchange' && call[1] === 'oauth-code'));
  assert.equal(callbackPage.node('#customerProfile').hidden, false);
  assert.equal(callbackPage.node('#customerEmail').textContent, email);
  assert.equal(callbackPage.node('#accountGoogle').hidden, true);
});

test('email/password form hides when emailPassword capability is false while Google OAuth stays available', async () => {
  const page = screen({
    capabilities: { enabled: true, google: true, emailPassword: false, pushEnabled: false },
  });
  await page.ready();
  assert.equal(page.node('#customerAccountForm').hidden, true);
  assert.equal(page.node('#accountTabs').hidden, true);
  assert.equal(page.node('#accountReset').hidden, true);
  assert.equal(page.node('#accountGoogle').hidden, false);
  assert.equal(page.node('#accountGoogle').disabled, false);
});

test('OAuth signup-disabled callback maps to signupDisabled instead of expired link message', async () => {
  const page = screen({
    url: 'https://shop.example.test/account.html?error=server_error&error_code=signup_disabled&error_description=Signups+not+allowed+for+this+instance',
  });
  await page.ready();
  assert.equal(page.node('#accountFeedback').textContent, 'Account registration is currently unavailable.');
  assert.equal(page.node('#customerProfile').hidden, true);

  const cancelledPage = screen({
    url: 'https://shop.example.test/account.html?error=access_denied',
  });
  await cancelledPage.ready();
  assert.equal(cancelledPage.node('#accountFeedback').textContent, 'Google sign-in could not be completed or was cancelled. Please try again.');
});
