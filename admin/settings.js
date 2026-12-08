// Settings and connection status: Bosta (connection + automatic shipping at checkout), Meta Pixel / Conversions API,
// WhatsApp, customer accounts, and new-order alerts on this device. Keys live in Vercel env only and never reach the page;
// this page reads what the server reports and changes only the two switches the server already offers.
(function (root) {
  'use strict';
  const CATALOG_URL = 'https://rou7-perfumes.vercel.app/catalog.xml';

  // Server answers -> rows of [name, on/off/unknown, note]. null answer = the endpoint failed.
  function integrationRows({ meta, whatsapp, accounts }) {
    const row = (name, on, note) => ({ name, state: on === null ? 'unknown' : on ? 'on' : 'off', note });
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

  const helpers = { integrationRows, vapidKey };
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

  function bostaPanel() {
    const status = h('p', { class: 'muted' }, 'بنتأكد من الاتصال…');
    const toggle = h('input', { type: 'checkbox', disabled: true });
    const panel = h('section', { class: 'panel glass stack' }, h('h2', {}, 'بوسطة'), status,
      h('label', { class: 'check' }, toggle, 'إنشاء الشحنة في بوسطة تلقائي مع كل طلب جديد'),
      h('p', { class: 'muted small' }, 'وهو شغّال، الطلب بيتحاسب بسعر شحن محافظته والشحنة بتتعمل في بوسطة على طول. وهو مقفول، الطلب بيتسجل عادي وإنت تعمل الشحنة من صفحة الطلب.'));
    bosta({ action: 'connection' })
      .then(() => { status.replaceChildren(h('span', { class: 'pill delivered' }, 'متصل'), ' المفتاح شغال وموقع الاستلام موجود.'); })
      .catch(e => { status.replaceChildren(h('span', { class: 'pill off' }, 'مش متصل'), ` ${e.message}`); });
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

  function alertsPanel() {
    const status = h('p', { class: 'muted' }, 'بنشوف الإشعارات…');
    const button = h('button', { class: 'btn small', type: 'button', disabled: true }, 'فعّل الإشعارات على الجهاز ده');
    const test = h('button', { class: 'btn ghost small', type: 'button', disabled: true }, 'ابعت إشعار تجربة');
    let registration = null; let subscription = null; let publicKey = '';
    const draw = () => {
      button.textContent = subscription ? 'اقفل الإشعارات على الجهاز ده' : 'فعّل الإشعارات على الجهاز ده';
      status.textContent = subscription ? 'الجهاز ده بيوصله إشعار مع كل طلب جديد.' : 'الجهاز ده مش بيوصله إشعارات الطلبات.';
    };
    (async () => {
      const settings = await alerts('settings');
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
    return h('section', { class: 'panel glass stack' }, h('h2', {}, 'إشعارات الطلبات الجديدة'), status, h('div', { class: 'row-actions' }, button, test));
  }

  register({
    id: 'settings', title: 'الإعدادات', icon: '⚙',
    async render(page) {
      const [meta, whatsapp, accounts] = await Promise.all([getJson('/api/commerce-events'), getJson('/api/order-notifications'), getJson('/api/customer-accounts')]);
      const copy = h('button', { class: 'btn ghost small', type: 'button' }, 'نسخ');
      copy.addEventListener('click', () => navigator.clipboard.writeText(CATALOG_URL).then(() => toast('رابط الكتالوج اتنسخ.'), () => toast('انسخ الرابط بإيدك.', 'error')));
      page.append(
        h('div', { class: 'page-head' }, h('h1', {}, 'الإعدادات'), h('button', { class: 'btn ghost small', type: 'button', onclick: () => route() }, 'حدّث')),
        bostaPanel(),
        h('section', { class: 'panel glass stack' }, h('h2', {}, 'ميتا والربط'),
          h('div', { class: 'rows' }, integrationRows({ meta, whatsapp, accounts }).map(r => h('div', { class: 'row' },
            h('div', { class: 'grow' }, h('strong', {}, r.name), h('div', { class: 'muted small', dir: 'auto' }, r.note)),
            h('span', { class: `pill ${STATE[r.state][0]}` }, STATE[r.state][1])))),
          h('label', {}, 'رابط كتالوج المنتجات (Meta Commerce)', h('div', { class: 'row-actions' }, h('input', { value: CATALOG_URL, readonly: true, dir: 'ltr' }), copy)),
          h('p', { class: 'muted small' }, 'المفاتيح دي بتتغير من إعدادات Vercel (Environment Variables) بس، ومحتاجة نشر جديد عشان تشتغل. مش بتظهر في الصفحة ولا بتتبعت للمتصفح.')),
        alertsPanel(),
      );
    },
  });
})(typeof window === 'undefined' ? null : window);
