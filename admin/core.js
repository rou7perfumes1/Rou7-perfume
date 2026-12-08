// Rou7 admin core: auth, Supabase REST helper, DOM helper, router. Sections register through RoohAdmin.register.
(function () {
  'use strict';
  const BASE = String(window.RoohConstants?.SUPABASE_URL || '').replace(/\/+$/, '');
  const sections = [];
  const $ = sel => document.querySelector(sel);

  const auth = window.RoohAdminAuth.createAdminAuth({ onAuthLost: () => window.RoohAdmin.onAuthLost?.() });

  // Builds elements with textContent only, so data from the DB is never parsed as HTML.
  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [key, value] of Object.entries(props || {})) {
      if (value === null || value === undefined || value === false) continue;
      if (key === 'class') el.className = value;
      else if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
      else if (key === 'value' || key === 'checked') el[key] = value;
      else el.setAttribute(key, value === true ? '' : String(value));
    }
    for (const kid of kids.flat(Infinity)) {
      if (kid === null || kid === undefined || kid === false) continue;
      el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
    }
    return el;
  }

  const ERRORS = {
    ADMIN_REQUIRED: 'الحساب ده مالوش صلاحية.',
    '23505': 'القيمة دي موجودة قبل كده.',
    '23514': 'قيمة مش مسموحة في أحد الحقول.',
    '42501': 'مالكش صلاحية للعملية دي.',
  };

  async function api(path, { method = 'GET', body, prefer } = {}) {
    let headers;
    try {
      headers = await auth.getAuthHeaders({ 'Content-Type': 'application/json', ...(prefer ? { Prefer: prefer } : {}) });
    } catch (_) {
      window.RoohAdmin.onAuthLost?.();
      throw new Error('الجلسة انتهت. ادخل تاني.');
    }
    const res = await fetch(`${BASE}/rest/v1/${path}`, {
      method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (auth.handleAuthHttpStatus(res.status, headers.Authorization)) throw new Error('الجلسة انتهت. ادخل تاني.');
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (_) { data = null; }
    if (!res.ok) throw new Error(ERRORS[data?.message] || ERRORS[data?.code] || data?.message || `حصل خطأ (${res.status})`);
    return data;
  }

  const rpc = (name, body = {}) => api(`rpc/${name}`, { method: 'POST', body });

  let toastTimer = 0;
  function toast(message, kind = 'ok') {
    const box = $('#toast');
    box.textContent = message;
    box.className = `toast ${kind === 'error' ? 'error' : ''}`;
    box.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { box.hidden = true; }, 3500);
  }

  const money = value => `${Number(value || 0).toLocaleString('ar-EG', { maximumFractionDigits: 2 })} ج.م`;
  const dateTime = value => new Date(value).toLocaleString('ar-EG', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

  const ORDER_STATUS = {
    pending: 'قيد المراجعة', confirmed: 'مؤكد', packing: 'بيتجهز', shipped: 'اتشحن',
    delivered: 'اتسلم', cancelled: 'ملغي', returned: 'مرتجع',
  };
  const statusPill = status => h('span', { class: `pill ${status}` }, ORDER_STATUS[status] || status);

  // Relative product images live at the site root; only https and same-site paths are shown.
  function imageUrl(raw) {
    const value = String(raw || '').trim();
    if (/^https:\/\//i.test(value)) return value;
    if (/^\/?[A-Za-z0-9_./-]+$/.test(value) && !value.includes('..')) return value.startsWith('/') ? value : `/${value}`;
    return '';
  }

  function register(section) { sections.push(section); }
  const go = hash => { location.hash = hash; };

  function renderNav() {
    const nav = $('#nav');
    nav.replaceChildren(
      ...sections.map(s => h('a', { href: `#${s.id}`, 'data-id': s.id }, h('span', { 'aria-hidden': 'true' }, s.icon), s.title)),
      h('a', { class: 'nav-old', href: '/admin.html' }, 'اللوحة القديمة'),
    );
  }

  let renderToken = 0;
  async function route() {
    const [id = 'dashboard', ...rest] = location.hash.replace(/^#/, '').split('/');
    const section = sections.find(s => s.id === id) || sections[0];
    for (const link of document.querySelectorAll('#nav a[data-id]')) {
      if (link.dataset.id === section.id) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
    $('#nav').classList.remove('open');
    $('#navToggle').setAttribute('aria-expanded', 'false');
    const token = ++renderToken;
    const root = $('#content');
    root.replaceChildren(h('p', { class: 'muted' }, 'جاري التحميل…'));
    const page = document.createDocumentFragment();
    try {
      await section.render(page, rest.map(decodeURIComponent));
      if (token === renderToken) root.replaceChildren(page);
    } catch (error) {
      if (token === renderToken) root.replaceChildren(h('div', { class: 'panel glass' }, h('p', { class: 'form-error' }, error.message)));
    }
    if (token === renderToken) {
      document.title = `${section.title} · لوحة رُوح`;
      root.focus({ preventScroll: true });
    }
  }

  window.RoohAdmin = { h, api, rpc, toast, money, dateTime, statusPill, imageUrl, register, go, route, renderNav, auth, ORDER_STATUS };
})();
