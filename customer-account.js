(() => {
  const $ = selector => document.querySelector(selector);
  const VALID_TABS = new Set(['messages', 'orders', 'settings']);
  const VALID_FILTERS = new Set(['all', 'order_update', 'promo']);
  const ALLOWED_STATUSES = new Set(['pending', 'confirmed', 'processing', 'packing', 'shipped', 'delivered', 'cancelled', 'returned']);
  const ALLOWED_CATEGORIES = new Set(['order_update', 'support', 'promo', 'announcement']);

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
    dashboardNav: ['أقسام الحساب', 'Account sections'],
    filterLabel: ['تصنيف الرسائل', 'Message filters'],
    googleContinue: ['المتابعة عبر جوجل', 'Continue with Google'],
    orEmail: ['أو بالبريد الإلكتروني', 'or with email'],
    signedInAs: ['مسجّل الدخول بـ', 'Signed in as'],
    tabMessages: ['الرسائل', 'Messages'],
    tabOrders: ['طلباتي', 'My orders'],
    tabSettings: ['الإعدادات', 'Settings'],
    filterAll: ['الكل', 'All'],
    filterOrderUpdate: ['تحديثات الطلبات', 'Order updates'],
    filterPromo: ['عروض وتنبيهات', 'Offers & alerts'],
    markAllRead: ['تحديد الكل كمقروء', 'Mark all as read'],
    markRead: ['تحديد كمقروء', 'Mark read'],
    msgNew: ['جديد', 'New'],
    catOrderUpdate: ['تحديث طلب', 'Order update'],
    catSupport: ['رسالة دعم', 'Support'],
    catPromo: ['عرض خاص', 'Offer'],
    catAnnouncement: ['تنبيه', 'Notice'],
    viewOrderPrefix: ['عرض الطلب', 'View order'],
    messagesEmpty: ['لا توجد رسائل في هذا القسم بعد.', 'No messages in this folder yet.'],
    ordersTitle: ['سجل طلباتك', 'Your orders'],
    reviewOpen: ['قيّم العطر', 'Rate this perfume'],
    reviewRating: ['تقييمك', 'Your rating'],
    reviewBody: ['رأيك (اختياري)', 'Your review (optional)'],
    reviewSubmit: ['ابعت التقييم', 'Send review'],
    reviewBusy: ['جارٍ الإرسال…', 'Sending…'],
    reviewCancel: ['إلغاء', 'Cancel'],
    reviewWaiting: ['شكراً! تقييمك هيظهر بعد المراجعة', 'Thanks! Your review shows after a check'],
    reviewShown: ['تقييمك ظاهر في صفحة العطر', 'Your review is on the perfume page'],
    reviewHiddenState: ['قيّمت العطر ده', 'You rated this perfume'],
    reviewFailed: ['التقييم ما اتبعتش. حاول تاني.', 'The review was not sent. Try again.'],
    reviewMedia: ['صور أو فيديو (اختياري)', 'Photos or video (optional)'],
    reviewMediaHint: ['لحد ٤ صور وفيديو واحد، الملف لحد ٥٠ ميجا', 'Up to 4 photos and 1 video, 50 MB per file'],
    reviewMediaLimit: ['اختار لحد ٤ صور وفيديو واحد، والملف لحد ٥٠ ميجا.', 'Choose up to 4 photos and 1 video, 50 MB per file.'],
    reviewMediaClear: ['شيل الملفات', 'Remove files'],
    reviewUploading: ['جارٍ رفع الصور…', 'Uploading…'],
    ordersEmpty: ['لا توجد طلبات مرتبطة بحسابك بعد.', 'No orders are linked to your account yet.'],
    claimToggle: ['ربط طلب سابق', 'Link a past guest order'],
    claimHint: ['عندك طلب سابق من غير تسجيل دخول؟ اكتب رقم الطلب ورقم الموبايل لإضافته لحسابك.', 'Placed a guest order earlier? Enter your order number and phone to link it to your account.'],
    orderNumberLabel: ['رقم الطلب', 'Order number'],
    phoneLabel: ['رقم الموبايل', 'Phone number'],
    claimSubmit: ['ربط الطلب', 'Link order'],
    claimBusy: ['جارٍ ربط الطلب…', 'Linking order…'],
    claimSuccess: ['تم ربط الطلب بحسابك بنجاح.', 'Order linked to your account.'],
    claimMismatch: ['لم نجد طلباً غير مرتبط يطابق رقم الطلب والموبايل. تأكد منهما وحاول تاني.', 'No unlinked order matched that order number and phone. Check both and try again.'],
    claimRateLimited: ['تم تجاوز الحد المسموح للمحاولات. انتظر ١٥ دقيقة وحاول تاني.', 'Too many attempts. Please wait 15 minutes and try again.'],
    statusPending: ['قيد المراجعة', 'Under review'],
    statusConfirmed: ['تم التأكيد', 'Confirmed'],
    statusProcessing: ['قيد التجهيز', 'Preparing'],
    statusShipped: ['تم الشحن', 'Shipped'],
    statusDelivered: ['تم التسليم', 'Delivered'],
    statusCancelled: ['ملغي', 'Cancelled'],
    statusReturned: ['مرتجع', 'Returned'],
    trackingLabel: ['رقم التتبع', 'Tracking number'],
    subtotalLabel: ['قيمة المنتجات', 'Subtotal'],
    shippingLabel: ['الشحن', 'Shipping'],
    totalLabel: ['الإجمالي', 'Total'],
    currency: ['ج.م', 'EGP'],
    fragranceFallback: ['عطر', 'Fragrance'],
    pushTitle: ['إشعارات الطلبات والرسائل', 'Order & inbox alerts'],
    pushDesc: ['استقبل تنبيهات فورية على جهازك عند تحديث حالة طلبك أو وصول رسالة جديدة من رُوح.', 'Get instant alerts on this device when your order status changes or a new message arrives.'],
    pushEnable: ['تفعيل إشعارات الجهاز', 'Enable device alerts'],
    pushDisable: ['إيقاف إشعارات الجهاز', 'Turn off device alerts'],
    pushEnabled: ['إشعارات الحساب مفعّلة على الجهاز ده.', 'Account alerts are enabled on this device.'],
    pushDisabled: ['تم إيقاف الإشعارات على الجهاز ده.', 'Account alerts are off on this device.'],
    pushDenied: ['اسمح بإشعارات الموقع من إعدادات المتصفح أو الجهاز وحاول تاني.', 'Allow notifications for this site in your browser or device settings and try again.'],
    pushUnverified: ['اتحفظ الاشتراك، لكن خدمة الإشعارات ما قبلتش رسالة الاختبار. جرّب إيقاف الإشعارات وتفعيلها تاني.', 'The subscription was saved, but the push service did not accept the test alert. Turn alerts off and back on to retry.'],
    pushUnavailable: ['إشعارات الجهاز غير متاحة حالياً.', 'Device alerts are currently unavailable.'],
    pushIosGuideNote: ['على الآيفون والآيباد، أضف صفحة الحساب للشاشة الرئيسية لتفعيل الإشعارات.', 'On iPhone or iPad, add this account page to your Home Screen to enable alerts.'],
    pushIosGoogleOnly: ['إشعارات Safari على iOS غير متاحة في التبويب العادي، لكن كل تحديثات طلباتك ورسائلك تصلك هنا فورياً.', 'Push alerts are not available in iOS Safari tabs, though all order updates and messages arrive live in your inbox here.'],
    pushError: ['تعذر تحديث إعدادات الإشعارات. جرّب تاني.', 'Could not update alert settings. Try again.'],
    iosGuideTitle: ['لتفعيل الإشعارات على الآيفون والآيباد:', 'To enable alerts on iPhone or iPad:'],
    iosStep1: ['اضغط على زر المشاركة (Share) في شريط Safari.', 'Tap the Share button in the Safari toolbar.'],
    iosStep2: ['اختر «إضافة إلى الشاشة الرئيسية» (Add to Home Screen).', 'Choose "Add to Home Screen".'],
    iosStep3: ['افتح «حساب رُوح» من الشاشة الرئيسية وسجّل الدخول بالبريد وكلمة المرور لتفعيل الإشعارات.', 'Open "Rou7 Account" from your Home Screen and sign in with email and password to enable alerts.'],
    pageTitle: ['حسابك في رُوح', 'Your Rou7 account'],
    loginIntro: ['سجّل الدخول بحساب جوجل أو بريدك الإلكتروني.', 'Sign in with Google or your email address.'],
    googleOnlyIntro: ['سجّل الدخول بحساب جوجل في خطوة واحدة.', 'Sign in in one tap with Google.'],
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
    oauthCancelled: ['تعذر إكمال تسجيل الدخول عبر جوجل أو تم إلغاؤه. حاول مرة تانية.', 'Google sign-in could not be completed or was cancelled. Please try again.'],
    staff: ['حساب فريق رُوح بيدخل من لوحة الإدارة.', 'Use the administration dashboard for Rou7 staff accounts.'],
    unavailable: ['تعذر الاتصال بخدمة الحسابات. جرّب تاني بعد شوية.', 'Could not reach the account service. Please try again shortly.'],
    signupDisabled: ['إنشاء الحسابات غير متاح حالياً.', 'Account registration is currently unavailable.'],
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
  const tabs = [...(document.querySelectorAll('[data-account-mode]') || [])];
  const dashboardTabs = [...(document.querySelectorAll('[data-dashboard-tab]') || [])];
  const filterButtons = [...(document.querySelectorAll('[data-message-filter]') || [])];

  const url = new URL(location.href);
  const callback = new URL('account.html', url);
  const recoveryCallback = new URL(callback);
  recoveryCallback.searchParams.set('mode', 'recovery');
  const authCode = url.searchParams.get('code');
  const flowId = url.searchParams.get('sb_flow_id');
  const isRecoveryCallback = url.searchParams.get('mode') === 'recovery';
  const hashRaw = String(url.hash || '');
  const hashTabCandidate = hashRaw.replace(/^#/, '').toLowerCase();
  const initialHashTab = VALID_TABS.has(hashTabCandidate) ? hashTabCandidate : '';
  const hashParams = new URLSearchParams(hashRaw.startsWith('#') ? hashRaw.slice(1) : '');
  const rawErrorCode = url.searchParams.get('error_code')
    || url.searchParams.get('error')
    || hashParams.get('error_code')
    || hashParams.get('error')
    || '';
  const rawErrorDescription = url.searchParams.get('error_description')
    || hashParams.get('error_description')
    || '';
  const linkError = Boolean(rawErrorCode)
    || url.searchParams.has('error')
    || url.searchParams.has('error_code')
    || hashParams.has('error');
  const hasNonSectionHash = Boolean(hashRaw) && !initialHashTab;
  if (url.search || hasNonSectionHash) {
    history.replaceState(null, '', callback.pathname + (initialHashTab ? `#${initialHashTab}` : ''));
  }

  let language = 'ar';
  try { if (localStorage.getItem('rooh-lang') === 'en') language = 'en'; } catch {}
  let mode = 'login';
  let status = '';
  let supabaseClient = null;
  let auth = null;
  let busy = true;
  let capabilities = {
    enabled: false,
    google: true,
    emailPassword: true,
    emailPasswordExplicit: false,
    pushEnabled: false,
  };

  // A tab asked for in the link (/account.html#orders from "write a review") survives the sign-in round trip,
  // which comes back without the hash.
  let rememberedTab = '';
  try {
    if (initialHashTab) sessionStorage.setItem('rooh-account-tab', JSON.stringify({ tab: initialHashTab, at: Date.now() }));
    else {
      const saved = JSON.parse(sessionStorage.getItem('rooh-account-tab') || 'null');
      if (saved && Date.now() - saved.at < 15 * 60 * 1000) rememberedTab = String(saved.tab || '');
      sessionStorage.removeItem('rooh-account-tab');
    }
  } catch {}
  let activeTab = initialHashTab || (VALID_TABS.has(rememberedTab) ? rememberedTab : '') || 'messages';
  let activeMessageFilter = 'all';
  let messages = [];
  let orders = [];
  let loadingMessages = false;
  let loadingOrders = false;
  let messagesFeedback = '';
  let ordersFeedback = '';
  let claimFormOpen = false;
  let claimFeedback = '';
  let claimBusy = false;
  let highlightedOrderRef = '';
  // Reviews of delivered perfumes: "orderId:productId" -> { rating, status }, and the one open form.
  let myReviews = new Map();
  let reviewOpenKey = '';
  let reviewDraft = { rating: 5, body: '', files: [] };
  // Same limits as the review-media bucket and submit_product_review.
  const REVIEW_MEDIA_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm' };
  const REVIEW_MEDIA_MAX_BYTES = 50 * 1024 * 1024;
  function reviewFilesOk(files) {
    const videos = files.filter(f => f.type.startsWith('video/')).length;
    return files.every(f => REVIEW_MEDIA_TYPES[f.type] && f.size <= REVIEW_MEDIA_MAX_BYTES)
      && videos <= 1 && files.length - videos <= 4;
  }
  let reviewBusy = false;
  let reviewFeedback = '';
  const REVIEW_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  let inboxChannel = null;
  let dashboardVersion = 0;

  let pushVersion = 0;
  let pushRegistration = null;
  let pushPublicKey = '';
  let pushSubscription = null;
  let pushStatus = '';
  let pushBusy = false;

  const copy = key => text[key]?.[language === 'en' ? 1 : 0] || '';
  const setHidden = (el, isHidden) => { if (el) el.hidden = Boolean(isHidden); };
  const setDisabled = (el, isDisabled) => { if (el) el.disabled = Boolean(isDisabled); };
  const setText = (el, value) => { if (el) el.textContent = value == null ? '' : String(value); };
  const setAttr = (el, name, value) => { if (el && typeof el.setAttribute === 'function') el.setAttribute(name, String(value)); };
  const toggleClass = (el, name, force) => { el?.classList?.toggle?.(name, Boolean(force)); };

  function replaceChildrenSafe(container, children) {
    if (!container) return;
    if (typeof container.replaceChildren === 'function') {
      container.replaceChildren(...children);
    }
  }

  function makeEl(tag, className, textContent) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (textContent !== undefined) el.textContent = String(textContent ?? '');
    return el;
  }

  function formatDateTime(iso) {
    if (!iso) return '';
    const parsed = new Date(iso);
    if (Number.isNaN(parsed.getTime())) return String(iso);
    try {
      if (typeof Intl !== 'undefined' && typeof Intl.DateTimeFormat === 'function') {
        return new Intl.DateTimeFormat(language === 'en' ? 'en-US' : 'ar-EG', {
          dateStyle: 'medium',
          timeStyle: 'short',
        }).format(parsed);
      }
    } catch {}
    return parsed.toISOString().slice(0, 16).replace('T', ' ');
  }

  function formatMoney(amount) {
    const num = Number(amount);
    if (!Number.isFinite(num)) return '';
    const formatted = Math.round(num).toLocaleString(language === 'en' ? 'en-US' : 'ar-EG');
    return `${formatted} ${copy('currency')}`;
  }

  function statusLabel(rawStatus) {
    const keyMap = {
      pending: 'statusPending',
      confirmed: 'statusConfirmed',
      processing: 'statusProcessing',
      packing: 'statusProcessing',
      returned: 'statusReturned',
      shipped: 'statusShipped',
      delivered: 'statusDelivered',
      cancelled: 'statusCancelled',
    };
    const key = keyMap[String(rawStatus || '').toLowerCase()];
    return key ? copy(key) : String(rawStatus || '');
  }

  function categoryLabel(rawCategory) {
    const keyMap = {
      order_update: 'catOrderUpdate',
      support: 'catSupport',
      promo: 'catPromo',
      announcement: 'catAnnouncement',
    };
    const key = keyMap[String(rawCategory || '').toLowerCase()];
    return key ? copy(key) : '';
  }

  function isIosDevice() {
    if (typeof navigator === 'undefined') return false;
    return /iPhone|iPad|iPod/.test(navigator.userAgent || '')
      || (navigator.platform === 'MacIntel' && Number(navigator.maxTouchPoints || 0) > 1);
  }

  function isPushBrowserSupported() {
    return typeof navigator !== 'undefined'
      && 'serviceWorker' in navigator
      && typeof window !== 'undefined'
      && 'PushManager' in window
      && typeof Notification !== 'undefined';
  }

  function vapidKeyToUint8Array(base64Url) {
    if (typeof base64Url !== 'string' || typeof atob !== 'function' || typeof Uint8Array !== 'function') return base64Url;
    try {
      const padded = `${base64Url}${'='.repeat((4 - (base64Url.length % 4)) % 4)}`;
      const raw = atob(padded.replace(/-/g, '+').replace(/_/g, '/'));
      const bytes = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
      return bytes;
    } catch {
      return base64Url;
    }
  }

  function filteredMessages() {
    if (activeMessageFilter === 'order_update') {
      return messages.filter(msg => msg.category === 'order_update');
    }
    if (activeMessageFilter === 'promo') {
      return messages.filter(msg => msg.category === 'promo' || msg.category === 'announcement');
    }
    return messages;
  }

  function unreadMessagesCount() {
    return messages.reduce((sum, msg) => sum + (msg && msg.is_read === false ? 1 : 0), 0);
  }

  function renderBadges() {
    const unread = unreadMessagesCount();
    const unreadText = unread > 99 ? '99+' : String(unread);
    const unreadBadge = $('#customerUnreadBadge');
    setText(unreadBadge, unreadText);
    setHidden(unreadBadge, unread === 0);

    const msgTabBadge = $('#customerMessagesTabBadge');
    setText(msgTabBadge, unreadText);
    setHidden(msgTabBadge, unread === 0);

    const ordersTabBadge = $('#customerOrdersTabBadge');
    setText(ordersTabBadge, String(orders.length));
    setHidden(ordersTabBadge, orders.length === 0);

    const markAllBtn = $('#markAllMessagesRead');
    setDisabled(markAllBtn, unread === 0 || busy);
  }

  function renderMessages() {
    const list = $('#customerMessagesList');
    const empty = $('#customerMessagesEmpty');
    const feedbackEl = $('#customerMessagesFeedback');
    const msgFeedbackText = copy(messagesFeedback);
    setText(feedbackEl, msgFeedbackText);
    setHidden(feedbackEl, !msgFeedbackText);

    filterButtons.forEach(btn => {
      const active = btn.dataset?.messageFilter === activeMessageFilter;
      setAttr(btn, 'aria-pressed', active ? 'true' : 'false');
    });

    const visible = filteredMessages();
    setHidden(empty, loadingMessages || visible.length > 0);
    if (typeof document.createElement !== 'function' || !list) return;

    const cards = visible.map(msg => {
      const safeCat = ALLOWED_CATEGORIES.has(msg.category) ? msg.category : 'announcement';
      const card = makeEl('article', `customer-message-card${msg.is_read ? '' : ' is-unread'}`);

      const header = makeEl('div', 'message-card-header');
      const meta = makeEl('div', 'message-card-meta');
      meta.appendChild(makeEl('span', `message-category-badge cat-${safeCat}`, categoryLabel(safeCat)));
      if (!msg.is_read) {
        meta.appendChild(makeEl('span', 'message-unread-pill', copy('msgNew')));
      }
      header.appendChild(meta);
      if (msg.created_at) {
        header.appendChild(makeEl('time', 'message-date', formatDateTime(msg.created_at)));
      }
      card.appendChild(header);

      card.appendChild(makeEl('h3', 'message-title', msg.title || ''));
      card.appendChild(makeEl('p', 'message-body', msg.body || ''));

      if (msg.order_number || !msg.is_read) {
        const actions = makeEl('div', 'message-card-actions');
        if (msg.order_number) {
          const orderBtn = makeEl('button', 'message-order-link', `${copy('viewOrderPrefix')} ${msg.order_number}`);
          orderBtn.type = 'button';
          orderBtn.addEventListener('click', () => {
            highlightedOrderRef = String(msg.order_id || msg.order_number || '');
            switchDashboardTab('orders', true);
          });
          actions.appendChild(orderBtn);
        }
        if (!msg.is_read && msg.id) {
          const readBtn = makeEl('button', 'message-mark-read', copy('markRead'));
          readBtn.type = 'button';
          readBtn.addEventListener('click', () => { void markMessagesRead([msg.id]); });
          actions.appendChild(readBtn);
        }
        card.appendChild(actions);
      }
      return card;
    });

    replaceChildrenSafe(list, cards);
  }

  function parseOrderItems(rawItems) {
    if (Array.isArray(rawItems)) return rawItems;
    if (typeof rawItems === 'string') {
      try {
        const parsed = JSON.parse(rawItems);
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
    }
    return [];
  }

  function renderOrders() {
    const list = $('#customerOrdersList');
    const empty = $('#customerOrdersEmpty');
    const feedbackEl = $('#customerOrdersFeedback');
    const feedbackText = copy(ordersFeedback);
    setText(feedbackEl, feedbackText);
    setHidden(feedbackEl, !feedbackText);

    const claimToggle = $('#claimOrderToggle');
    const claimForm = $('#claimOrderForm');
    const claimSubmit = $('#claimOrderSubmit');
    const claimFeedbackEl = $('#claimOrderFeedback');
    setAttr(claimToggle, 'aria-expanded', claimFormOpen ? 'true' : 'false');
    setHidden(claimForm, !claimFormOpen);
    setDisabled(claimSubmit, claimBusy);
    setText(claimSubmit, copy(claimBusy ? 'claimBusy' : 'claimSubmit'));
    const claimText = copy(claimFeedback);
    setText(claimFeedbackEl, claimText);
    setHidden(claimFeedbackEl, !claimText);

    setHidden(empty, loadingOrders || orders.length > 0);
    if (typeof document.createElement !== 'function' || !list) return;

    const cards = orders.map(order => {
      const normalizedStatus = String(order.status || 'pending').toLowerCase();
      const safeStatus = ALLOWED_STATUSES.has(normalizedStatus) ? normalizedStatus : 'pending';
      const isHighlighted = Boolean(highlightedOrderRef)
        && (String(order.id) === highlightedOrderRef || String(order.order_number) === highlightedOrderRef);
      const card = makeEl('article', `customer-order-card${isHighlighted ? ' is-highlighted' : ''}`);

      const header = makeEl('div', 'order-card-header');
      const numWrap = makeEl('div', 'order-card-id');
      const numBdi = makeEl('bdi', 'order-num-pill', order.order_number || '—');
      setAttr(numBdi, 'dir', 'ltr');
      numWrap.appendChild(numBdi);
      if (order.created_at) {
        numWrap.appendChild(makeEl('time', 'order-date', formatDateTime(order.created_at)));
      }
      header.appendChild(numWrap);
      header.appendChild(makeEl('span', `order-status-badge status-${safeStatus}`, statusLabel(order.status || 'pending')));
      card.appendChild(header);

      const items = parseOrderItems(order.items);
      if (items.length > 0) {
        const itemsList = makeEl('ul', 'order-items-list');
        for (const item of items) {
          if (!item || typeof item !== 'object') continue;
          const row = makeEl('li', 'order-item-row');
          const itemName = language === 'en'
            ? (item.latin || item.name || copy('fragranceFallback'))
            : (item.name || item.latin || copy('fragranceFallback'));
          const size = item.selectedSize || item.selected_size;
          const qty = Number(item.qty) > 0 ? Number(item.qty) : 1;
          const labelParts = [itemName];
          if (size) labelParts.push(`(${size})`);
          labelParts.push(`× ${qty}`);

          const mainLine = makeEl('div', 'order-item-main');
          mainLine.appendChild(makeEl('span', 'order-item-name', labelParts.join(' ')));
          const unitPrice = Number(item.price);
          if (Number.isFinite(unitPrice) && unitPrice > 0) {
            mainLine.appendChild(makeEl('span', 'order-item-price', formatMoney(unitPrice * qty)));
          }
          row.appendChild(mainLine);

          if (item.is_custom_box && Array.isArray(item.box_items) && item.box_items.length > 0) {
            row.appendChild(makeEl('small', 'order-box-items', item.box_items.join(' • ')));
          }
          if (safeStatus === 'delivered' && !item.is_custom_box && REVIEW_ID.test(String(item.id || ''))) {
            row.appendChild(reviewControl(order, item));
          }
          itemsList.appendChild(row);
        }
        card.appendChild(itemsList);
      }

      const meta = makeEl('div', 'order-card-meta');
      if (order.bosta_tracking_number) {
        const trackRow = makeEl('div', 'order-tracking-row');
        trackRow.appendChild(makeEl('span', 'order-meta-label', `${copy('trackingLabel')}: `));
        const trackVal = makeEl('bdi', 'order-tracking-code', order.bosta_tracking_number);
        setAttr(trackVal, 'dir', 'ltr');
        trackRow.appendChild(trackVal);
        meta.appendChild(trackRow);
      }
      if (order.address) {
        meta.appendChild(makeEl('p', 'order-address', order.address));
      }

      const totals = makeEl('div', 'order-totals-row');
      const subtotal = Number(order.total || 0);
      const shippingFee = Number(order.bosta_checkout_fee || 0);
      if (shippingFee > 0) {
        totals.appendChild(makeEl('span', 'order-fee-breakdown', `${copy('subtotalLabel')}: ${formatMoney(subtotal)} • ${copy('shippingLabel')}: ${formatMoney(shippingFee)}`));
        totals.appendChild(makeEl('strong', 'order-total-amount', `${copy('totalLabel')}: ${formatMoney(subtotal + shippingFee)}`));
      } else {
        totals.appendChild(makeEl('strong', 'order-total-amount', `${copy('totalLabel')}: ${formatMoney(subtotal)}`));
      }
      meta.appendChild(totals);
      card.appendChild(meta);

      return card;
    });

    replaceChildrenSafe(list, cards);
  }

  // A delivered perfume: its review state, a button that opens the form, or the form itself.
  function reviewControl(order, item) {
    const key = `${order.id}:${item.id}`;
    const done = myReviews.get(key);
    if (done) {
      const state = done.status === 'approved' ? 'reviewShown' : done.status === 'hidden' ? 'reviewHiddenState' : 'reviewWaiting';
      return makeEl('small', 'order-review-done', `${'★'.repeat(done.rating)} · ${copy(state)}`);
    }
    if (reviewOpenKey !== key) {
      const open = makeEl('button', 'account-secondary-btn order-review-toggle', copy('reviewOpen'));
      open.type = 'button';
      open.addEventListener('click', () => {
        reviewOpenKey = key;
        reviewDraft = { rating: 5, body: '', files: [] };
        reviewFeedback = '';
        renderOrders();
      });
      return open;
    }
    const form = makeEl('form', 'claim-order-form order-review-form');
    const stars = makeEl('fieldset', 'order-review-stars');
    stars.appendChild(makeEl('legend', '', copy('reviewRating')));
    for (let n = 1; n <= 5; n++) {
      const label = makeEl('label', '');
      const input = makeEl('input', '');
      input.type = 'radio';
      input.name = `review-${key}`;
      input.value = String(n);
      input.checked = reviewDraft.rating === n;
      input.addEventListener('change', () => { reviewDraft.rating = n; });
      label.append(input, makeEl('span', '', '★'.repeat(n)));
      stars.appendChild(label);
    }
    const bodyLabel = makeEl('label', '');
    const body = makeEl('textarea', '');
    body.maxLength = 1000;
    body.rows = 3;
    body.value = reviewDraft.body;
    body.addEventListener('input', () => { reviewDraft.body = body.value; });
    bodyLabel.append(makeEl('span', '', copy('reviewBody')), body);
    const mediaLabel = makeEl('label', 'order-review-media');
    const picker = makeEl('input', '');
    picker.type = 'file';
    picker.multiple = true;
    picker.accept = Object.keys(REVIEW_MEDIA_TYPES).join(',');
    picker.disabled = reviewBusy;
    picker.addEventListener('change', () => {
      const next = [...reviewDraft.files, ...picker.files];
      if (reviewFilesOk(next)) { reviewDraft.files = next; reviewFeedback = ''; } else reviewFeedback = 'reviewMediaLimit';
      renderOrders();
    });
    mediaLabel.append(makeEl('span', '', copy('reviewMedia')), makeEl('small', '', copy('reviewMediaHint')), picker);
    const chosen = makeEl('div', 'order-review-files');
    if (reviewDraft.files.length) {
      chosen.append(makeEl('span', '', reviewDraft.files.map(f => f.name).join('، ')));
      const clear = makeEl('button', 'account-secondary-btn', copy('reviewMediaClear'));
      clear.type = 'button';
      clear.disabled = reviewBusy;
      clear.addEventListener('click', () => { reviewDraft.files = []; renderOrders(); });
      chosen.append(clear);
    }
    const send = makeEl('button', 'account-primary-btn', copy(reviewBusy ? (reviewDraft.files.length ? 'reviewUploading' : 'reviewBusy') : 'reviewSubmit'));
    send.type = 'submit';
    send.disabled = reviewBusy;
    const cancel = makeEl('button', 'account-secondary-btn', copy('reviewCancel'));
    cancel.type = 'button';
    cancel.addEventListener('click', () => { reviewOpenKey = ''; renderOrders(); });
    const actions = makeEl('div', 'order-review-actions');
    actions.append(send, cancel);
    form.append(stars, bodyLabel, mediaLabel, chosen, actions);
    if (reviewFeedback) {
      const feedback = makeEl('p', 'customer-section-feedback', copy(reviewFeedback));
      feedback.setAttribute('role', 'status');
      form.appendChild(feedback);
    }
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (reviewBusy) return;
      reviewBusy = true;
      reviewFeedback = '';
      renderOrders();
      try {
        // Files go into the customer's own folder first; the review then names them.
        const media = [];
        if (reviewDraft.files.length) {
          const { data: who } = await supabaseClient.auth.getUser();
          const uid = who?.user?.id;
          if (!uid) throw new Error('NO_USER');
          for (const file of reviewDraft.files) {
            const path = `${uid}/${crypto.randomUUID().replace(/-/g, '')}.${REVIEW_MEDIA_TYPES[file.type]}`;
            const { error: upErr } = await supabaseClient.storage.from('review-media').upload(path, file, { contentType: file.type });
            if (upErr) throw upErr;
            media.push({ path });
          }
        }
        const { data, error } = await supabaseClient.rpc('submit_product_review', {
          p_order_id: order.id, p_product_id: item.id, p_rating: reviewDraft.rating, p_body: reviewDraft.body, p_media: media,
        });
        if (error && !/REVIEW_EXISTS/.test(error.message || '')) throw error;
        if (error) await loadMyReviews();
        else myReviews.set(key, { rating: data.rating, status: data.status });
        reviewOpenKey = '';
      } catch {
        reviewFeedback = 'reviewFailed';
      } finally {
        reviewBusy = false;
        renderOrders();
      }
    });
    return form;
  }

  async function loadMyReviews() {
    const { data, error } = await supabaseClient.rpc('get_my_reviews');
    if (error || !Array.isArray(data)) return;
    myReviews = new Map(data.map(r => [`${r.order_id}:${r.product_id}`, { rating: r.rating, status: r.status }]));
  }

  function renderPush() {
    const btn = $('#customerPushBtn');
    const feedback = $('#customerPushFeedback');
    const iosGuide = $('#customerIosPushGuide');

    const pushMessageKey = {
      enabled: 'pushEnabled',
      disabled: 'pushDisabled',
      denied: 'pushDenied',
      unverified: 'pushUnverified',
      unavailable: 'pushUnavailable',
      iosGuide: 'pushIosGuideNote',
      iosGoogleOnly: 'pushIosGoogleOnly',
      error: 'pushError',
    }[pushStatus];

    const feedbackText = pushMessageKey ? copy(pushMessageKey) : '';
    setText(feedback, feedbackText);
    setHidden(feedback, !feedbackText);

    setText(btn, copy(pushSubscription ? 'pushDisable' : 'pushEnable'));
    setDisabled(btn, pushBusy || !pushRegistration || mode !== 'profile');
    setHidden(iosGuide, !(mode === 'profile' && pushStatus === 'iosGuide' && capabilities.emailPasswordExplicit === true));
  }

  function renderDashboard() {
    dashboardTabs.forEach(tabBtn => {
      const selected = tabBtn.dataset?.dashboardTab === activeTab;
      setAttr(tabBtn, 'aria-selected', selected ? 'true' : 'false');
    });
    setHidden($('#customerMessagesView'), activeTab !== 'messages');
    setHidden($('#customerOrdersView'), activeTab !== 'orders');
    setHidden($('#customerSettingsView'), activeTab !== 'settings');
    renderBadges();
    renderMessages();
    renderOrders();
    renderPush();
  }

  function render() {
    document.documentElement.lang = language;
    document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
    document.title = `${copy('pageTitle')} | Rou7 Perfume`;
    for (const element of document.querySelectorAll('[data-account-copy]') || []) {
      element.textContent = copy(element.dataset.accountCopy);
    }
    for (const element of document.querySelectorAll('[data-account-label]') || []) {
      element.setAttribute('aria-label', copy(element.dataset.accountLabel));
    }

    const allowEmailPassword = capabilities.emailPassword !== false;
    const isAuthEntryMode = mode === 'login' || mode === 'register';
    const showGoogle = Boolean(auth && capabilities.google !== false && isAuthEntryMode);
    const showEmailForm = mode !== 'profile' && (!isAuthEntryMode || allowEmailPassword);
    const showTabs = isAuthEntryMode && allowEmailPassword;

    const [title, intro, action] = modes[mode];
    const resolvedIntro = isAuthEntryMode && !allowEmailPassword && capabilities.google === false
      ? 'setup'
      : mode === 'login' && !allowEmailPassword && capabilities.google !== false
        ? 'googleOnlyIntro'
        : intro;
    setText($('#accountTitle'), copy(title));
    setText($('#accountIntro'), copy(resolvedIntro));
    setText($('#accountFeedback'), copy(status));

    toggleClass($('#accountPanel'), 'is-authenticated', mode === 'profile');

    const googleBtn = $('#accountGoogle');
    setHidden(googleBtn, !showGoogle);
    setDisabled(googleBtn, !showGoogle || busy);
    setAttr(googleBtn, 'aria-label', copy('googleContinue'));
    setHidden($('#accountAuthDivider'), !(showGoogle && showEmailForm));

    setHidden($('#accountTabs'), !showTabs);
    tabs.forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.accountMode === mode));
      button.disabled = busy;
    });
    setHidden($('#accountReset'), mode !== 'login' || !allowEmailPassword);
    setDisabled($('#accountReset'), !auth || busy || !allowEmailPassword);
    setHidden($('#accountBack'), mode !== 'reset' && mode !== 'update');
    setDisabled($('#accountBack'), busy);
    setHidden($('#customerProfile'), mode !== 'profile');
    setDisabled($('#customerSignOut'), busy);

    form.hidden = !showEmailForm;
    $('#accountEmailField').hidden = mode === 'update';
    $('#accountPasswordField').hidden = mode === 'reset';
    email.disabled = !auth || busy || !showEmailForm || mode === 'update';
    password.disabled = !auth || busy || !showEmailForm || mode === 'reset';
    password.autocomplete = mode === 'login' ? 'current-password' : 'new-password';
    password.minLength = mode === 'register' || mode === 'update' ? 8 : 0;
    submit.textContent = copy(busy && auth ? 'busy' : action);
    submit.disabled = !auth || busy || !showEmailForm;

    if (mode === 'profile') {
      renderDashboard();
    } else {
      setHidden($('#customerIosPushGuide'), true);
    }
  }

  function cleanupInboxChannel() {
    if (!inboxChannel) return;
    const ch = inboxChannel;
    inboxChannel = null;
    try {
      if (typeof supabaseClient?.removeChannel === 'function') {
        void supabaseClient.removeChannel(ch);
      } else if (typeof ch.unsubscribe === 'function') {
        void ch.unsubscribe();
      }
    } catch {}
  }

  function clearDashboardState() {
    dashboardVersion += 1;
    pushVersion += 1;
    cleanupInboxChannel();
    activeTab = 'messages';
    activeMessageFilter = 'all';
    messages = [];
    orders = [];
    loadingMessages = false;
    loadingOrders = false;
    messagesFeedback = '';
    ordersFeedback = '';
    claimFormOpen = false;
    claimFeedback = '';
    claimBusy = false;
    highlightedOrderRef = '';
    pushRegistration = null;
    pushPublicKey = '';
    pushSubscription = null;
    pushStatus = '';
    pushBusy = false;
    replaceChildrenSafe($('#customerMessagesList'), []);
    replaceChildrenSafe($('#customerOrdersList'), []);
  }

  function show(next, feedback = '') {
    mode = next;
    status = feedback;
    password.value = '';
    if (next !== 'profile') {
      clearDashboardState();
      setText($('#customerEmail'), '');
    }
    render();
  }

  function switchDashboardTab(nextTab, syncUrl = false) {
    if (!VALID_TABS.has(nextTab)) return;
    activeTab = nextTab;
    if (syncUrl) {
      try { history.replaceState(null, '', `${callback.pathname}#${activeTab}`); } catch {}
    }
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

  async function getCustomerAccessToken() {
    if (typeof auth?.getSession !== 'function') return '';
    try {
      const { data } = await auth.getSession();
      return data?.session?.access_token || '';
    } catch {
      return '';
    }
  }

  async function requestCustomerPush(action, data = {}, timeoutMs = 10000) {
    const accessToken = await getCustomerAccessToken();
    if (!accessToken) throw new Error('Customer session required');
    const res = await fetch('/api/order-notifications', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ action, ...data }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) throw new Error('Could not update customer push notifications');
    return res.json();
  }

  async function initCustomerPush(version) {
    pushRegistration = null;
    pushPublicKey = '';
    pushSubscription = null;
    pushStatus = '';
    renderPush();

    if (!capabilities.pushEnabled) {
      pushStatus = 'unavailable';
      renderPush();
      return;
    }

    if (!isPushBrowserSupported()) {
      if (isIosDevice()) {
        pushStatus = capabilities.emailPasswordExplicit === true ? 'iosGuide' : 'iosGoogleOnly';
      } else {
        pushStatus = 'unavailable';
      }
      renderPush();
      return;
    }

    try {
      const settings = await requestCustomerPush('customer-settings');
      if (version !== pushVersion || mode !== 'profile') return;
      if (!settings?.enabled || !settings?.publicKey) {
        pushStatus = 'unavailable';
        renderPush();
        return;
      }
      await navigator.serviceWorker.register('/order-notification-sw.js');
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      if (version !== pushVersion || mode !== 'profile') return;
      pushPublicKey = settings.publicKey;
      pushRegistration = registration;
      pushSubscription = subscription || null;
      pushStatus = pushSubscription ? 'enabled' : '';
    } catch {
      if (version !== pushVersion || mode !== 'profile') return;
      pushStatus = 'unavailable';
    }
    renderPush();
  }

  async function cleanupPushBeforeSignOut() {
    try {
      let sub = pushSubscription;
      if (!sub && typeof navigator !== 'undefined' && navigator.serviceWorker) {
        const reg = pushRegistration
          || (typeof navigator.serviceWorker.getRegistration === 'function'
            ? await navigator.serviceWorker.getRegistration('/order-notification-sw.js').catch(() => null)
            : null);
        if (reg?.pushManager && typeof reg.pushManager.getSubscription === 'function') {
          sub = await reg.pushManager.getSubscription().catch(() => null);
        }
      }
      if (sub?.endpoint) {
        await requestCustomerPush('customer-unsubscribe', { endpoint: sub.endpoint }, 2500).catch(() => {});
        if (typeof sub.unsubscribe === 'function') {
          await sub.unsubscribe().catch(() => {});
        }
      }
    } catch {}
    pushSubscription = null;
  }

  function handleRealtimeMessageInsert(record) {
    if (!record?.id || mode !== 'profile') return;
    if (messages.some(item => item.id === record.id)) return;
    messages = [record, ...messages];
    renderDashboard();
    if (typeof window !== 'undefined') void window.RoohCustomerSession?.refreshAccountIndicator?.();
  }

  function handleRealtimeMessageUpdate(record) {
    if (!record?.id || mode !== 'profile') return;
    let updated = false;
    messages = messages.map(item => {
      if (item.id === record.id) {
        updated = true;
        return { ...item, ...record };
      }
      return item;
    });
    if (updated) {
      renderDashboard();
      if (typeof window !== 'undefined') void window.RoohCustomerSession?.refreshAccountIndicator?.();
    }
  }

  function subscribeToInboxRealtime(userId) {
    cleanupInboxChannel();
    if (!userId || typeof supabaseClient?.channel !== 'function') return;
    try {
      const channel = supabaseClient.channel(`customer-inbox-${userId}`);
      if (!channel || typeof channel.on !== 'function') return;
      inboxChannel = channel
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'customer_messages', filter: `user_id=eq.${userId}` },
          payload => handleRealtimeMessageInsert(payload?.new),
        )
        .on(
          'postgres_changes',
          { event: 'UPDATE', schema: 'public', table: 'customer_messages', filter: `user_id=eq.${userId}` },
          payload => handleRealtimeMessageUpdate(payload?.new),
        );
      if (typeof inboxChannel?.subscribe === 'function') {
        inboxChannel.subscribe();
      }
    } catch {}
  }

  async function loadCustomerOrders(version = dashboardVersion) {
    if (typeof supabaseClient?.rpc !== 'function') {
      if (version === dashboardVersion) {
        loadingOrders = false;
        renderOrders();
      }
      return;
    }
    loadingOrders = true;
    try {
      const [{ data, error }] = await Promise.all([
        supabaseClient.rpc('get_customer_orders'),
        loadMyReviews().catch(() => {}),
      ]);
      if (version !== dashboardVersion || mode !== 'profile') return;
      if (error) {
        ordersFeedback = 'unavailable';
      } else {
        orders = Array.isArray(data) ? data : [];
        ordersFeedback = '';
      }
    } catch {
      if (version !== dashboardVersion || mode !== 'profile') return;
      ordersFeedback = 'unavailable';
    } finally {
      if (version === dashboardVersion) loadingOrders = false;
    }
    renderDashboard();
  }

  async function loadCustomerMessages(version = dashboardVersion) {
    if (typeof supabaseClient?.from !== 'function') {
      if (version === dashboardVersion) {
        loadingMessages = false;
        renderMessages();
      }
      return;
    }
    loadingMessages = true;
    try {
      const { data, error } = await supabaseClient
        .from('customer_messages')
        .select('id, order_id, order_number, category, title, body, is_read, read_at, created_at')
        .order('created_at', { ascending: false })
        .limit(100);
      if (version !== dashboardVersion || mode !== 'profile') return;
      if (error) {
        messagesFeedback = 'unavailable';
      } else {
        messages = Array.isArray(data) ? data : [];
        messagesFeedback = '';
      }
    } catch {
      if (version !== dashboardVersion || mode !== 'profile') return;
      messagesFeedback = 'unavailable';
    } finally {
      if (version === dashboardVersion) loadingMessages = false;
    }
    renderDashboard();
  }

  async function markMessagesRead(messageIds = null) {
    if (typeof supabaseClient?.rpc !== 'function' || mode !== 'profile') return;
    const version = dashboardVersion;
    const targetIds = Array.isArray(messageIds) && messageIds.length > 0 ? messageIds : null;
    try {
      const { error } = await supabaseClient.rpc('mark_customer_messages_read', {
        p_message_ids: targetIds,
      });
      if (version !== dashboardVersion || mode !== 'profile') return;
      if (error) {
        messagesFeedback = 'unavailable';
        renderMessages();
        return;
      }
      const nowIso = new Date().toISOString();
      const targetSet = targetIds ? new Set(targetIds) : null;
      messages = messages.map(msg => (
        !msg.is_read && (!targetSet || targetSet.has(msg.id))
          ? { ...msg, is_read: true, read_at: msg.read_at || nowIso }
          : msg
      ));
      messagesFeedback = '';
      renderDashboard();
      if (typeof window !== 'undefined') void window.RoohCustomerSession?.refreshAccountIndicator?.();
    } catch {
      if (version !== dashboardVersion || mode !== 'profile') return;
      messagesFeedback = 'unavailable';
      renderMessages();
    }
  }

  async function showUser(user, recovering = false) {
    if (!user?.email_confirmed_at || !user.email || user.is_anonymous === true) {
      await auth.signOut({ scope: 'local' });
      show('login', 'verifyEmail');
      return;
    }
    const { role, roles } = user.app_metadata || {};
    if (String(role).toLowerCase() === 'admin' || (Array.isArray(roles) && roles.some(entry => String(entry).toLowerCase() === 'admin'))) {
      await auth.signOut({ scope: 'local' });
      show('login', 'staff');
      return;
    }
    if (recovering) {
      show('update');
      return;
    }

    setText($('#customerEmail'), user.email);
    loadingOrders = true;
    loadingMessages = true;
    show('profile');

    const dVersion = ++dashboardVersion;
    const pVersion = ++pushVersion;
    subscribeToInboxRealtime(user.id);
    void Promise.allSettled([
      loadCustomerOrders(dVersion),
      loadCustomerMessages(dVersion),
      initCustomerPush(pVersion),
    ]);
  }

  for (const button of tabs) {
    button.addEventListener('click', () => show(button.dataset.accountMode, auth ? '' : status));
  }
  for (const button of dashboardTabs) {
    button.addEventListener('click', () => {
      const nextTab = button.dataset?.dashboardTab;
      if (nextTab) switchDashboardTab(nextTab, true);
    });
  }
  for (const button of filterButtons) {
    button.addEventListener('click', () => {
      const filter = button.dataset?.messageFilter;
      if (!VALID_FILTERS.has(filter)) return;
      activeMessageFilter = filter;
      renderMessages();
    });
  }

  $('#accountReset').addEventListener('click', () => show('reset'));
  $('#accountLanguage').addEventListener('click', () => {
    language = language === 'ar' ? 'en' : 'ar';
    try { localStorage.setItem('rooh-lang', language); } catch {}
    render();
  });

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('hashchange', () => {
      const candidate = String(location.hash || '').replace(/^#/, '').toLowerCase();
      if (VALID_TABS.has(candidate) && mode === 'profile') {
        switchDashboardTab(candidate, false);
      }
    });
  }

  async function withBusy(action) {
    if (!auth || busy) return;
    busy = true;
    status = '';
    render();
    try { await action(); } catch { status = 'unavailable'; }
    finally { busy = false; render(); }
  }

  $('#accountGoogle')?.addEventListener('click', () => withBusy(async () => {
    const { error } = await auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: callback.href },
    });
    if (error) {
      status = feedbackFor(error, 'unavailable');
    }
  }));

  $('#accountBack').addEventListener('click', () => withBusy(async () => {
    if (mode === 'update') {
      const { error } = await auth.signOut({ scope: 'local' });
      if (error) { status = 'unavailable'; return; }
    }
    show('login');
  }));

  $('#customerSignOut').addEventListener('click', () => withBusy(async () => {
    dashboardVersion += 1;
    pushVersion += 1;
    cleanupInboxChannel();
    await cleanupPushBeforeSignOut();
    const { error } = await auth.signOut({ scope: 'local' });
    if (error) { status = 'unavailable'; return; }
    show('login');
    if (typeof window !== 'undefined') void window.RoohCustomerSession?.refreshAccountIndicator?.();
  }));

  $('#markAllMessagesRead')?.addEventListener('click', () => {
    void markMessagesRead(null);
  });

  $('#claimOrderToggle')?.addEventListener('click', () => {
    claimFormOpen = !claimFormOpen;
    if (!claimFormOpen) claimFeedback = '';
    renderOrders();
  });

  $('#claimOrderForm')?.addEventListener('submit', async event => {
    event.preventDefault();
    if (claimBusy || mode !== 'profile' || typeof supabaseClient?.rpc !== 'function') return;
    const claimForm = $('#claimOrderForm');
    const orderNumber = String(claimForm?.elements?.orderNumber?.value ?? $('#claimOrderNumber')?.value ?? '').trim();
    const phone = String(claimForm?.elements?.phone?.value ?? $('#claimOrderPhone')?.value ?? '').trim();
    if (!orderNumber || !phone) return;

    const version = dashboardVersion;
    claimBusy = true;
    claimFeedback = '';
    renderOrders();
    try {
      const { data, error } = await supabaseClient.rpc('claim_customer_order', {
        p_order_number: orderNumber,
        p_phone: phone,
      });
      if (version !== dashboardVersion || mode !== 'profile') return;
      if (error) {
        const msg = `${error.code || ''} ${error.message || ''}`;
        claimFeedback = /RATE_LIMITED/i.test(msg) || error.status === 429 ? 'claimRateLimited' : 'unavailable';
        return;
      }
      if (data?.linked === true) {
        claimFeedback = 'claimSuccess';
        if (typeof claimForm?.reset === 'function') claimForm.reset();
        if ($('#claimOrderNumber')) $('#claimOrderNumber').value = '';
        if ($('#claimOrderPhone')) $('#claimOrderPhone').value = '';
        await Promise.allSettled([
          loadCustomerOrders(version),
          loadCustomerMessages(version),
        ]);
        if (typeof window !== 'undefined') void window.RoohCustomerSession?.refreshAccountIndicator?.();
      } else {
        claimFeedback = 'claimMismatch';
      }
    } catch {
      if (version !== dashboardVersion || mode !== 'profile') return;
      claimFeedback = 'unavailable';
    } finally {
      if (version === dashboardVersion) {
        claimBusy = false;
        renderOrders();
      }
    }
  });

  $('#customerPushBtn')?.addEventListener('click', async () => {
    if (!pushRegistration || pushBusy || mode !== 'profile') return;
    const version = pushVersion;
    pushBusy = true;
    renderPush();
    try {
      if (pushSubscription) {
        const device = pushSubscription;
        await requestCustomerPush('customer-unsubscribe', { endpoint: device.endpoint });
        if (typeof device.unsubscribe === 'function') {
          await device.unsubscribe();
        }
        if (version !== pushVersion || mode !== 'profile') return;
        pushSubscription = null;
        pushStatus = 'disabled';
      } else {
        const device = await pushRegistration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: vapidKeyToUint8Array(pushPublicKey),
        });
        try {
          if (version !== pushVersion || mode !== 'profile') throw new Error('Customer session ended');
          const subscriptionPayload = typeof device.toJSON === 'function' ? device.toJSON() : device;
          const result = await requestCustomerPush('customer-subscribe', {
            subscription: subscriptionPayload,
            language,
          });
          if (version !== pushVersion || mode !== 'profile') return;
          pushSubscription = device;
          pushStatus = result?.testAccepted ? 'enabled' : 'unverified';
        } catch (err) {
          if (typeof device?.unsubscribe === 'function') {
            await device.unsubscribe().catch(() => {});
          }
          throw err;
        }
      }
    } catch {
      if (version !== pushVersion || mode !== 'profile') return;
      pushStatus = typeof Notification !== 'undefined' && Notification.permission === 'denied' ? 'denied' : 'error';
    } finally {
      if (version === pushVersion) {
        pushBusy = false;
        renderPush();
      }
    }
  });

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
      const settingsJson = await settings.json();
      if (settingsJson?.enabled !== true) { status = 'setup'; return; }
      capabilities = {
        enabled: true,
        google: settingsJson.google !== false,
        emailPassword: settingsJson.emailPassword !== false,
        emailPasswordExplicit: settingsJson.emailPassword === true,
        pushEnabled: settingsJson.pushEnabled === true,
      };
      const config = window.RoohConstants;
      supabaseClient = window.supabase.createClient(config.SUPABASE_URL, config.SUPABASE_ANON, {
        auth: { storageKey: 'rou7-customer-session-v1', flowType: 'pkce', detectSessionInUrl: false },
      });
      auth = supabaseClient.auth;
      auth.onAuthStateChange(event => {
        if (event === 'SIGNED_OUT' && !busy) {
          show('login');
          if (typeof window !== 'undefined') void window.RoohCustomerSession?.refreshAccountIndicator?.();
        }
      });
      if (linkError || (isRecoveryCallback && !authCode)) {
        status = rawErrorCode === 'signup_disabled' || /signups?\s+not\s+allowed/i.test(rawErrorDescription)
          ? 'signupDisabled'
          : rawErrorCode === 'access_denied' && !isRecoveryCallback
            ? 'oauthCancelled'
            : 'expired';
        return;
      }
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
