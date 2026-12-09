// "Fill from a link" for the product and brand forms: /api/link-import reads the page,
// and each picture the admin picks is copied into our storage (never kept as the other site's link).
(function (root) {
  'use strict';
  const { h, auth, uploadImage, toast } = root.RoohAdmin;

  const ERRORS = {
    BAD_URL: 'الرابط ده مش رابط صفحة عامة على الإنترنت.',
    BLOCKED: 'الموقع ده رافض حد يقرا صفحته من بره. جرّب رابط تاني.',
    UNREACHABLE: 'الموقع مش بيرد. اتأكد من الرابط وجرّب تاني.',
    NOT_FOUND: 'الموقع ده مش موجود.',
    NOTHING_FOUND: 'ما لقيناش بيانات في الصفحة دي. لينكات إنستجرام وفيسبوك غالبًا مقفولة، جرّب لينك المنتج من موقع.',
    TOO_LARGE: 'الصفحة أو الصورة أكبر من المسموح.',
    NOT_AN_IMAGE: 'الرابط ده مش صورة.',
    ADMIN_REQUIRED: 'السحب من اللينكات للأدمن بس.',
  };

  async function call(body) {
    const headers = await auth.getAuthHeaders({ 'Content-Type': 'application/json' });
    const res = await fetch('/api/link-import', { method: 'POST', cache: 'no-store', headers, body: JSON.stringify(body) });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(ERRORS[data.code] || `السحب ما نجحش (${data.code || res.status}).`);
    }
    return res;
  }

  const read = async url => (await call({ action: 'page', url })).json();

  async function copyImage(url, prefix) {
    const blob = await (await call({ action: 'image', url })).blob();
    const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' }[blob.type] || 'jpg';
    return uploadImage(new File([blob], `link-${Date.now()}.${ext}`, { type: blob.type }), prefix);
  }

  // A link field and a button; onResult gets the page data, and the found pictures are shown to pick from.
  function box({ onResult, onPick, hint }) {
    const input = h('input', { type: 'url', dir: 'ltr', placeholder: 'https://… لينك صفحة المنتج', 'aria-label': 'لينك الصفحة' });
    const status = h('p', { class: 'muted small', role: 'status' });
    const pics = h('div', { class: 'link-pics' });
    const go = h('button', { class: 'btn small', type: 'button' }, 'اسحب البيانات');
    async function run() {
      if (!input.value.trim()) { input.focus(); return; }
      go.disabled = true;
      status.textContent = 'بنقرا الصفحة…';
      pics.replaceChildren();
      try {
        const data = await read(input.value.trim());
        const filled = onResult(data);
        status.textContent = filled.length ? `اتملى: ${filled.join('، ')}. راجع قبل ما تحفظ.` : 'الصفحة اتقرت بس ما فيهاش بيانات تنفع.';
        if (data.images?.length && onPick) {
          pics.append(h('span', { class: 'muted small' }, 'دوس على الصورة عشان تتنسخ عندنا وتتضاف:'),
            ...data.images.map(src => {
              const pick = h('button', { type: 'button', class: 'link-pic', title: 'إضافة الصورة دي' }, h('img', { src, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }));
              pick.addEventListener('click', async () => {
                pick.disabled = true;
                try { onPick(await copyImage(src, hint)); pick.classList.add('done'); toast('الصورة اتنسخت واتضافت.'); }
                catch (e) { toast(e.message, 'error'); pick.disabled = false; }
              });
              return pick;
            }));
        }
      } catch (e) {
        status.textContent = e.message;
      } finally {
        go.disabled = false;
      }
    }
    go.addEventListener('click', run);
    input.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); run(); } });
    return h('div', { class: 'stack link-import' }, h('div', { class: 'row-actions' }, input, go), status, pics);
  }

  root.RoohAdmin.linkImport = { read, copyImage, box };
})(window);
