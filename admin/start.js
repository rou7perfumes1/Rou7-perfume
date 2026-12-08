// Sign-in gate (password + authenticator code), then the admin shell.
(function () {
  'use strict';
  const A = window.RoohAdmin;
  const $ = sel => document.querySelector(sel);
  const loginForm = $('#loginForm');
  const mfaForm = $('#mfaForm');
  let factorId = '';

  const AUTH_ERRORS = {
    INVALID_CREDENTIALS: 'الإيميل أو كلمة السر غلط.',
    RATE_LIMITED: 'محاولات كتير. استنى شوية وجرب تاني.',
    NOT_ADMIN: 'الحساب ده مالوش صلاحية دخول اللوحة.',
    INVALID_MFA_CODE: 'الكود لازم يكون 6 أرقام.',
  };
  const authMessage = error => AUTH_ERRORS[error?.code] || 'الدخول ما نجحش. جرب تاني.';

  function showGate(form = loginForm) {
    $('#shell').hidden = true;
    $('#gate').hidden = false;
    loginForm.hidden = form !== loginForm;
    mfaForm.hidden = form !== mfaForm;
    form.querySelector('input')?.focus();
  }

  function showShell(user) {
    $('#gate').hidden = true;
    $('#shell').hidden = false;
    $('#userEmail').textContent = user?.email || '';
    A.renderNav();
    A.route();
    // Edge refraction on the floating shell (Chromium); other browsers keep the frosted CSS.
    window.RoohLiquidGlass?.mount('.topbar, .nav');
  }

  // An admin without an authenticator gets one enrolled here: the database only trusts aal2 sessions.
  async function continueAfterPassword(result) {
    if (result.requiresMfa) {
      factorId = result.mfaFactors[0]?.id || '';
      $('#mfaQr').hidden = true;
      $('#mfaHint').textContent = 'اكتب الكود المكوّن من 6 أرقام من تطبيق المصادقة.';
      return showGate(mfaForm);
    }
    const hasFactor = (result.user?.factors || []).some(f => f.status === 'verified');
    if (hasFactor) return showShell(result.user);
    const enrollment = await A.auth.enrollTotp();
    factorId = enrollment.id;
    // GoTrue returns either a data: URL or raw SVG markup (an xml header and a comment before <svg>).
    const qr = String(enrollment.qrCode || '').trim();
    $('#mfaQr').src = qr.startsWith('data:image/') ? qr : `data:image/svg+xml,${encodeURIComponent(qr)}`;
    $('#mfaQr').hidden = false;
    $('#mfaHint').textContent = 'امسح الكود بتطبيق المصادقة (Google Authenticator مثلًا)، وبعدين اكتب الكود اللي هيظهر.';
    showGate(mfaForm);
  }

  async function submitWith(form, work) {
    const button = form.querySelector('button[type="submit"]');
    const error = form.querySelector('.form-error');
    button.disabled = true;
    error.textContent = '';
    try { await work(); } catch (e) { error.textContent = authMessage(e); } finally { button.disabled = false; }
  }

  loginForm.addEventListener('submit', event => {
    event.preventDefault();
    const data = new FormData(loginForm);
    submitWith(loginForm, async () => {
      const result = await A.auth.signInWithPassword(data.get('email'), data.get('password'));
      loginForm.reset();
      await continueAfterPassword(result);
    });
  });

  mfaForm.addEventListener('submit', event => {
    event.preventDefault();
    const code = String(new FormData(mfaForm).get('code') || '').trim();
    submitWith(mfaForm, async () => {
      const result = await A.auth.verifyTotp(factorId, code);
      mfaForm.reset();
      showShell(result.user);
    });
  });

  $('#signOut').addEventListener('click', async () => {
    await A.auth.signOut();
    showGate();
  });
  $('#navToggle').addEventListener('click', () => {
    const open = $('#nav').classList.toggle('open');
    $('#navToggle').setAttribute('aria-expanded', String(open));
  });
  window.addEventListener('hashchange', () => { if (!$('#shell').hidden) A.route(); });
  A.onAuthLost = () => { A.toast('الجلسة انتهت. ادخل تاني.', 'error'); showGate(); };

  A.auth.restoreAndVerifySession()
    .then(result => {
      if (result.authenticated || result.requiresMfa) return continueAfterPassword(result);
      return showGate();
    })
    .catch(() => showGate());
})();
