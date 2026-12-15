(() => {
  'use strict';

  const draftKey = 'rooh-store-editor-draft';
  const pageKey = 'rooh-store-editor-page';
  const visualSessionKey = 'rooh-visual-editor-sessions';
  const escape = value => String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[ch]);

  function mount(root, options) {
    const model = window.Rou7StoreLayout;
    let published = model.normalize(options.config?.store_layout, options.config?.home_layout);
    let draft = model.normalize(published);
    let dirty = false;
    let saving = false;
    let activePage = 'home';
    let selected = 'home';
    let dragged = null;
    let message = null;
    const visualSessions = new Map();

    try {
      const saved = sessionStorage.getItem(draftKey);
      if (saved) {
        draft = model.normalize(JSON.parse(saved));
        dirty = JSON.stringify(draft) !== JSON.stringify(published);
      }
      const lastPage = sessionStorage.getItem(pageKey);
      if (Object.hasOwn(model.pages, lastPage)) {
        activePage = lastPage;
        selected = draft.pages[activePage].order[0];
      }
      for (const [token, page] of JSON.parse(sessionStorage.getItem(visualSessionKey) || '[]')) {
        if (model.preview(token)?.mode === 'visual' && Object.hasOwn(model.pages, page)) visualSessions.set(token, page);
      }
    } catch { /* The editor also works without browser storage. */ }

    const translate = (ar, en) => model.local([ar, en], options.language());
    const label = pair => model.local(pair, options.language());
    const page = () => draft.pages[activePage];
    const status = () => root.querySelector('[data-editor-status]');
    // Optional: the new admin draws a page map, checks and a live preview from the draft.
    const notify = () => { try { options.onChange?.({ draft, page: activePage, selected, dirty }); } catch { /* A broken listener never blocks editing. */ } };

    function updateStatus() {
      if (status()) status().textContent = message
        ? translate(...message)
        : dirty
          ? translate('تعديلات غير منشورة', 'Unpublished changes')
          : translate('تعرض النسخة المنشورة', 'Viewing the published version');
      const save = root.querySelector('[data-editor-action="publish"]');
      if (save) save.disabled = saving || !dirty;
    }

    function recordChange() {
      dirty = JSON.stringify(draft) !== JSON.stringify(published);
      message = null;
      try {
        if (dirty) sessionStorage.setItem(draftKey, JSON.stringify(draft));
        else sessionStorage.removeItem(draftKey);
      } catch { /* A local draft can stay in memory. */ }
      updateStatus();
      notify();
    }

    const isOverride = (value, original) => Boolean(value.trim() && value.trim() !== original.trim());

    function textControl({ group, key, name, lang, saved, original, rows, limit }) {
      const id = `store-editor-${group}-${key}`;
      const value = escape(saved.trim() || original);
      const attrs = `id="${id}" data-editor-${group}="${key}" data-editor-default="${escape(original)}"
        dir="${lang === 'ar' ? 'rtl' : 'ltr'}" lang="${lang}" maxlength="${limit}"`;
      return `<div class="store-editor-text-control">
        <label for="${id}"><span>${escape(label(name))} · ${lang === 'ar' ? 'عربي' : 'English'}</span></label>
        ${rows ? `<textarea rows="${rows}" ${attrs}>\n${value}</textarea>` : `<input type="text" ${attrs} value="${value}">`}
        <button type="button" class="store-editor-restore" data-editor-action="restore" aria-controls="${id}" ${isOverride(saved, original) ? '' : 'hidden'}>
          ↺ ${translate('رجّع النص الأصلي', 'Restore original text')}
        </button>
      </div>`;
    }

    function editField(def, f, settings, lang) {
      const key = f.key + '_' + lang;
      const original = model.defaultText(def.id, f, lang, options.config, options.spotlightProduct);
      const saved = settings[key];
      return textControl({
        group: 'field', key, name: f.label, lang, saved, original,
        rows: f.multiline ? 4 : original.includes('\n') || saved.includes('\n') ? 2 : 0,
        limit: f.multiline ? 4000 : 180
      });
    }

    // The section photo: change it from the device, hide it, or bring the original back.
    function imageControl(def, item) {
      const custom = item.image;
      const shipped = def.image.src;
      const shown = item.image_hidden ? '' : custom || shipped;
      const url = src => (options.storeUrl ? options.storeUrl(src) : src);
      const canUpload = typeof options.uploadImage === 'function';
      return `<div class="store-editor-image" data-editor-image>
        <span class="store-editor-image-label">${translate('صورة القسم', 'Section photo')}</span>
        <div class="store-editor-image-row">
          <div class="store-editor-image-thumb${shown ? '' : ' is-empty'}">
            ${shown ? `<img src="${escape(url(shown))}" alt="">` : `<span>${translate('مفيش صورة', 'No photo')}</span>`}
          </div>
          <div class="store-editor-image-actions">
            ${canUpload ? `<button type="button" class="editor-button" data-editor-action="image-upload">${shown ? translate('تغيير الصورة', 'Change photo') : translate('إضافة صورة', 'Add photo')}</button>
              <input type="file" accept="image/jpeg,image/png,image/webp" hidden data-editor-image-file>` : ''}
            ${shown ? `<button type="button" class="editor-button" data-editor-action="image-hide">${translate('شيل الصورة', 'Remove photo')}</button>` : ''}
            ${shipped && (custom || item.image_hidden) ? `<button type="button" class="editor-button" data-editor-action="image-restore">↺ ${translate('رجّع الصورة الأصلية', 'Restore original photo')}</button>` : ''}
            ${custom && !item.image_hidden ? `<label class="store-editor-image-fit"><span>${translate('شكل الصورة', 'Photo fit')}</span><select data-editor-image-fit>
              <option value="contain" ${item.image_fit !== 'cover' ? 'selected' : ''}>${translate('الصورة كاملة', 'Whole photo')}</option>
              <option value="cover" ${item.image_fit === 'cover' ? 'selected' : ''}>${translate('تملا الإطار', 'Fill the frame')}</option>
            </select></label>` : ''}
          </div>
        </div>
        <p class="store-editor-image-note" data-editor-image-status role="status"></p>
      </div>`;
    }

    function row(def, index) {
      const item = page().sections[def.id];
      const name = escape(label(def.label));
      const selectedRow = def.id === selected;
      return `<li class="store-editor-row${selectedRow ? ' is-selected' : ''}" data-editor-row="${def.id}">
        <span class="store-editor-grip" title="${translate('اسحب لتغيير الترتيب', 'Drag to reorder')}" aria-hidden="true">⠿</span>
        <button type="button" class="store-editor-select" data-editor-action="select" aria-pressed="${selectedRow}">
          <strong>${name}</strong>
          <small>${def.required ? translate('قسم أساسي', 'Required') : item.visible ? translate('ظاهر', 'Visible') : translate('مخفي', 'Hidden')}</small>
        </button>
        <div class="store-editor-moves">
          <button type="button" data-editor-action="up" aria-label="${translate('تحريك لأعلى', 'Move up')} · ${name}" ${index === 0 ? 'disabled' : ''}>↑</button>
          <button type="button" data-editor-action="down" aria-label="${translate('تحريك لأسفل', 'Move down')} · ${name}" ${index === page().order.length - 1 ? 'disabled' : ''}>↓</button>
        </div>
      </li>`;
    }

    function render() {
      const showTheme = root.querySelector('.store-editor-theme')?.open;
      const showShared = root.querySelector('.store-editor-shared')?.open;
      const state = page();
      const defs = new Map(model.definitions(activePage, state).map(def => [def.id, def]));
      if (!defs.has(selected)) selected = state.order[0];
      const def = defs.get(selected);
      const item = state.sections[selected];
      const variants = model.pages[activePage].templates;
      root.innerHTML = `
        <div class="store-editor-head">
          <div>
            <h2>${translate('محرّر المتجر', 'Store editor')}</h2>
            <p>${translate('رتّب الأقسام وعدّل محتوى كل صفحة باللغتين.', 'Arrange sections and edit each page in both languages.')}</p>
          </div>
          <div class="store-editor-tools">
            <button class="editor-button editor-preview-button" type="button" data-editor-preview="preview">${translate('معاينة الصفحة', 'Preview page')}</button>
            <a class="editor-button" href="index.html" target="_blank" rel="noopener noreferrer" data-editor-preview="visual">${translate('تعديل مباشر على الصفحة', 'Edit on the page')} ↗</a>
            <button class="editor-button editor-primary" type="button" data-editor-action="publish">${translate('نشر التغييرات', 'Publish changes')}</button>
          </div>
        </div>
        <div class="store-editor-settings">
          <label><span>${translate('الصفحة', 'Page')}</span><select data-editor-page>
            ${Object.entries(model.pages).map(([id, entry]) => `<option value="${id}" ${id === activePage ? 'selected' : ''}>${escape(label(entry.label))}</option>`).join('')}
          </select></label>
          <label><span>${translate('التخطيط', 'Layout')}</span><select data-editor-template>
            ${variants.map((name, i) => {
              const value = i === 0 ? 'default' : 'alternate';
              return `<option value="${value}" ${value === state.template ? 'selected' : ''}>${escape(label(name))}</option>`;
            }).join('')}
          </select></label>
          <button class="editor-button editor-reset" type="button" data-editor-action="reset">${translate('استرجاع تخطيط الصفحة', 'Reset page')}</button>
        </div>
        <div class="store-editor-workspace">
          <div class="store-editor-stack">
            <h3>${translate('أقسام الصفحة', 'Page sections')}</h3>
            <ul class="store-editor-list">${state.order.map((id, index) => row(defs.get(id), index)).join('')}</ul>
            <button type="button" class="editor-button" data-editor-action="add" ${state.extras.length >= 8 ? 'disabled' : ''}>＋ ${translate('إضافة قسم نصي', 'Add text section')}</button>
          </div>
          <div class="store-editor-inspector">
            <h3>${escape(label(def.label))}</h3>
            ${def.id === 'story' ? `<p>${translate('النص المخصّص في العروض له الأولوية عند تفعيل عطر اليوم.', 'Active Spotlight & Offers copy takes priority here.')}</p>` : ''}
            ${def.required ? '' : `<label class="editor-visibility"><input type="checkbox" data-editor-visible ${item.visible ? 'checked' : ''}> ${translate('إظهار هذا القسم', 'Show this section')}</label>`}
            ${def.fields.length
              ? def.fields.map(f => `<div class="store-editor-field-pair">${editField(def, f, item, 'ar')}${editField(def, f, item, 'en')}</div>`).join('')
              : `<p>${translate('محتوى القسم يُعرض تلقائيًا من بيانات المتجر.', 'This section uses the store’s existing data.')}</p>`}
            ${def.image ? imageControl(def, item) : ''}
            ${state.extras.includes(selected) ? `<button class="editor-button editor-remove" type="button" data-editor-action="remove">${translate('إزالة القسم النصي', 'Remove text section')}</button>` : ''}
          </div>
        </div>
        <details class="store-editor-theme" ${showTheme ? 'open' : ''}>
          <summary>${translate('ألوان المتجر', 'Store colors')}</summary>
          <div class="store-editor-colors">
            ${Object.entries(model.themeFields).map(([key, name]) => `<label><span>${escape(label(name))}</span><input type="color" data-editor-color="${key}" value="${draft.theme[key] || model.themeDefaults[key]}"></label>`).join('')}
            <button class="editor-button" type="button" data-editor-action="reset-theme">${translate('استرجاع الألوان', 'Reset colors')}</button>
          </div>
        </details>
        <details class="store-editor-theme store-editor-shared" ${showShared ? 'open' : ''}>
          <summary>${translate('روابط المتجر والتذييل', 'Store links and footer')}</summary>
          <div class="store-editor-shared-fields">
            ${Object.entries(model.sharedFields).map(([key, name]) => `<div class="store-editor-field-pair">
              ${['ar', 'en'].map(lang => textControl({
                group: 'shared', key: `${key}_${lang}`, name, lang, saved: draft.shared[`${key}_${lang}`],
                original: model.sharedDefault(key, lang, activePage),
                rows: key === 'footer_tagline' ? 3 : 0, limit: key === 'footer_tagline' ? 320 : 50
              })).join('')}
            </div>`).join('')}
          </div>
        </details>
        <p class="store-editor-status" data-editor-status role="status"></p>`;
      updateStatus();
      notify();
    }

    function move(id, to, focusDirection) {
      const order = page().order;
      const from = order.indexOf(id);
      if (from < 0 || from === to || to < 0 || to >= order.length) return;
      order.splice(from, 1);
      order.splice(to, 0, id);
      selected = id;
      recordChange();
      render();
      const moved = root.querySelector(`[data-editor-row="${id}"]`);
      const action = moved?.querySelector(`[data-editor-action="${focusDirection || 'select'}"]`);
      (action?.disabled ? moved?.querySelector('[data-editor-action="select"]') : action)?.focus();
    }

    async function publish() {
      if (saving || !dirty) return;
      saving = true;
      message = ['جاري النشر…', 'Publishing…'];
      updateStatus();
      const submitted = model.normalize(draft);
      try {
        if (!await options.publish(submitted)) throw new Error('Publish failed');
        published = submitted;
        recordChange();
        message = dirty
          ? ['تم النشر. لديك تعديلات أحدث في المسودة.', 'Published. Newer changes are still in your draft.']
          : ['تم نشر التغييرات.', 'Changes published.'];
      } catch {
        message = ['تعذر النشر. تقدر تحاول مرة أخرى من المسودة الحالية.', 'Publishing failed. You can retry from this draft.'];
      } finally {
        saving = false;
        updateStatus();
      }
    }

    root.addEventListener('click', event => {
      const previewLink = event.target.closest('[data-editor-preview]');
      if (previewLink) {
        try {
          const mode = previewLink.dataset.editorPreview === 'visual' ? 'visual' : 'preview';
          const href = model.createPreview(draft, (options.storeUrl || (path => path))(model.href(activePage, options.productId())), options.language(), mode);
        if (mode === 'preview') {
          event.preventDefault();
          location.assign(href);
          return;
          }
        const token = new URL(href).searchParams.get('layout-preview');
        visualSessions.set(token, activePage);
        try { sessionStorage.setItem(visualSessionKey, JSON.stringify([...visualSessions])); } catch { /* The open tab still receives edits. */ }
          previewLink.href = href;
        } catch {
          event.preventDefault();
          message = ['تعذر فتح المعاينة. تحقق من إعدادات تخزين المتصفح.', 'Could not open the preview. Check your browser’s storage settings.'];
          updateStatus();
        }
        return;
      }
      const control = event.target.closest('[data-editor-action]');
      if (!control) return;
      const action = control.dataset.editorAction;
      const id = control.closest('[data-editor-row]')?.dataset.editorRow;
      if (action === 'publish') { publish(); return; }
      if (action === 'restore') {
        const input = control.parentElement.querySelector('[data-editor-default]');
        input.value = input.dataset.editorDefault;
        input.focus();
        input.dispatchEvent(new Event('input', { bubbles: true }));
        return;
      }
      if (action === 'image-upload') {
        control.parentElement.querySelector('[data-editor-image-file]')?.click();
        return;
      }
      if (action === 'image-hide' || action === 'image-restore') {
        const item = page().sections[selected];
        // Remove drops an added photo and hides the shipped one; restore brings the shipped one back.
        item.image = '';
        item.image_fit = 'contain';
        item.image_hidden = action === 'image-hide' && Boolean(model.definitions(activePage, page()).find(d => d.id === selected)?.image.src);
        recordChange();
        render();
        root.querySelector('[data-editor-image] .editor-button')?.focus();
        return;
      }
      if (action === 'select') {
        selected = id;
        render();
        root.querySelector(`[data-editor-row="${id}"] [data-editor-action="select"]`)?.focus();
        return;
      }
      if (action === 'up' || action === 'down') {
        move(id, page().order.indexOf(id) + (action === 'up' ? -1 : 1), action);
        return;
      }
      if (action === 'add' && page().extras.length < 8) {
        selected = 'text-' + crypto.randomUUID();
        page().extras.push(selected);
        page().order.push(selected);
        draft = model.normalize(draft);
      } else if (action === 'remove' && page().extras.includes(selected)) {
        page().extras = page().extras.filter(key => key !== selected);
        draft = model.normalize(draft);
      } else if (action === 'reset') {
        draft.pages[activePage] = model.normalize().pages[activePage];
      } else if (action === 'reset-theme') {
        draft.theme = model.normalize().theme;
      } else return;
      recordChange();
      render();
      if (action === 'add') root.querySelector('[data-editor-field]')?.focus();
    });

    root.addEventListener('input', event => {
      const input = event.target;
      if (input.hasAttribute('data-editor-default')) {
        const changed = isOverride(input.value, input.dataset.editorDefault);
        const value = changed ? input.value : '';
        if (input.hasAttribute('data-editor-field')) page().sections[selected][input.dataset.editorField] = value;
        else draft.shared[input.dataset.editorShared] = value;
        input.parentElement.querySelector('.store-editor-restore').hidden = !changed;
      } else if (input.hasAttribute('data-editor-color')) {
        draft.theme[input.dataset.editorColor] = input.value;
      } else return;
      recordChange();
    });

    root.addEventListener('focusout', event => {
      const input = event.target;
      if (input.hasAttribute('data-editor-default') && !input.value.trim()) input.value = input.dataset.editorDefault;
    });

    root.addEventListener('change', event => {
      const input = event.target;
      if (input.hasAttribute('data-editor-page')) {
        activePage = input.value;
        selected = page().order[0];
      try { sessionStorage.setItem(pageKey, activePage); } catch { /* Keep the selection in memory. */ }
        render();
        root.querySelector('[data-editor-page]')?.focus();
      } else if (input.hasAttribute('data-editor-template')) {
        page().template = input.value;
        recordChange();
      } else if (input.hasAttribute('data-editor-image-fit')) {
        page().sections[selected].image_fit = input.value === 'cover' ? 'cover' : 'contain';
        recordChange();
      } else if (input.hasAttribute('data-editor-image-file')) {
        const file = input.files?.[0];
        if (!file) return;
        const sectionId = selected;
        const pageId = activePage;
        const note = root.querySelector('[data-editor-image-status]');
        const buttons = root.querySelectorAll('[data-editor-image] button');
        buttons.forEach(button => { button.disabled = true; });
        if (note) note.textContent = translate('جاري رفع الصورة…', 'Uploading photo…');
        Promise.resolve(options.uploadImage(file)).then(link => {
          const src = model.imageSource(link);
          if (!src) throw new Error(translate('الصورة ما اترفعتش. جرّب تاني.', 'The photo was not uploaded. Try again.'));
          const item = draft.pages[pageId].sections[sectionId];
          item.image = src;
          item.image_hidden = false;
          recordChange();
          message = ['الصورة اترفعت. انشر التغييرات عشان تظهر للعملاء.', 'Photo uploaded. Publish the changes to show it to customers.'];
          render();
        }).catch(error => {
          buttons.forEach(button => { button.disabled = false; });
          if (note) note.textContent = error?.message || translate('الصورة ما اترفعتش. جرّب تاني.', 'The photo was not uploaded. Try again.');
          input.value = '';
        });
      } else if (input.hasAttribute('data-editor-visible')) {
        page().sections[selected].visible = input.checked;
        recordChange();
        render();
        root.querySelector('[data-editor-visible]')?.focus();
      }
    });

    const clearDrop = () => root.querySelectorAll('.drop-before,.drop-after').forEach(el => el.classList.remove('drop-before', 'drop-after'));

    function resetDrag() {
      dragged?.row.classList.remove('is-dragging');
      dragged = null;
      clearDrop();
    }

    function dropTarget(event) {
      const row = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-editor-row]');
      if (!row || row === dragged.row || !root.contains(row)) return null;
      const rect = row.getBoundingClientRect();
      return { row, after: event.clientY >= rect.top + rect.height / 2 };
    }

    root.addEventListener('pointerdown', event => {
      const grip = event.target.closest('.store-editor-grip');
      if (!grip || event.button !== 0 || dragged) return;
      const row = grip.closest('[data-editor-row]');
      dragged = { row, id: row.dataset.editorRow, pointer: event.pointerId, start: event.clientY, moved: false };
      grip.setPointerCapture(event.pointerId);
    });
    root.addEventListener('pointermove', event => {
      if (dragged?.pointer !== event.pointerId) return;
      if (!dragged.moved && Math.abs(event.clientY - dragged.start) < 5) return;
      dragged.moved = true;
      dragged.row.classList.add('is-dragging');
      clearDrop();
      const target = dropTarget(event);
      target?.row.classList.add(target.after ? 'drop-after' : 'drop-before');
    });
    root.addEventListener('pointerup', event => {
      if (dragged?.pointer !== event.pointerId) return;
      const target = dragged.moved ? dropTarget(event) : null;
      const { id } = dragged;
      resetDrag();
      if (!target) return;
      const order = page().order;
      const from = order.indexOf(id);
      const to = order.indexOf(target.row.dataset.editorRow);
      move(id, to + Number(target.after) - Number(from < to));
    });
    root.addEventListener('lostpointercapture', event => {
      if (dragged?.pointer === event.pointerId) resetDrag();
    });

    window.addEventListener('storage', event => {
      if (!event.key?.startsWith(model.previewKey)) return;
      const token = event.key.slice(model.previewKey.length);
      const pageId = visualSessions.get(token);
      if (!pageId) return;
      const savedVisual = model.preview(token);
      if (!savedVisual?.saved || savedVisual.editedPage !== pageId) return;
      draft.pages[pageId].elements = window.Rou7VisualLayout.normalize(savedVisual.layout?.pages?.[pageId]?.elements);
      recordChange();
      message = ['تم استلام تعديلات الصفحة في المسودة.', 'Visual changes received in the draft.'];
      updateStatus();
    });

    render();
    return {
      setPublished(config) {
        published = model.normalize(config?.store_layout, config?.home_layout);
        if (!dirty) draft = model.normalize(published);
        render();
      },
      render
    };
  }

  window.Rou7StoreEditor = { mount };
})();
