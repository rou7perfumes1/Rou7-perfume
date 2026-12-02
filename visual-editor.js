(() => {
  'use strict';

  const store = window.Rou7StoreLayout;
  const engine = window.Rou7VisualLayout;
  const preview = store?.preview();
  if (!engine || preview?.mode !== 'visual') return;

  const page = store.currentPage();
  const language = preview.lang === 'en' ? 'en' : 'ar';
  const t = (ar, en) => language === 'ar' ? ar : en;
  const edits = store.normalize(preview.layout).pages[page].elements;
  const escape = value => String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[ch]);
  const copy = value => value ? structuredClone(value) : {};
  const pageLabel = store.local(store.pages[page].label, language);
  const undoStack = [];
  let selected = null;
  let hovered = null;
  let drag = null;
  let focusEdit = null;
  let saved = JSON.stringify(edits);

  document.body.dataset.visualEditing = '';
  engine.start(edits, language);
  const tools = document.createElement('div');
  tools.dataset.visualTools = '';
  tools.dir = language === 'ar' ? 'rtl' : 'ltr';
  tools.innerHTML = `
    <header class="visual-toolbar">
      <div>
        <strong>${t('التعديل البصري', 'Visual editor')}</strong>
        <span class="visual-page-label">${escape(pageLabel)}</span>
      </div>
      <div class="visual-toolbar-actions">
        <button type="button" data-visual-action="undo" disabled>${t('تراجع', 'Undo')}</button>
        <button type="button" data-visual-action="toggle" aria-expanded="true" aria-controls="visualInspector">${t('الخصائص', 'Properties')}</button>
        <button type="button" data-visual-action="save" class="visual-primary" disabled>${t('حفظ في مسودة الإدارة', 'Save to admin draft')}</button>
      </div>
    </header>
    <aside class="visual-inspector" id="visualInspector" aria-label="${t('خصائص العنصر', 'Element properties')}">
      <div class="visual-inspector-body"></div>
      <p class="visual-status" role="status"></p>
    </aside>`;
  document.body.append(tools);
  const inspector = tools.querySelector('#visualInspector');
  const fields = tools.querySelector('.visual-inspector-body');
  const status = tools.querySelector('.visual-status');
  const save = tools.querySelector('[data-visual-action="save"]');
  const undo = tools.querySelector('[data-visual-action="undo"]');
  const dirty = () => saved !== JSON.stringify(edits);

  function updateStatus(message = '') {
    status.textContent = message || (dirty() ? t('تغييرات لم تُحفظ في المسودة', 'Changes not yet saved to the draft') : '');
    save.disabled = !dirty();
    undo.disabled = !undoStack.length;
  }

  function remember(key, before) {
    if (JSON.stringify(before) === JSON.stringify(edits[key] || {})) return;
    undoStack.push({ key, before });
    if (undoStack.length > 40) undoStack.shift();
  }

  function titleFor(node) {
    if (node.matches('img,svg')) return t('صورة', 'Image');
    if (node.matches('a')) return t('رابط', 'Link');
    if (node.matches('button')) return t('زر', 'Button');
    if (engine.textNode(node)) return t('نص', 'Text');
    return t('عنصر تخطيط', 'Layout element');
  }

  function input(key, label, value, type = 'text', placeholder = '') {
    return `<label><span>${escape(label)}</span><input data-visual-field="${key}" type="${type}" value="${escape(value)}" placeholder="${escape(placeholder)}" ${type === 'number' ? 'step="1" inputmode="numeric"' : ''}></label>`;
  }

  function renderInspector() {
    if (!selected?.node.isConnected) {
      selected = null;
      fields.innerHTML = `<h2>${t('اختار عنصر من الصفحة', 'Select an element on the page')}</h2>
        <p>${t('اضغط على صورة أو نص أو زر، وبعدها اسحبه أو عدّل خصائصه هنا.', 'Click an image, text, or button, then drag it or change its properties here.')}</p>`;
      updateStatus();
      return;
    }
    const { key, node } = selected;
    const entry = edits[key] || {};
    const box = entry[engine.device()] || {};
    const label = engine.textNode(node);
    const style = getComputedStyle(node);
    const rect = node.getBoundingClientRect();
    const auto = t('تلقائي', 'Auto');
    const address = node.matches('img') ? node.getAttribute('src') : node.matches('a[href]') ? node.getAttribute('href') : '';
    fields.innerHTML = `
      <div class="visual-element-heading">
        <h2>${titleFor(node)}</h2>
        <button type="button" data-visual-action="parent">${t('اختيار الحاوية', 'Select container')}</button>
      </div>
      <p class="visual-help">${t('اسحب العنصر المحدد لتغيير مكانه.', 'Drag the selected element to move it.')}</p>
      <fieldset>
        <legend>${engine.device() === 'mobile' ? t('المكان والمقاس على الموبايل', 'Mobile position and size') : t('المكان والمقاس على الكمبيوتر', 'Desktop position and size')}</legend>
        <div class="visual-fields-grid">
          ${input('x', t('أفقي', 'X offset'), box.x ?? 0, 'number')}
          ${input('y', t('رأسي', 'Y offset'), box.y ?? 0, 'number')}
          ${input('width', t('العرض', 'Width'), box.width, 'number', Math.round(rect.width) + ' px')}
          ${input('height', t('الارتفاع', 'Height'), box.height, 'number', Math.round(rect.height) + ' px')}
        </div>
      </fieldset>
      ${label ? `<fieldset><legend>${t('النص', 'Text')}</legend>
        <label><span>${t('النص الظاهر', 'Visible text')}</span><textarea rows="3" maxlength="2400" data-visual-field="text">${escape(entry.text?.[language] ?? label.nodeValue.trim())}</textarea></label>
        ${input('font', t('حجم الخط', 'Font size'), box.font, 'number', style.fontSize)}
        <label><span>${t('محاذاة النص', 'Text alignment')}</span><select data-visual-field="align">
          ${[['', auto], ['start', t('البداية', 'Start')], ['center', t('الوسط', 'Center')], ['end', t('النهاية', 'End')]].map(([value, name]) => `<option value="${value}" ${(entry.align || '') === value ? 'selected' : ''}>${name}</option>`).join('')}
        </select></label>
      </fieldset>` : ''}
      ${node.matches('img') ? `<fieldset><legend>${t('الصورة', 'Image')}</legend>
        ${input('source', t('رابط الصورة', 'Image address'), entry.source, 'text', address)}
        ${input('alt', t('وصف الصورة', 'Alternative text'), entry.alt?.[language] ?? node.alt)}
      </fieldset>` : ''}
      ${node.matches('a[href]') ? input('link', t('وجهة الرابط', 'Link destination'), entry.link, 'text', address) : ''}
      <fieldset>
        <legend>${t('الشكل', 'Appearance')}</legend>
        <div class="visual-fields-grid">
          ${input('color', t('لون النص', 'Text color'), entry.color, 'text', '#4b5a3c')}
          ${input('background', t('لون الخلفية', 'Background'), entry.background, 'text', '#e3d8c5')}
          ${input('radius', t('استدارة الزوايا', 'Corner radius'), entry.radius, 'number', auto)}
        </div>
      </fieldset>
      <button type="button" data-visual-action="reset">${t('استرجاع شكل العنصر الأصلي', 'Reset this element')}</button>`;
    updateStatus();
  }

  function select(item, refresh = true) {
    selected?.node.removeAttribute('data-visual-selection');
    selected = item;
    selected?.node.setAttribute('data-visual-selection', '');
    if (refresh) renderInspector();
  }

  function storeField(control) {
    if (!selected) return;
    const field = control.dataset.visualField;
    const { key, node } = selected;
    const next = copy(edits[key]);
    const value = control.value;
    if (['x', 'y', 'width', 'height', 'font'].includes(field)) {
      const device = engine.device();
      next[device] ||= {};
      if (value === '') delete next[device][field];
      else next[device][field] = Number(value);
    } else if (field === 'text' || field === 'alt') {
      next[field] = { ...next[field], [language]: value };
    } else {
      if ((field === 'source' || field === 'link') && value && !engine.address(value, field === 'source' ? 'image' : 'link')) {
        updateStatus(t('استخدم رابط HTTPS أو مسار داخل الموقع.', 'Use an HTTPS address or a path on this site.'));
        return;
      }
      if (['color', 'background'].includes(field) && value && !/^#[0-9a-f]{6}$/i.test(value)) return;
      if (value === '') delete next[field];
      else next[field] = field === 'radius' ? Number(value) : value;
    }
    engine.change(key, engine.normalize({ [key]: next })[key], node);
    updateStatus();
  }

  tools.addEventListener('focusin', event => {
    if (selected && event.target.matches('[data-visual-field]')) focusEdit = { key: selected.key, before: copy(edits[selected.key]) };
  });
  tools.addEventListener('input', event => {
    if (event.target.matches('[data-visual-field]') && !['source', 'link'].includes(event.target.dataset.visualField)) storeField(event.target);
  });
  function finishField(event) {
    if (!event.target.matches('[data-visual-field]') || !selected) return;
    storeField(event.target);
    if (focusEdit?.key === selected.key) remember(focusEdit.key, focusEdit.before);
    focusEdit = null;
    undo.disabled = !undoStack.length;
  }
  tools.addEventListener('change', finishField);
  tools.addEventListener('focusout', finishField);

  tools.addEventListener('click', event => {
    const button = event.target.closest('[data-visual-action]');
    if (!button) return;
    switch (button.dataset.visualAction) {
      case 'toggle':
        inspector.hidden = !inspector.hidden;
        button.setAttribute('aria-expanded', String(!inspector.hidden));
        return;
      case 'parent': {
        const parent = engine.find(selected?.node.parentElement);
        if (parent) select(parent);
        return;
      }
      case 'reset':
        if (!selected) return;
        const original = copy(edits[selected.key]);
        engine.change(selected.key, null, selected.node);
        remember(selected.key, original);
        renderInspector();
        return;
      case 'undo': {
        const previous = undoStack.pop();
        if (!previous) return;
        engine.change(previous.key, previous.before, selected?.key === previous.key ? selected.node : null);
        renderInspector();
        return;
      }
      case 'save':
        try {
          if (!store.saveVisualDraft(preview.token, page, edits)) throw new Error('Expired');
          saved = JSON.stringify(edits);
          updateStatus(t('اتحفظت في المسودة. ارجع لتبويب الإدارة للنشر.', 'Saved to the draft. Return to the admin tab to publish.'));
        } catch {
          updateStatus(t('تعذر الحفظ. خليك في التبويب لحد ما تتأكد من تخزين المتصفح.', 'Could not save. Keep this tab open and check browser storage.'));
        }
    }
  });

  const outsideTools = event => !event.target.closest?.('[data-visual-tools]');
  window.addEventListener('pointerdown', event => {
    if (!outsideTools(event) || event.button !== 0) return;
    const item = engine.find(event.target);
    if (!item) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (document.activeElement?.closest('[data-visual-tools]')) document.activeElement.blur();
    select(item);
    const device = engine.device();
    const before = copy(edits[item.key]);
    const position = before[device] || {};
    drag = { item, before, pointer: event.pointerId, device, x: event.clientX, y: event.clientY, left: position.x || 0, top: position.y || 0, moved: false };
    try { item.node.setPointerCapture(event.pointerId); } catch { /* The window still receives pointer events. */ }
  }, true);

  window.addEventListener('pointermove', event => {
    if (!drag || drag.pointer !== event.pointerId) {
      const node = outsideTools(event) ? engine.find(event.target)?.node : null;
      if (node !== hovered) {
        hovered?.removeAttribute('data-visual-hover');
        hovered = node;
        hovered?.setAttribute('data-visual-hover', '');
      }
      return;
    }
    const x = event.clientX - drag.x;
    const y = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(x, y) < 4) return;
    drag.moved = true;
    const next = copy(drag.before);
    next[drag.device] = { ...next[drag.device], x: Math.round(drag.left + x), y: Math.round(drag.top + y) };
    engine.change(drag.item.key, engine.normalize({ [drag.item.key]: next })[drag.item.key], drag.item.node);
  }, true);

  function finishDrag(event, cancelled = false) {
    if (!drag || drag.pointer !== event.pointerId) return;
    const { item, before, moved } = drag;
    drag = null;
    if (cancelled) engine.change(item.key, before, item.node);
    else if (moved) remember(item.key, before);
    if (moved) renderInspector();
  }

  window.addEventListener('pointerup', finishDrag, true);
  window.addEventListener('pointercancel', event => finishDrag(event, true), true);
  window.addEventListener('click', event => {
    if (!outsideTools(event)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
  window.addEventListener('dblclick', event => {
    if (outsideTools(event) && selected && engine.textNode(selected.node)) {
      inspector.hidden = false;
      tools.querySelector('[data-visual-action="toggle"]').setAttribute('aria-expanded', 'true');
      const text = fields.querySelector('[data-visual-field="text"]');
      text?.focus();
      text?.select();
    }
  }, true);
  window.addEventListener('submit', event => {
    if (outsideTools(event)) event.preventDefault();
  }, true);
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape' && selected) select(null);
  });
  window.addEventListener('beforeunload', event => { if (dirty()) event.preventDefault(); });
  matchMedia('(max-width: 720px)').addEventListener('change', renderInspector);
  renderInspector();
})();
