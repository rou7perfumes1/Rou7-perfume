// ============================================================================
// ROU7 PERFUME — Tessel Admin Visual & Motion Controller (admin-tessel.js)
// Preserves strict CSP (no eval/inline), RTL/LTR i18n, and XSS-safe DOM updates.
// ============================================================================
(() => {
  'use strict';

  const RING_CIRCUMFERENCE = 2 * Math.PI * 27; // 169.646
  const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';

  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let currentView = 'overview';
  let currentLang = document.documentElement.lang === 'en' ? 'en' : 'ar';
  let workloadMode = 'orders';
  let selectedDayIndex = -1;
  let lastSnapshot = {
    orders: [],
    products: [],
    customers: [],
    messages: [],
    campaign: {},
    lang: currentLang,
    authenticated: false,
    moneyFn: null,
    arabicNumFn: null,
    unpackDetailsFn: null,
  };

  const countAnimations = new WeakMap();
  const countLastValues = new WeakMap();

  function toWesternDigits(str) {
    return String(str || '').replace(/[٠-٩]/g, d => String(AR_DIGITS.indexOf(d)));
  }

  function toArabicDigits(str) {
    return String(str).replace(/[0-9]/g, d => AR_DIGITS[Number(d)]);
  }

  function formatCount(val, isAr, useArabicDigits = true) {
    const rounded = Math.round(val);
    const formatted = rounded.toLocaleString('en-US');
    return isAr && useArabicDigits ? toArabicDigits(formatted) : formatted;
  }

  function sanitizeImageUrl(url) {
    const raw = String(url || '').trim();
    if (!raw) return 'assets/products/nude-coral-png.webp';
    if (/^(https:\/\/|assets\/|\/assets\/)/i.test(raw)) return raw;
    return 'assets/products/nude-coral-png.webp';
  }

  function getSideLinkLabel(link) {
    if (!link) return '';
    let text = '';
    for (const node of Array.from(link.childNodes)) {
      if (node.nodeType === 3) text += node.textContent;
    }
    return text.replace(/\s+/g, ' ').trim();
  }

  function syncRailTooltips() {
    document.querySelectorAll('.admin-sidebar .side-link').forEach(link => {
      const label = getSideLinkLabel(link);
      if (label) link.dataset.tesselLabel = label;
    });
  }

  function mirrorBadges() {
    const orderBadge = document.getElementById('orderBadge');
    const dockOrderCount = document.getElementById('tesselDockOrderCount');
    if (orderBadge && dockOrderCount) {
      dockOrderCount.textContent = orderBadge.textContent || '٠';
    }
  }

  function spawnRipple(targetEl, event) {
    if (!targetEl || prefersReducedMotion) return;
    const rect = targetEl.getBoundingClientRect();
    const x = event?.clientX ? event.clientX - rect.left : rect.width / 2;
    const y = event?.clientY ? event.clientY - rect.top : rect.height / 2;
    const ripple = document.createElement('span');
    ripple.className = 'tessel-ripple';
    ripple.style.left = `${x}px`;
    ripple.style.top = `${y}px`;
    targetEl.appendChild(ripple);
    setTimeout(() => ripple.remove(), 580);
  }

  // ── Masked Letter / Word Stagger Reveal on Top Display Heading ────────────
  function animateTopTitle(text) {
    const titleEl = document.getElementById('adminTopTitle');
    if (!titleEl) return;
    const label = String(text || titleEl.textContent || '').trim();
    if (!label) return;

    if (prefersReducedMotion) {
      titleEl.textContent = label;
      return;
    }

    const hasArabic = /[\u0600-\u06FF]/.test(label);
    const frag = document.createDocumentFragment();

    if (hasArabic) {
      // Split strictly by words so Arabic cursive ligatures never break
      const parts = label.split(/(\s+)/);
      let wordIdx = 0;
      for (const part of parts) {
        if (!part) continue;
        if (/^\s+$/.test(part)) {
          frag.appendChild(document.createTextNode(' '));
          continue;
        }
        const mask = document.createElement('span');
        mask.className = 'tessel-title-mask';
        const span = document.createElement('span');
        span.className = 'tessel-title-token';
        span.textContent = part;
        span.style.setProperty('--tessel-char-delay', `${wordIdx * 55}ms`);
        mask.appendChild(span);
        frag.appendChild(mask);
        wordIdx += 1;
      }
    } else {
      // Split per glyph in English for authentic Tessel display stagger
      const chars = Array.from(label);
      chars.forEach((ch, idx) => {
        if (ch === ' ') {
          frag.appendChild(document.createTextNode(' '));
          return;
        }
        const mask = document.createElement('span');
        mask.className = 'tessel-title-mask';
        const span = document.createElement('span');
        span.className = 'tessel-title-token';
        span.textContent = ch;
        span.style.setProperty('--tessel-char-delay', `${idx * 22}ms`);
        mask.appendChild(span);
        frag.appendChild(mask);
      });
    }

    titleEl.replaceChildren(frag);
  }

  // ── Blur-Dissolve Panel Entrance & Card Stagger ───────────────────────────
  function triggerViewEntrance(viewId) {
    if (prefersReducedMotion) return;

    const targets = viewId === 'overview'
      ? [
          document.getElementById('tesselOverviewStage'),
          document.querySelector('.stats-grid'),
          document.getElementById('tesselBottomBento'),
        ].filter(Boolean)
      : [document.getElementById(viewId)].filter(Boolean);

    targets.forEach(el => {
      el.classList.remove('tessel-view-enter');
      void el.offsetWidth;
      el.classList.add('tessel-view-enter');
    });

    const staggerNodes = [];
    if (viewId === 'overview') {
      document.querySelectorAll('#tesselOverviewStage .tessel-bento-card, .stats-grid .stat-card, #tesselBottomBento .tessel-bento-card')
        .forEach(n => staggerNodes.push(n));
    } else {
      const panel = document.getElementById(viewId);
      if (panel) {
        panel.querySelectorAll('.sales-kpi-card, .inventory-kpi-card, .source-card, .analytics-box, .customer-composer-card, .customer-log-card')
          .forEach(n => staggerNodes.push(n));
      }
    }

    staggerNodes.forEach((node, idx) => {
      node.classList.remove('tessel-stagger-in');
      void node.offsetWidth;
      node.style.setProperty('--tessel-stagger', `${Math.min(idx, 8) * 38}ms`);
      node.classList.add('tessel-stagger-in');
    });
  }

  // ── Smooth Numeric KPI Count-Up ───────────────────────────────────────────
  function parseNumericToken(text) {
    const raw = String(text || '').trim();
    if (!raw || raw === '—') return null;
    const firstIdx = raw.search(/[-0-9٠-٩]/);
    if (firstIdx < 0) return null;
    let lastIdx = -1;
    for (let i = raw.length - 1; i >= firstIdx; i -= 1) {
      if (/[0-9٠-٩]/.test(raw[i])) {
        lastIdx = i;
        break;
      }
    }
    if (lastIdx < firstIdx) return null;

    const numChunk = toWesternDigits(raw.slice(firstIdx, lastIdx + 1))
      .replace(/[٬,\s]/g, '')
      .replace(/٫/g, '.');
    const match = numChunk.match(/^-?\d+(?:\.\d+)?/);
    if (!match) return null;
    const value = Number(match[0]);
    if (!Number.isFinite(value)) return null;

    const hasArabicDigits = /[٠-٩]/.test(raw.slice(firstIdx, lastIdx + 1));
    const prefix = raw.slice(0, firstIdx);
    const suffix = raw.slice(lastIdx + 1);
    const decimals = (match[0].split('.')[1] || '').length;
    return { value, prefix, suffix, hasArabicDigits, decimals, raw };
  }

  function animateNumericElement(el, observer) {
    if (!el || prefersReducedMotion) return;
    const parsed = parseNumericToken(el.textContent);
    if (!parsed) return;

    const prev = countLastValues.has(el) ? countLastValues.get(el) : 0;
    if (prev === parsed.value) return;
    countLastValues.set(el, parsed.value);

    const activeRaf = countAnimations.get(el);
    if (activeRaf) cancelAnimationFrame(activeRaf);

    const startTime = performance.now();
    const duration = 520;
    const startVal = Number.isFinite(prev) ? prev : 0;
    const delta = parsed.value - startVal;

    if (Math.abs(delta) < 0.01) return;

    const writeSafely = text => {
      el.textContent = text;
      observer?.takeRecords?.();
    };

    const tick = now => {
      const progress = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      const current = startVal + delta * eased;
      const numStr = parsed.decimals > 0
        ? current.toFixed(parsed.decimals)
        : Math.round(current).toLocaleString('en-US');
      const localized = parsed.hasArabicDigits ? toArabicDigits(numStr) : numStr;
      writeSafely(`${parsed.prefix}${localized}${parsed.suffix}`);
      if (progress < 1) {
        countAnimations.set(el, requestAnimationFrame(tick));
      } else {
        writeSafely(parsed.raw);
        countAnimations.delete(el);
      }
    };

    countAnimations.set(el, requestAnimationFrame(tick));
  }

  function initCountUpObservers() {
    const KPI_IDS = [
      'statOrders', 'statProducts', 'statTotal', 'statProfit',
      'kpiTotalRevenue', 'kpiNetProfit', 'kpiTotalBottles', 'kpiAvgOrder',
      'invTotalUnits', 'invInStockCount', 'invLowStockCount', 'invOutOfStockCount',
      'kpiTotalViews', 'kpiUniqueVisitors', 'kpiProductViews', 'kpiCompletedOrders',
    ];
    if (typeof MutationObserver === 'undefined') return;
    KPI_IDS.forEach(id => {
      const el = document.getElementById(id);
      if (!el) return;
      const obs = new MutationObserver(() => {
        animateNumericElement(el, obs);
      });
      obs.observe(el, { childList: true, characterData: true, subtree: true });
    });
  }

  // ── Live Overview Studio Bento Rendering ──────────────────────────────────
  function renderWorkloadLollipop(orders, isAr) {
    const wrap = document.getElementById('tesselWorkloadChart');
    const sub = document.getElementById('tesselWorkloadSub');
    if (!wrap) return;

    const days = [];
    const now = new Date();
    const locale = isAr ? 'ar-EG' : 'en-US';
    for (let offset = 6; offset >= 0; offset -= 1) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      const label = new Intl.DateTimeFormat(locale, { weekday: 'narrow' }).format(d);
      days.push({ key, label, count: 0, revenue: 0, isToday: offset === 0 });
    }

    const dayByKey = new Map(days.map(d => [d.key, d]));
    let weekOrders = 0;
    let weekRevenue = 0;

    (orders || []).forEach(o => {
      const dt = o?.created_at ? new Date(o.created_at) : null;
      if (!dt || Number.isNaN(dt.getTime())) return;
      const key = `${dt.getFullYear()}-${dt.getMonth()}-${dt.getDate()}`;
      const slot = dayByKey.get(key);
      if (!slot) return;
      slot.count += 1;
      slot.revenue += Number(o.total || 0);
      weekOrders += 1;
      weekRevenue += Number(o.total || 0);
    });

    const values = days.map(d => (workloadMode === 'revenue' ? d.revenue : d.count));
    const maxVal = Math.max(1, ...values);

    let peakIdx = selectedDayIndex >= 0 && selectedDayIndex < 7 ? selectedDayIndex : -1;
    if (peakIdx < 0) {
      let bestVal = -1;
      values.forEach((v, i) => {
        if (v >= bestVal) {
          bestVal = v;
          peakIdx = i;
        }
      });
      if (bestVal === 0) peakIdx = 6; // Today
    }

    if (sub) {
      const valText = workloadMode === 'revenue'
        ? (isAr ? `${formatCount(weekRevenue, true)} ج.م آخر ٧ أيام` : `${formatCount(weekRevenue, false)} EGP last 7 days`)
        : (isAr ? `${formatCount(weekOrders, true)} طلبات آخر ٧ أيام` : `${weekOrders} orders last 7 days`);
      sub.textContent = valText;
    }

    const frag = document.createDocumentFragment();
    days.forEach((day, idx) => {
      const val = values[idx];
      const heightPct = val > 0 ? Math.max(18, Math.round((val / maxVal) * 86)) : 8;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `tessel-lollipop-col${idx === peakIdx ? ' is-peak' : ''}`;
      btn.setAttribute('aria-label', `${day.label}: ${val}`);

      const track = document.createElement('div');
      track.className = 'tessel-lollipop-track';

      const stem = document.createElement('div');
      stem.className = 'tessel-lollipop-stem';
      stem.style.setProperty('--stem-h', `${heightPct}%`);

      const dot = document.createElement('span');
      dot.className = 'tessel-lollipop-dot';

      const tip = document.createElement('span');
      tip.className = 'tessel-lollipop-tip';
      tip.textContent = workloadMode === 'revenue'
        ? (isAr ? `${formatCount(val, true)} ج.م` : `${formatCount(val, false)} EGP`)
        : (isAr ? `${formatCount(val, true)} ط` : `${val}`);

      stem.appendChild(dot);
      stem.appendChild(tip);
      track.appendChild(stem);

      const lbl = document.createElement('span');
      lbl.className = 'tessel-lollipop-lbl';
      lbl.textContent = day.label;

      btn.appendChild(track);
      btn.appendChild(lbl);
      btn.addEventListener('click', () => {
        selectedDayIndex = idx;
        renderWorkloadLollipop(lastSnapshot.orders, lastSnapshot.lang === 'en' ? false : true);
      });
      frag.appendChild(btn);
    });

    wrap.replaceChildren(frag);
  }

  function renderSpotlightHero(snapshot) {
    const isAr = snapshot.lang !== 'en';
    const products = snapshot.products || [];
    const campaign = snapshot.campaign || {};
    const targetId = String(campaign.spotlight_perfume_id || '');
    const spotlight = products.find(p => String(p.id) === targetId)
      || products.find(p => p.is_featured && p.in_stock !== false)
      || products.find(p => p.in_stock !== false)
      || products[0];

    const nameEl = document.getElementById('tesselSpotlightName');
    const metaEl = document.getElementById('tesselSpotlightMeta');
    const imgEl = document.getElementById('tesselSpotlightImg');
    const priceEl = document.getElementById('tesselSpotlightPrice');
    const stockEl = document.getElementById('tesselSpotlightStock');
    const stageEl = document.getElementById('tesselSpotlightStage');

    if (!spotlight) {
      if (nameEl) nameEl.textContent = isAr ? 'عطر اليوم' : 'Spotlight';
      return;
    }

    const details = typeof snapshot.unpackDetailsFn === 'function' ? snapshot.unpackDetailsFn(spotlight) : {};
    const title = isAr ? (spotlight.name || spotlight.latin) : (spotlight.latin || spotlight.name);
    const brand = spotlight.brand || details.brand || (isAr ? 'رُوح' : 'Rou7');
    const priceNum = Number(spotlight.sale_price || spotlight.price || 0);
    const inStock = spotlight.in_stock !== false;
    const qty = Number.isFinite(Number(details.stock_quantity)) ? Number(details.stock_quantity) : null;

    if (nameEl) nameEl.textContent = title || (isAr ? 'عطر اليوم' : 'Spotlight');
    if (metaEl) metaEl.textContent = `${brand} · ${isAr ? 'واجهة العروض' : 'Featured spotlight'}`;
    if (imgEl) {
      imgEl.src = sanitizeImageUrl(spotlight.image_url);
      imgEl.alt = title || '';
    }
    if (priceEl) {
      priceEl.textContent = priceNum > 0
        ? (isAr ? `${formatCount(priceNum, true)} ج.م` : `${formatCount(priceNum, false)} EGP`)
        : '—';
    }
    if (stockEl) {
      stockEl.textContent = !inStock
        ? (isAr ? 'نفد' : 'Out')
        : qty !== null
          ? (isAr ? `${formatCount(qty, true)} ق` : `${qty} pcs`)
          : (isAr ? 'متاح' : 'Ready');
    }
    if (stageEl) {
      stageEl.textContent = campaign.spotlight_active !== false
        ? (isAr ? 'نشط الآن' : 'Live')
        : (isAr ? 'متوقف' : 'Paused');
    }
  }

  function renderPulseAndInventory(snapshot) {
    const isAr = snapshot.lang !== 'en';
    const orders = snapshot.orders || [];
    const products = snapshot.products || [];
    const messages = snapshot.messages || [];

    const validOrders = orders.filter(o => (o.status || 'pending') !== 'cancelled');
    const activeOrders = validOrders.filter(o => !['delivered', 'cancelled'].includes((o.status || 'pending').toLowerCase())).length;
    const completedOrConfirmed = validOrders.filter(o => ['confirmed', 'shipped', 'delivered'].includes((o.status || 'pending').toLowerCase())).length;
    const fulfillPct = validOrders.length > 0 ? Math.round((completedOrConfirmed / validOrders.length) * 100) : 0;

    const inStockCount = products.filter(p => p.in_stock !== false).length;
    const totalProducts = products.length;
    const stockPct = totalProducts > 0 ? Math.round((inStockCount / totalProducts) * 100) : 0;

    let lowStockCount = 0;
    let totalUnits = 0;
    products.forEach(p => {
      const details = typeof snapshot.unpackDetailsFn === 'function' ? snapshot.unpackDetailsFn(p) : null;
      const qty = Number(details?.stock_quantity);
      if (Number.isFinite(qty)) {
        totalUnits += Math.max(0, qty);
        if (qty > 0 && qty < 5) lowStockCount += 1;
      }
    });

    const pipeOrders = document.getElementById('tesselPipeOrdersVal');
    const pipeStock = document.getElementById('tesselPipeStockVal');
    const pipeMsgs = document.getElementById('tesselPipeMsgsVal');
    if (pipeOrders) pipeOrders.textContent = formatCount(activeOrders, isAr);
    if (pipeStock) pipeStock.textContent = formatCount(inStockCount, isAr);
    if (pipeMsgs) pipeMsgs.textContent = formatCount(messages.length, isAr);

    const fulfillArc = document.getElementById('tesselRingFulfillArc');
    const fulfillPctEl = document.getElementById('tesselRingFulfillPct');
    const fulfillTitleEl = document.getElementById('tesselRingFulfillTitle');
    if (fulfillArc) {
      fulfillArc.style.strokeDasharray = String(RING_CIRCUMFERENCE);
      fulfillArc.style.strokeDashoffset = String(RING_CIRCUMFERENCE * (1 - fulfillPct / 100));
    }
    if (fulfillPctEl) fulfillPctEl.textContent = isAr ? `${toArabicDigits(fulfillPct)}٪` : `${fulfillPct}%`;
    if (fulfillTitleEl) {
      fulfillTitleEl.textContent = isAr
        ? `${formatCount(completedOrConfirmed, true)} من ${formatCount(validOrders.length, true)}`
        : `${completedOrConfirmed} of ${validOrders.length}`;
    }

    const stockArc = document.getElementById('tesselRingStockArc');
    const stockPctEl = document.getElementById('tesselRingStockPct');
    const stockTitleEl = document.getElementById('tesselRingStockTitle');
    if (stockArc) {
      stockArc.style.strokeDasharray = String(RING_CIRCUMFERENCE);
      stockArc.style.strokeDashoffset = String(RING_CIRCUMFERENCE * (1 - stockPct / 100));
    }
    if (stockPctEl) stockPctEl.textContent = isAr ? `${toArabicDigits(stockPct)}٪` : `${stockPct}%`;
    if (stockTitleEl) {
      stockTitleEl.textContent = isAr
        ? `${formatCount(inStockCount, true)} من ${formatCount(totalProducts, true)}`
        : `${inStockCount} of ${totalProducts}`;
    }

    const welcomeSub = document.getElementById('tesselWelcomeSub');
    if (welcomeSub && snapshot.authenticated) {
      welcomeSub.textContent = isAr
        ? `${formatCount(activeOrders, true)} طلبات نشطة للمتابعة، و${formatCount(inStockCount, true)} عطر متوفر في الواجهة.`
        : `${activeOrders} active orders to follow up, ${inStockCount} fragrances available in store.`;
    }

    const invSub = document.getElementById('tesselInvSummarySub');
    const invLow = document.getElementById('tesselInvLowLabel');
    const invPct = document.getElementById('tesselInvReadyPct');
    const invFill = document.getElementById('tesselInvProgressFill');
    if (invSub) {
      invSub.textContent = totalUnits > 0
        ? (isAr ? `${formatCount(totalUnits, true)} قطعة بالمخزون` : `${totalUnits} units in inventory`)
        : (isAr ? `${formatCount(inStockCount, true)} عطر متاح للطلب` : `${inStockCount} fragrances available`);
    }
    if (invLow) {
      invLow.textContent = isAr
        ? `أوشكت على النفاد: ${formatCount(lowStockCount, true)}`
        : `Low stock items: ${lowStockCount}`;
    }
    if (invPct) invPct.textContent = isAr ? `${toArabicDigits(stockPct)}٪` : `${stockPct}%`;
    if (invFill) invFill.style.width = `${stockPct}%`;
  }

  function renderRecentOrdersMini(snapshot) {
    const list = document.getElementById('tesselRecentOrdersList');
    if (!list) return;
    const isAr = snapshot.lang !== 'en';
    const orders = (snapshot.orders || []).slice(0, 4);

    if (!orders.length) {
      const empty = document.createElement('p');
      empty.className = 'tessel-card-sub';
      empty.textContent = isAr ? 'لا توجد طلبات مسجلة حتى الآن.' : 'No orders recorded yet.';
      list.replaceChildren(empty);
      return;
    }

    const statusLabels = isAr
      ? { pending: 'قيد الانتظار', confirmed: 'مؤكد', shipped: 'تم الشحن', delivered: 'تم التسليم', cancelled: 'ملغي' }
      : { pending: 'Pending', confirmed: 'Confirmed', shipped: 'Shipped', delivered: 'Delivered', cancelled: 'Cancelled' };

    const frag = document.createDocumentFragment();
    orders.forEach(o => {
      const row = document.createElement('div');
      row.className = 'tessel-mini-order-row';

      const num = document.createElement('strong');
      num.textContent = o.order_number ? `#${o.order_number}` : '—';

      const name = document.createElement('span');
      name.textContent = o.customer_name || (isAr ? 'عميل رُوح' : 'Rou7 Customer');
      name.style.overflow = 'hidden';
      name.style.textOverflow = 'ellipsis';
      name.style.whiteSpace = 'nowrap';

      const stKey = String(o.status || 'pending').toLowerCase();
      const pill = document.createElement('span');
      pill.className = `tessel-mini-pill${stKey === 'pending' ? ' is-pending' : stKey === 'cancelled' ? ' is-cancelled' : ''}`;
      pill.textContent = statusLabels[stKey] || stKey;

      const total = document.createElement('strong');
      const amt = Number(o.total || 0);
      total.textContent = isAr ? `${formatCount(amt, true)} ج.م` : `${formatCount(amt, false)} EGP`;

      row.append(num, name, pill, total);
      frag.appendChild(row);
    });
    list.replaceChildren(frag);
  }

  function renderStudioBento() {
    renderWorkloadLollipop(lastSnapshot.orders, lastSnapshot.lang !== 'en');
    renderSpotlightHero(lastSnapshot);
    renderPulseAndInventory(lastSnapshot);
    renderRecentOrdersMini(lastSnapshot);
    mirrorBadges();
    syncRailTooltips();
  }

  // ── Public API Hooked by admin.js ─────────────────────────────────────────
  function onViewChange(viewHash) {
    const nextView = String(viewHash || 'overview').toLowerCase() || 'overview';
    const viewSwitched = nextView !== currentView;
    currentView = nextView;

    // Sync Bottom Floating Dock
    const dockLinks = document.querySelectorAll('#tesselBottomDock .tessel-dock-item');
    dockLinks.forEach(item => {
      item.classList.toggle('is-active', item.dataset.tesselRoute === currentView);
    });

    const titleEl = document.getElementById('adminTopTitle');
    if (titleEl) {
      animateTopTitle(titleEl.textContent);
    }

    if (document.body.classList.contains('admin-authenticated')) {
      if (viewSwitched && typeof window.scrollTo === 'function') {
        window.scrollTo({ top: 0, behavior: 'auto' });
      }
      triggerViewEntrance(currentView);
    }
  }

  function syncState(snapshot = {}) {
    lastSnapshot = { ...lastSnapshot, ...snapshot };
    if (snapshot.lang) currentLang = snapshot.lang;
    renderStudioBento();
  }

  function initInteractions() {
    syncRailTooltips();
    mirrorBadges();
    initCountUpObservers();
    // Liquid glass lens on floating chrome (liquid-glass.js); panels and cards stay frosted
    window.RoohLiquidGlass?.mount('.admin-topbar, .admin-sidebar, .tessel-bottom-dock, .admin-auth-card, .admin-menu-dialog, .modal-card');

    // Restore pinned expanded rail preference safely
    try {
      if (localStorage.getItem('rooh-tessel-rail-expanded') === '1') {
        document.body.classList.add('tessel-rail-expanded');
      }
    } catch (_) {}

    const expandBtn = document.getElementById('tesselRailExpandBtn');
    if (expandBtn) {
      expandBtn.addEventListener('click', () => {
        const expanded = document.body.classList.toggle('tessel-rail-expanded');
        try { localStorage.setItem('rooh-tessel-rail-expanded', expanded ? '1' : '0'); } catch (_) {}
      });
    }

    // Bottom Dock click ripple
    document.querySelectorAll('#tesselBottomDock .tessel-dock-item, .admin-sidebar .side-link').forEach(link => {
      link.addEventListener('click', e => spawnRipple(link, e));
    });

    // Quick Add triggers
    ['tesselHeroAddBtn', 'tesselDockAddBtn'].forEach(id => {
      const btn = document.getElementById(id);
      if (btn) {
        btn.addEventListener('click', () => {
          document.getElementById('openAddProduct')?.click();
        });
      }
    });

    // Quick Search triggers jump to Products and focus input
    const searchBtn = document.getElementById('tesselQuickSearchBtn');
    if (searchBtn) {
      searchBtn.addEventListener('click', () => {
        try { window.location.hash = '#products-panel'; } catch (_) {}
        setTimeout(() => document.getElementById('adminProdSearch')?.focus(), 80);
      });
    }

    // Workload segmented toggle
    document.querySelectorAll('[data-workload-mode]').forEach(btn => {
      btn.addEventListener('click', () => {
        workloadMode = btn.dataset.workloadMode === 'revenue' ? 'revenue' : 'orders';
        document.querySelectorAll('[data-workload-mode]').forEach(b => {
          b.classList.toggle('is-active', b === btn);
        });
        renderWorkloadLollipop(lastSnapshot.orders, lastSnapshot.lang !== 'en');
      });
    });

    if (window.__roohAdminTesselSnapshot) {
      syncState(window.__roohAdminTesselSnapshot);
    }
    const initialView = String(window.location.hash || '#overview').replace(/^#/, '').toLowerCase() || 'overview';
    onViewChange(initialView);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initInteractions);
  } else {
    initInteractions();
  }

  window.RoohAdminTessel = {
    onViewChange,
    syncState,
    animateTopTitle,
    syncRailTooltips,
  };
})();
