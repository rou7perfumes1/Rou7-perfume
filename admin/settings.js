// Settings and connection status: Bosta (connection + automatic shipping at checkout), Meta Pixel / Conversions API,
// WhatsApp, customer accounts, and new-order alerts on this device. Keys live in Vercel env only and never reach the page;
// this page reads what the server reports and changes only the two switches the server already offers.
(function (root) {
  'use strict';
  const CATALOG_URL = 'https://rou7-perfumes.vercel.app/catalog.xml';

  // Server answers -> rows of [name, on/off/unknown, note]. null answer = the endpoint failed.
  const stateOf = on => (on === null ? 'unknown' : on ? 'on' : 'off');
  function integrationRows({ meta, whatsapp, accounts }) {
    const extra = {
      pixel: { env: 'META_PIXEL_ID', loss: 'ميتا مش هتعرف مين زار الموقع ولا مين اشترى، فالإعلانات مش هتتعلم.' },
      capi: { env: 'META_CAPI_TOKEN', loss: 'الطلبات اللي المتصفح منع تتبّعها مش هتوصل لميتا، والإعلانات هتتعلم أبطأ.' },
      whatsapp: { env: 'WHATSAPP_ACCESS_TOKEN', loss: 'العميل مش بيوصله تأكيد على واتساب بعد الطلب.' },
      accounts: { env: 'CUSTOMER_ACCOUNTS_ENABLED', loss: 'العميل مش هيقدر يعمل حساب ويتابع طلباته.' },
    };
    const keys = ['pixel', 'capi', 'whatsapp', 'accounts'];
    let i = 0;
    const row = (name, on, note) => { const key = keys[i++]; return { key, name, state: stateOf(on), note, ...extra[key] }; };
    return [
      // The note names what is missing in plain words; the env name stays in brackets for whoever sets it up in Vercel.
      row('تتبّع ميتا في الموقع (Pixel)', meta ? Boolean(meta.enabled && meta.pixelId) : null, meta?.pixelId ? `Pixel ${meta.pixelId}` : 'ناقصه رقم البكسل في إعدادات السيرفر (META_PIXEL_ID)'),
      row('تتبّع ميتا من السيرفر', meta ? Boolean(meta.capiEnabled) : null, 'بيبعت الطلبات لميتا حتى لو المتصفح منعها. ناقصه مفتاح (META_CAPI_TOKEN)'),
      row('رسايل واتساب للتأكيد', whatsapp ? Boolean(whatsapp.whatsapp) : null, 'رسالة تأكيد للعميل على واتساب بعد الطلب'),
      row('حسابات العملاء', accounts ? Boolean(accounts.enabled) : null,
        accounts ? [accounts.google && 'Google', accounts.emailPassword && 'إيميل وكلمة سر', accounts.pushEnabled && 'إشعارات'].filter(Boolean).join('، ') || '—' : 'مش متاح من السيرفر (CUSTOMER_ACCOUNTS_ENABLED)'),
    ];
  }

  function vapidKey(base64Url) {
    const raw = atob(`${base64Url}${'='.repeat((4 - (base64Url.length % 4)) % 4)}`.replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(raw, c => c.charCodeAt(0));
  }

  // Bosta's state comes from the connection check; push from the alerts settings (device push or Telegram).
  const bostaRow = (state, note = '') => ({ key: 'bosta', name: 'بوسطة', state, note, env: 'BOSTA_API_KEY', loss: 'الشحنات وأسعار المحافظات من بوسطة مش هتشتغل، وهتعمل كل شحنة بإيدك.' });
  const pushRow = settings => ({ key: 'push', name: 'إشعارات الطلبات', state: stateOf(settings ? Boolean(settings.publicKey || settings.telegramConfigured) : null),
    note: '', env: 'ORDER_PUSH_PUBLIC_KEY', loss: 'مش هيوصلك تنبيه لما يجيلك طلب جديد.' });
  function setupSummary(rows) {
    return { on: rows.filter(r => r.state === 'on').length, total: rows.length, missing: rows.filter(r => r.state !== 'on') };
  }
  // The Meta product feed: item count and the first product's title. null when the answer is not the feed.
  function catalogInfo(text) {
    if (!/<rss[\s>]/.test(text)) return null;
    const t = /<g:title>([^<]*)<\/g:title>/.exec(text);
    const unescape = v => v.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
    return { items: (text.match(/<item>/g) || []).length, first: t ? unescape(t[1]) : '' };
  }

  const helpers = { integrationRows, vapidKey, bostaRow, pushRow, setupSummary, catalogInfo };
  if (typeof module === 'object' && module.exports) module.exports = helpers;
  if (!root?.RoohAdmin) return;

  const { h, toast, register, route, auth, bosta } = root.RoohAdmin;
  const STATE = { on: ['delivered', 'شغّال'], off: ['off', 'مش متفعّل'], unknown: ['warn', 'مش معروف'] };
  const getJson = url => fetch(url, { cache: 'no-store' }).then(r => (r.ok ? r.json() : null)).catch(() => null);
  async function alerts(action, data = {}) {
    const res = await fetch('/api/order-notifications', {
      method: 'POST', cache: 'no-store', headers: await auth.getAuthHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify({ action, ...data }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.code === 'PUSH_NOT_CONFIGURED' ? 'إشعارات الجهاز مش متفعّلة على السيرفر.' : `الإشعارات: حصل خطأ (${body.code || res.status})`);
    return body;
  }

  function bostaPanel(report) {
    const status = h('p', { class: 'muted' }, 'بنتأكد من الاتصال…');
    const toggle = h('input', { type: 'checkbox', disabled: true });
    const panel = h('section', { class: 'panel glass stack', 'data-node': 'bosta' }, h('h2', {}, 'بوسطة'), status,
      h('label', { class: 'check' }, toggle, 'إنشاء الشحنة في بوسطة تلقائي مع كل طلب جديد'),
      h('p', { class: 'muted small' }, 'وهو شغّال، الطلب بيتحاسب بسعر شحن محافظته والشحنة بتتعمل في بوسطة على طول. وهو مقفول، الطلب بيتسجل عادي وإنت تعمل الشحنة من صفحة الطلب.'));
    bosta({ action: 'connection' })
      .then(() => { status.replaceChildren(h('span', { class: 'pill delivered' }, 'متصل'), ' المفتاح شغال وموقع الاستلام موجود.'); report('on'); })
      .catch(e => { status.replaceChildren(h('span', { class: 'pill off' }, 'مش متصل'), ` ${e.message}`); report('off', e.message); });
    bosta({ action: 'checkout-settings' })
      .then(({ enabled }) => { toggle.checked = enabled; toggle.disabled = false; })
      .catch(() => { toggle.title = 'مش قادرين نقرا الإعداد دلوقتي.'; });
    toggle.addEventListener('change', async () => {
      const enabled = toggle.checked;
      if (enabled && !root.confirm('من دلوقتي كل طلب جديد هيعمل شحنة حقيقية في بوسطة. متأكد؟')) { toggle.checked = false; return; }
      toggle.disabled = true;
      try { const r = await bosta({ action: 'checkout-settings', enabled }); toggle.checked = r.enabled; toast(r.enabled ? 'الشحن التلقائي اتفعّل.' : 'الشحن التلقائي اتقفل.'); }
      catch (e) { toggle.checked = !enabled; toast(e.message, 'error'); }
      toggle.disabled = false;
    });
    return panel;
  }

  // SideUp sits beside Bosta: the admin picks it per order. Only a connection check here; no shipment is sent.
  function sideupPanel() {
    const status = h('p', { class: 'muted' }, 'بنتأكد من الاتصال…');
    const panel = h('section', { class: 'panel glass stack', 'data-node': 'sideup' }, h('h2', {}, 'SideUp'), status,
      h('p', { class: 'muted small' }, 'شحن تاني جنب بوسطة: من صفحة أي طلب مؤكد تختار تشحنه مع بوسطة أو SideUp. الدخول بإيميل وباسورد حساب SideUp في Vercel (SIDEUP_EMAIL و SIDEUP_PASSWORD).'));
    root.RoohAdmin.sideup({ action: 'connection' })
      .then(() => status.replaceChildren(h('span', { class: 'pill delivered' }, 'متصل'), ' بيانات الدخول شغالة.'))
      .catch(e => status.replaceChildren(h('span', { class: 'pill off' }, 'مش متصل'), ` ${e.message}`));
    return panel;
  }

  function alertsPanel(report) {
    const status = h('p', { class: 'muted' }, 'بنشوف الإشعارات…');
    const button = h('button', { class: 'btn small', type: 'button', disabled: true }, 'فعّل الإشعارات على الجهاز ده');
    const test = h('button', { class: 'btn ghost small', type: 'button', disabled: true }, 'ابعت إشعار تجربة');
    let registration = null; let subscription = null; let publicKey = '';
    const draw = () => {
      button.textContent = subscription ? 'اقفل الإشعارات على الجهاز ده' : 'فعّل الإشعارات على الجهاز ده';
      status.textContent = subscription ? 'الجهاز ده بيوصله إشعار مع كل طلب جديد.' : 'الجهاز ده مش بيوصله إشعارات الطلبات.';
    };
    (async () => {
      const settings = await alerts('settings').catch(e => { report(null); throw e; });
      report(settings);
      test.disabled = !settings.publicKey && !settings.telegramConfigured;
      const telegram = settings.telegramConfigured ? ' تيليجرام متفعّل.' : '';
      if (!settings.publicKey || !('serviceWorker' in navigator) || !('PushManager' in root)) { status.textContent = `إشعارات الجهاز مش متاحة هنا.${telegram}`; return; }
      publicKey = settings.publicKey;
      await navigator.serviceWorker.register('/order-notification-sw.js');
      registration = await navigator.serviceWorker.ready;
      subscription = await registration.pushManager.getSubscription();
      button.disabled = false;
      draw();
      if (telegram) status.append(telegram);
    })().catch(e => { status.textContent = e.message; });
    button.addEventListener('click', async () => {
      button.disabled = true;
      try {
        if (subscription) {
          await alerts('unsubscribe', { endpoint: subscription.endpoint });
          await subscription.unsubscribe();
          subscription = null;
        } else {
          const device = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: vapidKey(publicKey) });
          try { await alerts('subscribe', { subscription: device.toJSON(), language: 'ar' }); subscription = device; }
          catch (e) { await device.unsubscribe().catch(() => {}); throw e; }
        }
        draw();
      } catch (e) {
        toast(root.Notification?.permission === 'denied' ? 'المتصفح مانع الإشعارات. اسمح بيها من إعدادات الموقع.' : e.message, 'error');
      }
      button.disabled = false;
    });
    test.addEventListener('click', async () => {
      test.disabled = true;
      try {
        const r = await alerts('test-alert', { language: 'ar' });
        toast(`اتبعت: ${Number(r?.push?.sent) || 0} جهاز${r?.telegram === 'sent' ? ' وتيليجرام' : ''}.`);
      } catch (e) { toast(e.message, 'error'); }
      test.disabled = false;
    });
    return h('section', { class: 'panel glass stack', 'data-node': 'push' }, h('h2', {}, 'إشعارات الطلبات الجديدة'), status, h('div', { class: 'row-actions' }, button, test));
  }

  const jump = key => { const el = document.querySelector(`[data-node="${key}"]`); if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1200); } };
  const STATE_WORD = { on: 'شغّال', off: 'مقفول', unknown: 'مش معروف' };

  // A: the store in the middle, each service on a line to it: solid = on, dashed = off, amber = no answer.
  function netMap(rows) {
    const node = r => {
      const b = h('button', { class: `net-node ${r.state}`, type: 'button', 'aria-label': `${r.name}: ${STATE_WORD[r.state]}. انزل للتفاصيل` },
        h('strong', {}, r.name), h('small', {}, STATE_WORD[r.state]));
      b.addEventListener('click', () => jump(r.key));
      return b;
    };
    const half = Math.ceil(rows.length / 2);
    return h('div', { class: 'net' },
      h('div', { class: 'net-side start' }, rows.slice(0, half).map(node)),
      h('div', { class: 'net-hub', 'aria-hidden': 'true' }, 'المتجر'),
      h('div', { class: 'net-side end' }, rows.slice(half).map(node)));
  }

  // B: what is off, what it costs, and the Vercel name to hand to whoever sets it up.
  function missingList(missing) {
    if (!missing.length) return h('p', { class: 'muted' }, 'كل الربط شغّال.');
    return h('ul', { class: 'missing' }, missing.map(r => {
      const items = [h('span', { class: `missing-dot ${r.state}`, 'aria-hidden': 'true' }),
        h('div', { class: 'grow' }, h('strong', {}, r.name, r.state === 'unknown' ? ' · السيرفر مردّش' : ''), h('div', { class: 'muted small' }, r.loss))];
      if (r.env && r.state === 'off') {
        const copy = h('button', { class: 'btn ghost small', type: 'button', 'aria-label': `انسخ ${r.env}` }, 'نسخ');
        copy.addEventListener('click', () => navigator.clipboard.writeText(r.env).then(() => toast(`${r.env} اتنسخ.`), () => toast('انسخه بإيدك.', 'error')));
        items.push(h('code', { dir: 'ltr' }, r.env), copy);
      }
      return h('li', {}, items);
    }));
  }

  // C: read-only checks with timing. No Meta event and no shipment is ever sent from here.
  function checkPanel() {
    const list = h('ul', { class: 'checks' });
    const when = h('p', { class: 'muted small' }, 'الفحص بيقرا بس: مش بيبعت أي حدث لميتا ولا بيعمل أي شحنة.');
    const run = h('button', { class: 'btn small', type: 'button' }, 'افحص كله');
    const withTimeout = p => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('السيرفر مردّش في 10 ثواني')), 10000))]);
    const json = async url => { const r = await fetch(url, { cache: 'no-store' }); if (!r.ok) throw new Error(`السيرفر رد بـ ${r.status}`); await r.json(); return 'السيرفر رد'; };
    const checks = [
      ['بوسطة', async () => { await bosta({ action: 'connection' }); return 'المفتاح وموقع الاستلام شغالين'; }],
      ['SideUp', async () => { await root.RoohAdmin.sideup({ action: 'connection' }); return 'بيانات الدخول شغالة'; }],
      ['كتالوج ميتا', async () => {
        const r = await fetch('/catalog.xml', { cache: 'no-store' });
        if (!r.ok) throw new Error(`مش متاح هنا (${r.status})`);
        const info = catalogInfo(await r.text());
        if (!info) throw new Error('الرد مش كتالوج');
        return `${info.items} منتج${info.first ? `، أولهم "${info.first}"` : ''}`;
      }],
      ['تتبّع ميتا', () => json('/api/commerce-events')],
      ['الإشعارات', () => json('/api/order-notifications')],
      ['حسابات العملاء', () => json('/api/customer-accounts')],
    ];
    run.addEventListener('click', async () => {
      run.disabled = true;
      list.replaceChildren(...checks.map(([name]) => h('li', { class: 'muted' }, `${name}: بنفحص…`)));
      const results = await Promise.all(checks.map(async ([name, fn]) => {
        const t0 = performance.now();
        try { return { name, ok: true, note: await withTimeout(fn()), ms: performance.now() - t0 }; }
        catch (e) { return { name, ok: false, note: e.message, ms: performance.now() - t0 }; }
      }));
      list.replaceChildren(...results.map(r => h('li', { class: r.ok ? 'ok' : 'bad' },
        h('span', { class: 'check-mark', 'aria-hidden': 'true' }, r.ok ? '✓' : '✕'),
        h('span', { class: 'grow' }, h('strong', {}, r.name), `: ${r.note}`, h('span', { class: 'visually-hidden' }, r.ok ? ' (نجح)' : ' (فشل)')),
        h('span', { class: 'muted small num' }, `${Math.round(r.ms)}ms`))));
      when.textContent = `آخر فحص: ${new Date().toLocaleTimeString((globalThis.RoohAdminLocale || 'ar-EG-u-nu-latn'), { hour: 'numeric', minute: '2-digit' })}. ${results.filter(r => r.ok).length} من ${results.length} نجحوا.`;
      run.disabled = false;
    });
    return h('section', { class: 'panel glass stack' }, h('div', { class: 'page-head' }, h('h2', {}, 'افحص الربط دلوقتي'), run), list, when);
  }

  register({
    id: 'settings', title: 'الإعدادات', icon: '⚙',
    async render(page) {
      const [meta, whatsapp, accounts] = await Promise.all([getJson('/api/commerce-events'), getJson('/api/order-notifications'), getJson('/api/customer-accounts')]);
      const copy = h('button', { class: 'btn ghost small', type: 'button' }, 'نسخ');
      copy.addEventListener('click', () => navigator.clipboard.writeText(CATALOG_URL).then(() => toast('رابط الكتالوج اتنسخ.'), () => toast('انسخ الرابط بإيدك.', 'error')));
      const rows = [bostaRow('unknown'), ...integrationRows({ meta, whatsapp, accounts }), pushRow(null)];
      const overview = h('section', { class: 'panel glass stack', 'aria-live': 'polite' });
      const missingBox = h('section', { class: 'panel glass stack' });
      let pushKnown = false;
      const redraw = () => {
        const sum = setupSummary(rows);
        const fill = h('i');
        fill.style.inlineSize = `${Math.round((100 * sum.on) / sum.total)}%`;
        overview.replaceChildren(h('h2', {}, 'حالة الربط'),
          h('p', { class: 'net-count' }, h('b', {}, `${sum.on} من ${sum.total}`), ' شغّالين'),
          h('span', { class: 'net-bar', 'aria-hidden': 'true' }, fill),
          netMap(rows));
        missingBox.replaceChildren(h('h2', {}, 'الناقص وبيضيّع عليك إيه'), pushKnown ? missingList(sum.missing) : missingList(sum.missing.filter(r => r.key !== 'push')));
      };
      const set = row => { rows[rows.findIndex(r => r.key === row.key)] = row; redraw(); };
      redraw();
      page.append(
        h('div', { class: 'page-head' }, h('h1', {}, 'الإعدادات'), h('button', { class: 'btn ghost small', type: 'button', onclick: () => route() }, 'حدّث')),
        overview, missingBox, checkPanel(),
        bostaPanel((state, note) => set(bostaRow(state, note))),
        sideupPanel(),
        h('section', { class: 'panel glass stack' }, h('h2', {}, 'ميتا والربط'),
          h('div', { class: 'rows' }, integrationRows({ meta, whatsapp, accounts }).map(r => h('div', { class: 'row', 'data-node': r.key },
            h('div', { class: 'grow' }, h('strong', {}, r.name), h('div', { class: 'muted small', dir: 'auto' }, r.note)),
            h('span', { class: `pill ${STATE[r.state][0]}` }, STATE[r.state][1])))),
          h('label', {}, 'رابط كتالوج المنتجات (Meta Commerce)', h('div', { class: 'row-actions' }, h('input', { value: CATALOG_URL, readonly: true, dir: 'ltr' }), copy)),
          h('p', { class: 'muted small' }, 'المفاتيح دي بتتغير من إعدادات Vercel (Environment Variables) بس، ومحتاجة نشر جديد عشان تشتغل. مش بتظهر في الصفحة ولا بتتبعت للمتصفح.')),
        alertsPanel(settings => { pushKnown = true; set(pushRow(settings)); }),
      );
    },
  });
})(typeof window === 'undefined' ? null : window);
