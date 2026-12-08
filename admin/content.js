// Store texts and page layout, kept in the __system_announcements__ row the storefront reads:
// the top bar, and the page sections (the store editor from the old admin, reused as is).
// Not here: values_strip / ticker_item_N; the current storefront hides that strip (styles.css .values-strip).
(function (root) {
  'use strict';
  if (!root?.RoohAdmin) return;

  const { h, api, toast, register, route, loadAnnouncements, saveAnnouncements } = root.RoohAdmin;

  register({
    id: 'content', title: 'محتوى المتجر', icon: '✎',
    async render(page) {
      const [data, [firstProduct]] = await Promise.all([
        loadAnnouncements(),
        api('products?select=id&name=not.like.__system_*&in_stock=is.true&limit=1'),
      ]);

      const topText = h('input', { value: data.top_bar || '', maxlength: '160', dir: 'auto' });
      const topActive = h('input', { type: 'checkbox', checked: data.top_bar_active !== false && Boolean(data.top_bar) });
      const error = h('p', { class: 'form-error', role: 'alert' });
      const save = h('button', { class: 'btn primary', type: 'submit' }, 'حفظ');
      const form = h('form', { class: 'stack' },
        h('section', { class: 'panel glass' }, h('h2', {}, 'الشريط اللي فوق الموقع'),
          h('p', { class: 'muted small' }, 'بيظهر فوق صفحة المنتج على الكمبيوتر والتابلت. على الموبايل مستخبي.'),
          h('label', { class: 'check' }, topActive, 'ظاهر'),
          h('label', {}, 'الجملة', topText)),
        h('div', { class: 'sticky-save glass' }, error, save));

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

      // Page sections: show, hide, order and texts per page, with a preview on the store before publishing.
      const editorRoot = h('div', { class: 'store-editor', id: 'storeEditor' });
      if (root.Rou7StoreEditor) {
        root.Rou7StoreEditor.mount(editorRoot, {
          language: () => 'ar',
          config: data,
          productId: () => firstProduct?.id || '',
          async publish(layout) {
            try { await saveAnnouncements({ store_layout: layout }); return true; } catch (e) { toast(e.message, 'error'); return false; }
          },
        });
      }

      page.append(h('div', { class: 'page-head' }, h('h1', {}, 'محتوى المتجر')), form, editorRoot);
    },
  });
})(typeof window === 'undefined' ? null : window);
