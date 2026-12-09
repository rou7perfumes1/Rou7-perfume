// Welcome offer: a corner card (a bar on phones) that trades a phone number for the shared code WELCOME5.
// The number goes into public.newsletter; the code is saved so checkout puts it in the coupon field by itself.
(() => {
  const CODE = 'WELCOME5';
  const STATE_KEY = 'rou7-welcome';        // { state: 'joined' | 'closed', at: ms }
  const CODE_KEY = 'rou7-welcome-code';    // read by app.js at checkout
  const ORDERED_KEY = 'rou7-ordered';      // set by app.js after an order
  const HIDE_DAYS = 7;
  const DELAY_MS = 8000;

  const TEXT = {
    ar: {
      bar: '5% خصم على أول طلب',
      kicker: 'هدية أول طلب',
      title: 'خصم 5% على أول طلب',
      lead: 'سيب رقمك ونفتحلك كود الخصم.',
      phone: 'رقم الموبايل',
      consent: 'ابعتولي العروض الجديدة على واتساب أو SMS',
      submit: 'افتح الكوبون',
      sending: 'لحظة...',
      invalid: 'اكتب رقم موبايل مصري صحيح، زي 01012345678.',
      failed: 'حصلت مشكلة. جرّب تاني.',
      doneTitle: 'كود الخصم بتاعك',
      copy: 'انسخ',
      copied: 'اتنسخ',
      note: 'بيتطبق لوحده في السلة. لمرة واحدة على رقمك.',
      shop: 'كمّل تسوق',
      close: 'إغلاق',
    },
    en: {
      bar: '5% off your first order',
      kicker: 'First order gift',
      title: '5% off your first order',
      lead: 'Leave your number and we will unlock your code.',
      phone: 'Mobile number',
      consent: 'Send me new offers on WhatsApp or SMS',
      submit: 'Unlock the code',
      sending: 'One moment...',
      invalid: 'Enter a valid Egyptian mobile number, like 01012345678.',
      failed: 'Something went wrong. Please try again.',
      doneTitle: 'Your discount code',
      copy: 'Copy',
      copied: 'Copied',
      note: 'Applied in your cart by itself. Once per phone number.',
      shop: 'Keep shopping',
      close: 'Close',
    },
  };

  const store = {
    get(key) { try { return localStorage.getItem(key); } catch (_) { return null; } },
    set(key, value) { try { localStorage.setItem(key, value); } catch (_) {} },
  };

  // 01012345678, +20 101 234 5678, 00201012345678 and Arabic digits all become 01012345678.
  function normalizePhone(raw) {
    const digits = String(raw || '')
      .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x0660))
      .replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x06F0))
      .replace(/\D/g, '');
    const local = digits.replace(/^(?:0020|20)(1\d{9})$/, '0$1');
    return /^01[0125]\d{8}$/.test(local) ? local : null;
  }

  function shouldShow(now = Date.now()) {
    if (window.top !== window) return false;
    if (store.get(ORDERED_KEY)) return false;
    const page = window.Rou7StoreLayout?.currentPage?.() || 'home';
    if (page === 'checkout') return false;
    let saved = null;
    try { saved = JSON.parse(store.get(STATE_KEY) || 'null'); } catch (_) {}
    if (saved?.state === 'joined') return false;
    if (saved?.state === 'closed' && now - Number(saved.at || 0) < HIDE_DAYS * 864e5) return false;
    return true;
  }

  const lang = () => (document.documentElement.lang === 'en' ? 'en' : 'ar');
  const t = key => TEXT[lang()][key];

  function el(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'text') node.textContent = v;
      else if (v !== false && v != null) node.setAttribute(k, v === true ? '' : v);
    }
    node.append(...children);
    return node;
  }

  const WHATSAPP_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6a2.7 2.7 0 0 0 1.8-1.2 2.2 2.2 0 0 0 .1-1.3c0-.1-.2-.2-.4-.3Z"/></svg>';

  function mount() {
    const root = el('aside', { class: 'welcome-offer', 'data-state': 'bar', 'aria-label': t('title') });
    const bar = el('button', { type: 'button', class: 'welcome-offer-bar' });
    const card = el('div', { class: 'welcome-offer-card', role: 'dialog', 'aria-labelledby': 'welcomeOfferTitle' });
    root.append(bar, card);
    let step = 'form';
    let phoneValue = '';
    let consentValue = false;
    let error = '';
    let busy = false;

    const close = () => {
      store.set(STATE_KEY, JSON.stringify({ state: step === 'done' ? 'joined' : 'closed', at: Date.now() }));
      root.remove();
      langWatch.disconnect();
    };

    async function submit(event) {
      event.preventDefault();
      if (busy) return;
      const phone = normalizePhone(phoneValue);
      if (!phone) { error = t('invalid'); render(); card.querySelector('input[type="tel"]')?.focus(); return; }
      busy = true; error = ''; render();
      try {
        await supaFetch('newsletter', {
          method: 'POST',
          body: { phone, offers_consent: consentValue, source: location.pathname.slice(0, 200) },
          returnRepresentation: false,
        });
      } catch (err) {
        // A number already signed up still gets the code.
        if (!/23505|duplicate/i.test(err?.message || '')) {
          busy = false; error = t('failed'); render(); return;
        }
      }
      busy = false;
      step = 'done';
      store.set(CODE_KEY, CODE);
      store.set(STATE_KEY, JSON.stringify({ state: 'joined', at: Date.now() }));
      render();
      card.querySelector('.welcome-offer-code button')?.focus();
    }

    function render() {
      root.setAttribute('aria-label', t('title'));
      bar.replaceChildren(el('span', { class: 'welcome-offer-dot', 'aria-hidden': 'true' }), t('bar'));
      const closeBtn = el('button', { type: 'button', class: 'welcome-offer-close', 'aria-label': t('close'), text: '×' });
      closeBtn.addEventListener('click', close);
      const head = el('div', { class: 'welcome-offer-head' },
        el('p', { class: 'welcome-offer-kicker', text: t('kicker') }),
        el('h2', { id: 'welcomeOfferTitle', text: step === 'done' ? t('doneTitle') : t('title') }));

      if (step === 'form') {
        const input = el('input', { type: 'tel', inputmode: 'tel', autocomplete: 'tel', dir: 'ltr', maxlength: '20', placeholder: '01X XXXX XXXX', 'aria-invalid': error ? 'true' : false, 'aria-describedby': error ? 'welcomeOfferError' : false });
        input.value = phoneValue;
        input.addEventListener('input', () => { phoneValue = input.value; });
        const field = el('label', { class: 'welcome-offer-field' },
          el('span', { class: 'welcome-offer-label', text: t('phone') }),
          el('span', { class: 'welcome-offer-input' }, input));
        field.querySelector('.welcome-offer-input').insertAdjacentHTML('afterbegin', WHATSAPP_ICON);
        const box = el('input', { type: 'checkbox' });
        box.checked = consentValue;
        box.addEventListener('change', () => { consentValue = box.checked; });
        const consent = el('label', { class: 'welcome-offer-consent' }, box, el('span', { text: t('consent') }));
        const button = el('button', { type: 'submit', class: 'button button-primary welcome-offer-submit', disabled: busy, text: busy ? t('sending') : t('submit') });
        const form = el('form', { novalidate: true }, field, consent,
          error ? el('p', { class: 'welcome-offer-error', id: 'welcomeOfferError', role: 'alert', text: error }) : '',
          button);
        form.addEventListener('submit', submit);
        card.replaceChildren(closeBtn, head, el('p', { class: 'welcome-offer-lead', text: t('lead') }), form);
      } else {
        const copyBtn = el('button', { type: 'button', text: t('copy') });
        copyBtn.addEventListener('click', async () => {
          try { await navigator.clipboard.writeText(CODE); copyBtn.textContent = t('copied'); } catch (_) {}
        });
        const shop = el('button', { type: 'button', class: 'button button-primary welcome-offer-submit', text: t('shop') });
        shop.addEventListener('click', close);
        card.replaceChildren(closeBtn, head,
          el('div', { class: 'welcome-offer-code' }, el('strong', { dir: 'ltr', text: CODE }), copyBtn),
          el('p', { class: 'welcome-offer-note', text: t('note') }),
          shop);
      }
    }

    bar.addEventListener('click', () => { root.dataset.state = 'open'; card.querySelector('input, button')?.focus(); });
    root.addEventListener('keydown', event => { if (event.key === 'Escape') close(); });
    const langWatch = new MutationObserver(render);
    langWatch.observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });

    render();
    document.body.append(root);
    // Desktop opens the card; phones show the bar until it is tapped.
    root.dataset.state = matchMedia('(max-width: 600px)').matches ? 'bar' : 'open';
  }

  function start() {
    if (!shouldShow()) return;
    let done = false;
    const go = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      removeEventListener('scroll', onScroll);
      if (shouldShow()) mount();
    };
    const onScroll = () => {
      const max = document.documentElement.scrollHeight - innerHeight;
      if (max > 0 && scrollY / max >= 0.5) go();
    };
    const timer = setTimeout(go, DELAY_MS);
    addEventListener('scroll', onScroll, { passive: true });
  }

  const api = { normalizePhone, shouldShow, CODE, CODE_KEY, ORDERED_KEY, STATE_KEY };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }
  window.RoohWelcomeOffer = api;
  if (document.body) start();
  else document.addEventListener('DOMContentLoaded', start);
})();
