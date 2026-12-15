// Customer reviews with photos and video: the homepage "what customers say" rail and the full-screen viewer.
// Product pages use window.RoohReviewMedia to add thumbnails to their own review cards.
(function () {
  'use strict';

  const BUCKET = `${SUPABASE_URL}/storage/v1/object/public/review-media/`;
  const TEXT = {
    ar: { title: 'آراء <em>عملائنا</em>', sub: 'رسايل وصور بعتها عملاء رُوح بعد ما الأوردر وصلهم', open: 'افتح الصورة', video: 'فيديو', shot: 'رسالة من عميل',
      close: 'إغلاق', prev: 'السابق', next: 'التالي', of: (i, n) => `${i} من ${n}` },
    en: { title: 'What our <em>customers say</em>', sub: 'Messages and photos Rou7 customers sent after their order arrived', open: 'Open photo', video: 'Video', shot: 'A message from a customer',
      close: 'Close', prev: 'Previous', next: 'Next', of: (i, n) => `${i} of ${n}` },
  };
  const lang = () => (document.documentElement.lang === 'en' ? 'en' : 'ar');
  const t = () => TEXT[lang()];
  // Files the admin ships with the site start with "/"; customer uploads live in the review-media bucket.
  const url = path => (String(path).startsWith('/') ? path : BUCKET + String(path).split('/').map(encodeURIComponent).join('/'));
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };

  function mediaNode(item, { controls = false, alt = '' } = {}) {
    if (item.type === 'video') {
      const v = el('video');
      v.src = url(item.path);
      v.preload = 'metadata';
      v.playsInline = true;
      v.muted = !controls;
      v.controls = controls;
      return v;
    }
    const img = el('img');
    img.src = url(item.path);
    img.alt = alt;
    img.loading = 'lazy';
    img.decoding = 'async';
    return img;
  }

  // One shared viewer: a list of {path, type, alt}, opened at an index.
  let dialog, stage, counter, items = [], index = 0;
  function buildViewer() {
    dialog = el('dialog', 'review-viewer');
    const close = el('button', 'review-viewer-close', '×');
    close.type = 'button';
    close.addEventListener('click', () => dialog.close());
    const prev = el('button', 'review-viewer-nav prev', '‹');
    const next = el('button', 'review-viewer-nav next', '›');
    prev.type = next.type = 'button';
    prev.addEventListener('click', () => show(index - 1));
    next.addEventListener('click', () => show(index + 1));
    stage = el('div', 'review-viewer-stage');
    counter = el('p', 'review-viewer-count');
    dialog.append(close, prev, stage, next, counter);
    dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });
    dialog.addEventListener('close', () => stage.replaceChildren());
    dialog.addEventListener('keydown', e => {
      const rtl = document.documentElement.dir === 'rtl';
      if (e.key === 'ArrowLeft') show(index + (rtl ? 1 : -1));
      if (e.key === 'ArrowRight') show(index + (rtl ? -1 : 1));
    });
    document.body.appendChild(dialog);
  }
  function show(i) {
    index = (i + items.length) % items.length;
    const item = items[index];
    stage.replaceChildren(mediaNode(item, { controls: true, alt: item.alt || '' }));
    stage.scrollTop = 0;
    const many = items.length > 1;
    dialog.querySelectorAll('.review-viewer-nav').forEach(b => { b.hidden = !many; });
    counter.textContent = many ? t().of(index + 1, items.length) : '';
    const tx = t();
    dialog.querySelector('.review-viewer-close').setAttribute('aria-label', tx.close);
    dialog.querySelector('.prev').setAttribute('aria-label', tx.prev);
    dialog.querySelector('.next').setAttribute('aria-label', tx.next);
  }
  function open(list, at = 0) {
    if (!list.length) return;
    if (!dialog) buildViewer();
    items = list;
    show(at);
    if (!dialog.open) dialog.showModal();
  }

  // Small square thumbnails under a review on the product page.
  function thumbs(media, alt) {
    const list = (Array.isArray(media) ? media : []).filter(m => m && m.path).map(m => ({ ...m, alt: alt || t().shot }));
    if (!list.length) return null;
    const row = el('div', 'review-thumbs');
    list.forEach((m, i) => {
      const b = el('button', `review-thumb${m.type === 'video' ? ' is-video' : ''}`);
      b.type = 'button';
      b.setAttribute('aria-label', m.type === 'video' ? t().video : t().open);
      b.append(mediaNode(m, { alt: '' }));
      b.addEventListener('click', () => open(list, i));
      row.append(b);
    });
    return row;
  }

  // Homepage rail. Short message screenshots share one card, stacked, so no card is mostly empty.
  // A tall shot, a video, a shot of unknown size or one linked to a perfume gets a card of its own.
  // An open stack keeps taking later short shots, so a lone short shot does not leave a near-empty card.
  const CARD_RATIO = 4 / 3;
  function pack(entries) {
    const groups = [];
    let stack = null, used = 0;
    for (const e of entries) {
      const short = e.ratio > 0 && e.ratio < 1 && !e.linked && e.media[0].type !== 'video';
      if (!short) { groups.push([e]); continue; }
      if (stack && used + e.ratio + 0.05 <= CARD_RATIO) { stack.push(e); used += e.ratio + 0.05; continue; }
      stack = [e]; used = e.ratio; groups.push(stack);
    }
    return groups;
  }
  let reviews = null;
  function renderRail() {
    const section = document.querySelector('[data-store-section="customer-reviews"]');
    if (!section || !reviews) return;
    const tx = t();
    section.querySelector('#customerReviewsTitle').innerHTML = tx.title;
    section.querySelector('#customerReviewsSub').textContent = tx.sub;
    // Every photo of every review, in order, so the viewer can step through all of them.
    const all = [];
    const entries = reviews.map(r => {
      const media = (r.media || []).filter(m => m && m.path);
      all.push(...media.map(m => ({ ...m, alt: r.body || t().shot })));
      return { r, media, at: all.length - media.length, ratio: Number(media[0].h) / Number(media[0].w), linked: !!r.product_id };
    });
    section.querySelector('#customerReviewsRail').replaceChildren(...pack(entries).map(group => {
      const card = el('article', `store-review-card${group.length > 1 ? ' is-stack' : ''}`);
      const frame = el('div', 'store-review-frame');
      for (const e of group) {
        const shot = el('button', `store-review-shot${e.media[0].type === 'video' ? ' is-video' : ''}`);
        shot.type = 'button';
        shot.setAttribute('aria-label', e.r.body ? `${tx.open}: ${e.r.body}` : tx.open);
        shot.append(mediaNode(e.media[0], { alt: '' }));
        shot.addEventListener('click', () => open(all, e.at));
        frame.append(shot);
      }
      card.append(frame);
      const r = group[0].r;
      if (group.length === 1 && (r.product_id || group[0].media.length > 1)) {
        const meta = el('div', 'store-review-meta');
        if (r.product_id) {
          const a = el('a', 'store-review-product', lang() === 'en' && r.product_latin ? r.product_latin : r.product_name);
          a.href = `/perfume/${encodeURIComponent(r.product_id)}`;
          meta.append(a);
        }
        if (group[0].media.length > 1) meta.append(el('span', 'store-review-more', `+${group[0].media.length - 1}`));
        card.append(meta);
      }
      return card;
    }));
    section.toggleAttribute('data-empty', !reviews.length);
    // Menu links to this rail only make sense while it shows something.
    for (const a of document.querySelectorAll('a[href$="#customerReviews"]')) a.hidden = !reviews.length;
  }
  // Sections above the rail size themselves only as they come into view, so one jump lands short.
  // Scroll, then line up again after they settle. Also used when another page links here, since the rail renders late.
  let jumped = false;
  function goToRail() {
    const section = document.querySelector('#customerReviews');
    if (!section || !section.getClientRects().length) return false;
    const align = () => section.scrollIntoView({ block: 'start' });
    align();
    setTimeout(align, 700);
    setTimeout(align, 1400);
    return true;
  }
  document.addEventListener('click', e => {
    const a = e.target.closest('a[href$="#customerReviews"]');
    if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey) return;
    const section = document.querySelector('#customerReviews');
    if (!section || !section.getClientRects().length) return; // not on this page: let the link load the homepage
    e.preventDefault();
    history.replaceState(null, '', '#customerReviews');
    goToRail();
  });
  async function loadRail() {
    if (!document.querySelector('[data-store-section="customer-reviews"]')) return;
    try {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/get_store_reviews`, {
        method: 'POST',
        headers: { apikey: SUPABASE_ANON, Authorization: `Bearer ${SUPABASE_ANON}`, 'Content-Type': 'application/json' },
        body: '{}',
      });
      const data = res.ok ? await res.json() : [];
      reviews = (Array.isArray(data) ? data : []).filter(r => Array.isArray(r.media) && r.media.some(m => m && m.path));
    } catch (_) { reviews = []; }
    renderRail();
    if (!jumped && location.hash === '#customerReviews') jumped = goToRail();
  }

  new MutationObserver(renderRail).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  window.RoohReviewMedia = { url, open, thumbs, pack };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', loadRail);
  else loadRail();
})();
