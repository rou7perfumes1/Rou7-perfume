// Rou7 admin core: auth, Supabase REST helper, DOM helper, router. Sections register through RoohAdmin.register.
(function () {
  'use strict';

  const NAV_GROUPS = [
    { id: 'overview', label: '', items: ['dashboard'] },
    { id: 'sales', label: 'المبيعات والعملاء', items: ['orders', 'customers', 'reviews'] },
    { id: 'catalog', label: 'الكتالوج والمخزون', items: ['products', 'brands'] },
    { id: 'marketing', label: 'التسويق والمتجر', items: ['offers', 'coupons', 'content'] },
    { id: 'analytics', label: 'التحليلات', items: ['reports', 'ads', 'traffic'] },
    { id: 'admin', label: 'الإدارة والإعدادات', items: ['users', 'settings'] },
  ];

  // Organizes registered sections into ordered category buckets regardless of <script> load order.
  function groupNavSections(visibleSections) {
    const byId = new Map();
    for (const section of visibleSections || []) {
      if (section && section.id && !byId.has(section.id)) byId.set(section.id, section);
    }
    const assigned = new Set();
    const groups = [];
    for (const def of NAV_GROUPS) {
      const items = [];
      for (const id of def.items) {
        const match = byId.get(id);
        if (match) {
          items.push(match);
          assigned.add(id);
        }
      }
      if (items.length) groups.push({ id: def.id, label: def.label, sections: items });
    }
    const rest = [...byId.values()].filter(s => !assigned.has(s.id));
    if (rest.length) groups.push({ id: 'other', label: 'أخرى', sections: rest });
    return groups;
  }

  function parseProductNotes(raw) {
    if (!raw) return {};
    if (typeof raw === 'object' && !Array.isArray(raw)) return raw;
    try {
      const v = JSON.parse(String(raw));
      return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
    } catch (_) { return {}; }
  }

  function positiveCost(value) {
    if (value === null || value === undefined || value === '') return null;
    const n = Number(String(value).trim());
    return Number.isFinite(n) && n > 0 ? n : null;
  }

  // Matches rou7_unit_cost SQL semantics: sizes[label] -> scalar amount -> plain numeric cost_price -> first sizes entry.
  function unitCostFromNotes(rawNotes, sizeLabel) {
    const notes = parseProductNotes(rawNotes);
    const cost = notes.cost_price;
    if (cost === null || cost === undefined || cost === '') return null;
    if (typeof cost !== 'object') return positiveCost(cost);
    const label = sizeLabel ? String(sizeLabel).trim() : '';
    const sizes = cost.sizes && typeof cost.sizes === 'object' ? cost.sizes : null;
    if (label && sizes) {
      const exact = positiveCost(sizes[label]);
      if (exact !== null) return exact;
    }
    const amt = positiveCost(cost.amount);
    if (amt !== null) return amt;
    if (sizes) {
      for (const v of Object.values(sizes)) {
        const n = positiveCost(v);
        if (n !== null) return n;
      }
    }
    return null;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { NAV_GROUPS, groupNavSections, unitCostFromNotes };
  }
  if (typeof window === 'undefined' || !window.RoohAdminAuth) return;

  const BASE = String(window.RoohConstants?.SUPABASE_URL || '').replace(/\/+$/, '');
  const sections = [];
  const $ = sel => document.querySelector(sel);

  const { staffRoles } = window.RoohAdminAuth;
  const auth = window.RoohAdminAuth.createAdminAuth({ onAuthLost: () => window.RoohAdmin.onAuthLost?.(), isAllowedUser: user => staffRoles(user).length > 0 });
  // Roles only pick what the page shows; the database checks them again on every request.
  const roles = () => staffRoles(auth.getCurrentSession()?.user);
  const isAdmin = () => roles().includes('admin');
  // A section without roles is admin only.
  const can = section => isAdmin() || (section.roles || []).some(r => roles().includes(r));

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
    STAFF_STATUS_NOT_ALLOWED: 'دورك مايسمحش بالحالة دي.',
    STAFF_FIELD_NOT_ALLOWED: 'دورك بيغيّر حالة الطلب بس.',
    USER_NOT_FOUND: 'مفيش حساب بالإيميل ده. لازم يعمل حساب من صفحة الحساب الأول.',
    EMAIL_NOT_CONFIRMED: 'الحساب ده لسه ماأكدش الإيميل.',
    CANNOT_REMOVE_OWN_ADMIN: 'مينفعش تشيل دور الأدمن من حسابك.',
    INVALID_ROLE: 'دور مش معروف.',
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

  // The __system_announcements__ row: offers, texts and the store layout, all in one JSON object.
  const ANNOUNCEMENTS = '__system_announcements__';
  async function loadAnnouncements() {
    const [row] = await api(`products?select=notes&name=eq.${ANNOUNCEMENTS}`);
    try { const data = JSON.parse(row?.notes || '{}'); return data && typeof data === 'object' && !Array.isArray(data) ? data : {}; } catch (_) { return {}; }
  }
  // Re-reads right before writing, so keys edited on another page are kept.
  async function saveAnnouncements(changes) {
    const next = { ...(await loadAnnouncements()), ...changes };
    const rows = await api(`products?name=eq.${ANNOUNCEMENTS}`, { method: 'PATCH', body: { notes: JSON.stringify(next) }, prefer: 'return=representation' });
    if (!rows?.[0]) throw new Error('التعديلات ما اتحفظتش.');
    return next;
  }

  // Same checks and bucket as the old admin (upload-security.js): type read from the file bytes, safe random name.
  async function uploadImage(file, prefix, bucket = 'products') {
    const sec = window.RoohUploadSecurity;
    const check = await sec.validateImageFile(file, { prefix });
    if (!check.ok) throw new Error(check.message);
    const req = sec.validateStorageUploadRequest(check.safeFilename, check.mime, file);
    if (!req.ok) throw new Error(req.message);
    let headers;
    try {
      headers = await auth.getAuthHeaders({ 'Content-Type': req.contentType, 'cache-control': '31536000', 'x-upsert': 'false' });
    } catch (_) {
      window.RoohAdmin.onAuthLost?.();
      throw new Error('الجلسة انتهت. ادخل تاني.');
    }
    const res = await fetch(`${BASE}/storage/v1/object/${bucket}/${req.filePath}`, { method: 'POST', headers, body: file });
    if (auth.handleAuthHttpStatus(res.status, headers.Authorization)) throw new Error('الجلسة انتهت. ادخل تاني.');
    if (!res.ok) throw new Error('الصورة ما اترفعتش. جرّب تاني.');
    return `${BASE}/storage/v1/object/public/${bucket}/${req.filePath}`;
  }

  let toastTimer = 0;
  function toast(message, kind = 'ok') {
    const box = $('#toast');
    box.textContent = message;
    box.className = `toast ${kind === 'error' ? 'error' : ''}`;
    box.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { box.hidden = true; }, 3500);
  }

  const EN = window.RoohAdminLang === 'en';
  const LOCALE = EN ? 'en-GB' : 'ar-EG-u-nu-latn';
  const money = value => `${Number(value || 0).toLocaleString(LOCALE, { maximumFractionDigits: 2 })} ${EN ? 'EGP' : 'ج.م'}`;
  const dateTime = value => new Date(value).toLocaleString(LOCALE, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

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

  // Rail icons come from /admin/icons.svg; the symbol id is the section id.
  function navIcon(id) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', `/admin/icons.svg#${id}`);
    svg.append(use);
    return svg;
  }

  function renderNav() {
    const nav = $('#nav');
    const link = (href, id, title, extra = {}) => h('a', { href, 'data-label': title, ...extra }, navIcon(id), h('span', { class: 'nav-label' }, title));
    const visible = sections.filter(s => can(s) && !s.hidden);
    const groups = groupNavSections(visible);
    nav.replaceChildren(
      ...groups.map(group => {
        const headingId = group.label ? `nav-group-${group.id}` : null;
        return h(
          'div',
          {
            class: 'nav-group',
            'data-group': group.id,
            ...(headingId ? { role: 'group', 'aria-labelledby': headingId } : {}),
          },
          group.label ? h('span', { class: 'nav-group-label', id: headingId }, group.label) : null,
          group.sections.map(s => link(`#${s.id}`, s.id, s.title, { 'data-id': s.id })),
        );
      }),
    );
  }

  // English mode shows the English names the store already keeps (perfume latin, brand and category name_en).
  let namesLoaded = false;
  function loadEnglishNames() {
    if (namesLoaded || !EN || !window.RoohAdminAddNames) return;
    namesLoaded = true;
    Promise.all([
      api('products?select=name,latin&latin=not.is.null'),
      api('brands?select=name_ar,name_en'),
      api('categories?select=name_ar,name_en'),
    ]).then(([products, brands, categories]) => window.RoohAdminAddNames([
      ...products.map(p => [p.name, p.latin]),
      ...brands.concat(categories).map(b => [b.name_ar, b.name_en]),
    ]), () => { namesLoaded = false; }); // a failed load is tried again on the next page
  }

  let renderToken = 0;
  async function route() {
    loadEnglishNames();
    // Links from the old admin.html land here with its panel names.
    const LEGACY = { 'customer-messages-panel': 'customers', 'homepage-panel': 'content' };
    const [rawId = 'dashboard', ...rest] = location.hash.replace(/^#/, '').split('/');
    const id = LEGACY[rawId] || rawId;
    const allowed = sections.filter(can);
    const section = allowed.find(s => s.id === id) || allowed[0];
    if (!section) { $('#content').replaceChildren(h('p', { class: 'form-error' }, 'الحساب ده مالوش أقسام.')); return; }
    for (const link of document.querySelectorAll('#nav a[data-id]')) {
      if (link.dataset.id === (section.navAs || section.id)) link.setAttribute('aria-current', 'page');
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
      // Sections filed under one menu entry (navAs) share a row of tabs on top of each of their pages.
      const group = section.navAs || section.id;
      const tabs = allowed.filter(s => s.id === group || s.navAs === group);
      if (tabs.length > 1) {
        page.prepend(h('nav', { class: 'status-chips section-tabs', 'aria-label': 'أقسام' }, tabs.map(s =>
          h('a', { class: 'status-chip', href: `#${s.id}`, ...(s.id === section.id ? { 'aria-current': 'page' } : {}) }, s.tabTitle || s.title))));
      }
      if (token === renderToken) root.replaceChildren(page);
    } catch (error) {
      if (token === renderToken) root.replaceChildren(h('div', { class: 'panel glass' }, h('p', { class: 'form-error' }, error.message)));
    }
    if (token === renderToken) {
      document.title = `${section.title} · لوحة رُوح`;
      root.focus({ preventScroll: true });
    }
  }

  // An empty list says what goes here and offers the one action that fills it.
  const emptyState = (text, href, label) => h('div', { class: 'empty-state panel glass' }, h('p', {}, text), h('a', { class: 'btn primary small', href }, label));

  window.RoohAdmin = { h, emptyState, api, rpc, roles, isAdmin, loadAnnouncements, saveAnnouncements, uploadImage, toast, money, dateTime, statusPill, imageUrl, register, go, route, renderNav, groupNavSections, unitCostFromNotes, auth, ORDER_STATUS };
})();
