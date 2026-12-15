// Store texts and page layout, kept in the __system_announcements__ row the storefront reads:
// the top bar, and the page sections (the store editor from the old admin, reused as is).
// Not here: values_strip / ticker_item_N; the current storefront hides that strip (styles.css .values-strip).
(function (root) {
  'use strict';

  // WCAG contrast ratio of two #rrggbb colors.
  function contrast(a, b) {
    const lum = hex => {
      const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
      if (!m) return null;
      const [r, g, bl] = [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16) / 255)
        .map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
    };
    const x = lum(a), y = lum(b);
    if (x === null || y === null) return null;
    return Math.round(((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)) * 10) / 10;
  }

  // The pages and their sections as the store shows them (draft order, visible or not).
  function pageMap(draft, pages, defsFor) {
    return Object.entries(pages).map(([id, entry]) => {
      const state = draft.pages[id];
      const defs = new Map(defsFor(id, state).map(d => [d.id, d]));
      const sections = state.order.filter(sid => defs.has(sid)).map(sid => ({
        id: sid, label: defs.get(sid).label[0], required: Boolean(defs.get(sid).required),
        visible: defs.get(sid).required || state.sections[sid]?.visible !== false,
      }));
      return { id, label: entry.label[0], sections, hidden: sections.filter(x => !x.visible).length };
    });
  }

  // What to look at before publishing: texts in one language only, hidden sections, colors that read badly together.
  function contentChecks(draft, pages, defsFor, themeDefaults = {}) {
    const oneLanguage = [];
    const hidden = [];
    for (const [pid, entry] of Object.entries(pages)) {
      const state = draft.pages[pid];
      for (const def of defsFor(pid, state)) {
        const item = state.sections[def.id] || {};
        if (!def.required && item.visible === false) hidden.push({ page: entry.label[0], section: def.label[0] });
        for (const fld of def.fields || []) {
          const ar = String(item[`${fld.key}_ar`] || '').trim();
          const en = String(item[`${fld.key}_en`] || '').trim();
          if (ar && !en) oneLanguage.push({ page: entry.label[0], section: def.label[0], missing: 'en' });
          else if (en && !ar) oneLanguage.push({ page: entry.label[0], section: def.label[0], missing: 'ar' });
        }
      }
    }
    const theme = { ...themeDefaults, ...(draft.theme || {}) };
    const colors = [
      { label: 'النص على الخلفية', ratio: contrast(theme.ink, theme.background), min: 4.5 },
      { label: 'لون التمييز على الخلفية', ratio: contrast(theme.accent, theme.background), min: 3 },
    ].filter(c => c.ratio !== null && c.ratio < c.min);
    return { oneLanguage, hidden, colors };
  }

  // Which products to switch on and off so the hero shows exactly the picked ones.
  function heroChanges(products, picked) {
    const want = new Set(picked.map(String));
    return products.filter(p => Boolean(p.is_featured) !== want.has(String(p.id)))
      .map(p => ({ id: p.id, is_featured: want.has(String(p.id)) }));
  }

  const helpers = { contrast, pageMap, contentChecks, heroChanges };
  if (typeof module === 'object' && module.exports) module.exports = helpers;
  if (!root?.RoohAdmin) return;

  const { h, api, toast, register, route, loadAnnouncements, saveAnnouncements, dateTime, imageUrl, uploadImage } = root.RoohAdmin;

  // The perfumes that rotate in the home page hero (products.is_featured, read by utils.js resolveHeroProducts).
  // None picked: the store shows the first perfume in the product order.
  function heroPanel(products) {
    const boxes = products.map(p => ({ p, box: h('input', { type: 'checkbox', checked: Boolean(p.is_featured) }) }));
    const count = h('p', { class: 'muted small', role: 'status' });
    const show = () => {
      const on = boxes.filter(b => b.box.checked);
      const hidden = on.filter(b => b.p.in_stock === false).length;
      count.textContent = (on.length ? `${on.length} عطر في الهيرو، بالترتيب بتاع صفحة المنتجات` : 'مفيش عطر مختار: المتجر هيعرض أول عطر متاح')
        + (hidden ? ` · ${hidden} خلصان ومش هيظهر لحد ما يرجع` : '');
    };
    const grid = h('div', { class: 'hero-pick' }, boxes.map(({ p, box }) => {
      box.addEventListener('change', show);
      const src = imageUrl(p.image_url);
      return h('label', { class: `hero-pick-item${p.in_stock === false ? ' off' : ''}` }, box,
        src ? h('img', { src, alt: '', loading: 'lazy' }) : h('span', { class: 'thumb-empty' }),
        h('span', {}, p.name, p.in_stock === false ? h('span', { class: 'muted small' }, ' · خلصان') : null));
    }));
    show();
    const error = h('p', { class: 'form-error', role: 'alert' });
    const save = h('button', { class: 'btn primary small', type: 'submit' }, 'حفظ عطور الهيرو');
    const form = h('form', { class: 'panel glass stack' }, h('h2', {}, 'عطور الهيرو'),
      h('p', { class: 'muted' }, 'العطور اللي بتلف في أول الصفحة الرئيسية. اختار اللي يظهر.'), count, grid, h('div', { class: 'row-actions' }, error, save));
    form.addEventListener('submit', async event => {
      event.preventDefault();
      error.textContent = '';
      const changes = heroChanges(products, boxes.filter(b => b.box.checked).map(b => b.p.id));
      if (!changes.length) { toast('مفيش تغيير.'); return; }
      save.disabled = true;
      try {
        for (const c of changes) await api(`products?id=eq.${encodeURIComponent(c.id)}`, { method: 'PATCH', body: { is_featured: c.is_featured } });
        toast('عطور الهيرو اتحفظت وظهرت في المتجر.');
        route();
      } catch (e) { error.textContent = e.message; save.disabled = false; }
    });
    return form;
  }

  // The top bar as the store shows it, with what is left of its 160 letters.
  function barPanel(data) {
    const topText = h('input', { value: data.top_bar || '', maxlength: '160', dir: 'auto', 'aria-describedby': 'barCount' });
    const topActive = h('input', { type: 'checkbox', checked: data.top_bar_active !== false && Boolean(data.top_bar) });
    const strip = h('div', { class: 'bar-preview', dir: 'auto', 'aria-hidden': 'true' });
    const count = h('p', { class: 'muted small num', id: 'barCount' });
    const show = () => {
      strip.textContent = topText.value.trim() || 'الشريط فاضي';
      strip.classList.toggle('off', !topActive.checked || !topText.value.trim());
      count.textContent = `${topText.value.length} من 160 حرف · ${topActive.checked ? 'ظاهر على الكمبيوتر والتابلت، مستخبي على الموبايل' : 'مقفول'}`;
    };
    topText.addEventListener('input', show);
    topActive.addEventListener('change', show);
    show();
    const error = h('p', { class: 'form-error', role: 'alert' });
    const save = h('button', { class: 'btn primary small', type: 'submit' }, 'حفظ الشريط');
    const form = h('form', { class: 'panel glass stack' }, h('h2', {}, 'الشريط اللي فوق الموقع'), strip, count,
      h('label', { class: 'check' }, topActive, 'ظاهر'), h('label', {}, 'الجملة', topText), h('div', { class: 'row-actions' }, error, save));
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (topActive.checked && !topText.value.trim()) { error.textContent = 'اكتب جملة الشريط أو اقفله.'; return; }
      error.textContent = '';
      save.disabled = true;
      try {
        await saveAnnouncements({ top_bar: topText.value.trim(), top_bar_active: topActive.checked });
        toast('الشريط اتحفظ وظهر في المتجر.');
        route();
      } catch (e) { error.textContent = e.message; save.disabled = false; }
    });
    return form;
  }

  function checksView(state, lastPublish) {
    const c = contentChecks(state.draft, model().pages, defsFor, model().themeDefaults);
    const chips = [
      state.dirty ? h('span', { class: 'pill warn' }, 'فيه تعديلات لسه ما اتنشرتش') : h('span', { class: 'pill delivered' }, 'المتجر عليه آخر نسخة'),
      c.oneLanguage.length ? h('span', { class: 'pill warn', title: c.oneLanguage.map(x => `${x.page} · ${x.section}: ناقص ${x.missing === 'en' ? 'إنجليزي' : 'عربي'}`).join('\n') },
        `${c.oneLanguage.length} نص بلغة واحدة`) : null,
      ...c.colors.map(x => h('span', { class: 'pill warn' }, `${x.label} ضعيف ${x.ratio}:1 (أقل حاجة ${x.min}:1)`)),
      c.hidden.length ? h('span', { class: 'pill' }, `${c.hidden.length} أقسام مخفية`) : null,
      lastPublish ? h('span', { class: 'pill' }, `آخر نشر ${dateTime(lastPublish.created_at)}${lastPublish.email ? ` · ${lastPublish.email.split('@')[0]}` : ''}`) : null,
    ].filter(Boolean);
    const lines = c.oneLanguage.slice(0, 6).map(x => h('li', {}, `${x.page} · ${x.section}: مكتوب ${x.missing === 'en' ? 'عربي بس، الإنجليزي هيعرض النص الأصلي' : 'إنجليزي بس، العربي هيعرض النص الأصلي'}`));
    return [h('div', { class: 'status-chips' }, chips), lines.length ? h('ul', { class: 'muted small content-notes' }, lines) : null].filter(Boolean);
  }

  function mapView(state, pick) {
    return pageMap(state.draft, model().pages, defsFor).map(p => h('button', {
      type: 'button', class: `page-card${p.id === state.page ? ' current' : ''}`, 'aria-pressed': String(p.id === state.page), onclick: () => pick(p.id),
    },
    h('strong', {}, p.label),
    h('span', { class: 'muted small' }, `${p.sections.length} أقسام${p.hidden ? ` · ${p.hidden} مخفي` : ''}`),
    h('ol', { class: 'page-blocks' }, p.sections.map(x => h('li', { class: `${x.visible ? '' : 'off'}${p.id === state.page && x.id === state.selected ? ' sel' : ''}` }, x.label)))));
  }

  const model = () => root.Rou7StoreLayout;
  // Store paths are relative to the site root; this page lives under /admin/.
  const storeUrl = path => new URL(path, `${location.origin}/`).href;
  const defsFor = (id, state) => model().definitions(id, state);

  register({
    id: 'content', title: 'محتوى المتجر', icon: '✎',
    async render(page) {
      const [data, lastPublish, heroProducts, publicProducts] = await Promise.all([
        loadAnnouncements(),
        api('admin_activity?select=created_at,email&target=eq.products&label=eq.__system_announcements__&order=created_at.desc&limit=1').then(r => r[0]).catch(() => null),
        api('products?select=id,name,image_url,in_stock,is_featured&name=not.like.__system_*&order=sort_order.asc.nullslast,created_at.desc'),
        api('rpc/get_public_catalog', { method: 'POST', body: { p_in_stock_only: true } }).catch(() => []),
      ]);
      page.append(h('div', { class: 'page-head' }, h('h1', {}, 'محتوى المتجر')), barPanel(data), heroPanel(heroProducts));
      if (!model() || !root.Rou7StoreEditor) return;
      const catalog = Array.isArray(publicProducts) ? publicProducts : [];
      const firstProduct = catalog[0] || heroProducts.find(product => product.in_stock);

      const checks = h('section', { class: 'panel glass stack' }, h('h2', {}, 'قبل ما تنشر'));
      const checksBody = h('div', { class: 'stack' });
      checks.append(checksBody);
      const map = h('div', { class: 'page-map' });
      const frame = h('iframe', { class: 'store-preview-frame', title: 'معاينة صفحة المتجر', loading: 'lazy' });
      const previewNote = h('span', { class: 'muted small' }, 'المعاينة بتتحدث لوحدها مع كل تعديل، والقسم اللي مختاره متعلّم.');
      const editorRoot = h('div', { class: 'store-editor', id: 'storeEditor' });
      let state = null;
      let token = null;
      let shown = '';
      let timer = 0;

      // Outline the chosen section inside the preview and bring it into view.
      const mark = () => {
        try {
          const doc = frame.contentDocument;
          if (!doc || !state) return;
          const note = doc.querySelector('.store-preview-note'); // its back link is for the old editor page
          if (note) note.style.setProperty('display', 'none', 'important');
          doc.querySelectorAll('[data-admin-mark]').forEach(el => { el.removeAttribute('data-admin-mark'); el.style.outline = ''; });
          const el = doc.querySelector(`[data-store-section="${CSS.escape(state.selected)}"]`);
          if (!el || el.hidden) return;
          el.setAttribute('data-admin-mark', '');
          el.style.outline = '3px solid #7fa8ff';
          el.style.outlineOffset = '-3px';
          // Scroll the preview only; scrollIntoView would move this page too.
          const win = doc.defaultView;
          win.scrollTo({ top: el.getBoundingClientRect().top + win.scrollY - 8, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
        } catch (_) { /* The preview may still be loading. */ }
      };
      frame.addEventListener('load', mark);
      const refresh = () => {
        const key = JSON.stringify(state.draft) + state.page;
        if (key === shown) { mark(); return; }
        shown = key;
        const href = model().createPreview(state.draft, storeUrl(model().href(state.page, firstProduct?.id || '')), 'ar', 'preview');
        try { if (token) sessionStorage.removeItem(model().previewKey + token); } catch (_) {}
        token = new URL(href).searchParams.get('layout-preview');
        frame.src = href;
      };
      const pick = id => {
        const select = editorRoot.querySelector('[data-editor-page]');
        if (!select || select.value === id) return;
        select.value = id;
        select.dispatchEvent(new Event('change', { bubbles: true }));
        editorRoot.scrollIntoView({ block: 'start' });
      };

      root.Rou7StoreEditor.mount(editorRoot, {
        language: () => root.RoohAdminLang || 'ar',
        config: data,
        spotlightProduct: model().spotlightProduct(catalog, data),
        productId: () => firstProduct?.id || '',
        storeUrl,
        uploadImage: file => uploadImage(file, 'content'),
        onChange(next) {
          state = next;
          checksBody.replaceChildren(...checksView(state, lastPublish));
          map.replaceChildren(...mapView(state, pick));
          clearTimeout(timer);
          timer = setTimeout(refresh, 600);
        },
        async publish(layout) {
          try { await saveAnnouncements({ store_layout: layout }); return true; } catch (e) { toast(e.message, 'error'); return false; }
        },
      });

      page.append(checks,
        h('section', { class: 'panel glass stack' }, h('h2', {}, 'صفحات المتجر'), h('p', { class: 'muted small' }, 'اختار صفحة عشان تعدّل أقسامها. المشطوب مخفي عن العملاء.'), map),
        h('div', { class: 'content-workbench' }, editorRoot,
          h('section', { class: 'panel glass store-preview' }, h('div', { class: 'row-actions' }, h('h2', {}, 'زي ما العميل هيشوفها'), previewNote), frame)));
    },
  });
})(typeof window === 'undefined' ? null : window);
