/* ==========================================================================
   ROU7 PERFUME — Card, button, and scroll motion (luxury-motion.js)
   ========================================================================== */
(() => {
  'use strict';

  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ── 1. Inject Ambient Floating Mesh Orbs Background ──────────────────────
  function injectAmbientMesh() {
    if (document.querySelector('.rooh-ambient-mesh')) return;
    const mesh = document.createElement('div');
    mesh.className = 'rooh-ambient-mesh';
    mesh.setAttribute('aria-hidden', 'true');
    mesh.innerHTML =
      '<span class="rooh-orb rooh-orb-1"></span>' +
      '<span class="rooh-orb rooh-orb-2"></span>' +
      '<span class="rooh-orb rooh-orb-3"></span>';
    document.body.insertBefore(mesh, document.body.firstChild);
  }

  // ── 2. Sticky Glass Header Scroll Depth ──────────────────────────────────
  function initHeaderScrollState() {
    const header = document.querySelector('.site-header') || document.querySelector('.admin-topbar');
    if (!header) return;
    let ticking = false;
    const update = () => {
      header.classList.toggle('is-scrolled', window.scrollY > 16);
      ticking = false;
    };
    window.addEventListener('scroll', () => {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(update);
      }
    }, { passive: true });
    update();
  }

  // ── 4. GPU-Accelerated 3D Tilt & Specular Spotlight (Delegated) ──────────
  function init3DTiltCards() {
    if (prefersReducedMotion) return;
    const TILT_SELECTOR = [
      '.product-card',
      '.custom-perfume-card',
      '.pdp-card',
      '.stat-card',
      '.inventory-kpi-card',
      '.sales-kpi-card',
      '.source-card'
    ].join(',');

    let activeCard = null;

    document.addEventListener('pointermove', e => {
      if (e.pointerType !== 'mouse') return;
      const card = e.target.closest ? e.target.closest(TILT_SELECTOR) : null;

      if (activeCard && activeCard !== card) {
        activeCard.style.transform = '';
        activeCard = null;
      }
      if (!card) return;

      activeCard = card;
      const rect = card.getBoundingClientRect();
      if (!rect.width || !rect.height) return;

      const px = (e.clientX - rect.left) / rect.width;
      const py = (e.clientY - rect.top) / rect.height;

      card.style.setProperty('--mx', `${(px * 100).toFixed(1)}%`);
      card.style.setProperty('--my', `${(py * 100).toFixed(1)}%`);

      // Subtle luxury tilt angle (lighter for wide cards, crisp for feature/product cards)
      const maxTilt = card.classList.contains('custom-perfume-card') ? 2.6 : 5.2;
      const rotY = (px - 0.5) * maxTilt * 2;
      const rotX = -(py - 0.5) * maxTilt * 2;
      card.style.transform = `perspective(920px) rotateX(${rotX.toFixed(2)}deg) rotateY(${rotY.toFixed(2)}deg) translateY(-4px)`;
    }, { passive: true });

    document.addEventListener('pointerout', e => {
      if (!activeCard) return;
      if (!e.relatedTarget || !activeCard.contains(e.relatedTarget)) {
        activeCard.style.transform = '';
        activeCard = null;
      }
    });
  }

  // ── 5. Magnetic Pull Micro-Interaction on Primary CTAs ───────────────────
  function initMagneticButtons() {
    if (prefersReducedMotion) return;
    const MAG_SELECTOR = '.button-primary, .button-gold, .hero-bottle-trigger-btn, .hstage-cta-primary';
    let activeBtn = null;

    document.addEventListener('pointermove', e => {
      if (e.pointerType !== 'mouse') return;
      const btn = e.target.closest ? e.target.closest(MAG_SELECTOR) : null;

      if (activeBtn && activeBtn !== btn) {
        activeBtn.style.transform = '';
        activeBtn = null;
      }
      if (!btn || btn.disabled) return;

      activeBtn = btn;
      const rect = btn.getBoundingClientRect();
      const dx = (e.clientX - (rect.left + rect.width / 2)) * 0.14;
      const dy = (e.clientY - (rect.top + rect.height / 2)) * 0.18;
      const clampedX = Math.max(-6, Math.min(6, dx));
      const clampedY = Math.max(-5, Math.min(5, dy));
      btn.style.transform = `translate3d(${clampedX.toFixed(1)}px, ${(clampedY - 2).toFixed(1)}px, 0)`;
    }, { passive: true });

    document.addEventListener('pointerout', e => {
      if (!activeBtn) return;
      if (!e.relatedTarget || !activeBtn.contains(e.relatedTarget)) {
        activeBtn.style.transform = '';
        activeBtn = null;
      }
    });
  }

  // ── 6. Scroll-Triggered Staggered Reveal Animations ──────────────────────
  function initScrollReveals() {
    if (prefersReducedMotion || !window.IntersectionObserver) return;

    document.documentElement.classList.add('rooh-motion-ready');

    const io = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          io.unobserve(entry.target);
        }
      });
    }, { threshold: 0.06, rootMargin: '0px 0px -30px 0px' });

    const registerElements = (els, staggerStep = 55) => {
      els.forEach((el, idx) => {
        if (!el || el.classList.contains('is-visible')) return;
        if (!el.classList.contains('rooh-reveal')) {
          el.classList.add('rooh-reveal');
          el.style.setProperty('--stagger', `${Math.min(idx % 6, 5) * staggerStep}ms`);
        }
        const rect = el.getBoundingClientRect();
        if (rect.top < window.innerHeight * 0.96) {
          el.classList.add('is-visible');
        } else {
          io.observe(el);
        }
      });
    };

    const STATIC_SELECTORS = [
      '.custom-perfume-card',
      '.section-heading',
      '.story',
      '.quote-band',
      '.newsletter',
      '.prod-visual-stage',
      '.prod-info-col',
      '.pdp-card',
      '.welcome',
      '.stat-card',
      '.inventory-kpi-card',
      '.source-card'
    ].join(',');

    registerElements([...document.querySelectorAll(STATIC_SELECTORS)], 60);

    // Observe dynamically populated product & related grids for staggered card reveals
    ['productGrid', 'relatedGrid'].forEach(gridId => {
      const grid = document.getElementById(gridId);
      if (!grid) return;
      registerElements([...grid.querySelectorAll('.product-card, .related-card')], 48);
      if (window.MutationObserver) {
        const mo = new MutationObserver(() => {
          registerElements([...grid.querySelectorAll('.product-card, .related-card')], 48);
        });
        mo.observe(grid, { childList: true });
      }
    });

    // Safety fail-safe: ensure any visible element never stays hidden
    setTimeout(() => {
      document.querySelectorAll('.rooh-reveal:not(.is-visible)').forEach(el => {
        const rect = el.getBoundingClientRect();
        if (rect.top < window.innerHeight * 1.15) {
          el.classList.add('is-visible');
        }
      });
    }, 900);
  }

  // ── Bootstrap ────────────────────────────────────────────────────────────
  function initAll() {
    initHeaderScrollState();
    // Cool Theme replaces ambient orbs, card glare tilt, and scroll reveal opacity in pure CSS
    if (document.querySelector('link[href*="store-cool-theme.css"]')) return;
    injectAmbientMesh();
    init3DTiltCards();
    initMagneticButtons();
    initScrollReveals();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initAll);
  } else {
    initAll();
  }
})();
