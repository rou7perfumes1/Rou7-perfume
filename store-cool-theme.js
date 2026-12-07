// ============================================================================
// ROU7 PERFUME — COOL THEME 1 Storefront Controller (store-cool-theme.js)
// Preserves strict CSP (no inline/eval), RTL/LTR i18n, and XSS-safe DOM updates.
// ============================================================================
(() => {
  'use strict';

  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const DOCK_COPY = {
    home: { ar: 'الرئيسية', en: 'Home' },
    shop: { ar: 'العطور', en: 'Shop' },
    custom: { ar: 'توفير عطر', en: 'Custom' },
    track: { ar: 'تتبع طلبك', en: 'Track' },
    bag: { ar: 'السلة', en: 'Bag' },
    menu: { ar: 'القائمة', en: 'Menu' },
  };

  let heroObserver = null;
  let gridObserver = null;
  let pdpTitleObserver = null;
  let langObserver = null;
  let cartObserver = null;

  const ALLOWED_BG_MODES = new Set(['caustics', 'mist', 'contours', 'aurora']);

  function getActiveBgMode() {
    try {
      const mode = new URLSearchParams(window.location.search).get('bg') || '';
      return ALLOWED_BG_MODES.has(mode) ? mode : '';
    } catch (_) {
      return '';
    }
  }

  const activeBgMode = getActiveBgMode();

  function getLang() {
    return document.documentElement.lang === 'en' ? 'en' : 'ar';
  }

  function resolveHref(href) {
    const layout = window.Rou7StoreLayout;
    let nextHref = href;
    if (layout && typeof layout.previewHref === 'function' && typeof layout.preview === 'function') {
      nextHref = layout.previewHref(href, layout.preview()) || href;
    }
    if (activeBgMode) {
      try {
        const parsed = new URL(nextHref, window.location.origin);
        if (!parsed.searchParams.has('bg')) {
          parsed.searchParams.set('bg', activeBgMode);
          return parsed.pathname.replace(/^\//, '') + parsed.search + parsed.hash;
        }
      } catch (_) {}
    }
    return nextHref;
  }

  function mountCreativeBackground() {
    if (!activeBgMode) return;
    document.documentElement.dataset.coolBg = activeBgMode;

    if (activeBgMode === 'mist' || activeBgMode === 'contours') {
      if (document.getElementById('coolBgStage')) return;
      const stage = document.createElement('div');
      stage.id = 'coolBgStage';
      stage.className = 'cool-bg-stage';
      stage.setAttribute('aria-hidden', 'true');

      if (activeBgMode === 'mist') {
        const canvas = document.createElement('canvas');
        canvas.className = 'cool-bg-canvas';
        stage.appendChild(canvas);
        document.body.prepend(stage);

        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const particles = Array.from({ length: 58 }, (_, i) => ({
          x: ((i * 73) % 100) / 100,
          y: ((i * 37) % 100) / 100,
          r: 1.4 + (i % 4) * 1.1,
          vy: 0.00018 + (i % 5) * 0.00007,
          vx: ((i % 2 === 0 ? 1 : -1) * (0.00004 + (i % 3) * 0.00002)),
          tone: i % 5 === 0 ? 'rgba(110, 231, 183, 0.55)' : i % 3 === 0 ? 'rgba(19, 94, 86, 0.24)' : 'rgba(255, 255, 255, 0.72)',
          alpha: 0.35 + (i % 4) * 0.14,
        }));

        const resizeCanvas = () => {
          const dpr = Math.min(window.devicePixelRatio || 1, 2);
          canvas.width = Math.floor(window.innerWidth * dpr);
          canvas.height = Math.floor(window.innerHeight * dpr);
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        };
        resizeCanvas();
        window.addEventListener('resize', resizeCanvas, { passive: true });

        const drawFrame = animate => {
          const w = window.innerWidth;
          const h = window.innerHeight;
          ctx.clearRect(0, 0, w, h);
          for (const p of particles) {
            if (animate) {
              p.y -= p.vy * 14;
              p.x += p.vx * 14;
              if (p.y < -0.04) p.y = 1.04;
              if (p.x < -0.04) p.x = 1.04;
              if (p.x > 1.04) p.x = -0.04;
            }
            const px = p.x * w;
            const py = p.y * h;
            const grad = ctx.createRadialGradient(px, py, 0, px, py, p.r * 5);
            grad.addColorStop(0, p.tone);
            grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
            ctx.globalAlpha = p.alpha;
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(px, py, p.r * 5, 0, Math.PI * 2);
            ctx.fill();
          }
          // Browsers pause rAF in hidden tabs, so this single loop resumes on its own
          if (animate) {
            window.requestAnimationFrame(() => drawFrame(true));
          }
        };
        drawFrame(!prefersReducedMotion);
      } else if (activeBgMode === 'contours') {
        const svgNs = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(svgNs, 'svg');
        svg.setAttribute('viewBox', '0 0 1440 900');
        svg.setAttribute('preserveAspectRatio', 'xMidYMid slice');
        svg.classList.add('cool-bg-svg');

        const curves = [
          'M-80 210 C 260 90, 520 340, 860 190 S 1290 80, 1520 220',
          'M-80 280 C 280 150, 540 390, 880 250 S 1310 140, 1520 290',
          'M-80 350 C 300 210, 560 440, 900 310 S 1330 200, 1520 360',
          'M-80 430 C 320 290, 580 510, 920 380 S 1340 270, 1520 430',
          'M-80 620 C 300 490, 620 730, 960 580 S 1330 480, 1520 640',
          'M-80 700 C 320 570, 640 810, 980 660 S 1340 560, 1520 710',
          'M-80 780 C 340 650, 660 890, 1000 740 S 1350 640, 1520 790',
        ];
        curves.forEach((d, idx) => {
          const p = document.createElementNS(svgNs, 'path');
          p.setAttribute('d', d);
          p.setAttribute('fill', 'none');
          p.setAttribute('stroke', idx % 2 === 0 ? '#135E56' : '#26302E');
          p.setAttribute('stroke-width', '1.15');
          p.setAttribute('stroke-opacity', idx % 2 === 0 ? '0.13' : '0.075');
          svg.appendChild(p);
        });

        [[1180, 220, 210], [1180, 220, 275], [260, 690, 190], [260, 690, 250]].forEach(([cx, cy, r], i) => {
          const c = document.createElementNS(svgNs, 'circle');
          c.setAttribute('cx', String(cx));
          c.setAttribute('cy', String(cy));
          c.setAttribute('r', String(r));
          c.setAttribute('fill', 'none');
          c.setAttribute('stroke', i % 2 === 0 ? '#135E56' : '#26302E');
          c.setAttribute('stroke-width', '1');
          c.setAttribute('stroke-opacity', '0.09');
          c.setAttribute('stroke-dasharray', i % 2 === 0 ? '6 8' : 'none');
          svg.appendChild(c);
        });

        stage.appendChild(svg);
        document.body.prepend(stage);
      }
    }
  }

  function spawnRipple(targetEl, event) {
    if (!targetEl || prefersReducedMotion) return;
    const rect = targetEl.getBoundingClientRect();
    const x = event && typeof event.clientX === 'number' && event.clientX > 0
      ? event.clientX - rect.left
      : rect.width / 2;
    const y = event && typeof event.clientY === 'number' && event.clientY > 0
      ? event.clientY - rect.top
      : rect.height / 2;
    const ripple = document.createElement('span');
    ripple.className = 'cool-ripple';
    ripple.style.left = `${x}px`;
    ripple.style.top = `${y}px`;
    targetEl.appendChild(ripple);
    window.setTimeout(() => ripple.remove(), 580);
  }

  // ── Masked Word (AR) / Char (EN) Display Title Reveal ─────────────────────
  function animateHeadingMask(headingEl, observer) {
    if (!headingEl || prefersReducedMotion) return;
    // Skip elements containing styled inline markup so we never flatten nested spans
    if (headingEl.querySelector('em, bdi, a')) return;

    const label = String(headingEl.textContent || '').replace(/\s+/g, ' ').trim();
    if (!label || label === '...') return;

    const prevRendered = headingEl.dataset.coolMaskedText;
    if (prevRendered === label && headingEl.querySelector('.cool-title-mask')) return;

    const frag = document.createDocumentFragment();

    // Split by words in both languages: keeps Arabic ligatures intact and screen readers reading whole words
    label.split(' ').forEach((word, wordIdx) => {
      if (wordIdx > 0) frag.appendChild(document.createTextNode(' '));
      const mask = document.createElement('span');
      mask.className = 'cool-title-mask';
      const token = document.createElement('span');
      token.className = 'cool-title-token';
      token.textContent = word;
      token.style.setProperty('--cool-token-delay', `${Math.min(wordIdx, 7) * 28}ms`);
      mask.appendChild(token);
      frag.appendChild(mask);
    });

    headingEl.dataset.coolMaskedText = label;
    headingEl.replaceChildren(frag);
    if (observer && typeof observer.takeRecords === 'function') {
      observer.takeRecords();
    }
  }

  // ── Stagger Product Cards with Subtle Blur-Dissolve ───────────────────────
  function animateProductGrid(gridEl, observer) {
    if (!gridEl || prefersReducedMotion) return;
    const cards = Array.from(gridEl.querySelectorAll('.product-card'));
    if (!cards.length) return;

    cards.forEach((card, idx) => {
      card.classList.remove('cool-stagger-in');
      void card.offsetWidth;
      card.style.setProperty('--cool-stagger', `${Math.min(idx, 6) * 32}ms`);
      card.classList.add('cool-stagger-in');
    });

    if (observer && typeof observer.takeRecords === 'function') {
      observer.takeRecords();
    }
  }

  function createBagSvg() {
    const svgNs = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNs, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '15');
    svg.setAttribute('height', '15');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.9');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');

    const bodyPath = document.createElementNS(svgNs, 'path');
    bodyPath.setAttribute('d', 'M5 8h14l-1.2 12H6.2L5 8Z');
    const handlePath = document.createElementNS(svgNs, 'path');
    handlePath.setAttribute('d', 'M9 9V6.5a3 3 0 0 1 6 0V9');
    svg.appendChild(bodyPath);
    svg.appendChild(handlePath);
    return svg;
  }

  function createMenuSvg() {
    const svgNs = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNs, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '17');
    svg.setAttribute('height', '17');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.8');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('aria-hidden', 'true');

    ['M4 7h16', 'M4 12h16', 'M4 17h11'].forEach(d => {
      const p = document.createElementNS(svgNs, 'path');
      p.setAttribute('d', d);
      svg.appendChild(p);
    });
    return svg;
  }

  // ── Morph Top Header to Floating Side Menu Trigger on Scroll ──────────────
  function mountScrollSideTrigger() {
    const menuToggle = document.getElementById('menuToggle');
    const siteHeader = document.querySelector('.site-header');
    if (!menuToggle || !siteHeader || document.getElementById('coolSideTrigger')) return;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'coolSideTrigger';
    btn.className = 'cool-side-trigger';
    btn.setAttribute('aria-label', DOCK_COPY.menu[getLang()]);
    btn.setAttribute('aria-controls', 'mobileMenu');
    btn.setAttribute('aria-haspopup', 'dialog');

    btn.appendChild(createMenuSvg());

    const labelSpan = document.createElement('span');
    labelSpan.id = 'coolSideTriggerLabel';
    labelSpan.textContent = DOCK_COPY.menu[getLang()];
    btn.appendChild(labelSpan);

    const badge = document.createElement('span');
    badge.id = 'coolSideBadge';
    badge.className = 'cool-side-badge';
    btn.appendChild(badge);

    btn.addEventListener('click', event => {
      spawnRipple(btn, event);
      menuToggle.click();
    });

    document.body.appendChild(btn);

    let ticking = false;
    let isCompact = false;
    const syncNavScrollState = () => {
      ticking = false;
      const searchBar = document.getElementById('searchBar');
      const searchOpen = Boolean(searchBar && searchBar.classList.contains('open'));
      const y = window.scrollY || window.pageYOffset || 0;
      const nextCompact = searchOpen ? false : (isCompact ? y > 24 : y > 76);
      if (nextCompact !== isCompact) {
        isCompact = nextCompact;
        document.documentElement.classList.toggle('cool-nav-compact', isCompact);
      }
    };

    const scheduleSync = () => {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(syncNavScrollState);
    };

    window.addEventListener('scroll', scheduleSync, { passive: true });
    document.getElementById('searchToggle')?.addEventListener('click', () => {
      window.setTimeout(syncNavScrollState, 30);
    });
    syncNavScrollState();
  }

  // ── Floating Bottom Capsule Dock (Matching Cool Theme 1 Workspace Dock) ──
  function mountFloatingDock() {
    const cartToggle = document.getElementById('cartToggle');
    if (!cartToggle || document.getElementById('coolStoreDock')) return;

    const dock = document.createElement('nav');
    dock.id = 'coolStoreDock';
    dock.className = 'cool-store-dock';
    dock.setAttribute('aria-label', getLang() === 'en' ? 'Quick store navigation' : 'شريط التنقل السريع');

    const path = window.location.pathname.toLowerCase();
    const searchParams = new URLSearchParams(window.location.search);
    const storePage = searchParams.get('page') || '';
    const isProductPage = path.endsWith('/product.html') || path.endsWith('product.html');
    const isShopActive = !isProductPage && (storePage === 'shop' || storePage === 'brands');
    const isHomeActive = !isProductPage && !storePage;

    function makeDockLink(key, href, isActive, onClickHandler) {
      const a = document.createElement('a');
      a.className = `cool-dock-item${isActive ? ' is-active' : ''}`;
      a.dataset.coolDockKey = key;
      a.href = resolveHref(href);

      const labelSpan = document.createElement('span');
      labelSpan.dataset.coolDockLabel = key;
      labelSpan.textContent = DOCK_COPY[key][getLang()];
      a.appendChild(labelSpan);

      a.addEventListener('click', event => {
        spawnRipple(a, event);
        if (typeof onClickHandler === 'function') {
          onClickHandler(event);
        }
      });
      return a;
    }

    const homeLink = makeDockLink('home', 'index.html', isHomeActive, null);
    const shopLink = makeDockLink('shop', 'index.html?page=shop#collection', isShopActive, null);

    const customLink = makeDockLink('custom', 'index.html#customPerfumeSection', false, event => {
      const target = document.getElementById('customPerfumeSection');
      if (target && !isProductPage) {
        event.preventDefault();
        target.scrollIntoView({ behavior: prefersReducedMotion ? 'auto' : 'smooth', block: 'center' });
      }
    });

    const trackBtn = document.createElement('button');
    trackBtn.type = 'button';
    trackBtn.className = 'cool-dock-item';
    trackBtn.dataset.coolDockKey = 'track';
    const trackLabel = document.createElement('span');
    trackLabel.dataset.coolDockLabel = 'track';
    trackLabel.textContent = DOCK_COPY.track[getLang()];
    trackBtn.appendChild(trackLabel);
    trackBtn.addEventListener('click', event => {
      spawnRipple(trackBtn, event);
      const nativeTrackLink = document.getElementById('trackingLink');
      if (nativeTrackLink) {
        nativeTrackLink.click();
      } else {
        window.location.assign(resolveHref('index.html#tracking'));
      }
    });

    const divider = document.createElement('span');
    divider.className = 'cool-dock-divider';
    divider.setAttribute('aria-hidden', 'true');

    const bagBtn = document.createElement('button');
    bagBtn.type = 'button';
    bagBtn.className = 'cool-dock-item cool-dock-bag';
    bagBtn.dataset.coolDockKey = 'bag';
    bagBtn.appendChild(createBagSvg());

    const bagLabel = document.createElement('span');
    bagLabel.dataset.coolDockLabel = 'bag';
    bagLabel.textContent = DOCK_COPY.bag[getLang()];
    bagBtn.appendChild(bagLabel);

    const bagBadge = document.createElement('span');
    bagBadge.id = 'coolDockBagCount';
    bagBadge.className = 'cool-dock-badge';
    bagBtn.appendChild(bagBadge);

    bagBtn.addEventListener('click', event => {
      spawnRipple(bagBtn, event);
      cartToggle.click();
    });

    dock.appendChild(homeLink);
    dock.appendChild(shopLink);
    dock.appendChild(customLink);
    dock.appendChild(trackBtn);
    dock.appendChild(divider);
    dock.appendChild(bagBtn);
    document.body.appendChild(dock);
  }

  // One observer mirrors #cartCount into both the side-trigger badge and the dock badge
  function syncCartBadges() {
    const sourceCountEl = document.getElementById('cartCount');
    const val = sourceCountEl ? String(sourceCountEl.textContent || '0').trim() : '0';
    const sideBadge = document.getElementById('coolSideBadge');
    const dockBadge = document.getElementById('coolDockBagCount');
    if (sideBadge) {
      sideBadge.textContent = val;
      sideBadge.hidden = val === '0' || val === '٠' || val === '';
    }
    if (dockBadge) dockBadge.textContent = val || '0';
  }

  function observeCartCount() {
    syncCartBadges();
    const sourceCountEl = document.getElementById('cartCount');
    if (!sourceCountEl) return;
    cartObserver = new MutationObserver(syncCartBadges);
    cartObserver.observe(sourceCountEl, { characterData: true, childList: true, subtree: true });
  }

  function syncDockLanguage() {
    const lang = getLang();
    const dock = document.getElementById('coolStoreDock');
    if (dock) {
      dock.setAttribute('aria-label', lang === 'en' ? 'Quick store navigation' : 'شريط التنقل السريع');
      dock.querySelectorAll('[data-cool-dock-label]').forEach(el => {
        const key = el.dataset.coolDockLabel;
        if (DOCK_COPY[key]) {
          el.textContent = DOCK_COPY[key][lang];
        }
      });
    }
    const sideBtn = document.getElementById('coolSideTrigger');
    const sideLabel = document.getElementById('coolSideTriggerLabel');
    if (sideBtn && sideLabel) {
      sideBtn.setAttribute('aria-label', DOCK_COPY.menu[lang]);
      sideLabel.textContent = DOCK_COPY.menu[lang];
    }
  }

  function observeStoreDynamicRegions() {
    // 1. Observe #heroProduct so slide transitions animate the hero stage cleanly
    const heroHost = document.getElementById('heroProduct');
    if (heroHost) {
      let lastTitle = '';
      const inspectHero = () => {
        if (prefersReducedMotion) return;
        const titleEl = document.getElementById('hstageTitle');
        if (!titleEl) return;
        const text = String(titleEl.textContent || '').trim();
        if (text && (text !== lastTitle || !titleEl.querySelector('.cool-title-mask'))) {
          lastTitle = text;
          animateHeadingMask(titleEl, heroObserver);
        }
      };
      inspectHero();
      heroObserver = new MutationObserver(mutations => {
        if (mutations.some(m => m.addedNodes.length > 0)) {
          inspectHero();
        }
      });
      heroObserver.observe(heroHost, { childList: true, subtree: true });
    }

    // 2. Observe #productGrid for initial load & filter transitions
    const productGrid = document.getElementById('productGrid');
    if (productGrid) {
      animateProductGrid(productGrid, null);
      gridObserver = new MutationObserver(mutations => {
        if (mutations.some(m => m.addedNodes.length > 0)) {
          animateProductGrid(productGrid, gridObserver);
        }
      });
      gridObserver.observe(productGrid, { childList: true });
    }

    // 3. Observe #prodMainTitle on PDP for masked title reveal once loaded
    const pdpTitle = document.getElementById('prodMainTitle');
    if (pdpTitle) {
      animateHeadingMask(pdpTitle, null);
      pdpTitleObserver = new MutationObserver(mutations => {
        if (mutations.some(m => m.addedNodes.length > 0 || m.type === 'characterData')) {
          animateHeadingMask(pdpTitle, pdpTitleObserver);
        }
      });
      pdpTitleObserver.observe(pdpTitle, { childList: true, characterData: true, subtree: true });
    }

    // 4. Observe filter/brand/sort interaction -> gentle blur-dissolve cue
    document.querySelectorAll('.collection .filters .filter').forEach(btn => {
      btn.addEventListener('click', event => {
        spawnRipple(btn, event);
        if (!prefersReducedMotion && productGrid) {
          productGrid.classList.remove('cool-view-enter');
          void productGrid.offsetWidth;
          productGrid.classList.add('cool-view-enter');
        }
      });
    });

    // 5. Sync language changes across floating dock & re-mask PDP/hero titles smoothly
    langObserver = new MutationObserver(() => {
      syncDockLanguage();
    });
    langObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['lang', 'dir'],
    });
  }

  function init() {
    mountCreativeBackground();
    mountScrollSideTrigger();
    mountFloatingDock();
    observeCartCount();
    observeStoreDynamicRegions();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
