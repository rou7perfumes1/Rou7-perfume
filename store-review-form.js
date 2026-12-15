// "Write a review" under the reviews on the home, /reviews and perfume pages.
// While the store setting guest_reviews_open is on, anyone can send stars and words here (submit_guest_review);
// the review waits for the admin. Otherwise, and for photos, the link goes to the customer's orders in their account.
(function () {
  'use strict';

  const TEXT = {
    ar: {
      accountProduct: 'اشتريت العطر ده؟ قيّمه من طلباتك بعد ما يوصلك.',
      accountStore: 'اشتريت من رُوح؟ قيّم العطر من طلباتك بعد ما يوصلك.',
      openProduct: 'جرّبت العطر ده؟ قولنا رأيك.',
      openStore: 'جرّبت عطر من رُوح؟ قولنا رأيك.',
      write: 'اكتب رأيك',
      perfume: 'العطر',
      pick: 'اختار العطر',
      loading: 'جارٍ تحميل العطور…',
      name: 'اسمك',
      namePlaceholder: 'مثلًا: سارة',
      rating: 'تقييمك',
      stars: n => `${n} من ٥`,
      body: 'رأيك (اختياري)',
      send: 'ابعت رأيك',
      sending: 'جارٍ الإرسال…',
      cancel: 'إلغاء',
      account: 'عندك حساب؟ قيّم من طلباتك وضيف صور أو فيديو',
      thanks: 'شكرًا! رأيك وصلنا وهيظهر بعد المراجعة.',
      invalid: 'اكتب اسمك (حرفين على الأقل)، ومن غير لينكات.',
      pickError: 'اختار العطر الأول.',
      limited: 'بعت آراء كتير في وقت قصير. جرّب تاني بعد ساعة.',
      closed: 'كتابة الآراء من غير حساب اتقفلت. قيّم من طلباتك في حسابك.',
      failed: 'رأيك ما اتبعتش. جرّب تاني.',
    },
    en: {
      accountProduct: 'Bought this perfume? Rate it from your orders once it arrives.',
      accountStore: 'Bought from Rou7? Rate your perfume from your orders once it arrives.',
      openProduct: 'Tried this perfume? Tell us what you think.',
      openStore: 'Tried a Rou7 perfume? Tell us what you think.',
      write: 'Write a review',
      perfume: 'Perfume',
      pick: 'Choose the perfume',
      loading: 'Loading perfumes…',
      name: 'Your name',
      namePlaceholder: 'e.g. Sara',
      rating: 'Your rating',
      stars: n => `${n} of 5`,
      body: 'Your review (optional)',
      send: 'Send review',
      sending: 'Sending…',
      cancel: 'Cancel',
      account: 'Have an account? Review from your orders and add photos or video',
      thanks: 'Thank you! Your review reached us and shows after a check.',
      invalid: 'Write your name (2 letters or more), with no links.',
      pickError: 'Choose the perfume first.',
      limited: 'Too many reviews in a short time. Try again in an hour.',
      closed: 'Reviews without an account are closed. Review from your orders in your account.',
      failed: 'Your review was not sent. Try again.',
    },
  };
  const lang = () => (document.documentElement.lang === 'en' ? 'en' : 'ar');
  const t = () => TEXT[lang()];
  const el = (tag, attrs = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v === false || v == null) continue;
      if (k === 'class') n.className = v; else if (k === 'text') n.textContent = v; else n.setAttribute(k, v === true ? '' : v);
    }
    n.append(...kids.flat().filter(k => k != null));
    return n;
  };

  let open = false;          // guest reviews allowed right now
  let catalog = null;        // perfumes for the picker on the home and /reviews pages
  const state = new WeakMap(); // cta box -> { form open, sent message }

  async function rpc(name, body) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: { apikey: SUPABASE_ANON, Authorization: `Bearer ${SUPABASE_ANON}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(String(data?.message || 'FAILED'));
    return data;
  }

  async function loadCatalog(select) {
    if (!catalog) {
      try {
        const list = await window.RoohPrivacy.fetchPublicCatalog(SUPABASE_URL, SUPABASE_ANON, { inStockOnly: false });
        catalog = list.filter(p => p && p.id && !String(p.name || '').startsWith('__system'))
          .map(p => ({ id: p.id, name: lang() === 'en' && p.latin ? p.latin : p.name }));
      } catch (_) { catalog = []; }
    }
    select.replaceChildren(el('option', { value: '', text: t().pick }), ...catalog.map(p => el('option', { value: p.id, text: p.name })));
    select.disabled = false;
  }

  function buildForm(box, kind) {
    const tx = t();
    const uid = Math.random().toString(36).slice(2, 8);
    const picker = kind === 'store' ? el('select', { id: `rv-p-${uid}`, required: true, disabled: true }, el('option', { value: '', text: tx.loading })) : null;
    const name = el('input', { id: `rv-n-${uid}`, maxlength: '40', autocomplete: 'given-name', required: true, placeholder: tx.namePlaceholder });
    let rating = 5;
    const stars = el('fieldset', { class: 'review-form-stars' }, el('legend', { text: tx.rating }),
      [1, 2, 3, 4, 5].map(n => {
        const input = el('input', { type: 'radio', name: `rv-s-${uid}`, value: String(n), 'aria-label': tx.stars(n), checked: n === 5 });
        input.addEventListener('change', () => { rating = n; });
        return el('label', {}, input, el('span', { 'aria-hidden': 'true', text: '★' }));
      }));
    const body = el('textarea', { id: `rv-b-${uid}`, rows: '3', maxlength: '1000' });
    const message = el('p', { class: 'review-form-message', role: 'status' });
    const send = el('button', { class: 'button button-primary', type: 'submit', text: tx.send });
    const cancel = el('button', { class: 'button button-outline', type: 'button', text: tx.cancel });
    const form = el('form', { class: 'review-form', novalidate: true },
      picker ? el('label', { for: picker.id, text: tx.perfume }) : null, picker,
      el('label', { for: name.id, text: tx.name }), name,
      stars,
      el('label', { for: body.id, text: tx.body }), body,
      message,
      el('div', { class: 'review-form-actions' }, send, cancel),
      el('a', { class: 'review-form-account', href: '/account.html#orders', text: tx.account }));
    if (picker) loadCatalog(picker);
    cancel.addEventListener('click', () => { state.set(box, {}); render(box); });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const productId = picker ? picker.value : box.closest('[data-product-id]')?.dataset.productId;
      if (!productId) { message.textContent = tx.pickError; return; }
      const author = name.value.trim();
      if (author.length < 2 || /https?:|www\./i.test(author + body.value)) { message.textContent = tx.invalid; name.focus(); return; }
      send.disabled = true;
      send.textContent = tx.sending;
      message.textContent = '';
      try {
        await rpc('submit_guest_review', { p_product_id: productId, p_name: author, p_rating: rating, p_body: body.value.trim() });
        state.set(box, { sent: true });
        render(box);
      } catch (e) {
        const code = String(e.message);
        if (code.includes('REVIEWS_CLOSED')) { open = false; state.set(box, { note: 'closed' }); render(box); return; }
        message.textContent = code.includes('RATE_LIMITED') ? tx.limited : code.includes('INVALID_REVIEW') ? tx.invalid : tx.failed;
        send.disabled = false;
        send.textContent = tx.send;
      }
    });
    return form;
  }

  // One cta box: the account link (closed), the write button, the form, or the thank-you note.
  function render(box) {
    const tx = t();
    const kind = box.dataset.reviewCta === 'product' ? 'product' : 'store';
    const s = state.get(box) || {};
    const text = box.querySelector('p');
    const link = box.querySelector('a.button');
    box.querySelector('.review-form')?.remove();
    box.querySelector('[data-review-write]')?.remove();
    box.classList.toggle('is-writing', Boolean(s.writing));
    if (!open || s.note === 'closed') {
      text.textContent = s.note === 'closed' ? tx.closed : kind === 'product' ? tx.accountProduct : tx.accountStore;
      link.hidden = false;
      link.textContent = tx.write;
      return;
    }
    link.hidden = true;
    if (s.sent) { text.textContent = tx.thanks; return; }
    text.textContent = kind === 'product' ? tx.openProduct : tx.openStore;
    if (s.writing) {
      const form = buildForm(box, kind);
      box.append(form);
      form.querySelector('select, input').focus({ preventScroll: true });
      return;
    }
    const write = el('button', { class: 'button button-outline', type: 'button', 'data-review-write': true, text: tx.write });
    write.addEventListener('click', () => { state.set(box, { writing: true }); render(box); });
    box.append(write);
  }

  const renderAll = () => document.querySelectorAll('[data-review-cta]').forEach(render);

  async function start() {
    if (!document.querySelector('[data-review-cta]')) return;
    try {
      const config = await window.RoohPrivacy.fetchPublicConfig(SUPABASE_URL, SUPABASE_ANON, '__system_announcements__');
      open = config?.guest_reviews_open === true;
    } catch (_) { open = false; }
    renderAll();
    // The language toggle rewrites the page text: follow it, unless someone is typing a review.
    new MutationObserver(() => document.querySelectorAll('[data-review-cta]').forEach(box => {
      if (!(state.get(box) || {}).writing) render(box);
    })).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
