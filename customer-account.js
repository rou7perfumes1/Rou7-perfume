(() => {
  const $ = selector => document.querySelector(selector);
  const text = {
    shop: ['العودة للمتجر', 'Back to store'],
    language: ['English', 'العربية'],
    login: ['تسجيل الدخول', 'Sign in'],
    register: ['إنشاء حساب', 'Create account'],
    email: ['البريد الإلكتروني', 'Email address'],
    password: ['كلمة المرور', 'Password'],
    forgot: ['نسيت كلمة المرور؟', 'Forgot password?'],
    back: ['الرجوع لتسجيل الدخول', 'Back to sign in'],
    signOut: ['تسجيل الخروج', 'Sign out'],
    track: ['تتبّع طلبك', 'Track your order'],
    account: ['الحساب', 'Account'],
    pageTitle: ['حسابك في رُوح', 'Your Rou7 account'],
    loginIntro: ['سجّل الدخول ببريدك الإلكتروني.', 'Sign in with your email address.'],
    registerIntro: ['هنبعت لك رابط لتأكيد بريدك الإلكتروني.', 'We’ll email you a link to confirm your address.'],
    reset: ['إرسال رابط الاستعادة', 'Send reset link'],
    resetTitle: ['استعادة كلمة المرور', 'Reset your password'],
    resetIntro: ['اكتب البريد الإلكتروني المسجل في حسابك.', 'Enter the email address you use for your account.'],
    update: ['حفظ كلمة المرور', 'Save password'],
    updateIntro: ['استخدم ٨ أحرف على الأقل لكلمة المرور الجديدة.', 'Use at least eight characters for your new password.'],
    profileIntro: ['أنت مسجّل الدخول بالبريد ده.', 'You’re signed in with this email address.'],
    setup: ['حسابات العملاء قيد التجهيز. تقدر تتسوّق وتتبع طلبك من غير حساب.', 'Customer accounts are being set up. You can shop and track your order as a guest.'],
    busy: ['جارٍ التحقق…', 'Please wait…'],
    created: ['لو البريد متاح للتسجيل، هيوصلك رابط التأكيد. راجع كمان الرسائل غير المرغوب فيها.', 'If the address is eligible, you’ll get a confirmation link. Check your spam folder too.'],
    resetSent: ['لو البريد مسجّل، هيوصلك رابط استعادة كلمة المرور.', 'If the address is registered, you’ll get a password reset link.'],
    passwordChanged: ['اتحفظت كلمة المرور. سجّل الدخول بالكلمة الجديدة.', 'Password saved. Sign in with your new password.'],
    wrongLogin: ['راجع البريد الإلكتروني وكلمة المرور وحاول تاني.', 'Check your email and password and try again.'],
    verifyEmail: ['أكّد بريدك من رسالة التسجيل الأول.', 'Confirm your email using the sign-up message first.'],
    expired: ['الرابط انتهى أو اتفتح في متصفح مختلف. اطلب رابط جديد وافتحه في نفس المتصفح.', 'This link expired or was opened in a different browser. Request a new link and open it in the same browser.'],
    staff: ['حساب فريق رُوح بيدخل من لوحة الإدارة.', 'Use the administration dashboard for Rou7 staff accounts.'],
    unavailable: ['تعذر الاتصال بخدمة الحسابات. جرّب تاني بعد شوية.', 'Could not reach the account service. Please try again shortly.'],
    signupDisabled: ['إنشاء الحسابات غير متاح حاليًا.', 'Account registration is currently unavailable.'],
    rateLimit: ['استنى شوية قبل ما تحاول تاني.', 'Wait a moment before trying again.'],
    weakPassword: ['اختار كلمة مرور أقوى من ٨ أحرف على الأقل.', 'Choose a stronger password with at least eight characters.'],
  };
  const modes = {
    login: ['pageTitle', 'loginIntro', 'login'],
    register: ['register', 'registerIntro', 'register'],
    reset: ['resetTitle', 'resetIntro', 'reset'],
    update: ['resetTitle', 'updateIntro', 'update'],
    profile: ['pageTitle', 'profileIntro', ''],
  };
  const form = $('#customerAccountForm');
  const { email, password } = form.elements;
  const submit = $('#accountSubmit');
  const tabs = [...document.querySelectorAll('[data-account-mode]')];
  const url = new URL(location.href);
  const callback = new URL('account.html', url);
  const recoveryCallback = new URL(callback);
  recoveryCallback.searchParams.set('mode', 'recovery');
  const authCode = url.searchParams.get('code');
  const flowId = url.searchParams.get('sb_flow_id');
  const isRecoveryCallback = url.searchParams.get('mode') === 'recovery';
  const linkError = url.searchParams.has('error') || url.searchParams.has('error_code') || new URLSearchParams(url.hash.slice(1)).has('error');
  if (url.search || url.hash) history.replaceState(null, '', callback.pathname);

  let language = 'ar';
  try { if (localStorage.getItem('rooh-lang') === 'en') language = 'en'; } catch {}
  let mode = 'login';
  let status = '';
  let auth;
  let busy = true;

  const copy = key => text[key]?.[language === 'en' ? 1 : 0] || '';

  function render() {
    document.documentElement.lang = language;
    document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
    document.title = copy('pageTitle') + ' | Rou7 Perfume';
    for (const element of document.querySelectorAll('[data-account-copy]')) element.textContent = copy(element.dataset.accountCopy);
    for (const element of document.querySelectorAll('[data-account-label]')) element.setAttribute('aria-label', copy(element.dataset.accountLabel));
    const [title, intro, action] = modes[mode];
    $('#accountTitle').textContent = copy(title);
    $('#accountIntro').textContent = copy(intro);
    $('#accountFeedback').textContent = copy(status);
    const showTabs = mode === 'register' || mode === 'login';
    $('#accountTabs').hidden = !showTabs;
    tabs.forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.accountMode === mode));
      button.disabled = busy;
    });
    $('#accountReset').hidden = mode !== 'login';
    $('#accountReset').disabled = !auth || busy;
    $('#accountBack').hidden = mode !== 'reset' && mode !== 'update';
    $('#accountBack').disabled = busy;
    $('#customerProfile').hidden = mode !== 'profile';
    $('#customerSignOut').disabled = busy;
    form.hidden = mode === 'profile';
    $('#accountEmailField').hidden = mode === 'update';
    $('#accountPasswordField').hidden = mode === 'reset';
    email.disabled = !auth || busy || mode === 'update';
    password.disabled = !auth || busy || mode === 'reset';
    password.autocomplete = mode === 'login' ? 'current-password' : 'new-password';
    password.minLength = mode === 'register' || mode === 'update' ? 8 : 0;
    submit.textContent = copy(busy && auth ? 'busy' : action);
    submit.disabled = !auth || busy;
  }

  function show(next, feedback = '') {
    mode = next;
    status = feedback;
    password.value = '';
    if (next !== 'profile') $('#customerEmail').textContent = '';
    render();
  }

  function feedbackFor(error, fallback) {
    if (error?.status === 429) return 'rateLimit';
    return ({
      email_not_confirmed: 'verifyEmail',
      invalid_credentials: 'wrongLogin',
      signup_disabled: 'signupDisabled',
      weak_password: 'weakPassword',
      otp_expired: 'expired',
    })[error?.code] || fallback;
  }

  async function showUser(user, recovering = false) {
    if (!user?.email_confirmed_at || !user.email) {
      await auth.signOut({ scope: 'local' });
      show('login', 'verifyEmail');
      return;
    }
    const { role, roles } = user.app_metadata || {};
    if (String(role).toLowerCase() === 'admin' || (Array.isArray(roles) && roles.some(role => String(role).toLowerCase() === 'admin'))) {
      await auth.signOut({ scope: 'local' });
      show('login', 'staff');
      return;
    }
    if (recovering) {
      show('update');
      return;
    }
    $('#customerEmail').textContent = user.email;
    show('profile');
  }

  for (const button of tabs) {
    button.addEventListener('click', () => show(button.dataset.accountMode, auth ? '' : status));
  }
  $('#accountReset').addEventListener('click', () => show('reset'));
  $('#accountLanguage').addEventListener('click', () => {
    language = language === 'ar' ? 'en' : 'ar';
    try { localStorage.setItem('rooh-lang', language); } catch {}
    render();
  });

  async function withBusy(action) {
    if (!auth || busy) return;
    busy = true;
    status = '';
    render();
    try { await action(); } catch { status = 'unavailable'; }
    finally { busy = false; render(); }
  }

  $('#accountBack').addEventListener('click', () => withBusy(async () => {
    if (mode === 'update') {
      const { error } = await auth.signOut({ scope: 'local' });
      if (error) { status = 'unavailable'; return; }
    }
    show('login');
  }));

  $('#customerSignOut').addEventListener('click', () => withBusy(async () => {
    const { error } = await auth.signOut({ scope: 'local' });
    if (error) { status = 'unavailable'; return; }
    show('login');
  }));

  form.addEventListener('submit', event => {
    event.preventDefault();
    if (!auth || busy) return;
    const address = email.value.trim();
    const pass = password.value;
    void withBusy(async () => {
      if (mode === 'reset') {
        const { error } = await auth.resetPasswordForEmail(address, { redirectTo: recoveryCallback.href });
        status = error && error.code !== 'user_not_found' ? feedbackFor(error, 'unavailable') : 'resetSent';
      } else if (mode === 'update') {
        const { error } = await auth.updateUser({ password: pass });
        if (error) { status = feedbackFor(error, 'unavailable'); return; }
        const result = await auth.signOut({ scope: 'global' });
        show('login', result.error ? 'unavailable' : 'passwordChanged');
      } else if (mode === 'register') {
        const { data, error } = await auth.signUp({ email: address, password: pass, options: { emailRedirectTo: callback.href } });
        if (data?.session) await auth.signOut({ scope: 'local' });
        status = error?.code === 'user_already_exists' ? 'created' : error ? feedbackFor(error, 'unavailable') : 'created';
      } else {
        const { data, error } = await auth.signInWithPassword({ email: address, password: pass });
        if (error) { status = feedbackFor(error, 'unavailable'); return; }
        await showUser(data.user);
      }
      password.value = '';
    });
  });

  async function initialize() {
    render();
    try {
      const settings = await fetch('/api/customer-accounts', { signal: AbortSignal.timeout(6000) });
      if (!settings.ok) { status = 'unavailable'; return; }
      if ((await settings.json()).enabled !== true) { status = 'setup'; return; }
      const config = window.RoohConstants;
      auth = window.supabase.createClient(config.SUPABASE_URL, config.SUPABASE_ANON, {
        auth: { storageKey: 'rou7-customer-session-v1', flowType: 'pkce', detectSessionInUrl: false },
      }).auth;
      auth.onAuthStateChange(event => {
        if (event === 'SIGNED_OUT' && !busy) show('login');
      });
      if (linkError || (isRecoveryCallback && !authCode)) { status = 'expired'; return; }
      if (authCode) {
        const { data, error } = await auth.exchangeCodeForSession(authCode, flowId ? { flowId } : undefined);
        if (error) { status = 'expired'; return; }
        await showUser(data.user, isRecoveryCallback);
      } else {
        const { data } = await auth.getUser();
        if (data?.user) await showUser(data.user);
      }
    } catch {
      status = 'unavailable';
    } finally {
      busy = false;
      render();
    }
  }

  void initialize();
})();
