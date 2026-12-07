(() => {
  // ── Traffic Analytics State (must be declared early to avoid TDZ) ──────────────────────────────────────────
  let trafficTimeRange = 'all';
  let serverTrafficEvents = null;
  let trafficRequest = null;
  let trafficVersion = 0;
  let storeEditor = null;
  let orderPushVersion = 0;
  let orderPushRegistration = null;
  let orderPushPublicKey = '';
  let orderPushSubscription = null;
  let orderPushStatus = '';
  let orderPushCapabilities = { push: false, telegram: false };
  let orderPushSettingsLoaded = false;
  let orderAlertsTesting = false;
  let orderAlertsTestResult = null;
  const META_CATALOG_FEED_URL = 'https://rou7-perfumes.vercel.app/catalog.xml';
  let metaIntegrationVersion = 0;
  let metaIntegrationState = {
    loaded: false,
    enabled: false,
    pixelId: '',
    capiEnabled: false,
    whatsapp: false,
    metaError: false,
    waError: false,
  };
  let metaCatalogCopiedTimer = null;
  let metaCatalogCopied = false;
  let metaCatalogCopyManualHint = false;

  // ── Fault-Tolerant Architectural Primitives (fallback if utils.js not loaded) ──────────────────────────────
  const $ = window.RoohUtils?.$ || (selector => { try { return document.querySelector(selector); } catch (_) { return null; } });
  const $$ = window.RoohUtils?.$$ || (selector => { try { return [...document.querySelectorAll(selector)]; } catch (_) { return []; } });
  const safeOn = window.RoohUtils?.safeOn || function(selectorOrEl, event, handler, options) {
    if (!selectorOrEl) return;
    try {
      const elements = typeof selectorOrEl === 'string'
        ? $$(selectorOrEl)
        : (selectorOrEl instanceof NodeList || Array.isArray(selectorOrEl) ? selectorOrEl : [selectorOrEl]);
      elements.forEach(el => {
        if (el && typeof el.addEventListener === 'function') {
          el.addEventListener(event, function(e) {
            try {
              return handler.call(this, e);
            } catch (err) {
              console.warn(`[Event notice on ${event} (${selectorOrEl})]:`, err);
            }
          }, options);
        }
      });
    } catch (err) {
      console.warn(`[safeOn notice for ${selectorOrEl}]:`, err);
    }
  };

  const safeModule = window.RoohUtils?.safeModule || function(name, initFn) {
    try {
      initFn();
    } catch (err) {
      console.warn(`[Module skipped safely: ${name}]:`, err);
    }
  };

  // ── Supabase & Admin Auth config ──────────────────────────────────────────
  const SUPABASE_URL  = window.RoohConstants?.SUPABASE_URL || 'https://qnqawxaktgbxewhwiikr.supabase.co';
  const SUPABASE_ANON = window.RoohConstants?.SUPABASE_ANON || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFucWF3eGFrdGdieGV3aHdpaWtyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYyMzk3MjcsImV4cCI6MjExMTgxNTcyN30.50PDoVyLyAlaZLIS5jlsrRRpUzOWKosmqTUYrQckgKk';

  const adminAuth = window.RoohAdminAuth?.createAdminAuth({
    supabaseUrl: SUPABASE_URL,
    supabaseAnon: SUPABASE_ANON,
    onAuthLost: reason => lockAdminDashboard(reason),
  });

  async function getAdminHeaders(extraHeaders = {}) {
    if (!adminAuth) {
      throw new Error('تعذر تهيئة نظام مصادقة الإدارة.');
    }
    return adminAuth.getAuthHeaders(extraHeaders);
  }

  const orderPushMessages = {
    unsupported: ['على الآيفون أو الآيباد، افتح لوحة رُوح من الشاشة الرئيسية لتفعيل الإشعارات.', 'On iPhone or iPad, open the Rou7 dashboard from your Home Screen to enable alerts.'],
    unavailable: ['إشعارات الجهاز غير متاحة حاليًا.', 'Device alerts are currently unavailable.'],
    enabled: ['إشعارات الطلبات مفعّلة على الجهاز ده.', 'Order alerts are enabled on this device.'],
    disabled: ['تم إيقاف إشعارات الطلبات على الجهاز ده.', 'Order alerts are off on this device.'],
    denied: ['اسمح بإشعارات الموقع من إعدادات المتصفح أو الجهاز وحاول تاني.', 'Allow notifications for this site in your browser or device settings and try again.'],
    unverified: ['اتحفظ الاشتراك، لكن خدمة الإشعارات ما قبلتش رسالة الاختبار. جرّب إيقاف الإشعارات وتفعيلها تاني.', 'The subscription was saved, but the push service did not accept the test alert. Turn alerts off and back on to retry.'],
    serviceBlocked: [
      'متصفحك منع خدمة الإشعارات (في Brave فعّل Google services for push messaging من الإعدادات، أو افصل VPN وجرّب تاني من Chrome).',
      'Your browser blocked the push service (in Brave enable Google services for push messaging, or disable VPN/ad-blocker and try again in Chrome).',
    ],
    unsupportedDevice: ['المتصفح ده غير مدعوم لإشعارات الويب حالياً. جرّب Chrome أو متصفح حديث تاني.', 'This browser push service is not supported yet. Try Chrome or another modern browser.'],
    error: ['تعذر ضبط الإشعارات. جرّب تاني.', 'Could not update alerts. Try again.'],
    testing: ['جاري إرسال إشعار الاختبار…', 'Sending test alert…'],
    testError: ['تعذر إرسال إشعار الاختبار. جرّب تاني.', 'Could not send the test alert. Try again.'],
    telegramActive: ['تنبيهات تيليجرام مفعّلة.', 'Telegram alerts are active.'],
    telegramUnconfigured: [
      'تيليجرام غير مفعّل بعد (أضف TELEGRAM_BOT_TOKEN و TELEGRAM_CHAT_ID في Vercel).',
      'Telegram is not configured yet (add TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID in Vercel).',
    ],
  };

  function formatTestAlertFeedback(result, en) {
    if (!result) return { text: '', isError: false };
    if (result.status === 'error') {
      return { text: orderPushMessages.testError[en ? 1 : 0], isError: true };
    }
    const sent = Math.max(0, Number(result.push?.sent) || 0);
    const failed = Math.max(0, Number(result.push?.failed) || 0);
    let pushText;
    if (sent > 0 && failed === 0) {
      pushText = en
        ? `Web Push: sent (${sent})`
        : `إشعار المتصفح: تم الإرسال (${arabicNum(sent)})`;
    } else if (sent > 0 && failed > 0) {
      pushText = en
        ? `Web Push: ${sent} sent, ${failed} failed`
        : `إشعار المتصفح: أُرسل ${arabicNum(sent)} وتعذّر ${arabicNum(failed)}`;
    } else if (failed > 0) {
      pushText = en
        ? `Web Push: failed (${failed})`
        : `إشعار المتصفح: تعذّر الإرسال (${arabicNum(failed)})`;
    } else {
      pushText = en
        ? 'Web Push: no subscribed devices'
        : 'إشعار المتصفح: لا توجد أجهزة مفعّلة';
    }

    let telegramText;
    if (result.telegram === 'sent') {
      telegramText = en ? 'Telegram: sent' : 'تيليجرام: تم الإرسال';
    } else if (result.telegram === 'not_configured') {
      telegramText = en ? 'Telegram: not configured' : 'تيليجرام: غير مفعّل بعد';
    } else {
      telegramText = en ? 'Telegram: failed' : 'تيليجرام: تعذّر الإرسال';
    }

    const prefix = en ? 'Test result' : 'نتيجة الاختبار';
    return {
      text: `${prefix} — ${pushText} · ${telegramText}`,
      isError: failed > 0 || result.telegram === 'failed',
    };
  }

  function formatOrderPushFeedback(en) {
    const langIndex = en ? 1 : 0;
    if (orderAlertsTesting) {
      return { text: orderPushMessages.testing[langIndex], isError: false };
    }
    if (orderAlertsTestResult) {
      return formatTestAlertFeedback(orderAlertsTestResult, en);
    }
    const statusText = orderPushMessages[orderPushStatus]?.[langIndex] || '';
    const isStatusError = orderPushStatus === 'error'
      || orderPushStatus === 'denied'
      || orderPushStatus === 'unverified'
      || orderPushStatus === 'serviceBlocked'
      || orderPushStatus === 'unsupportedDevice';
    if (!orderPushSettingsLoaded) {
      return { text: statusText, isError: isStatusError };
    }
    const telegramNote = orderPushCapabilities.telegram
      ? orderPushMessages.telegramActive[langIndex]
      : orderPushMessages.telegramUnconfigured[langIndex];
    const showTelegramNote = orderPushStatus === '' || orderPushStatus === 'enabled' || orderPushStatus === 'unsupported' || orderPushStatus === 'unavailable';
    const parts = showTelegramNote ? [statusText, telegramNote].filter(Boolean) : [statusText].filter(Boolean);
    return { text: parts.join(' '), isError: isStatusError };
  }

  function renderOrderPush() {
    const button = $('#orderPushBtn');
    const testButton = $('#testOrderAlertsBtn');
    const feedback = $('#orderPushFeedback');
    if (!button && !testButton && !feedback) return;
    const en = adminLang === 'en';
    if (button) {
      button.textContent = orderPushSubscription
        ? (en ? 'Turn off order alerts' : 'إيقاف إشعارات الطلبات')
        : (en ? 'Enable order alerts' : 'تفعيل إشعارات الطلبات');
    }
    if (testButton) {
      const canTest = Boolean(orderPushCapabilities.push || orderPushCapabilities.telegram);
      testButton.disabled = !canTest || orderAlertsTesting;
      testButton.textContent = orderAlertsTesting
        ? (en ? 'Testing…' : 'جاري الاختبار…')
        : (en ? 'Test alerts' : 'تجربة الإشعارات');
    }
    if (feedback) {
      const { text, isError } = formatOrderPushFeedback(en);
      feedback.textContent = text;
      feedback.hidden = !text;
      feedback.classList.toggle('error', Boolean(isError && text));
    }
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

  async function requestOrderPush(action, data = {}) {
    const response = await fetch('/api/order-notifications', {
      method: 'POST',
      headers: await getAdminHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ action, ...data }),
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) {
      const payload = await response.json().catch(() => null);
      const err = new Error('Could not update order alerts');
      if (payload?.code) err.code = String(payload.code);
      throw err;
    }
    return response.json();
  }

  async function initOrderPush() {
    const version = ++orderPushVersion;
    const button = $('#orderPushBtn');
    const testButton = $('#testOrderAlertsBtn');
    if (button) button.disabled = true;
    if (testButton) testButton.disabled = true;
    orderPushRegistration = null;
    orderPushPublicKey = '';
    orderPushSubscription = null;
    orderPushCapabilities = { push: false, telegram: false };
    orderPushSettingsLoaded = false;
    orderAlertsTesting = false;
    orderAlertsTestResult = null;
    orderPushStatus = '';
    renderOrderPush();

    const supportsPush = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    const isAppleMobile = /iPhone|iPad|iPod/.test(navigator.userAgent)
      || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

    let settings;
    try {
      settings = await requestOrderPush('settings');
    } catch {
      if (version !== orderPushVersion) return;
      orderPushStatus = !supportsPush && isAppleMobile ? 'unsupported' : 'unavailable';
      renderOrderPush();
      return;
    }
    if (version !== orderPushVersion) return;

    orderPushCapabilities = {
      push: false,
      telegram: Boolean(settings?.telegramConfigured),
    };
    orderPushSettingsLoaded = true;

    if (!supportsPush) {
      orderPushStatus = isAppleMobile ? 'unsupported' : 'unavailable';
      renderOrderPush();
      return;
    }
    if (!settings?.publicKey) {
      orderPushStatus = 'unavailable';
      renderOrderPush();
      return;
    }
    try {
      await navigator.serviceWorker.register('/order-notification-sw.js');
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      if (version !== orderPushVersion) return;
      orderPushPublicKey = settings.publicKey;
      orderPushRegistration = registration;
      orderPushSubscription = subscription;
      orderPushCapabilities.push = true;
      orderPushStatus = subscription ? 'enabled' : '';
      if (button) button.disabled = false;
    } catch {
      if (version !== orderPushVersion) return;
      orderPushStatus = 'unavailable';
    }
    renderOrderPush();
  }

  $('#orderPushBtn')?.addEventListener('click', async event => {
    if (!orderPushRegistration || !document.body.classList.contains('admin-authenticated')) return;
    const button = event.currentTarget;
    const version = orderPushVersion;
    button.disabled = true;
    orderAlertsTestResult = null;
    try {
      if (orderPushSubscription) {
        const device = orderPushSubscription;
        await requestOrderPush('unsubscribe', { endpoint: device.endpoint });
        await device.unsubscribe();
        if (version !== orderPushVersion) return;
        orderPushSubscription = null;
        orderPushStatus = 'disabled';
      } else {
        const device = await orderPushRegistration.pushManager.subscribe({
          userVisibleOnly: true, applicationServerKey: vapidKeyToUint8Array(orderPushPublicKey),
        });
        try {
          if (version !== orderPushVersion) throw new Error('Administrator session ended');
          const result = await requestOrderPush('subscribe', { subscription: device.toJSON(), language: adminLang });
          if (version !== orderPushVersion) return;
          orderPushSubscription = device;
          orderPushStatus = result.testAccepted ? 'enabled' : 'unverified';
        } catch (error) {
          await device.unsubscribe().catch(() => {});
          throw error;
        }
      }
    } catch (error) {
      if (version !== orderPushVersion) return;
      const errMessage = String(error?.message || '');
      if ((typeof Notification !== 'undefined' && Notification.permission === 'denied') || error?.name === 'NotAllowedError') {
        orderPushStatus = 'denied';
      } else if (error?.code === 'UNSUPPORTED_DEVICE') {
        orderPushStatus = 'unsupportedDevice';
      } else if (error?.name === 'AbortError' || /push service/i.test(errMessage)) {
        orderPushStatus = 'serviceBlocked';
      } else {
        orderPushStatus = 'error';
      }
    } finally {
      if (version === orderPushVersion) {
        button.disabled = false;
        renderOrderPush();
      }
    }
  });

  $('#testOrderAlertsBtn')?.addEventListener('click', async () => {
    if (orderAlertsTesting || !document.body.classList.contains('admin-authenticated')) return;
    if (!orderPushCapabilities.push && !orderPushCapabilities.telegram) return;
    const version = orderPushVersion;
    orderAlertsTesting = true;
    orderAlertsTestResult = null;
    renderOrderPush();
    try {
      const result = await requestOrderPush('test-alert', { language: adminLang });
      if (version !== orderPushVersion) return;
      orderAlertsTestResult = {
        status: 'done',
        push: {
          sent: Math.max(0, Number(result?.push?.sent) || 0),
          failed: Math.max(0, Number(result?.push?.failed) || 0),
        },
        telegram: result?.telegram === 'sent' || result?.telegram === 'not_configured' ? result.telegram : 'failed',
      };
    } catch {
      if (version !== orderPushVersion) return;
      orderAlertsTestResult = { status: 'error' };
    } finally {
      if (version === orderPushVersion) {
        orderAlertsTesting = false;
        renderOrderPush();
      }
    }
  });

  async function supaFetch(table, { method = 'GET', filters = '', body = null, select = '*', reportPermissionError = false } = {}) {
    const extraHeaders = {
      'Content-Type': 'application/json',
      'Prefer': (method === 'POST' || method === 'PATCH' || method === 'DELETE') ? 'return=representation' : '',
    };
    const headers = await getAdminHeaders(extraHeaders);
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);
    try {
      const cleanFilters = filters ? filters.replace(/^&/, '') : '';
      const url = method === 'DELETE'
        ? `${SUPABASE_URL}/rest/v1/${table}${cleanFilters ? `?${cleanFilters}` : ''}`
        : `${SUPABASE_URL}/rest/v1/${table}?select=${select}${filters}`;
      const res = await fetch(url, {
        method,
        cache: 'no-store',
        signal: controller.signal,
        headers,
        body: body ? JSON.stringify(body) : undefined,
      });
      clearTimeout(timeoutId);
      if (res.status === 401 || (res.status === 403 && !reportPermissionError)) {
        adminAuth?.handleAuthHttpStatus(res.status, headers.Authorization);
      }
      if (!res.ok) throw new Error(await res.text());
      if (res.status === 204) return null;
      const text = await res.text();
      const result = text ? JSON.parse(text) : null;
      if (table === 'products' && method !== 'GET' && Array.isArray(result)) {
        window.RoohPrivacy?.publishCatalogChanges?.(result);
      }
      return result;
    } catch (err) {
      clearTimeout(timeoutId);
      if (err.name === 'AbortError') {
        throw new Error('انتهت مهلة الاتصال بالخادم. تحقق من اتصال الإنترنت.');
      }
      throw err;
    }
  }

  async function uploadAdminStorageFile(filePath, fileBody, contentType) {
    const uploadSec = window.RoohUploadSecurity;
    if (!uploadSec || typeof uploadSec.validateStorageUploadRequest !== 'function') {
      throw new Error('تعذر تهيئة وحدة التحقق من أمن الملفات.');
    }
    const reqCheck = uploadSec.validateStorageUploadRequest(filePath, contentType, fileBody);
    if (!reqCheck.ok) {
      throw new Error(reqCheck.message || 'طلب رفع غير مصرح به.');
    }

    const headers = await getAdminHeaders({
      'Content-Type': reqCheck.contentType,
      'cache-control': '31536000',
      'x-upsert': 'false',
    });
    const res = await fetch(`${SUPABASE_URL}/storage/v1/object/products/${reqCheck.filePath}`, {
      method: 'POST',
      headers,
      body: fileBody,
    });
    if (res.status === 401 || res.status === 403) {
      adminAuth?.handleAuthHttpStatus(res.status, headers.Authorization);
    }
    return res;
  }

  async function deleteAdminStorageFile(fileName) {
    const cleanName = String(fileName || '').trim();
    if (!/^[a-z0-9._-]{3,160}$/i.test(cleanName) || cleanName.includes('..') || cleanName.includes('/')) {
      throw new Error('اسم ملف التخزين غير صالح للحذف.');
    }
    const headers = await getAdminHeaders();
    const res = await fetch(`${SUPABASE_URL}/storage/v1/object/products/${cleanName}`, {
      method: 'DELETE',
      headers,
    });
    if (res.status === 401 || res.status === 403) {
      adminAuth?.handleAuthHttpStatus(res.status, headers.Authorization);
    }
    return res;
  }
  // ─────────────────────────────────────────────────────────────────────────

  let theme = 'light';
  function setTheme() {
    theme = 'light';
    document.body.classList.add('light');
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = window.RoohConstants?.DEFAULTS?.THEME_COLOR_LIGHT || '#f5f0eb';
    $$('.brand-logo').forEach(image => {
      image.src = window.RoohConstants?.DEFAULTS?.BRAND_LOGO_LIGHT || 'assets/branding/1.svg';
    });
    try { localStorage.setItem(window.RoohConstants?.STORAGE_KEYS?.THEME || 'rooh-theme', 'light'); } catch (_) {}
  }
  setTheme();

  // ── Language & State Setup ────────────────────────────────────────────────
  let adminLang = 'ar';
  let adminMfaMode = '';
  let adminMfaEnrollmentId = '';
  try { adminLang = localStorage.getItem(window.RoohConstants?.STORAGE_KEYS?.LANG || 'rooh-lang') || 'ar'; } catch (_) {}

  const arabicNum = n => adminLang === 'ar' ? String(n).replace(/[0-9]/g, d => '٠١٢٣٤٥٦٧٨٩'[d]) : String(n);
  const money = value => {
    const n = Number(value || 0);
    return adminLang === 'ar' ? `${n.toLocaleString('ar-EG')} ج.م` : `${n.toLocaleString('en-US')} EGP`;
  };

  const DEFAULT_PRODUCTS = [
    {
      id: 'd6973def-50dd-4e75-8005-8ee22eb23872',
      name: 'نود كورال دايموند',
      latin: 'Nude Coral Diamond',
      brand: 'Matière Première',
      price: 1600,
      category: 'unisex',
      tag: 'Best Seller',
      image_url: 'assets/products/nude-coral-png.webp',
      is_featured: true,
      in_stock: true,
      sort_order: 0,
      notes: JSON.stringify({
        brand: 'Matière Première',
        desc: 'Nude Coral Diamond takes center stage as the luminous note of a sunset’s symphony. Bergamot dances with saffron, joined by orange blossom and coconut, while the warmth of cashmeran and vanilla completes the aromatic masterpiece.',
        top_notes: 'Bergamot, Apple, Saffron',
        middle_notes: 'Orange Blossom, Coconut, Guaiac Wood',
        base_notes: 'Vanilla, Amber, Cashmeran',
        inspired_by: 'Vanilla Powder - Matière Première',
        longevity: 4,
        sillage: 4,
        accords: 'Vanilla, Sweet, Oriental, Powdery, Amber',
        main_accord: 'Vanilla',
        seasons: 'winter,fall,night'
      })
    },
    {
      id: 'c34eb21c-4eeb-434e-b3e7-5383fa774137',
      name: 'إبراق',
      latin: 'Ibraq',
      brand: 'إبراق',
      price: 1500,
      category: 'men',
      tag: 'الأكثر مبيعاً',
      image_url: '',
      is_featured: false,
      in_stock: true,
      sort_order: 1,
      notes: JSON.stringify({
        brand: 'إبراق',
        desc: 'عطر رجالي فاخر يجمع بين دفء التوابل الشرقية وأناقة الأخشاب العطرية، ليعبر عن حضور مهيب ولا يُنسى.',
        top_notes: 'الهيل، الزعفران، جوزة الطيب',
        middle_notes: 'العود، اللبان، الجلود',
        base_notes: 'الباتشولي، العنبر، خشب الصندل',
        inspired_by: 'عطر فخم ومميز',
        longevity: 5,
        sillage: 4,
        accords: 'Woody, Spicy, Oriental, Amber, Leather',
        main_accord: 'Woody',
        seasons: 'winter,fall,night'
      })
    },
    {
      id: '1143fdb0-4584-4722-a0ca-4cca23c11b61',
      name: 'ملك الشرق',
      latin: 'Malek Al Sharq',
      brand: 'رُوح',
      price: 389,
      category: 'men',
      tag: 'عطر مميز',
      image_url: '',
      is_featured: false,
      in_stock: true,
      sort_order: 2,
      notes: JSON.stringify({
        brand: 'رُوح',
        desc: 'تجسيد حقيقي للهيبة الشرقية؛ عبير العود الفاخر والجلود والبخور المعتّق يترك أثراً ملكياً يلفت الأنظار.',
        top_notes: 'برغموت مدخن، بخور، زنجبيل',
        middle_notes: 'خشب الغاياك، عنبر فاخر، قرفة',
        base_notes: 'جلد أسود، مسك داكن، نجيل الهند',
        inspired_by: 'عطور النخبة الشرقية',
        longevity: 5,
        sillage: 4,
        accords: 'Oriental, Smoky, Woody, Amber, Spicy',
        main_accord: 'Oriental',
        seasons: 'winter,fall,night'
      })
    },
    {
      id: '4bc56b5e-839a-4959-a231-1639882828f5',
      name: 'نجمة الليل',
      latin: 'Najmet Al Lail',
      brand: 'رُوح',
      price: 349,
      category: 'women',
      tag: 'جديد',
      image_url: '',
      is_featured: false,
      in_stock: true,
      sort_order: 3,
      notes: JSON.stringify({
        brand: 'رُوح',
        desc: 'عطر أنثوي غامض وجذاب مستوحى من سحر ليالي الشرق، نغمات الزهور البيضاء الناعمة تمتزج مع الفانيليا.',
        top_notes: 'توت بري، كمثرى، زهر البرتقال',
        middle_notes: 'ياسمين، فانيليا ناعمة، مسك الروم',
        base_notes: 'حبوب التونكا، كشميران، خشب الأرز',
        inspired_by: 'زهري شرقي آسر',
        longevity: 4,
        sillage: 3,
        accords: 'Floral, Sweet, Vanilla, Powdery, Fruity',
        main_accord: 'Floral',
        seasons: 'fall,spring,night'
      })
    },
    {
      id: '61fc4566-5935-442d-9099-31322bb39609',
      name: 'نسمة الفجر',
      latin: 'Nasmet Al Fajr',
      brand: 'رُوح',
      price: 269,
      category: 'women',
      tag: 'انتعاش يومي',
      image_url: '',
      is_featured: false,
      in_stock: true,
      sort_order: 4,
      notes: JSON.stringify({
        brand: 'رُوح',
        desc: 'انتعاش نقي كأول خيوط الصباح الباكر، باقة ورد ندية مع لمسة حمضيات ومسك أبيض ناعم.',
        top_notes: 'زهر الليمون، تفاح أخضر، ندى الصباح',
        middle_notes: 'ورد دمشقي، زنبق الوادي، فريزيا',
        base_notes: 'مسك أبيض شفاف، أخشاب بيضاء',
        inspired_by: 'عبير النقاء الصباحي',
        longevity: 3,
        sillage: 3,
        accords: 'Fresh, Floral, Citrus, Musky, Aquatic',
        main_accord: 'Fresh',
        seasons: 'spring,summer,day'
      })
    }
  ];

  let currentProducts = [...DEFAULT_PRODUCTS];
  let productRequestVersion = 0;

  let currentOrders = [];
  let deletedOrderIds = new Set();
  let orderRequestVersion = 0;
  const pendingOrderUpdates = new Set();
  let salesTimeRange = 'all';

  let currentCustomers = [];
  let currentCustomerMessages = [];
  let selectedMessageOrderRef = null;
  let customerMsgRequestVersion = 0;
  let customerMsgSending = false;

  function loadDeletedOrderIds() {
    try {
      const savedDel = JSON.parse(localStorage.getItem('rooh-deleted-orders') || '[]');
      if (Array.isArray(savedDel)) deletedOrderIds = new Set(savedDel.map(String));
    } catch (_) {}
  }

  // ── Brands Registry Setup ────────────────────────────────────────────────
  const DEFAULT_BRANDS = [
    {
      id: 'ibraq',
      name_ar: 'إبراق',
      name_en: 'Ibraq',
      logo_url: 'assets/branding/2.svg',
      description: 'دار عطور فاخرة تمزج بين الأصالة الشرقية والحداثة.'
    },
    {
      id: 'rooh',
      name_ar: 'رُوح',
      name_en: 'Rou7 Perfume',
      logo_url: 'assets/branding/2.svg',
      description: 'العلامة الرسمية لمتجر رُوح - عطر يلامس أعماقك.'
    },
    {
      id: 'matiere-premiere',
      name_ar: 'ماتيير بريمير',
      name_en: 'Matière Première',
      logo_url: '',
      description: 'دار العطور الفرنسية الفاخرة المعتمدة على المكونات الطبيعية النقية.'
    }
  ];

  let currentBrands = [];
  try {
    const cachedB = localStorage.getItem('rooh-cached-brands');
    if (cachedB) {
      const parsed = JSON.parse(cachedB);
      if (Array.isArray(parsed) && parsed.length) currentBrands = parsed;
    }
  } catch (_) {}
  if (!currentBrands.length) {
    currentBrands = [...DEFAULT_BRANDS];
  }

  let isHeroQuickActive = false;
  let inventoryFilter = 'all';
  let inventorySearch = '';
  let selectedInvProductIds = new Set();
  const inventorySaving = new Map();
  const inventoryQuantityDrafts = new Map();
  let inventoryDraftKey = '';

  const campaignKey = 'rooh-campaign-settings';
  const defaultCampaign = {
    top_bar: 'شحن لجميع المحافظات · دفع عند الاستلام · ضمان الثبات والفوحان',
    top_bar_active: true,
    promo_title: '',
    promo_details: '',
    promo_starts_at: '',
    promo_ends_at: '',
    promo_active: true,
    spotlight_perfume_id: '',
    spotlight_badge: '✨ عطر اليوم المميز',
    spotlight_price: '',
    spotlight_title: '',
    spotlight_desc: '',
    spotlight_active: true,
    storewide_discount_active: false,
    storewide_discount_percent: '',
    storewide_discount_scope: 'only_no_custom',
    storewide_discount_badge: ''
  };

  function readCampaignLocal() {
    try {
      const stored = localStorage.getItem(campaignKey) || localStorage.getItem('rooh-announcements') || localStorage.getItem('rooh-promo');
      if (stored) {
        const parsed = JSON.parse(stored);
        return {
          ...defaultCampaign,
          top_bar: parsed.top_bar !== undefined ? parsed.top_bar : defaultCampaign.top_bar,
          top_bar_active: parsed.top_bar_active !== undefined ? parsed.top_bar_active : true,
          promo_title: parsed.promo_title || parsed.title || defaultCampaign.promo_title,
          promo_details: parsed.promo_details !== undefined ? parsed.promo_details : (parsed.details || ''),
          promo_starts_at: parsed.promo_starts_at || parsed.startsAt || '',
          promo_ends_at: parsed.promo_ends_at || parsed.endsAt || '',
          promo_active: parsed.promo_active !== undefined ? parsed.promo_active : (parsed.active !== false),
          spotlight_perfume_id: parsed.spotlight_perfume_id || '',
          spotlight_badge: parsed.spotlight_badge !== undefined ? parsed.spotlight_badge : defaultCampaign.spotlight_badge,
          spotlight_price: parsed.spotlight_price !== undefined ? parsed.spotlight_price : '',
          spotlight_title: parsed.spotlight_title || '',
          spotlight_desc: parsed.spotlight_desc || '',
          spotlight_active: parsed.spotlight_active !== undefined ? parsed.spotlight_active : true,
          storewide_discount_active: Boolean(parsed.storewide_discount_active),
          storewide_discount_percent: parsed.storewide_discount_percent !== undefined ? parsed.storewide_discount_percent : '',
          storewide_discount_scope: parsed.storewide_discount_scope || 'only_no_custom',
          storewide_discount_badge: parsed.storewide_discount_badge || ''
        };
      }
    } catch (_) {}
    return defaultCampaign;
  }

  function updateAdminDate() {
    const locale = adminLang === 'ar' ? 'ar-EG' : 'en-US';
    $('#adminDate').textContent = new Intl.DateTimeFormat(locale, {day:'numeric',month:'long',year:'numeric'}).format(new Date());
  }

  function setAdminLanguage(lang, persist = true) {
    adminLang = lang === 'en' ? 'en' : 'ar';
    document.documentElement.lang = adminLang;
    document.documentElement.dir  = adminLang === 'ar' ? 'rtl' : 'ltr';
    $$('[data-admin-ar]').forEach(element => { element.textContent = element.dataset[adminLang === 'ar' ? 'adminAr' : 'adminEn']; });
    $$('[data-admin-label-ar]').forEach(element => { element.setAttribute('aria-label', element.dataset[adminLang === 'ar' ? 'adminLabelAr' : 'adminLabelEn']); });
    renderOrderPush();
    renderMetaIntegrationStatus();
    document.querySelectorAll('[data-unisex-label]').forEach(option => {
      option.textContent = adminLang === 'ar' ? 'للجنسين' : 'Unisex';
    });
    storeEditor?.render();

    const langText = $('#adminLangText');
    if (langText) langText.textContent = adminLang === 'ar' ? 'EN' : 'عربي';

    const viewStore = $('#adminViewStore');
    if (viewStore) viewStore.innerHTML = adminLang === 'ar' ? 'عرض المتجر <span>↗</span>' : 'View Store <span>↗</span>';

    const dateLabel = $('#adminDateLabel');
    if (dateLabel) dateLabel.textContent = adminLang === 'ar' ? 'اليوم' : 'Today';

    const sideLabel = document.querySelector('.admin-sidebar .side-label');
    if (sideLabel) sideLabel.textContent = adminLang === 'ar' ? 'القائمة الرئيسية' : 'Main Menu';

    const SIDE_LINK_TEXTS = {
      '#overview':        ['نظرة عامة', 'Overview'],
      '#products-panel':  ['إدارة العطور', 'Fragrances'],
      '#brands-panel':    ['إدارة البراندات', 'Brands'],
      '#orders':          ['الطلبات', 'Orders'],
      '#customer-messages-panel': ['رسائل العملاء', 'Customer Messages'],
      '#inventory-panel': ['إدارة المخزون', 'Inventory'],
      '#campaign':        ['عطر اليوم والخصومات', 'Spotlight & Offers'],
      '#homepage-panel':  ['محرّر المتجر', 'Store editor'],
      '#sales-panel':     ['تقارير المبيعات والأرباح', 'Sales & Profit'],
      '#traffic-panel':   ['تحليلات الزيارات', 'Visitor Analytics'],
      'index.html#collection': ['متجر رُوح', 'Rou7 Store'],
    };
    document.querySelectorAll('.admin-sidebar .side-link').forEach(link => {
      const href = link.getAttribute('href') || '';
      const entry = SIDE_LINK_TEXTS[href];
      if (!entry) return;
      const targetText = adminLang === 'ar' ? entry[0] : entry[1];
      let updated = false;
      for (const node of Array.from(link.childNodes)) {
        if (node.nodeType === 3 && node.textContent.trim()) {
          node.textContent = ` ${targetText} `;
          updated = true;
          break;
        }
      }
      if (!updated) {
        const iconEl = link.querySelector('span');
        if (iconEl) iconEl.insertAdjacentText('afterend', ` ${targetText} `);
      }
    });

    const teamTitleEl = document.querySelector('.sidebar-user-meta strong');
    if (teamTitleEl) teamTitleEl.textContent = adminLang === 'ar' ? 'فريق رُوح' : 'Rou7 Team';

    const welcomeKicker = document.querySelector('.welcome .admin-kicker');
    if (welcomeKicker) welcomeKicker.textContent = adminLang === 'ar' ? 'مساحة رُوح' : 'ROU7 WORKSPACE';
    const welcomeH1 = document.querySelector('.welcome h1');
    if (welcomeH1) welcomeH1.innerHTML = adminLang === 'ar' ? 'أهلاً بفريق <em>رُوح</em>' : 'Welcome, <em>Rou7 Team</em>';
    const welcomeSub = document.querySelector('.welcome > div > p:last-child');
    if (welcomeSub) welcomeSub.textContent = adminLang === 'ar' ? 'نظرة هادئة على حركة متجرك اليوم.' : 'A calm overview of your store performance today.';

    const optBtn = $('#optimizeStorageImgsBtn');
    if (optBtn && !optBtn.disabled) {
      optBtn.innerHTML = adminLang === 'ar'
        ? '<span>⚡</span> ضغط الصور (WebP)'
        : '<span>⚡</span> Compress Images (WebP)';
    }

    updateAdminDate();

    if (persist) {
      try { localStorage.setItem('rooh-lang', adminLang); } catch (_) {}
    }

    if (typeof renderProductsTable === 'function' && currentProducts && currentProducts.length) {
      renderProductsTable(currentProducts);
    }
    if (typeof renderOrders === 'function' && currentOrders && currentOrders.length) {
      renderOrders(currentOrders);
    }
    if (typeof renderBrandsTable === 'function') {
      renderBrandsTable();
      populateBrandSelects();
    }
    if (typeof renderCustomerMessagesPanelCopy === 'function') {
      renderCustomerMessagesPanelCopy();
    }
    updateAuthGateLanguage();
    if (document.body?.classList?.contains('admin-authenticated')) {
      switchAdminView();
    }
    syncAdminTesselState();
  }

  function updateAuthGateLanguage() {
    const isAr = adminLang === 'ar';
    const setTxt = (sel, txt) => { const el = $(sel); if (el) el.textContent = txt; };
    setTxt('#adminGateLangText', isAr ? 'EN' : 'عربي');
    const backEl = $('#adminGateBackStore');
    if (backEl) backEl.innerHTML = isAr ? 'العودة للمتجر <span>↗</span>' : 'Back to Store <span>↗</span>';
    setTxt('#adminAuthKicker', isAr ? 'منطقة الإدارة المحمية' : 'PROTECTED ADMIN WORKSPACE');
    const titleEl = $('#adminAuthTitle');
    if (titleEl) titleEl.innerHTML = isAr ? 'تسجيل دخول فريق <em>رُوح</em>' : 'Rou7 <em>Admin</em> Sign In';
    setTxt('#adminAuthSub', isAr
      ? 'أدخل البريد الإلكتروني وكلمة المرور لحساب الإدارة المصرح له للوصول إلى لوحة التحكم.'
      : 'Sign in with an authorized administrator account to access the dashboard.');
    setTxt('#adminAuthEmailLabel', isAr ? 'البريد الإلكتروني' : 'Email Address');
    setTxt('#adminAuthPassLabel', isAr ? 'كلمة المرور' : 'Password');
    const passwordToggle = $('#adminTogglePwVisibility');
    passwordToggle?.setAttribute('aria-label', isAr ? 'إظهار كلمة المرور' : 'Show password');
    setTxt('#adminLoginBtnText', isAr ? 'تسجيل الدخول' : 'Sign In');
    setTxt('#adminAuthNote', isAr
      ? 'يتم التحقق من الجلسة وصلاحيات الإدارة مباشرة عبر خادم Supabase Auth.'
      : 'Session and admin role permissions are verified directly by Supabase Auth.');
    $$('.btn-admin-logout').forEach(btn => { btn.textContent = isAr ? 'خروج' : 'Sign Out'; });
    const topLogout = $('#adminTopLogoutBtn');
    if (topLogout) topLogout.innerHTML = isAr ? 'خروج <span>⎋</span>' : 'Sign Out <span>⎋</span>';
    $$('[data-mfa-ar]').forEach(el => { el.textContent = isAr ? el.dataset.mfaAr : el.dataset.mfaEn; });
    if (adminMfaMode) {
      const descriptions = {
        setup: ['اربط تطبيق المصادقة بحساب الإدارة.', 'Connect an authenticator app to this admin account.'],
        enroll: ['امسح رمز QR بتطبيق المصادقة أو أدخل المفتاح يدويًا، وبعدها اكتب الكود المكوّن من ٦ أرقام.', 'Scan the QR code or enter the setup key in your authenticator app. Then enter its six-digit code.'],
        challenge: ['أدخل الكود المكوّن من ٦ أرقام من تطبيق المصادقة.', 'Enter the six-digit code from your authenticator app.'],
        unsupported: ['تعذر العثور على تطبيق مصادقة مسجّل لهذا الحساب.', 'No supported authenticator app is configured for this account.'],
      };
      setTxt('#adminAuthTitle', isAr ? 'تأمين الدخول إلى لوحة رُوح' : 'Secure Rou7 Admin Sign-In');
      setTxt('#adminAuthSub', '');
      setTxt('#adminMfaDescription', descriptions[adminMfaMode][isAr ? 0 : 1]);
    }
  }

  $('#adminLangToggle')?.addEventListener('click', () => {
    setAdminLanguage(adminLang === 'ar' ? 'en' : 'ar');
  });

  $('#adminGateLangToggle')?.addEventListener('click', () => {
    setAdminLanguage(adminLang === 'ar' ? 'en' : 'ar');
  });

  const campaignForm = $('#campaignForm');
  let campaignRaw = {};
  try {
    campaignRaw = JSON.parse(localStorage.getItem(campaignKey) || localStorage.getItem('rooh-announcements') || '{}') || {};
  } catch (_) {}

  setAdminLanguage(adminLang, false);

  function showCampaignPreview() {
    const topBarInput = $('#topBarTextInput');
    const topBarActiveInput = $('#topBarActiveInput');
    const topBarPreview = $('#topBarPreview');
    if (topBarPreview && topBarInput) {
      topBarPreview.textContent = topBarInput.value.trim() || 'شحن لجميع المحافظات · دفع عند الاستلام · ضمان الثبات والفوحان';
      topBarPreview.style.opacity = topBarActiveInput && topBarActiveInput.checked ? '1' : '0.4';
      topBarPreview.style.textDecoration = topBarActiveInput && topBarActiveInput.checked ? 'none' : 'line-through';
    }

    const promoTitleInput = $('#promoTitleInput');
    const promoDetailsInput = $('#promoDetailsInput');
    const promoActiveInput = $('#promoActiveInput');
    const promoPreviewTitle = $('#promoPreviewTitle');
    const promoPreviewDetails = $('#promoPreviewDetails');
    const previewCard = document.querySelector('.campaign-preview-card');
    if (promoPreviewTitle && promoTitleInput) {
      promoPreviewTitle.textContent = promoTitleInput.value.trim() || 'اكتب نص الإعلان هنا';
    }
    if (promoPreviewDetails && promoDetailsInput) {
      const det = promoDetailsInput.value.trim();
      promoPreviewDetails.textContent = det;
      promoPreviewDetails.style.display = det ? 'block' : 'none';
    }
    if (previewCard && promoActiveInput) {
      previewCard.style.opacity = promoActiveInput.checked ? '1' : '0.4';
    }

    // Spotlight Preview
    const spotlightSel = $('#spotlightPerfumeSelect');
    const spotlightBadgeInput = $('#spotlightBadgeInput');
    const spotlightActiveInput = $('#spotlightActiveInput');
    const spotlightCard = $('#spotlightPreviewCard');
    const spotlightNameEl = $('#spotlightPreviewName');
    const spotlightBadgeEl = $('#spotlightPreviewBadge');
    const spotlightPriceEl = $('#spotlightPreviewPrice');
    const spotlightImgEl = $('#spotlightPreviewImg');

    if (spotlightCard && typeof currentProducts !== 'undefined' && currentProducts && currentProducts.length) {
      const chosenId = spotlightSel?.value;
      const targetProd = (chosenId ? currentProducts.find(p => String(p.id) === String(chosenId)) : null) || currentProducts[0];
      if (targetProd) {
        if (spotlightNameEl) spotlightNameEl.textContent = targetProd.name;
        if (spotlightBadgeEl) spotlightBadgeEl.textContent = spotlightBadgeInput?.value.trim() || '✨ عطر اليوم';
        if (spotlightImgEl) { const sUrl = safeMediaUrl(targetProd.image_url, ''); if (sUrl) spotlightImgEl.src = sUrl; }
        if (spotlightPriceEl) {
          const pricing = window.RoohUtils.computeProductPrice(targetProd, campaignRaw, 0, adminLang);
          spotlightPriceEl.textContent = money(pricing.price);
        }
      }
      if (spotlightActiveInput) {
        spotlightCard.style.opacity = spotlightActiveInput.checked ? '1' : '0.4';
      }
    }

    // Values & Ticker Live Preview
    const t1 = $('#tickerItem1')?.value.trim() || $('#valItem1')?.value.trim() || 'صُنع بحب في مصر';
    const t2 = $('#tickerItem2')?.value.trim() || $('#valItem2')?.value.trim() || 'خامات مختارة بعناية';
    const t3 = $('#tickerItem3')?.value.trim() || $('#valItem3')?.value.trim() || 'تركيبات غنية تدوم طويلاً';
    const t4 = $('#tickerItem4')?.value.trim() || $('#valItem4')?.value.trim() || 'هدية تحكي عنك';
    const t5 = $('#tickerItem5')?.value.trim() || 'لو في عطر مش موجود ومحتاجه نقدر نوفّره لك';
    const tickerPrev = $('#tickerPreviewText');
    if (tickerPrev) {
      tickerPrev.textContent = `✳ ${t1} · ✳ ${t2} · ✳ ${t3} · ✳ ${t4} · ✦ ${t5}`;
    }
    if ($('#vPreview1')) $('#vPreview1').textContent = t1;
    if ($('#vPreview2')) $('#vPreview2').textContent = t2;
    if ($('#vPreview3')) $('#vPreview3').textContent = t3;
    if ($('#vPreview4')) $('#vPreview4').textContent = t4;
  }

  function populateSpotlightSelect(prods) {
    const select = $('#spotlightPerfumeSelect');
    if (!select) return;
    const currentVal = select.value;
    const storedVal = readCampaignLocal().spotlight_perfume_id;
    const selectedId = currentVal || storedVal || '';

    const opts = ['<option value="">-- تلقائي (أول عطر متاح بالمتجر) --</option>'];
    (prods || []).forEach(p => {
      const isSel = String(p.id) === String(selectedId) ? 'selected' : '';
      opts.push(`<option value="${escapeHtml(p.id)}" ${isSel}>${escapeHtml(p.name)} (${escapeHtml(p.price)} ج.م)</option>`);
    });
    select.innerHTML = opts.join('');
    showCampaignPreview();
    syncAdminTesselState();
  }

  function populateCampaignInputs(data) {
    if ($('#topBarTextInput')) $('#topBarTextInput').value = data.top_bar || '';
    if ($('#topBarActiveInput')) $('#topBarActiveInput').checked = data.top_bar_active !== false;
    if ($('#promoTitleInput')) $('#promoTitleInput').value = data.promo_title || '';
    if ($('#promoDetailsInput')) $('#promoDetailsInput').value = data.promo_details || '';
    if ($('#promoStartInput')) $('#promoStartInput').value = data.promo_starts_at || '';
    if ($('#promoEndInput')) $('#promoEndInput').value = data.promo_ends_at || '';
    if ($('#promoActiveInput')) $('#promoActiveInput').checked = data.promo_active !== false;
    if ($('#spotlightPerfumeSelect') && data.spotlight_perfume_id) $('#spotlightPerfumeSelect').value = data.spotlight_perfume_id;
    if ($('#spotlightBadgeInput')) $('#spotlightBadgeInput').value = data.spotlight_badge || '';
    if ($('#spotlightTitleInput')) $('#spotlightTitleInput').value = data.spotlight_title || '';
    if ($('#spotlightDescInput')) $('#spotlightDescInput').value = data.spotlight_desc || '';
    if ($('#spotlightActiveInput')) $('#spotlightActiveInput').checked = data.spotlight_active !== false;
    if ($('#storewideDiscountActive')) $('#storewideDiscountActive').checked = Boolean(data.storewide_discount_active);
    if ($('#storewideDiscountPercent')) $('#storewideDiscountPercent').value = data.storewide_discount_percent !== undefined ? data.storewide_discount_percent : '';
    if ($('#storewideDiscountScope')) $('#storewideDiscountScope').value = data.storewide_discount_scope || 'only_no_custom';
    if ($('#storewideDiscountBadge')) $('#storewideDiscountBadge').value = data.storewide_discount_badge || '';

    // Values & Ticker fields
    const vs = Array.isArray(data.values_strip) ? data.values_strip : [];
    const t1 = typeof data.ticker_item_1 === 'string' ? data.ticker_item_1 : (vs[0] || '');
    const t2 = typeof data.ticker_item_2 === 'string' ? data.ticker_item_2 : (vs[1] || 'خامات مختارة بعناية');
    const t3 = typeof data.ticker_item_3 === 'string' ? data.ticker_item_3 : (vs[2] || 'تركيبات غنية تدوم طويلاً');
    const t4 = typeof data.ticker_item_4 === 'string' ? data.ticker_item_4 : (vs[3] || 'هدية تحكي عنك');
    const t5 = typeof data.ticker_item_5 === 'string' ? data.ticker_item_5 : (vs[4] || 'لو في عطر مش موجود ومحتاجه نقدر نوفّره لك');

    if ($('#tickerItem1')) $('#tickerItem1').value = t1;
    if ($('#tickerItem2')) $('#tickerItem2').value = t2;
    if ($('#tickerItem3')) $('#tickerItem3').value = t3;
    if ($('#tickerItem4')) $('#tickerItem4').value = t4;
    if ($('#tickerItem5')) $('#tickerItem5').value = t5;

    if ($('#valItem1')) $('#valItem1').value = t3;
    if ($('#valItem2')) $('#valItem2').value = t2;
    if ($('#valItem3')) $('#valItem3').value = t1;
    if ($('#valItem4')) $('#valItem4').value = t4;

    showCampaignPreview();
    syncAdminTesselState();
  }

  // Fetch latest campaign settings (triggered only after verified admin login)
  function loadCampaignFromSupa() {
    supaFetch('products', { filters: '&name=eq.__system_announcements__' })
      .then(rows => {
        if (rows && rows.length && rows[0].notes) {
          try {
            const data = JSON.parse(rows[0].notes);
            campaignRaw = data;
            populateCampaignInputs({
              ...defaultCampaign,
                ...data
            });
            if (currentProducts.length) renderProductsTable();
            syncProfitFeedback();
            try {
              localStorage.setItem(campaignKey, JSON.stringify(data));
              localStorage.setItem('rooh-announcements', JSON.stringify(data));
            } catch (_) {}
            storeEditor?.setPublished(data);
          } catch (e) {
            console.error('Error parsing campaign notes:', e);
          }
        }
      })
      .catch(err => console.warn('Campaign fetch error:', err));
  }

  async function persistCampaignPayload(changes) {
    const name = '__system_announcements__';
    const latest = await window.RoohPrivacy.fetchPublicConfig(SUPABASE_URL, SUPABASE_ANON, name);
    campaignRaw = await savePublicConfiguration(name, { ...latest, ...changes }, latest != null);
    cacheCampaignPayload(campaignRaw);
    if (currentProducts.length) renderProductsTable();
    syncProfitFeedback();
  }

  async function savePublicConfiguration(name, value, exists) {
    const body = { notes: JSON.stringify(value), category: 'unisex', in_stock: false };
    const saved = exists
      ? await supaFetch('products', { method: 'PATCH', filters: `&name=eq.${name}`, body })
      : await supaFetch('products', { method: 'POST', body: { ...body, name, price: 0 } });
    if (!Array.isArray(saved) || !saved.some(row => row.name === name)) throw new Error('Store configuration was not saved');

    const published = await window.RoohPrivacy.fetchPublicConfig(SUPABASE_URL, SUPABASE_ANON, name);
    const canonical = config => JSON.stringify(config, (_, entry) => entry && typeof entry === 'object' && !Array.isArray(entry)
      ? Object.fromEntries(Object.keys(entry).sort().map(key => [key, entry[key]]))
      : entry);
    if (canonical(published) !== canonical(value)) {
      throw new Error('The storefront did not return the published configuration');
    }
    return published;
  }

  if (campaignForm) {
    campaignForm.addEventListener('input', showCampaignPreview);
    campaignForm.addEventListener('change', showCampaignPreview);
    campaignForm.addEventListener('submit', async event => {
      event.preventDefault();
      const startsAt = $('#promoStartInput')?.value || '';
      const endsAt = $('#promoEndInput')?.value || '';
      const status = $('#campaignStatus');
      if (startsAt && endsAt && new Date(startsAt) >= new Date(endsAt)) {
        if (status) {
          status.className = 'error';
          status.textContent = 'موعد الانتهاء لازم يكون بعد موعد البداية.';
        }
        return;
      }
      if (status) {
        status.className = '';
        status.textContent = 'جاري حفظ ونشر الإعلانات فوراً...';
      }

      const updatedCampaign = {
        top_bar: $('#topBarTextInput')?.value.trim() || '',
        top_bar_active: $('#topBarActiveInput')?.checked !== false,
        promo_title: $('#promoTitleInput')?.value.trim() || '',
        promo_details: $('#promoDetailsInput')?.value.trim() || '',
        promo_starts_at: startsAt,
        promo_ends_at: endsAt,
        promo_active: $('#promoActiveInput')?.checked !== false,
        spotlight_perfume_id: $('#spotlightPerfumeSelect')?.value || '',
        spotlight_badge: $('#spotlightBadgeInput')?.value.trim() || '✨ عطر اليوم المميز',
        spotlight_price: '',
        spotlight_title: $('#spotlightTitleInput')?.value.trim() || '',
        spotlight_desc: $('#spotlightDescInput')?.value.trim() || '',
        spotlight_active: $('#spotlightActiveInput')?.checked !== false,
        storewide_discount_active: $('#storewideDiscountActive')?.checked || false,
        storewide_discount_percent: $('#storewideDiscountPercent')?.value ? Number($('#storewideDiscountPercent').value) : '',
        storewide_discount_scope: $('#storewideDiscountScope')?.value || 'only_no_custom',
        storewide_discount_badge: $('#storewideDiscountBadge')?.value.trim() || '',
        ticker_item_1: $('#tickerItem1')?.value.trim() || $('#valItem3')?.value.trim() || '',
        ticker_item_2: $('#tickerItem2')?.value.trim() || $('#valItem2')?.value.trim() || 'خامات مختارة بعناية',
        ticker_item_3: $('#tickerItem3')?.value.trim() || $('#valItem1')?.value.trim() || 'تركيبات غنية تدوم طويلاً',
        ticker_item_4: $('#tickerItem4')?.value.trim() || $('#valItem4')?.value.trim() || 'هدية تحكي عنك',
        ticker_item_5: $('#tickerItem5')?.value.trim() || 'لو في عطر مش موجود ومحتاجه نقدر نوفّره لك',
        values_strip: [
          $('#tickerItem1')?.value.trim() || $('#valItem3')?.value.trim() || '',
          $('#tickerItem2')?.value.trim() || $('#valItem2')?.value.trim() || 'خامات مختارة بعناية',
          $('#tickerItem3')?.value.trim() || $('#valItem1')?.value.trim() || 'تركيبات غنية تدوم طويلاً',
          $('#tickerItem4')?.value.trim() || $('#valItem4')?.value.trim() || 'هدية تحكي عنك',
          $('#tickerItem5')?.value.trim() || 'لو في عطر مش موجود ومحتاجه نقدر نوفّره لك'
        ].filter(Boolean)
      };

      const submit = $('#saveCampaignBtn');
      submit.disabled = true;
      try {
        await persistCampaignPayload(updatedCampaign);
        if (status) {
          status.className = 'saved';
          status.textContent = 'تم الحفظ وظهر التعديل في المتجر.';
        }
      } catch (error) {
        console.warn('Store publication could not be confirmed:', error);
        if (status) {
          status.className = 'error';
          status.textContent = 'تعذر تأكيد ظهور التعديل في المتجر. جرّب النشر مرة تانية.';
        }
      } finally {
        submit.disabled = false;
      }
    });
  }

  function cacheCampaignPayload(config) {
    try {
      localStorage.setItem(campaignKey, JSON.stringify(config));
      localStorage.setItem('rooh-announcements', JSON.stringify(config));
    } catch { /* The storefront can still read the published configuration. */ }
  }

  async function publishStoreLayout(layout) {
    if (!document.body.classList.contains('admin-authenticated')) return false;
    await persistCampaignPayload({ store_layout: layout });
    return true;
  }

  function initStoreEditor() {
    const editorRoot = $('#storeEditor');
    if (storeEditor || !editorRoot || !window.Rou7StoreEditor) return;
    storeEditor = window.Rou7StoreEditor.mount(editorRoot, {
      language: () => adminLang,
      config: campaignRaw,
      publish: publishStoreLayout,
      productId: () => currentProducts.find(product => product.in_stock !== false && !product.name?.startsWith('__system_'))?.id
        || 'd6973def-50dd-4e75-8005-8ee22eb23872'
    });
  }

  // ── Load orders & products from Supabase ──────────────────────────────────
  function cleanPhoneForWhatsApp(phone) {
    if (!phone) return '';
    let digits = String(phone).replace(/[^0-9]/g, '');
    if (digits.startsWith('0') && digits.length === 11) {
      digits = '2' + digits;
    }
    return digits;
  }

  function formatArabicDateTime(dateStr) {
    if (!dateStr) return '—';
    try {
      return new Intl.DateTimeFormat(adminLang === 'ar' ? 'ar-EG' : 'en-US', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      }).format(new Date(dateStr));
    } catch (_) {
      return dateStr;
    }
  }

  function parseOrderItems(items) {
    if (!items) return [];
    if (Array.isArray(items)) return items;
    if (typeof items === 'string') {
      try { return JSON.parse(items); } catch (_) { return []; }
    }
    return [];
  }

  function renderOrders(orders) {
    currentOrders = (orders || []).filter(o =>
      !deletedOrderIds.has(String(o.id)) &&
      !(o.order_number && deletedOrderIds.has(String(o.order_number)))
    );
    const count = currentOrders.length;
    $('#statOrders').textContent = arabicNum(count);
    $('#orderBadge').textContent = arabicNum(count);
    const countBadge = $('#ordersCountBadge');
    if (countBadge) countBadge.textContent = `${arabicNum(count)} ${adminLang === 'ar' ? 'طلبات' : 'orders'}`;

    const total = currentOrders.reduce((sum, o) => sum + Number(o.total || 0), 0);
    $('#statTotal').textContent = money(total);

    if (!count) {
      $('#ordersTable').innerHTML = `<tr><td colspan="7" class="empty-table">${adminLang === 'ar' ? 'لا توجد طلبات مسجلة بعد. ستظهر الطلبات الجديدة هنا فور تسجيلها.' : 'No orders recorded yet. New orders will appear here automatically.'}</td></tr>`;
      calculateSalesAnalytics();
      syncAdminTesselState();
      return;
    }

    const statusOptions = adminLang === 'ar' ? [
      { val: 'pending',   label: '⏳ قيد الانتظار' },
      { val: 'confirmed', label: '✓ مؤكد' },
      { val: 'shipped',   label: '🚚 تم الشحن' },
      { val: 'delivered', label: '★ تم التسليم' },
      { val: 'cancelled', label: '✕ ملغي' },
    ] : [
      { val: 'pending',   label: '⏳ Pending' },
      { val: 'confirmed', label: '✓ Confirmed' },
      { val: 'shipped',   label: '🚚 Shipped' },
      { val: 'delivered', label: '★ Delivered' },
      { val: 'cancelled', label: '✕ Cancelled' },
    ];

    $('#ordersTable').innerHTML = currentOrders.map(o => {
      const dateText = formatArabicDateTime(o.created_at);
      const cleanPhone = cleanPhoneForWhatsApp(o.phone);
      const waMsg = encodeURIComponent(adminLang === 'ar'
        ? `مرحباً، معك فريق رُوح بخصوص طلبك رقم ${o.order_number}`
        : `Hello, this is the Rou7 Perfume team regarding your order #${o.order_number}`);
      const waLink = cleanPhone ? `https://api.whatsapp.com/send?phone=${cleanPhone}&text=${waMsg}` : '';

      const itemsList = parseOrderItems(o.items);
      const itemsSummary = itemsList.length
        ? itemsList.map(it => `${escapeHtml(it.name || 'عطر')} × ${arabicNum(it.qty || 1)}`).join('<br>')
        : '—';

      const currentStatus = o.status || 'pending';
      const optionsHtml = statusOptions.map(opt =>
        `<option value="${opt.val}" ${opt.val === currentStatus ? 'selected' : ''}>${opt.label}</option>`
      ).join('');
      const hasCustomerAccount = Boolean(o.user_id);
      const accountPillHtml = hasCustomerAccount
        ? `<span class="order-account-pill">${adminLang === 'ar' ? 'حساب مسجّل' : 'Registered'}</span>`
        : '';
      const messageBtnHtml = hasCustomerAccount
        ? `<button type="button" class="btn-action btn-order-message" data-message-order="${escapeHtml(o.id)}" title="${adminLang === 'ar' ? 'مراسلة العميل بخصوص هذا الطلب' : 'Message customer about this order'}">${adminLang === 'ar' ? '✉️ رسالة' : '✉️ Message'}</button>`
        : '';

      return `<tr role="row">
        <td class="order-card-number" role="cell"><span class="order-num-pill">${escapeHtml(o.order_number || '—')}</span></td>
        <td class="client-cell" role="cell">
          <strong>${escapeHtml(o.customer_name || (adminLang === 'ar' ? 'عميل رُوح' : 'Rou7 Customer'))}</strong>
          ${accountPillHtml}
          <small dir="ltr">${escapeHtml(o.phone || '—')}</small>
          ${safeMediaUrl(waLink, '') ? `<a href="${escapeHtml(safeMediaUrl(waLink, ''))}" target="_blank" rel="noopener noreferrer" class="btn-wa-client" title="WhatsApp">💬 WhatsApp</a>` : ''}
        </td>
        <td class="order-card-items" role="cell"><div class="order-items-summary">${itemsSummary}</div></td>
        <td class="order-card-total" role="cell"><strong>${money(o.total || 0)}</strong></td>
        <td class="order-card-status" role="cell">
          <select class="status-select ${escapeHtml(currentStatus)}" data-status-id="${escapeHtml(o.id)}" aria-label="${adminLang === 'ar' ? 'حالة الطلب' : 'Order status'}" ${pendingOrderUpdates.has(String(o.id)) ? 'disabled' : ''}>
            ${optionsHtml}
          </select>
        </td>
        <td class="order-card-date" role="cell"><span style="font-size:10px;color:var(--muted);">${escapeHtml(dateText)}</span></td>
        <td class="admin-card-actions" role="cell">
          <div class="action-btns${hasCustomerAccount ? ' has-order-message' : ''}">
            <button class="btn-action" data-view-order="${escapeHtml(o.id)}" title="${adminLang === 'ar' ? 'عرض وطباعة الفاتورة' : 'View and Print Invoice'}">${adminLang === 'ar' ? '📄 الفاتورة' : '📄 Invoice'}</button>
            ${messageBtnHtml}
            <button class="btn-action btn-delete" data-del-order="${escapeHtml(o.id)}" aria-label="${adminLang === 'ar' ? 'حذف الطلب' : 'Delete Order'}">🗑</button>
          </div>
        </td>
      </tr>`;
    }).join('');

    calculateSalesAnalytics();
    syncAdminTesselState();
  }

  function reportMetric(ar, en, value) {
    const label = adminLang === 'ar' ? ar : en;
    return `<td role="cell" data-report-label="${escapeHtml(label)}">${value}</td>`;
  }

  function calculateSalesAnalytics(range) {
    if (!range) range = salesTimeRange || 'all';
    salesTimeRange = range;
    const now = Date.now();
    const dayMs = 24 * 60 * 60 * 1000;

    let filteredOrders = (currentOrders || []).filter(o =>
      !deletedOrderIds.has(String(o.id)) &&
      !(o.order_number && deletedOrderIds.has(String(o.order_number)))
    );

    if (range === 'today') {
      const todayStart = new Date().setHours(0, 0, 0, 0);
      filteredOrders = filteredOrders.filter(o => {
        const t = new Date(o.created_at || now).getTime();
        return t >= todayStart;
      });
    } else if (range === 'week') {
      const weekStart = now - (7 * dayMs);
      filteredOrders = filteredOrders.filter(o => {
        const t = new Date(o.created_at || now).getTime();
        return t >= weekStart;
      });
    } else if (range === 'month') {
      const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime();
      filteredOrders = filteredOrders.filter(o => {
        const t = new Date(o.created_at || now).getTime();
        return t >= monthStart;
      });
    }

    const productById = new Map();
    const productByName = new Map();
    (currentProducts || []).forEach(p => {
      const record = { product: p, details: unpackProductDetails(p) };
      productById.set(String(p.id), record);
      if (p.name) productByName.set(p.name.trim().toLowerCase(), record);
    });

    let totalRevenue = 0;
    let totalEstimatedCost = 0;
    let costedRevenue = 0;
    let costedUnits = 0;
    let totalBottlesSold = 0;
    const perfumeLeaderboard = new Map();
    const statusCounts = {
      delivered: 0,
      shipped: 0,
      confirmed: 0,
      processing: 0,
      pending: 0,
      cancelled: 0
    };

    filteredOrders.forEach(order => {
      const orderTotal = parseFloat(order.total) || 0;
      totalRevenue += orderTotal;

      const st = (order.status || 'pending').toLowerCase();
      if (statusCounts[st] !== undefined) statusCounts[st]++;
      else statusCounts.pending++;

      const items = parseOrderItems(order.items);
      items.forEach(item => {
        const q = parseInt(item.qty || item.quantity) || 1;
        const pPrice = parseFloat(item.price) || 0;
        totalBottlesSold += q;

        const entry = productById.get(String(item.id)) || productByName.get(String(item.name || '').trim().toLowerCase());
        const product = entry?.product;
        const details = entry?.details;
        const sizeLabel = String(item.selected_size || item.selectedSize || item.size || '').trim();
        const size = sizeLabel
          ? details?.sizes.find(option => String(option.size).trim() === sizeLabel)
          : details?.sizes[0];
        const itemCost = size ? getSizeCost(details, size, product.price) : sizeLabel ? null : details?.cost_price;
        const itemRev = pPrice * q;
        const profit = st === 'cancelled' ? null : window.RoohUtils.getPriceMargin(pPrice, itemCost);
        const itemTotCost = profit ? Number(itemCost) * q : 0;
        if (profit) {
          totalEstimatedCost += itemTotCost;
          costedRevenue += itemRev;
          costedUnits += q;
        }

        const name = item.name || product?.name || 'عطر رُوح';
        const perfumeKey = JSON.stringify([item.id || name, sizeLabel]);
        if (!perfumeLeaderboard.has(perfumeKey)) {
          perfumeLeaderboard.set(perfumeKey, {
            name: sizeLabel ? `${name} · ${sizeLabel}` : name,
            image: product?.image_url,
            costPrice: itemCost,
            unitsSold: 0,
            revenue: 0,
            costedRevenue: 0,
            costedUnits: 0,
            profit: 0
          });
        }
        const record = perfumeLeaderboard.get(perfumeKey);
        record.unitsSold += q;
        record.revenue += itemRev;
        if (profit) {
          record.costedRevenue += itemRev;
          record.costedUnits += q;
          record.profit += itemRev - itemTotCost;
        }
      });
    });

    const netProfit = costedRevenue - totalEstimatedCost;
    const profitAmount = costedUnits ? money(netProfit) : '—';
    const profitMargin = costedRevenue > 0 ? `${arabicNum((netProfit / costedRevenue * 100).toFixed(1))}%` : '—';
    const avgOrderValue = filteredOrders.length > 0 ? (totalRevenue / filteredOrders.length) : 0;

    // Render KPIs
    if ($('#kpiTotalRevenue')) $('#kpiTotalRevenue').textContent = money(totalRevenue);
    if ($('#kpiRevenueSub')) $('#kpiRevenueSub').textContent = `${arabicNum(filteredOrders.length)} ${adminLang === 'ar' ? 'طلبات مسجلة' : 'recorded orders'}`;
    if ($('#kpiNetProfit')) $('#kpiNetProfit').textContent = profitAmount;
    if ($('#kpiMarginSub')) $('#kpiMarginSub').textContent = adminLang === 'ar'
      ? `هامش ${profitMargin} على ${arabicNum(costedUnits)} قطعة بتكلفة مسجّلة`
      : `${profitMargin} margin across ${costedUnits} units with a recorded cost`;
    if ($('#kpiTotalBottles')) $('#kpiTotalBottles').textContent = arabicNum(totalBottlesSold);
    if ($('#kpiOrdersCountSub')) $('#kpiOrdersCountSub').textContent = `${adminLang === 'ar' ? 'من خلال' : 'across'} ${arabicNum(filteredOrders.length)} ${adminLang === 'ar' ? 'طلبات' : 'orders'}`;
    if ($('#kpiAvgOrder')) $('#kpiAvgOrder').textContent = money(avgOrderValue);

    // Overview stat card
    if ($('#statProfit')) $('#statProfit').textContent = profitAmount;

    // Leaderboard table
    const sortedPerfumes = Array.from(perfumeLeaderboard.values()).sort((a, b) => b.unitsSold - a.unitsSold || b.profit - a.profit);
    const tbody = $('#salesLeaderboardBody');
    if (tbody) {
      if (!sortedPerfumes.length) {
        tbody.innerHTML = `<tr><td colspan="7" class="empty-table">${adminLang === 'ar' ? 'لا توجد بيانات مبيعات في هذه الفترة المحددة.' : 'No sales data for this period.'}</td></tr>`;
      } else {
        tbody.innerHTML = sortedPerfumes.map((p, idx) => {
          const safeRankImg = safeMediaUrl(p.image, ''); const imgH = safeRankImg ? `<img src="${escapeHtml(safeRankImg)}" style="width:28px;height:28px;object-fit:contain;border-radius:4px;margin-inline-end:8px;vertical-align:middle;background:rgba(255,255,255,0.05);">` : '🧴 ';
          const margin = p.costedRevenue > 0 ? `${arabicNum((p.profit / p.costedRevenue * 100).toFixed(1))}%` : '—';
          const rankBadge = idx === 0 ? '🥇 ' : (idx === 1 ? '🥈 ' : (idx === 2 ? '🥉 ' : ''));
          return `
            <tr role="row">
              <td role="cell"><strong>${rankBadge}${imgH}${escapeHtml(p.name)}</strong></td>
              ${reportMetric('متوسط سعر البيع', 'Average unit price', money(p.revenue / p.unitsSold))}
              ${reportMetric('التكلفة الحالية', 'Current cost', p.costedUnits ? money(p.costPrice) : '—')}
              ${reportMetric('الزجاجات المباعة', 'Bottles sold', arabicNum(p.unitsSold))}
              ${reportMetric('إجمالي المبيعات', 'Revenue', `<strong>${money(p.revenue)}</strong>`)}
              ${reportMetric('الربح التقديري', 'Estimated profit', p.costedUnits ? money(p.profit) : '—')}
              ${reportMetric('معدل الربح', 'Margin', margin)}
            </tr>
          `;
        }).join('');
      }
    }

    // Financial statement summary
    if ($('#finGrossSales')) $('#finGrossSales').textContent = money(totalRevenue);
    if ($('#finTotalCost')) $('#finTotalCost').textContent = money(totalEstimatedCost);
    if ($('#finNetProfit')) $('#finNetProfit').textContent = profitAmount;

    renderStatusBreakdownBars(statusCounts, filteredOrders.length);
  }

  function renderStatusBreakdownBars(counts, total) {
    const wrap = $('#orderStatusBreakdown');
    if (!wrap) return;
    const t = total || 1;
    const labels = {
      delivered:  { text: adminLang === 'ar' ? 'تم التوصيل' : 'Delivered', color: '#2ecc71', icon: '★' },
      shipped:    { text: adminLang === 'ar' ? 'تم الشحن' : 'Shipped', color: '#3498db', icon: '🚚' },
      confirmed:  { text: adminLang === 'ar' ? 'مؤكد' : 'Confirmed', color: '#9b59b6', icon: '✓' },
      processing: { text: adminLang === 'ar' ? 'قيد التجهيز' : 'Processing', color: '#e67e22', icon: '⏳' },
      pending:    { text: adminLang === 'ar' ? 'قيد الانتظار' : 'Pending', color: '#f39c12', icon: '⏱' },
      cancelled:  { text: adminLang === 'ar' ? 'ملغي' : 'Cancelled', color: '#e74c3c', icon: '✕' }
    };

    wrap.innerHTML = Object.entries(labels).map(([k, meta]) => {
      const c = counts[k] || 0;
      const pct = total > 0 ? Math.round((c / t) * 100) : 0;
      return `
        <div style="margin-bottom:12px;">
          <div style="display:flex; justify-content:space-between; font-size:11.5px; margin-bottom:5px;">
            <span>${meta.icon} ${meta.text}</span>
            <strong>${arabicNum(c)} (${arabicNum(pct)}%)</strong>
          </div>
          <div style="height:6px; background:rgba(255,255,255,0.06); border-radius:3px; overflow:hidden;">
            <div style="width:${pct}%; height:100%; background:${meta.color}; border-radius:3px; transition:width .4s ease;"></div>
          </div>
        </div>
      `;
    }).join('');
  }

  async function persistOrdersMeta() {
    try {
      localStorage.setItem('rooh-deleted-orders', JSON.stringify([...deletedOrderIds]));

      const metaPayload = {
        deleted: [...deletedOrderIds],
      };

      if (!SUPABASE_URL.includes('YOUR_PROJECT_ID')) {
        const updated = await supaFetch('products', {
          method: 'PATCH',
          filters: '&name=eq.__system_orders_meta__',
          body: { notes: JSON.stringify(metaPayload), in_stock: false, price: 0, category: 'unisex' }
        });
        if (!updated || !updated.length) {
          await supaFetch('products', {
            method: 'POST',
            body: { name: '__system_orders_meta__', notes: JSON.stringify(metaPayload), in_stock: false, price: 0, category: 'unisex' }
          });
        }
      }
    } catch (err) {
      console.warn('Orders meta persist notice:', err);
    }
  }

  async function loadOrders(isManual = false) {
    const requestVersion = ++orderRequestVersion;
    const refreshBtn = $('#refreshOrdersBtn');
    if (refreshBtn && isManual) refreshBtn.classList.add('spinning');

    try {
      // 1. Fetch deleted order IDs saved by the admin.
      try {
        const metaRows = await supaFetch('products', { filters: '&name=eq.__system_orders_meta__' });
        if (Array.isArray(metaRows) && metaRows.length) {
          metaRows.forEach(row => {
            if (!row || !row.notes) return;
            try {
              const meta = JSON.parse(row.notes);
              if (meta.deleted && Array.isArray(meta.deleted)) {
                meta.deleted.forEach(delId => {
                  if (delId !== undefined && delId !== null && delId !== '') {
                    deletedOrderIds.add(String(delId));
                  }
                });
              }
            } catch (_) {}
          });
          try {
            localStorage.setItem('rooh-deleted-orders', JSON.stringify([...deletedOrderIds]));
          } catch (_) {}
        }
      } catch (_) {}

      // 2. Fetch live orders from Supabase
      const rawOrders = await supaFetch('orders', { filters: '&order=created_at.desc&limit=100' });
      if (requestVersion === orderRequestVersion && Array.isArray(rawOrders)) renderOrders(rawOrders);
    } catch (err) {
      if (requestVersion === orderRequestVersion && !currentOrders.length) {
        $('#ordersTable').innerHTML = `<tr><td colspan="7" class="empty-table error">${adminLang === 'ar' ? 'تعذر تحميل الطلبات. تحقق من الاتصال.' : 'Failed to load orders. Check connection.'}</td></tr>`;
      }
    } finally {
      if (refreshBtn) refreshBtn.classList.remove('spinning');
    }
  }

  function renderProductsTable(products) {
    if (products) {
      currentProducts = (products || []).filter(p => p.name !== '__system_announcements__' && p.name !== '__system_brands__' && p.name !== '__system_orders_meta__');
    }
    $('#statProducts').textContent = arabicNum(currentProducts.length);
    $('#prodBadge').textContent     = arabicNum(currentProducts.length);
    populateSpotlightSelect(currentProducts);
    if (typeof calculateSalesAnalytics === 'function') calculateSalesAnalytics();
    if (typeof renderInventoryPanel === 'function') renderInventoryPanel();

    // Update Brand Filter dropdown options
    populateBrandSelects();

    // Featured Hero count badge & quick clear visibility
    const featuredCount = currentProducts.filter(p => Boolean(p.is_featured)).length;
    const featuredBadge = $('#featuredCountBadge') || $('#solarCountBadge');
    if (featuredBadge) featuredBadge.textContent = arabicNum(featuredCount);
    const featuredFilterLabel = $('#featuredQuickFilterLabel');
    if (featuredFilterLabel) {
      featuredFilterLabel.textContent = adminLang === 'ar' ? 'عطور الهيرو' : 'Hero Picks';
    }
    const clearHeroBtn = $('#btnClearHeroSelection');
    if (clearHeroBtn) {
      clearHeroBtn.hidden = featuredCount === 0;
      clearHeroBtn.textContent = adminLang === 'ar' ? 'مسح اختيارات الهيرو' : 'Clear Hero Picks';
    }

    const searchQuery = ($('#adminProdSearch')?.value || '').trim().toLowerCase();
    const catFilterVal = $('#adminCatFilter')?.value || 'all';
    const brandFilterVal = $('#adminBrandFilter')?.value || 'all';

    const filtered = currentProducts.filter(p => {
      const d = unpackProductDetails(p);
      const bObj = findBrandObject(p.brand || d.brand);
      const brandName = (p.brand || d.brand || 'رُوح').toLowerCase();
      const pCat = (p.category || 'unisex').toLowerCase();

      // Category & Hero matching
      if (catFilterVal === '__featured__' || isHeroQuickActive) {
        if (!p.is_featured) return false;
      } else if (catFilterVal !== 'all') {
        const normCat = (pCat === 'gifts' || pCat.includes('هد') || pCat.includes('gift') || pCat.includes('box')) ? 'gifts'
          : (pCat === 'women' || pCat.includes('نسائ')) ? 'women'
          : (pCat === 'men' || pCat.includes('رجال')) ? 'men' : 'unisex';
        if (normCat !== catFilterVal) return false;
      }

      // Brand matching
      if (brandFilterVal !== 'all') {
        const bfLow = brandFilterVal.toLowerCase();
        const matchesBrand = brandName === bfLow ||
          (bObj && (bObj.name_en.toLowerCase() === bfLow || bObj.name_ar.toLowerCase() === bfLow || bObj.id.toLowerCase() === bfLow));
        if (!matchesBrand) return false;
      }

      // Search query matching (name, latin, brand, category, notes, accords, inspired_by)
      if (searchQuery) {
        const qNorm = normalizeSearchText(searchQuery);
        const bExtra = bObj ? `${bObj.name_ar} ${bObj.name_en}` : '';
        const hay = normalizeSearchText(`${p.name} ${p.latin || ''} ${brandName} ${bExtra} ${pCat} ${d.notes} ${d.inspired_by} ${d.accords}`);
        if (!hay.includes(qNorm)) {
          const tokens = qNorm.split(/\s+/).filter(Boolean);
          if (!tokens.every(t => hay.includes(t))) return false;
        }
      }
      return true;
    });

    if (!filtered.length) {
      $('#productsTable').innerHTML = `<tr><td colspan="8" class="empty-table">${adminLang === 'ar' ? 'لا توجد نتائج مطابقة لبحثك أو لا توجد عطور حالياً.' : 'No fragrances match your search.'}</td></tr>`;
      return;
    }

    const catLabels = {
      women:  { text: adminLang === 'ar' ? 'نسائي' : 'For Her', class: 'women' },
      men:    { text: adminLang === 'ar' ? 'رجالي' : 'For Him', class: 'men' },
      unisex: { text: adminLang === 'ar' ? 'للجنسين' : 'Unisex', class: 'unisex' },
      gifts:  { text: adminLang === 'ar' ? '🎁 بوكسات وهدايا' : '🎁 Gifts & Boxes', class: 'gifts' },
    };

    $('#productsTable').innerHTML = filtered.map(p => {
      const pCat = (p.category || 'unisex').toLowerCase();
      const normCatKey = (pCat === 'gifts' || pCat.includes('هد') || pCat.includes('gift') || pCat.includes('box')) ? 'gifts'
        : (pCat === 'women' || pCat.includes('نسائ')) ? 'women'
        : (pCat === 'men' || pCat.includes('رجال')) ? 'men' : 'unisex';
      const cat = catLabels[normCatKey] || { text: p.category || (adminLang === 'ar' ? 'للجنسين' : 'Unisex'), class: 'unisex' };
      const d = unpackProductDetails(p);
      const prodBrand = p.brand || d.brand || 'رُوح';
      const bObj = findBrandObject(prodBrand);
      const safeBrandLogoUrl = safeMediaUrl(bObj && bObj.logo_url, '');
      const brandLogoHtml = safeBrandLogoUrl
        ? `<img src="${escapeHtml(safeBrandLogoUrl)}" alt="" style="width:18px;height:18px;object-fit:contain;vertical-align:middle;margin-inline-end:5px;border-radius:3px;background:rgba(255,255,255,0.06);padding:2px;">`
        : '';
      const brandDisplay = bObj ? (adminLang === 'en' ? (bObj.name_en || bObj.name_ar) : (bObj.name_ar || bObj.name_en)) : prodBrand;

      const safeProdImgUrl = safeMediaUrl(p.image_url, '');
      const imgHtml = safeProdImgUrl
        ? `<div class="prod-thumb"><img src="${escapeHtml(safeProdImgUrl)}" alt="${escapeHtml(p.name)}"></div>`
        : `<div class="prod-thumb"><span class="thumb-empty">🧴</span></div>`;

      const titlePrimary = adminLang === 'en' ? (p.latin || p.name) : p.name;
      const titleSub = adminLang === 'en' ? (p.latin ? p.name : '') : (p.latin || '');

      let displayNotes = d.notes || p.notes || '—';
      if (d.inspired_by) {
        displayNotes = `${adminLang === 'ar' ? 'مستوحى من' : 'Inspired by'}: ${d.inspired_by} · ${displayNotes}`;
      }

      const priceCellHtml = (d.sizes.length ? d.sizes : [null]).map((size, index) => {
        const pricing = window.RoohUtils.computeProductPrice(p, campaignRaw, index, adminLang);
        const cost = size ? getSizeCost(d, size, p.price) : d.cost_price;
        const profit = window.RoohUtils.getPriceMargin(pricing.price, cost);
        const volume = window.RoohUtils.productVariantVolume(size?.size);
        const label = volume ? `${arabicNum(volume)} ${adminLang === 'ar' ? 'مل' : 'ml'}` : size?.size;
        return `<div class="admin-price-box">
          ${label ? `<bdi class="admin-price-size">${escapeHtml(label)}</bdi>` : ''}
          <strong class="admin-sale-price">${money(pricing.price)}</strong>
          ${pricing.hasDiscount ? `<del class="admin-old-price">${money(pricing.originalPrice)}</del>
            <span class="admin-discount-badge">−${arabicNum(pricing.discountPercent)}%</span>` : ''}
          ${profit ? `<span class="admin-product-cost ${profit.profit < 0 ? 'is-loss' : ''}">
            ${adminLang === 'ar' ? 'التكلفة' : 'Cost'} ${money(cost)} · ${adminLang === 'ar' ? 'الربح' : 'Profit'} ${money(profit.profit)} (${arabicNum(profit.margin)}%)
          </span>` : ''}
        </div>`;
      }).join('');

      return `<tr role="row">
        <td class="admin-product-image" role="cell">${imgHtml}</td>
        <td class="prod-title-cell" role="cell">
          <strong>${escapeHtml(titlePrimary)}</strong>
          ${titleSub ? `<small>${escapeHtml(titleSub)}</small>` : ''}
        </td>
        <td class="admin-product-brand" role="cell"><span class="brand-pill" style="display:inline-flex;align-items:center;">${brandLogoHtml}${escapeHtml(brandDisplay)}</span></td>
        <td class="admin-product-category" role="cell"><span class="cat-pill ${cat.class}">${cat.text}</span></td>
        <td class="admin-product-price" role="cell">${priceCellHtml}</td>
        <td class="admin-product-notes" role="cell"><span style="font-size:10px;color:var(--muted);">${escapeHtml(displayNotes)}</span></td>
        <td class="admin-product-stock" role="cell">
          <span class="stock-tag ${p.in_stock !== false && (d.stock_quantity === '' || d.stock_quantity === undefined || parseInt(d.stock_quantity) > 0) ? 'in' : 'out'}">
            ${p.in_stock !== false && (d.stock_quantity === '' || d.stock_quantity === undefined || parseInt(d.stock_quantity) > 0)
              ? (d.stock_quantity !== '' && d.stock_quantity !== undefined
                  ? `${adminLang === 'ar' ? 'متوفر' : 'In Stock'} (${arabicNum(d.stock_quantity)} ${adminLang === 'ar' ? 'قطعة' : 'pcs'})`
                  : (adminLang === 'ar' ? 'متوفر ✓' : 'In Stock ✓'))
              : (adminLang === 'ar' ? 'نفد من المخزون (0)' : 'Out of Stock (0)')}
          </span>
          ${p.is_featured ? `<span class="featured-mark" title="${adminLang === 'ar' ? 'معروض في الهيرو الرئيسي' : 'In Hero Showcase'}">${adminLang === 'ar' ? 'في الهيرو' : 'In Hero'}</span>` : ''}
          ${p.tag ? `<span class="tag-badge">${escapeHtml(p.tag)}</span>` : ''}
        </td>
        <td class="admin-card-actions" role="cell">
          <div class="action-btns">
            <button class="btn-action btn-edit" data-edit="${escapeHtml(p.id)}" title="${adminLang === 'ar' ? 'تعديل' : 'Edit'}">${adminLang === 'ar' ? 'تعديل ✎' : 'Edit ✎'}</button>
            <button class="btn-action btn-hero-toggle ${p.is_featured ? 'in-hero' : ''}" data-toggle-hero="${escapeHtml(p.id)}" title="${p.is_featured ? (adminLang === 'ar' ? 'معروض في الهيرو الرئيسي (انقر للإزالة)' : 'In Hero Showcase (click to remove)') : (adminLang === 'ar' ? 'إضافة إلى الهيرو الرئيسي' : 'Add to Hero Showcase')}">
              ${p.is_featured ? (adminLang === 'ar' ? 'في الهيرو ✓' : 'In Hero ✓') : (adminLang === 'ar' ? '+ للهيرو' : '+ Hero')}
            </button>
            <button class="btn-action btn-duplicate" data-duplicate="${escapeHtml(p.id)}" title="${adminLang === 'ar' ? 'نسخ هذا العطر كمنتج جديد' : 'Duplicate Product'}">${adminLang === 'ar' ? 'نسخ ⧉' : 'Duplicate ⧉'}</button>
            <button class="btn-action btn-delete" data-del="${escapeHtml(p.id)}" title="${adminLang === 'ar' ? 'حذف' : 'Delete'}">${adminLang === 'ar' ? 'حذف 🗑' : 'Delete 🗑'}</button>
          </div>
        </td>
      </tr>`;
    }).join('');
    syncAdminTesselState();
  }

  function loadProducts(isManual = false) {
    const requestVersion = ++productRequestVersion;
    const refreshBtn = $('#refreshProdsBtn');
    if (refreshBtn && isManual) refreshBtn.classList.add('spinning');
    return supaFetch('products', { filters: '&order=sort_order.asc,created_at.desc' })
      .then(rows => {
        if (requestVersion !== productRequestVersion) return;
        if (Array.isArray(rows) && rows.length) {
          const fetchedIds = new Set(rows.map(r => String(r.id)));
          const remainingLocal = currentProducts.filter(p => !fetchedIds.has(String(p.id)));
          renderProductsTable([...rows, ...remainingLocal]);
        }
      })
      .catch(err => {
        console.warn('Admin products fetch notice:', err);
        // Table remains populated with instant local data
      })
      .finally(() => {
        if (refreshBtn) refreshBtn.classList.remove('spinning');
      });
  }

  function productIdFilter(id) {
    return `&id=eq.${encodeURIComponent(id)}`;
  }

  async function fetchProductRow(id) {
    const rows = await supaFetch('products', { filters: productIdFilter(id) });
    const product = Array.isArray(rows) && rows.find(row => String(row.id) === String(id));
    if (!product) throw new Error('The product could not be loaded from the server.');
    return product;
  }

  function productNotesObject(notes) {
    if (!notes) return {};
    try {
      const parsed = JSON.parse(notes);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    } catch (_) {}
    return { desc: notes };
  }

  function unchangedProductNotes(notes) {
    return notes == null ? '&notes=is.null' : `&notes=eq.${encodeURIComponent(notes)}`;
  }

  async function saveProductRow(body, id, extraFilters = '') {
    const rows = await supaFetch('products', {
      method: id ? 'PATCH' : 'POST',
      filters: id ? productIdFilter(id) + extraFilters : '',
      body,
    });
    const saved = Array.isArray(rows) && rows.find(row => row.id != null && (!id || String(row.id) === String(id)));
    if (!saved) {
      throw new Error(adminLang === 'ar' ? 'الخادم لم يؤكد الحفظ. حدّث بيانات المنتج وحاول تاني.' : 'The server did not confirm the save. Refresh the product data and try again.');
    }
    ++productRequestVersion;
    const index = currentProducts.findIndex(product => String(product.id) === String(saved.id));
    if (index === -1) currentProducts.push(saved);
    else currentProducts[index] = saved;
    return saved;
  }

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  }

  function safeMediaUrl(url, fallback = '', options = {}) {
    if (window.RoohUtils && typeof window.RoohUtils.sanitizeMediaUrl === 'function') {
      return window.RoohUtils.sanitizeMediaUrl(url, fallback, options);
    }
    if (typeof url !== 'string') return fallback;
    const trimmed = url.trim();
    if (!trimmed || /[\x00-\x1f\x7f"'<>`\\]/.test(trimmed) || trimmed.startsWith('//')) return fallback;
    if (/^blob:/i.test(trimmed)) return options && options.allowBlob ? trimmed : fallback;
    if (/^data:/i.test(trimmed)) return /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[a-zA-Z0-9+/=]+$/i.test(trimmed) ? trimmed : fallback;
    if (/^(?:\.?\/)?assets\//i.test(trimmed)) return /(?:^|\/)\.\.(?:$|\/)/.test(trimmed) || trimmed.includes(':') ? fallback : trimmed;
    if (/^https?:\/\//i.test(trimmed)) {
      try {
        const parsed = new URL(trimmed);
        return (parsed.protocol === 'https:' || parsed.protocol === 'http:') && parsed.hostname ? trimmed : fallback;
      } catch (_) { return fallback; }
    }
    return fallback;
  }

  // ── Product Modal Controls ────────────────────────────────────────────────
  const prodModal   = $('#productModal');
  const prodForm    = $('#productForm');
  const productEditorScroll = prodModal.querySelector('.product-editor-scroll');
  const productImporter = prodModal.querySelector('.product-import-disclosure');
  const compactAdmin = window.matchMedia('(max-width: 850px)');
  let productEditorTrigger = null;

  function fitProductEditor() {
    const open = Boolean(productEditorScroll && compactAdmin.matches && prodModal.classList.contains('open'));
    $('.admin-main').inert = open;
    const viewport = window.visualViewport;
    if (open && viewport) {
      prodModal.style.setProperty('--product-editor-height', `${viewport.height}px`);
      prodModal.style.setProperty('--product-editor-offset', `${viewport.offsetTop}px`);
    } else {
      prodModal.style.removeProperty('--product-editor-height');
      prodModal.style.removeProperty('--product-editor-offset');
    }
  }
  const modalTitle  = $('#modalProductTitle');
  const formStatus  = $('#prodFormStatus');
  const fileInput   = $('#prodFileInput');
  const dropzone    = $('#imageDropzone');
  const dropPrompt  = $('#dropzonePrompt');
  const manualImg   = $('#prodImageManual');
  const btnAddImageUrl = $('#btnAddImageUrl');
  const galleryGrid = $('#prodImagesGallery');
  const galleryCountBadge = $('#galleryCountBadge');

  let currentProductImages = [];
  let selectedImageFile = null;

  function showImagePreview(urlOrData) {
    if (!urlOrData) return;
    addImageToGallery(urlOrData);
  }

  function clearImagePreview() {
    currentProductImages = [];
    renderAdminGallery();
    if (fileInput) fileInput.value = '';
    if (manualImg) manualImg.value = '';
  }

  function renderAdminGallery() {
    if (!galleryGrid) return;
    if (galleryCountBadge) {
      galleryCountBadge.textContent = `${currentProductImages.length} ${adminLang === 'ar' ? 'صور' : 'images'}`;
    }

    if (currentProductImages.length === 0) {
      galleryGrid.innerHTML = `
        <div style="grid-column: 1 / -1; text-align: center; font-size: 11.5px; color: var(--admin-muted); padding: 16px 8px; border: 1.5px dashed var(--admin-line); border-radius: 8px;">
          📷 لا توجد صور مضافة بعد. اختر صوراً من جهازك أو الصق رابط صورة أعلاه أو اسحبها برابط العطر السحري.
        </div>
      `;
      if ($('#prodImage')) $('#prodImage').value = '';
      return;
    }

    if ($('#prodImage')) $('#prodImage').value = currentProductImages[0] || '';

    galleryGrid.innerHTML = currentProductImages.map((imgSrc, idx) => {
      const isPrimary = idx === 0;
      return `
        <div class="admin-gallery-card ${isPrimary ? 'is-primary' : ''}">
          ${isPrimary ? '<span class="admin-gallery-badge">⭐ الغلاف</span>' : ''}
          <img src="${escapeHtml(safeMediaUrl(imgSrc, 'assets/branding/2.svg'))}" alt="صورة ${idx + 1}" loading="lazy">
          <div class="admin-gallery-actions">
            ${!isPrimary ? `<button type="button" class="btn-set-cover" data-idx="${idx}" title="تعيين كغلاف رئيسي">غلاف</button>` : '<span style="flex:1; text-align:center; font-size:9.5px; color:#d4af37; font-weight:700;">الرئيسية</span>'}
            <button type="button" class="btn-del-img" data-idx="${idx}" title="حذف الصورة">×</button>
          </div>
        </div>
      `;
    }).join('');

    // Wire Set Cover & Delete Buttons
    galleryGrid.querySelectorAll('.btn-set-cover').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.getAttribute('data-idx'));
        if (!isNaN(idx) && idx > 0 && idx < currentProductImages.length) {
          const item = currentProductImages.splice(idx, 1)[0];
          currentProductImages.unshift(item);
          renderAdminGallery();
        }
      });
    });

    galleryGrid.querySelectorAll('.btn-del-img').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.getAttribute('data-idx'));
        if (!isNaN(idx) && idx >= 0 && idx < currentProductImages.length) {
          currentProductImages.splice(idx, 1);
          renderAdminGallery();
        }
      });
    });
  }

  function addImageToGallery(url) {
    if (!url) return;
    const rawUrl = String(url).trim();
    if (!rawUrl) return;
    const cleanUrl = safeMediaUrl(rawUrl, '', { allowBlob: false });
    if (!cleanUrl) {
      const status = $('#prodFormStatus');
      if (status) {
        status.className = 'error';
        status.textContent = 'رابط الصورة غير آمن أو بصيغة محظورة (يُسمح فقط بـ HTTPS أو أصول المتجر أو صور PNG/JPG/WEBP/GIF).';
      }
      return;
    }
    if (!currentProductImages.includes(cleanUrl)) {
      currentProductImages.push(cleanUrl);
      selectedImageFile = null; // Clear file reference when adding via URL
      renderAdminGallery();
    }
  }

  // Handle Add Image URL button & Enter key
  btnAddImageUrl?.addEventListener('click', () => {
    const url = (manualImg?.value || '').trim();
    if (url) {
      addImageToGallery(url);
      if (manualImg) manualImg.value = '';
    }
  });

  manualImg?.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const url = (manualImg.value || '').trim();
      if (url) {
        addImageToGallery(url);
        manualImg.value = '';
      }
    }
  });

  // Handle Dropzone Click & Drag
  dropzone?.addEventListener('click', () => {
    fileInput?.click();
  });

  async function processSelectedImageFiles(files) {
    if (!files || !files.length) return;
    const uploadSec = window.RoohUploadSecurity;
    const status = $('#prodFormStatus');
    if (!uploadSec || typeof uploadSec.validateImageFile !== 'function') {
      if (status) {
        status.className = 'error';
        status.textContent = 'تعذر تهيئة وحدة التحقق من أمن الملفات.';
      }
      return;
    }
    if (status) {
      status.className = '';
      status.textContent = 'جاري فحص ورفع الصور…';
    }

    const rejectedMessages = [];
    for (const file of Array.from(files)) {
      try {
        const validation = await uploadSec.validateImageFile(file, { prefix: 'rooh' });
        if (!validation.ok) {
          rejectedMessages.push(validation.message || 'ملف غير صالح.');
          continue;
        }

        let uploadedUrl = '';
        try {
          const prepared = await prepareOptimizedStorageUpload(file, { prefix: 'rooh', maxDim: 900, quality: 0.85 });
          const uploadRes = await uploadAdminStorageFile(prepared.filename, prepared.body, prepared.mime);
          if (uploadRes.status === 401 || uploadRes.status === 403) {
            throw new Error('انتهت جلسة الإدارة، يرجى إعادة تسجيل الدخول.');
          }
          if (uploadRes.ok) {
            uploadedUrl = `${SUPABASE_URL}/storage/v1/object/public/products/${prepared.filename}`;
          } else {
            uploadedUrl = await compressImage(file);
          }
        } catch (uploadErr) {
          if (String(uploadErr?.message || '').includes('جلسة')) {
            throw uploadErr;
          }
          uploadedUrl = await compressImage(file);
        }

        if (uploadedUrl) {
          addImageToGallery(uploadedUrl);
        }
      } catch (err) {
        rejectedMessages.push(err?.message || 'تعذر معالجة ملف الصورة.');
        console.warn('Error processing image file:', err);
      }
    }

    if (status) {
      if (rejectedMessages.length) {
        status.className = 'error';
        status.textContent = rejectedMessages[0];
      } else {
        status.textContent = '';
      }
    }
  }

  fileInput?.addEventListener('change', async () => {
    if (fileInput.files?.length) {
      selectedImageFile = null;
      await processSelectedImageFiles(fileInput.files);
      fileInput.value = '';
    }
  });

  ['dragenter', 'dragover'].forEach(eventName => {
    dropzone?.addEventListener(eventName, e => {
      e.preventDefault();
      dropzone.classList.add('dragover');
    });
  });

  ['dragleave', 'drop'].forEach(eventName => {
    dropzone?.addEventListener(eventName, e => {
      e.preventDefault();
      dropzone.classList.remove('dragover');
    });
  });

  dropzone?.addEventListener('drop', async e => {
    e.preventDefault();
    dropzone.classList.remove('dragover');
    const files = e.dataTransfer?.files;
    if (files && files.length) {
      await processSelectedImageFiles(files);
    }
  });

  function normalizeSearchText(str) {
    if (!str) return '';
    return String(str)
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[أإآ]/g, 'ا')
      .replace(/ة/g, 'ه')
      .replace(/ى/g, 'ي')
      .replace(/[\u064B-\u065F]/g, '')
      .replace(/[^a-z0-9\u0621-\u064A\s]/gi, ' ')
      .trim();
  }

  const ADMIN_ACCORD_COLORS = {
    sweet:        { color: '#EC407A', en: 'Sweet', ar: 'حلو وسكري' },
    woody:        { color: '#8B5A2B', en: 'Woody', ar: 'خشبي دافئ' },
    vanilla:      { color: '#D4A373', en: 'Vanilla', ar: 'فانيليا ناعمة' },
    oriental:     { color: '#8E24AA', en: 'Oriental', ar: 'شرقي فاخر' },
    amber:        { color: '#C58F28', en: 'Amber', ar: 'عنبري دافئ' },
    spicy:        { color: '#E65100', en: 'Spicy', ar: 'توابل دافئة' },
    'warm spicy': { color: '#E65100', en: 'Warm Spicy', ar: 'توابل دافئة' },
    'fresh spicy':{ color: '#FF7043', en: 'Fresh Spicy', ar: 'توابل منعشة' },
    fresh:        { color: '#00ACC1', en: 'Fresh', ar: 'منعش ونقي' },
    floral:       { color: '#E91E63', en: 'Floral', ar: 'زهري راقي' },
    'white floral':{ color: '#F06292', en: 'White Floral', ar: 'زهور بيضاء' },
    powdery:      { color: '#78909C', en: 'Powdery', ar: 'بودري مخملي' },
    aromatic:     { color: '#43A047', en: 'Aromatic', ar: 'أروماتك' },
    citrus:       { color: '#FBC02D', en: 'Citrus', ar: 'حمضيات منعشة' },
    leather:      { color: '#5D4037', en: 'Leather', ar: 'جلود فاخرة' },
    musky:        { color: '#90A4AE', en: 'Musky', ar: 'مسكي ناعم' },
    fruity:       { color: '#FB8C00', en: 'Fruity', ar: 'فاكهي جذاب' },
    smoky:        { color: '#546E7A', en: 'Smoky', ar: 'دخاني وبخور' },
    aquatic:      { color: '#0288D1', en: 'Aquatic', ar: 'مائي صيفي' },
    oud:          { color: '#4A2C11', en: 'Oud', ar: 'عودي فاخر' },
    tobacco:      { color: '#795548', en: 'Tobacco', ar: 'تبغ دافئ' },
    earthy:       { color: '#6D4C41', en: 'Earthy', ar: 'ترابي وباتشولي' },
    balsamic:     { color: '#8D6E63', en: 'Balsamic', ar: 'بلسمي وراتنج' },
    caramel:      { color: '#FFA726', en: 'Caramel', ar: 'كراميل وعسل' },
  };

  function getAccordMeta(nameOrKey) {
    if (!nameOrKey) return { color: '#D4A373', en: '', ar: '' };
    const raw = String(nameOrKey).toLowerCase().trim();
    for (const k of Object.keys(ADMIN_ACCORD_COLORS)) {
      if (raw.includes(k) || ADMIN_ACCORD_COLORS[k].ar.includes(raw) || ADMIN_ACCORD_COLORS[k].en.toLowerCase().includes(raw)) {
        return ADMIN_ACCORD_COLORS[k];
      }
    }
    return { color: '#D4A373', en: nameOrKey, ar: nameOrKey };
  }

  let selectedAccords = [];
  function renderAdminAccordsChips(accords) {
    selectedAccords = Array.isArray(accords) ? [...accords] : [];
    const container = $('#adminAccordsChips');
    const hidden = $('#prodAccords');
    if (!container) return;

    if (!selectedAccords.length) {
      container.innerHTML = '<small style="color:var(--muted); font-size:12px;">لم يتم تحديد نغمات عطرية بعد. اختر من القائمة أعلاه لإضافتها للبصمة العطرية.</small>';
      if (hidden) hidden.value = '';
      return;
    }

    const currentMain = ($('#prodMainAccord')?.value || selectedAccords[0] || '').toLowerCase();

    container.innerHTML = selectedAccords.map((acc, idx) => {
      const meta = getAccordMeta(acc);
      const label = adminLang === 'ar' ? (meta.ar || acc) : (meta.en || acc);
      const isMain = acc.toLowerCase() === currentMain;
      return `
        <span class="admin-accord-chip ${isMain ? 'is-main' : ''}" style="${isMain ? 'border-color:var(--pink); background:rgba(245,165,173,0.22);' : ''}">
          <span class="accord-color-dot" style="background:${meta.color}"></span>
          <span>${escapeHtml(label)}</span>
          ${isMain ? '<small style="font-size:10px; opacity:0.85; margin:0 3px; color:var(--pink);">★ رئيسية</small>' : ''}
          <button type="button" class="chip-remove-btn" data-remove-accord="${idx}" title="حذف النغمة">×</button>
        </span>
      `;
    }).join('');

    if (hidden) hidden.value = selectedAccords.join(', ');
  }

  function renderAdminSeasonsChips(seasonsStr) {
    const raw = String(seasonsStr || '').toLowerCase();
    const container = $('#adminSeasonsChips');
    const hidden = $('#prodSeasons');
    if (!container) return;

    const activeList = [];
    container.querySelectorAll('.admin-chip-btn').forEach(btn => {
      const sKey = btn.dataset.season;
      const isAct = raw.includes(sKey);
      btn.classList.toggle('active', isAct);
      if (isAct) activeList.push(sKey);
    });

    if (hidden) hidden.value = activeList.join(',');
  }

  function unpackProductDetails(p) {
    if (!p) return {};
    let meta = {};
    if (p.notes && typeof p.notes === 'string' && (p.notes.trim().startsWith('{') || p.notes.trim().startsWith('['))) {
      try { meta = JSON.parse(p.notes); } catch (_) {}
    }
    const storedCost = meta.cost_price;
    const sizeCosts = storedCost && typeof storedCost === 'object' ? storedCost.sizes : null;
    return {
      brand:        p.brand || meta.brand || '',
      notes:        meta.desc !== undefined ? meta.desc : (p.notes || ''),
      top_notes:    p.top_notes || meta.top_notes || '',
      middle_notes: p.middle_notes || meta.middle_notes || '',
      base_notes:   p.base_notes || meta.base_notes || '',
      inspired_by:  p.inspired_by || meta.inspired_by || '',
      longevity:    p.longevity || meta.longevity || '3',
      sillage:      p.sillage || meta.sillage || '2',
      accords:      p.accords || meta.accords || '',
      main_accord:  p.main_accord || meta.main_accord || '',
      seasons:      p.seasons || meta.seasons || '',
      sale_price:   p.sale_price !== undefined && p.sale_price !== null ? p.sale_price : (meta.sale_price !== undefined ? meta.sale_price : ''),
      discount_percent: p.discount_percent || meta.discount_percent || '',
      discount_badge:   p.discount_badge || meta.discount_badge || '',
      stock_quantity:   p.stock_quantity !== undefined && p.stock_quantity !== null ? p.stock_quantity : (meta.stock_quantity !== undefined && meta.stock_quantity !== null ? meta.stock_quantity : ''),
      cost_price:       p.cost_price ?? (sizeCosts ? storedCost.amount : storedCost) ?? '',
      size_costs:       sizeCosts,
      supplier_source:  p.supplier_source || meta.supplier_source || meta.supplier || 'المصدر 1',
      in_solar_system:  Boolean(p.in_solar_system !== undefined ? p.in_solar_system : meta.in_solar_system),
      images:           Array.isArray(p.images) && p.images.length ? p.images : (Array.isArray(meta.images) && meta.images.length ? meta.images : (p.image_url ? [p.image_url] : [])),
      sizes:            Array.isArray(p.sizes) && p.sizes.length ? p.sizes : (Array.isArray(meta.sizes) && meta.sizes.length ? meta.sizes : [])
    };
  }

  function getSizeCost(details, size, productPrice) {
    if (details.size_costs) {
      return Object.hasOwn(details.size_costs, size.size) ? details.size_costs[size.size] : '';
    }
    const matchingSizes = details.sizes.filter(option => Number(option.price) === Number(productPrice));
    const previouslyCosted = details.sizes.length === 1 ? details.sizes[0] : matchingSizes.length === 1 ? matchingSizes[0] : null;
    return previouslyCosted === size ? details.cost_price : '';
  }

  function syncPricingRows() {
    const hasSizes = Boolean($('#adminSizesContainer').childElementCount);
    const single = $('#singleProductPricing');
    single.hidden = hasSizes;
    single.disabled = hasSizes;
    $('#productSizeNote').hidden = !hasSizes;
    syncProfitFeedback();
  }

  function renderAdminSizes(product, details = {}) {
    const container = $('#adminSizesContainer');
    if (!container) return;
    container.innerHTML = '';
    $('#productVariantsError').hidden = true;
    $('#prodPrice').value = product?.price ?? '';
    $('#prodSalePrice').value = details.sale_price || '';
    $('#prodCostPrice').value = details.cost_price ?? '';
    for (const s of details.sizes || []) {
      const storedSize = s.size || '';
      const volume = window.RoohUtils.productVariantVolume(storedSize);
      const sale = Number(s.sale_price ?? details.sale_price);
      const salePrice = sale > 0 && sale < Number(s.price) ? sale : '';
      addAdminSizeRow({
        size: volume ?? storedSize, price: s.price || '', salePrice,
        cost: getSizeCost(details, s, product?.price), storedSize
      });
    }
    syncPricingRows();
  }

  function addAdminSizeRow({ size = '', price = '', salePrice = '', cost = '', storedSize = '' } = {}) {
    const container = $('#adminSizesContainer');
    if (!container) return;
    const row = document.createElement('div');
    row.className = 'admin-size-row';
    row.dataset.storedSize = storedSize;
    row.innerHTML = `
      <label>الحجم (مل)
        <input type="text" inputmode="decimal" class="size-name-input" placeholder="مثال 5" value="${escapeHtml(size)}">
      </label>
      <label>سعر البيع (ج.م)
        <input type="number" step="0.01" min="0.01" class="size-price-input" placeholder="مثال 180" value="${escapeHtml(price)}">
      </label>
      <label>السعر بعد الخصم
        <input type="number" step="0.01" min="0.01" class="size-sale-input" placeholder="اختياري" value="${escapeHtml(salePrice)}">
      </label>
      <label>تكلفة الحجم
        <input type="number" step="0.01" min="0" class="size-cost-input" placeholder="اختياري" value="${escapeHtml(cost)}">
      </label>
      <button type="button" class="btn-remove-size" title="حذف هذا الحجم" aria-label="حذف الحجم">✕</button>
      <output class="admin-size-margin"></output>
    `;
    row.querySelector('.btn-remove-size').addEventListener('click', () => {
      const price = row.querySelector('.size-price-input').value;
      if (container.childElementCount === 1 && Number(price) > 0) {
        $('#prodPrice').value = price;
        $('#prodSalePrice').value = row.querySelector('.size-sale-input').value;
        $('#prodCostPrice').value = row.querySelector('.size-cost-input').value;
      }
      row.remove();
      $('#productVariantsError').hidden = true;
      syncPricingRows();
    });
    container.appendChild(row);
    syncPricingRows();
    return row;
  }

  function syncProfitFeedback() {
    const single = $('#singleProductPricing');
    const rows = single.hidden ? $$('#adminSizesContainer .admin-size-row') : [single];
    for (const row of rows) {
      const price = row.querySelector('#prodPrice, .size-price-input').value;
      const sale = row.querySelector('#prodSalePrice, .size-sale-input').value;
      const cost = row.querySelector('#prodCostPrice, .size-cost-input').value;
      const pricing = window.RoohUtils.computeProductPrice({ price, sale_price: sale }, campaignRaw, null, adminLang);
      const margin = price !== '' ? window.RoohUtils.getPriceMargin(pricing.price, cost) : null;
      const output = row.querySelector('.admin-size-margin');
      output.classList.toggle('is-loss', Boolean(margin && margin.profit < 0));
      const priceText = price !== '' ? `سعر العميل: ${money(pricing.price)}. ` : '';
      output.textContent = margin
        ? `${priceText}الربح: ${money(margin.profit)} · الهامش: ${arabicNum(margin.margin)}%`
        : `${priceText}أدخل السعر والتكلفة لحساب الربح.`;
    }
  }

  function openProductModal(product = null, isDuplicate = false) {
    productEditorTrigger = document.activeElement;
    prodForm.reset();
    formStatus.textContent = '';
    formStatus.className   = '';
    clearImagePreview();

    // Reset URL Importer inputs
    if ($('#perfumeUrlInput')) $('#perfumeUrlInput').value = '';
    if ($('#btnClearUrl')) $('#btnClearUrl').style.display = 'none';
    const sFeedback = $('#scrapeFeedback');
    if (sFeedback) {
      sFeedback.style.display = 'none';
      sFeedback.textContent = '';
      sFeedback.className = 'scrape-feedback';
    }

    const badgeInp = $('#prodDiscountBadge');

    if (product) {
      const details = unpackProductDetails(product);
      if (isDuplicate) {
        modalTitle.innerHTML = `نسخ عطر: <em>${escapeHtml(product.name)}</em>`;
        $('#productId').value       = '';
        $('#saveProdBtn').innerHTML = 'حفظ كعطر جديد <span>←</span>';
      } else {
        modalTitle.innerHTML = `تعديل عطر: <em>${escapeHtml(product.name)}</em>`;
        $('#productId').value       = product.id;
        $('#saveProdBtn').innerHTML = 'حفظ التعديلات <span>←</span>';
      }
      $('#prodName').value        = product.name || '';
      $('#prodLatin').value       = product.latin || '';
      populateBrandSelects(details.brand || product.brand || '');
      $('#prodCategory').value    = product.category || 'unisex';
      $('#prodNotes').value       = details.notes;
      $('#prodImage').value       = product.image_url || '';
      if (manualImg) manualImg.value = '';
      currentProductImages = Array.isArray(details.images) && details.images.length
        ? [...details.images]
        : (product.image_url ? [product.image_url] : []);
      renderAdminGallery();
      $('#prodTag').value         = product.tag || '';
      $('#prodTopNotes').value    = details.top_notes;
      $('#prodMiddleNotes').value = details.middle_notes;
      $('#prodBaseNotes').value   = details.base_notes;
      $('#prodInspiredBy').value  = details.inspired_by;
      $('#prodLongevity').value   = details.longevity;
      $('#prodSillage').value     = details.sillage;
      $('#prodFeatured').checked  = Boolean(product.is_featured);
      $('#prodInStock').checked   = product.in_stock !== false;
      if ($('#prodStockQuantity')) {
        $('#prodStockQuantity').value = details.stock_quantity !== '' && details.stock_quantity !== undefined ? details.stock_quantity : '';
      }

      // Discount inputs
      if (badgeInp) badgeInp.value = details.discount_badge || '';
      if ($('#prodSupplierSource')) $('#prodSupplierSource').value = details.supplier_source || 'المصدر 1';
      if ($('#prodBoxItems')) $('#prodBoxItems').value = details.box_items || product.box_items || '';
      if ($('#prodCustomBox')) $('#prodCustomBox').checked = Boolean(details.is_custom_box || product.is_custom_box);
      if ($('#prodExtraPrice')) $('#prodExtraPrice').value = (details.extra_item_price !== '' && details.extra_item_price !== undefined) ? details.extra_item_price : '';
      if ($('#prodMaxItems')) $('#prodMaxItems').value = details.max_box_items || product.max_box_items || '4';
      renderAdminSizes(product, details);

      // Scent DNA Accords & Main Accord
      let currentAccordsList = (details.accords || '').split(/[,،;|\n]+/).map(s => s.trim()).filter(Boolean);
      const chosenMain = details.main_accord || currentAccordsList[0] || '';
      if ($('#prodMainAccord')) $('#prodMainAccord').value = chosenMain;
      renderAdminAccordsChips(currentAccordsList);

      // Seasons & Occasions
      const currentSeasons = (details.seasons || '').toLowerCase();
      renderAdminSeasonsChips(currentSeasons);
    } else {
      modalTitle.innerHTML = 'إضافة <em>عطر جديد</em>';
      $('#productId').value     = '';
      populateBrandSelects('');
      $('#prodCategory').value  = 'unisex';
      $('#prodLongevity').value = '3';
      $('#prodSillage').value   = '2';
      $('#prodInStock').checked  = true;
      if ($('#prodFeatured')) $('#prodFeatured').checked = false;
      if ($('#prodStockQuantity')) $('#prodStockQuantity').value = '';

      if (badgeInp) badgeInp.value = '';
      if ($('#prodSupplierSource')) $('#prodSupplierSource').value = 'المصدر 1';
      if ($('#prodBoxItems')) $('#prodBoxItems').value = '';
      if ($('#prodCustomBox')) $('#prodCustomBox').checked = false;
      if ($('#prodExtraPrice')) $('#prodExtraPrice').value = '';
      if ($('#prodMaxItems')) $('#prodMaxItems').value = '4';
      renderAdminSizes(null);

      if ($('#prodMainAccord')) $('#prodMainAccord').value = '';
      renderAdminAccordsChips([]);
      renderAdminSeasonsChips('');

      currentProductImages = [];
      renderAdminGallery();
      if (manualImg) manualImg.value = '';
      $('#saveProdBtn').innerHTML = 'إضافة العطر <span>←</span>';
    }

    prodModal.classList.add('open');
    document.body.classList.toggle('admin-product-editor-open', Boolean(productEditorScroll));
    fitProductEditor();
    if (productImporter) productImporter.open = !compactAdmin.matches;
    prodModal.querySelector('.modal-card').scrollTop = 0;
    if (productEditorScroll) productEditorScroll.scrollTop = 0;
    if (compactAdmin.matches) $('#productModalClose').focus({ preventScroll: true });
  }

  function closeProductModal() {
    prodModal.classList.remove('open');
    document.body.classList.remove('admin-product-editor-open');
    fitProductEditor();
    if (productEditorTrigger?.isConnected) productEditorTrigger.focus({ preventScroll: true });
    productEditorTrigger = null;
    currentProductImages = [];
    renderAdminGallery();
  }

  // Scent DNA & Seasons Interactive Pickers in Admin Modal
  $('#prodMainAccord')?.addEventListener('change', e => {
    const mainVal = e.target.value;
    if (!mainVal) {
      renderAdminAccordsChips(selectedAccords);
      return;
    }
    const exists = selectedAccords.some(a => a.toLowerCase() === mainVal.toLowerCase());
    if (!exists) {
      selectedAccords.unshift(mainVal);
    } else {
      selectedAccords = [mainVal, ...selectedAccords.filter(a => a.toLowerCase() !== mainVal.toLowerCase())];
    }
    renderAdminAccordsChips(selectedAccords);
  });

  $('#prodAccordPicker')?.addEventListener('change', e => {
    const val = e.target.value;
    if (!val) return;
    const exists = selectedAccords.some(a => a.toLowerCase() === val.toLowerCase());
    if (!exists) {
      selectedAccords.push(val);
      if (!selectedAccords.length || !$('#prodMainAccord')?.value) {
        if ($('#prodMainAccord')) $('#prodMainAccord').value = val;
      }
      renderAdminAccordsChips(selectedAccords);
    }
    e.target.value = '';
  });

  $('#adminAccordsChips')?.addEventListener('click', e => {
    const removeBtn = e.target.closest('[data-remove-accord]');
    if (removeBtn) {
      const idx = parseInt(removeBtn.dataset.removeAccord);
      if (!isNaN(idx)) {
        const removed = selectedAccords[idx];
        selectedAccords.splice(idx, 1);
        if ($('#prodMainAccord')?.value && $('#prodMainAccord').value.toLowerCase() === removed.toLowerCase()) {
          if ($('#prodMainAccord')) $('#prodMainAccord').value = selectedAccords[0] || '';
        }
        renderAdminAccordsChips(selectedAccords);
      }
    }
  });

  $('#adminSeasonsChips')?.addEventListener('click', e => {
    const btn = e.target.closest('.admin-chip-btn');
    if (btn) {
      btn.classList.toggle('active');
      const activeList = [];
      $('#adminSeasonsChips').querySelectorAll('.admin-chip-btn.active').forEach(b => {
        activeList.push(b.dataset.season);
      });
      if ($('#prodSeasons')) $('#prodSeasons').value = activeList.join(',');
    }
  });

  $('#prodStockQuantity')?.addEventListener('input', e => {
    const val = e.target.value.trim();
    if (val !== '') {
      const num = parseInt(val);
      if (num <= 0) {
        if ($('#prodInStock')) $('#prodInStock').checked = false;
      } else {
        if ($('#prodInStock')) $('#prodInStock').checked = true;
      }
    }
  });

  $('#openAddProduct')?.addEventListener('click', () => openProductModal());
  $('#productModalClose')?.addEventListener('click', closeProductModal);
  $('#cancelProdBtn')?.addEventListener('click', closeProductModal);
  prodModal?.addEventListener('click', e => { if (e.target === prodModal) closeProductModal(); });
  $('.product-editor-jumps')?.addEventListener('click', event => {
    const button = event.target.closest('[data-product-jump]');
    if (!button) return;
    const field = document.getElementById(button.dataset.productJump);
    if (!field || !productEditorScroll) return;
    productEditorScroll.scrollTop += field.getBoundingClientRect().top - productEditorScroll.getBoundingClientRect().top - 12;
    field.focus({ preventScroll: true });
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && prodModal.classList.contains('open') && !$('#brandModal').classList.contains('open')) {
      closeProductModal();
    }
  });
  compactAdmin.addEventListener('change', () => {
    if (!compactAdmin.matches && productImporter) productImporter.open = true;
    fitProductEditor();
  });
  window.visualViewport?.addEventListener('resize', fitProductEditor);
  window.visualViewport?.addEventListener('scroll', fitProductEditor);

  // Multi-Sizes Admin Listeners
  $('#btnAddSizeRow')?.addEventListener('click', () => {
    addAdminSizeRow()?.querySelector('.size-name-input').focus();
  });
  $('#prodSizesPanel')?.addEventListener('input', () => {
    $('#productVariantsError').hidden = true;
    syncProfitFeedback();
  });
  document.querySelectorAll('.quick-size-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const size = btn.dataset.presetSize;
      const existing = $$('#adminSizesContainer .admin-size-row').find(row =>
        window.RoohUtils.productVariantVolume(row.querySelector('.size-name-input').value) === Number(size));
      (existing || addAdminSizeRow({ size }))?.querySelector('.size-price-input').focus();
    });
  });

  // ── 🪄 Magic URL Scent Extractor (سحب بيانات العطر عبر الرابط) ────────────
  const FAMOUS_PERFUME_NAMES_AR = {
    'sauvage': 'سوفاج',
    'baccarat rouge': 'باكارات روج 540',
    'baccarat rouge 540': 'باكارات روج 540',
    'angels share': 'أنجلز شير',
    'angels\' share': 'أنجلز شير',
    'bleu de chanel': 'بلو دي شانيل',
    'aventus': 'أفينتوس',
    'black phantom': 'بلاك فانتوم',
    'lost cherry': 'لوست شيري',
    'tobacco vanille': 'توباكو فانيلا',
    'ombre nomade': 'أومبري نوماد',
    'grand soir': 'جراند سوار',
    'layton': 'لايتون',
    'herod': 'هيرود',
    'naxos': 'ناكسوس',
    'erba pura': 'إربا بورا',
    'khamrah': 'خمرة',
    'club de nuit': 'كلوب دي نوي',
    'interlude': 'إنترلود',
    'reflection': 'رفلكشن',
    'delina': 'ديلينا',
    'libre': 'ليبر',
    'black opium': 'بلاك أوبيوم',
    'si': 'سي',
    'jadore': 'جادور',
    'j\'adore': 'جادور',
    'coco mademoiselle': 'كوكو مادموزيل',
    'alien': 'إيلين',
    'angel': 'أنجل',
    'good girl': 'جود جيرل',
    'oud wood': 'عود وود',
    'silver mountain water': 'سيلفر ماونتن ووتر',
    'green irish tweed': 'جرين أيريش تويد',
    'fabulous': 'فابيولوس',
    'fucking fabulous': 'فابيولوس',
    'soleil blanc': 'سولاي بلانك',
    'grey vetiver': 'جري فيتيفر',
    'bitter peach': 'بيتر بيتش',
    'invictus': 'إنفكتوس',
    'one million': 'ون مليون',
    '1 million': 'ون مليون',
    'le male': 'لو مال',
    'ultra male': 'ألترا مال',
    'stronger with you': 'سترونجر وذ يو',
    'acqua di gio': 'أكوا دي جيو',
    'eros': 'إيروس',
    'dylan blue': 'ديلان بلو',
    'allure homme sport': 'ألور هوم سبورت',
    'la nuit de lhomme': 'لا نوي دي لوم',
    'y edp': 'واي أو دو بارفان'
  };

  const FAMOUS_BRANDS_MAP = {
    'dior': { ar: 'ديور', en: 'Dior' },
    'chanel': { ar: 'شانيل', en: 'Chanel' },
    'tom ford': { ar: 'توم فورد', en: 'Tom Ford' },
    'creed': { ar: 'كريد', en: 'Creed' },
    'kilian': { ar: 'كيليان', en: 'Kilian' },
    'by kilian': { ar: 'كيليان', en: 'By Kilian' },
    'maison francis kurkdjian': { ar: 'ميزون فرانسيس كوركدجيان', en: 'Maison Francis Kurkdjian' },
    'parfums de marly': { ar: 'مارلي', en: 'Parfums de Marly' },
    'xerjoff': { ar: 'زيرجوف', en: 'Xerjoff' },
    'roja': { ar: 'روجا', en: 'Roja Parfums' },
    'roja dove': { ar: 'روجا', en: 'Roja Dove' },
    'amouage': { ar: 'أمواج', en: 'Amouage' },
    'initio': { ar: 'إنيشيو', en: 'Initio Parfums Prives' },
    'initio parfums prives': { ar: 'إنيشيو', en: 'Initio Parfums Prives' },
    'mancera': { ar: 'مانسيرا', en: 'Mancera' },
    'montale': { ar: 'مونتال', en: 'Montale' },
    'yves saint laurent': { ar: 'إيف سان لوران', en: 'Yves Saint Laurent' },
    'ysl': { ar: 'إيف سان لوران', en: 'Yves Saint Laurent' },
    'giorgio armani': { ar: 'جورجيو أرماني', en: 'Giorgio Armani' },
    'armani': { ar: 'جورجيو أرماني', en: 'Giorgio Armani' },
    'versace': { ar: 'فرزاتشي', en: 'Versace' },
    'prada': { ar: 'برادا', en: 'Prada' },
    'gucci': { ar: 'غوتشي', en: 'Gucci' },
    'lattafa': { ar: 'لطافة', en: 'Lattafa Perfumes' },
    'afnan': { ar: 'أفنان', en: 'Afnan' },
    'al haramain': { ar: 'الحرمين', en: 'Al Haramain' },
    'rasasi': { ar: 'الرصاصي', en: 'Rasasi' },
    'carolina herrera': { ar: 'كارولينا هيريرا', en: 'Carolina Herrera' },
    'jean paul gaultier': { ar: 'جان بول غوتييه', en: 'Jean Paul Gaultier' },
    'paco rabanne': { ar: 'باكو رابان', en: 'Paco Rabanne' },
    'le labo': { ar: 'لو لابو', en: 'Le Labo' },
    'byredo': { ar: 'بايريدو', en: 'Byredo' },
    'diptyque': { ar: 'ديبتيك', en: 'Diptyque' },
    'jo malone': { ar: 'جو مالون', en: 'Jo Malone London' }
  };

  async function handleScrapePerfumeUrl() {
    const input = $('#perfumeUrlInput');
    const feedback = $('#scrapeFeedback');
    const fetchBtn = $('#btnScrapeUrl');
    const rawUrl = (input?.value || '').trim();

    if (!rawUrl) {
      if (feedback) {
        feedback.style.display = 'flex';
        feedback.className = 'scrape-feedback error';
        feedback.innerHTML = '<span>⚠️</span> رجاءً ضع رابط العطر أولاً (مثال: رابط من Fragrantica أو Parfumo أو غيرها).';
      }
      input?.focus();
      return;
    }

    if (fetchBtn) fetchBtn.classList.add('loading');

    // 0. Instant Luxury Fragrance Encyclopedia Fast Lookup (0ms, 100% accurate, bypasses all Cloudflare blocks!)
    const encMatch = window.PerfumeI18n?.lookupEncyclopedia(rawUrl);
    if (encMatch) {
      $('#prodName').value = encMatch.name_ar;
      $('#prodLatin').value = encMatch.name_en;
      $('#prodCategory').value = encMatch.category || 'unisex';
      populateBrandSelects(encMatch.brand_en || encMatch.brand_ar);
      $('#prodInspiredBy').value = `${encMatch.name_en} - ${encMatch.brand_en}`;
      $('#prodTopNotes').value = encMatch.top_notes;
      $('#prodMiddleNotes').value = encMatch.middle_notes;
      $('#prodBaseNotes').value = encMatch.base_notes;
      $('#prodNotes').value = encMatch.desc;
      $('#prodLongevity').value = encMatch.longevity || '4';
      $('#prodSillage').value = encMatch.sillage || '3';

      if (encMatch.accords && encMatch.accords.length) {
        renderAdminAccordsChips(encMatch.accords);
        if (encMatch.main_accord && $('#prodMainAccord')) {
          $('#prodMainAccord').value = encMatch.main_accord;
        }
      }

      // Try fetching high-res cover image via Microlink in background if URL is provided
      if (/^https?:\/\//i.test(rawUrl)) {
        try {
          const mlRes = await fetch('https://api.microlink.io?url=' + encodeURIComponent(rawUrl));
          if (mlRes.ok) {
            const mlJson = await mlRes.json();
            if (mlJson?.data?.image?.url) {
              $('#prodImage').value = mlJson.data.image.url;
              currentProductImages = [mlJson.data.image.url];
              renderAdminGallery();
            }
          }
        } catch (_) {}
      }

      if (feedback) {
        feedback.style.display = 'flex';
        feedback.className = 'scrape-feedback success';
        feedback.innerHTML = `<span>✓</span> <strong>تم استيراد العطر بنجاح من موسوعة العطور الفاخرة!</strong> تم ملء الاسم، الهرم العطري، النوتات، والأكوردات بالكامل.`;
      }
      if (fetchBtn) fetchBtn.classList.remove('loading');
      $('#prodPrice')?.focus();
      return;
    }

    let isDirectText = false;
    let urlObj = null;
    if (!/^https?:\/\//i.test(rawUrl)) {
      isDirectText = true;
    } else {
      try {
        urlObj = new URL(rawUrl);
      } catch (_) {
        isDirectText = true;
      }
    }

    if (fetchBtn) fetchBtn.classList.add('loading');
    if (feedback) {
      feedback.style.display = 'flex';
      feedback.className = 'scrape-feedback info';
      feedback.innerHTML = isDirectText
        ? '<span>⏳</span> جاري تحليل النص واستخراج الهرم العطري والنوتات...'
        : '<span>⏳</span> جاري الاتصال وسحب بيانات العطر من الرابط وتحليل النوتات...';
    }

    // Check for internal ID parameter (?id=...) from Rou7 store
    if (urlObj) {
      let internalId = urlObj.searchParams.get('id');
      if (internalId) {
        let localProd = (currentProducts || []).find(p => String(p.id) === String(internalId));
        if (!localProd) {
          try {
            const fetchedRows = await supaFetch('products', { filters: `&id=eq.${encodeURIComponent(internalId)}` });
            if (fetchedRows && fetchedRows.length) localProd = fetchedRows[0];
          } catch (_) {}
        }
        if (localProd) {
          const details = unpackProductDetails(localProd);
          $('#prodName').value = localProd.name || '';
          $('#prodLatin').value = localProd.latin || '';
          $('#prodCategory').value = localProd.category || 'unisex';
          populateBrandSelects(details.brand || localProd.brand || '');
          $('#prodInspiredBy').value = details.inspired_by || '';
          $('#prodTopNotes').value = details.top_notes || '';
          $('#prodMiddleNotes').value = details.middle_notes || '';
          $('#prodBaseNotes').value = details.base_notes || '';
          $('#prodNotes').value = details.notes || '';
          renderAdminSizes(localProd, details);
          $('#prodLongevity').value = details.longevity || '4';
          $('#prodSillage').value = details.sillage || '3';

          let accordsList = (details.accords || '').split(/[,،;|\n]+/).map(s => s.trim()).filter(Boolean);
          if (accordsList.length) {
            renderAdminAccordsChips(accordsList);
            if (details.main_accord && $('#prodMainAccord')) $('#prodMainAccord').value = details.main_accord;
          }

          currentProductImages = Array.isArray(details.images) && details.images.length
            ? [...details.images]
            : (localProd.image_url ? [localProd.image_url] : []);
          renderAdminGallery();

          if (feedback) {
            feedback.style.display = 'flex';
            feedback.className = 'scrape-feedback success';
            feedback.innerHTML = `<span>✓</span> <strong>تم سحب بيانات العطر بنجاح!</strong> تم استيراد النوتات، والصور، وكافة التفاصيل.`;
          }
          if (fetchBtn) fetchBtn.classList.remove('loading');
          $('#prodSizesPanel :is(.size-price-input, #prodPrice:not(:disabled))')?.focus();
          return;
        }
      }
    }

    try {
      let pageText = isDirectText ? rawUrl : '';
      let microlinkData = null;

      if (!isDirectText && urlObj) {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 14000);

        try {
          const jinaUrl = 'https://r.jina.ai/' + encodeURIComponent(rawUrl);
          const res = await fetch(jinaUrl, {
            signal: controller.signal,
            headers: { 'Accept': 'text/plain' }
          });
          if (res.ok) {
            pageText = await res.text();
          }
        } catch (jinaErr) {
          console.warn('Jina reader notice:', jinaErr);
        } finally {
          clearTimeout(timeoutId);
        }

        // Parallel query to Microlink API for high-res OG images and clean title fallback
        try {
          const mlRes = await fetch('https://api.microlink.io?url=' + encodeURIComponent(rawUrl));
          if (mlRes.ok) {
            const mlJson = await mlRes.json();
            if (mlJson && mlJson.data) {
              microlinkData = mlJson.data;
            }
          }
        } catch (mlErr) {
          console.warn('Microlink notice:', mlErr);
        }
      }

      if (!pageText && !microlinkData) {
        throw new Error('لم نتمكن من الوصول لصفحة الرابط (حماية من الموقع مثل Cloudflare). يمكنك نسخ نص صفحة العطر أو النوتات ولصقها هنا مباشرة وسيقوم النظام باستخراجها فوراً!');
      }

      // 1. Extract Title and Clean Name
      let extractedTitle = '';
      if (isDirectText) {
        // For direct text input, use the raw text as the title
        extractedTitle = rawUrl.trim();
      } else if (pageText) {
        const titleMatch = pageText.match(/Title:\s*(.+)/i);
        if (titleMatch) extractedTitle = titleMatch[1].trim();
      }
      if (!extractedTitle && microlinkData && microlinkData.title) {
        extractedTitle = microlinkData.title.trim();
      }

      let cleanName = extractedTitle
        .replace(/^Title:\s*/i, '')
        .replace(/\s*-\s*a fragrance for.*$/i, '')
        .replace(/\s*-\s*Fragrantica.*$/i, '')
        .replace(/\s*-\s*Parfumo.*$/i, '')
        .replace(/\s*\(Eau de Parfum\).*$/i, '')
        .replace(/\s*\(Eau de Toilette\).*$/i, '')
        .replace(/\s*\(Extrait de Parfum\).*$/i, '')
        .replace(/\s*cologne.*$/i, '')
        .replace(/\s*perfume.*$/i, '')
        .trim();

      // Detect Brand
      let detectedBrand = '';
      const textToSearchBrand = `${rawUrl} ${extractedTitle} ${cleanName}`.toLowerCase();
      for (const [brandKey, brandObj] of Object.entries(FAMOUS_BRANDS_MAP)) {
        if (textToSearchBrand.includes(brandKey)) {
          detectedBrand = brandObj.en;
          break;
        }
      }

      // If cleanName contains the brand, remove it for clean fragrance name
      if (detectedBrand) {
        const brandRegex = new RegExp(`\\b${detectedBrand}\\b`, 'i');
        const strippedName = cleanName.replace(brandRegex, '').replace(/\bby\b/i, '').replace(/\s+/g, ' ').trim();
        if (strippedName.length >= 2) {
          cleanName = strippedName;
        }
      }

      // Arabic Name Lookup
      let arabicName = '';
      const normCheck = cleanName.toLowerCase().replace(/['"’]/g, '').trim();
      for (const [k, arVal] of Object.entries(FAMOUS_PERFUME_NAMES_AR)) {
        if (normCheck === k || normCheck.includes(k)) {
          arabicName = arVal;
          break;
        }
      }
      if (!arabicName) {
        arabicName = cleanName;
      }

      // 2. Gender / Category
      let category = 'unisex';
      // For direct text input, use the raw text as the page text for note extraction
      const textToScan = isDirectText ? rawUrl : pageText;
      const catCheckText = (textToScan + ' ' + (microlinkData?.description || '')).toLowerCase();
      if (/for women and men|unisex/i.test(catCheckText)) {
        category = 'unisex';
      } else if (/for men|men 20\d\d|cologne for men/i.test(catCheckText)) {
        category = 'men';
      } else if (/for women|women 20\d\d|perfume for women/i.test(catCheckText)) {
        category = 'women';
      }

      // 3. Robust Multi-Pattern Notes Extraction
      let topNotesEn = '';
      let midNotesEn = '';
      let baseNotesEn = '';

      if (textToScan) {
        // 1. Sentence/paragraph match:
        // 'Top notes are Calabrian bergamot and Pepper; middle notes are ...; base notes are ...'
        // 'Top note is Citruses; middle note is Sea Notes; base notes are Cedar and Amber.'
        const paraMatch = textToScan.match(/(?:top|head)\s+notes?\s+(?:is|are|:)\s+([\s\S]*?)(?:\.\s|\.\n|\n\n|$)/i);
        if (paraMatch) {
          const rawAll = paraMatch[1];
          const parts = rawAll.split(/;\s*|\n+/);
          parts.forEach(part => {
            const p = part.trim();
            if (/(?:middle|heart)\s+notes?\s+(?:is|are|:)?/i.test(p)) {
              midNotesEn = p.replace(/^(?:and\s+)?(?:middle|heart)\s+notes?\s+(?:is|are|:)\s*/i, '').trim();
            } else if (/(?:base|bottom)\s+notes?\s+(?:is|are|:)?/i.test(p)) {
              baseNotesEn = p.replace(/^(?:and\s+)?(?:base|bottom)\s+notes?\s+(?:is|are|:)\s*/i, '').trim();
            } else if (!topNotesEn) {
              topNotesEn = p.replace(/^(?:and\s+)?(?:top|head)\s+notes?\s+(?:is|are|:)\s*/i, '').trim();
            }
          });
        }

        // Helper: extract notes from markdown sections
        function extractFromSection(headingRegex) {
          const m = textToScan.match(headingRegex);
          if (!m) return '';
          const section = m[1];
          const notes = [];
          const linkMatches = section.matchAll(/\[(?:!\[[^\]]*\]\([^)]*\)\s*)?([^\]\n]+)\]\(https?:\/\/[^\/]*fragrantica\.com\/notes\/[^)]+\)/gi);
          for (const lm of linkMatches) {
            const n = lm[1].replace(/^Image\s*\d+:?/i, '').replace(/[\[\]]/g, '').trim();
            if (n && !notes.includes(n) && !n.startsWith('http')) notes.push(n);
          }
          if (!notes.length) {
            const altMatches = section.matchAll(/!\[Image\s*\d*:\s*([^\]]+)\]/gi);
            for (const am of altMatches) {
              const n = am[1].trim();
              if (n && !notes.includes(n)) notes.push(n);
            }
          }
          return notes.join(', ');
        }

        // 2. Headings: '#### Top Notes', '#### Middle Notes', '#### Base Notes'
        if (!topNotesEn) topNotesEn = extractFromSection(/####\s*Top Notes\s*([\s\S]*?)(?=####|###|\n\s*\n\s*\n|Vote|$)/i);
        if (!midNotesEn) midNotesEn = extractFromSection(/####\s*(?:Middle|Heart) Notes\s*([\s\S]*?)(?=####|###|\n\s*\n\s*\n|Vote|$)/i);
        if (!baseNotesEn) baseNotesEn = extractFromSection(/####\s*Base Notes\s*([\s\S]*?)(?=####|###|\n\s*\n\s*\n|Vote|$)/i);

        // 3. Alternate line lists: 'Top notes: a, b', 'Middle notes: c, d', 'Base notes: e, f'
        if (!topNotesEn) {
          const m = textToScan.match(/(?:top|head)\s+notes?:\s*([^\n\.]+)/i);
          if (m) topNotesEn = m[1].trim();
        }
        if (!midNotesEn) {
          const m = textToScan.match(/(?:middle|heart)\s+notes?:\s*([^\n\.]+)/i);
          if (m) midNotesEn = m[1].trim();
        }
        if (!baseNotesEn) {
          const m = textToScan.match(/(?:base|bottom)\s+notes?:\s*([^\n\.]+)/i);
          if (m) baseNotesEn = m[1].trim();
        }

        // 4. Parfumo / general 'Fragrance Notes' list
        if (!topNotesEn && !midNotesEn && !baseNotesEn) {
          const fnMatch = textToScan.match(/(?:##\s*Fragrance Notes|##\s*Pyramid)[\s\S]*?([\s\S]*?)(?=##|###|\n\s*\n\s*\n|$)/i);
          if (fnMatch) {
            const notes = [];
            const pMatches = fnMatch[1].matchAll(/!\[Image\s*\d*:\s*([^\]]+)\]\([^)]+\)\s*([A-Za-z0-9\s'-]+)/gi);
            for (const pm of pMatches) {
              const n = pm[2].trim() || pm[1].trim();
              if (n && !notes.includes(n)) notes.push(n);
            }
            if (notes.length) {
              topNotesEn = notes.slice(0, Math.ceil(notes.length / 3)).join(', ');
              midNotesEn = notes.slice(Math.ceil(notes.length / 3), Math.ceil(notes.length * 2 / 3)).join(', ');
              baseNotesEn = notes.slice(Math.ceil(notes.length * 2 / 3)).join(', ');
            }
          }
        }

        // 5. 'Scent pyramid' format (Top / Heart / Base with time indicators)
        if (!topNotesEn || !midNotesEn || !baseNotesEn) {
          const pyrBlock = textToScan.match(/(?:scent\s+pyramid|olfactory\s+pyramid|الهرم العطري)[\s\S]*?(?=(?:scent\s+dna|performance|###|##|$))/i);
          const pArea = pyrBlock ? pyrBlock[0] : textToScan;

          if (!topNotesEn) {
            const tm = pArea.match(/(?:^|\n)\s*(?:▲\s*)?(?:Top|قمة العطر)(?:\s*\(Top\))?(?:\s*First\s*\d+\s*min)?\s*\n([\s\S]*?)(?=(?:\n\s*(?:■\s*)?(?:Heart|Middle|قلب العطر))|$)/i);
            if (tm) {
              topNotesEn = tm[1].replace(/First\s*\d+\s*min/gi, '').trim().split(/\n+/).map(s => s.trim().replace(/^[-*•]\s*/, '')).filter(Boolean).join(', ');
            }
          }
          if (!midNotesEn) {
            const hm = pArea.match(/(?:^|\n)\s*(?:■\s*)?(?:Heart|Middle|قلب العطر)(?:\s*\(Heart\))?(?:\s*\d+\s*min[^\n]*)?\s*\n([\s\S]*?)(?=(?:\n\s*(?:◼\s*)?(?:Base|Bottom|قاعدة العطر))|$)/i);
            if (hm) {
              midNotesEn = hm[1].replace(/\d+\s*min\s*to\s*\d+\s*h/gi, '').trim().split(/\n+/).map(s => s.trim().replace(/^[-*•]\s*/, '')).filter(Boolean).join(', ');
            }
          }
          if (!baseNotesEn) {
            const bm = pArea.match(/(?:^|\n)\s*(?:◼\s*)?(?:Base|Bottom|قاعدة العطر)(?:\s*\(Base\))?(?:\s*\d+\s*h[^\n]*)?\s*\n([\s\S]*?)(?=(?:\n\s*(?:###|##|Scent DNA|Performance))|$)/i);
            if (bm) {
              baseNotesEn = bm[1].replace(/\d+\s*h\s*and\s*more/gi, '').trim().split(/\n+/).map(s => s.trim().replace(/^[-*•]\s*/, '')).filter(Boolean).join(', ');
            }
          }
        }
      }

      const cleanNotesStr = s => (s || '')
        .replace(/first\s*\d+\s*min/gi, '')
        .replace(/\d+\s*min\s*to\s*\d+\s*h/gi, '')
        .replace(/\d+\s*h\s*and\s*more/gi, '')
        .replace(/tap any note to learn how it smells/gi, '')
        .replace(/scent pyramid|olfactory pyramid|الهرم العطري/gi, '')
        .replace(/\s+and\s+/gi, ', ')
        .replace(/[\r\n]+/g, ', ')
        .replace(/[.;]+$/, '')
        .split(/[,،;|\n]+/)
        .map(x => x.trim().replace(/^[-*•]\s*/, ''))
        .filter(x => x && !/^(top|heart|base|middle|bottom|قمة|قلب|قاعدة)$/i.test(x))
        .join(', ')
        .trim();

      topNotesEn = cleanNotesStr(topNotesEn);
      midNotesEn = cleanNotesStr(midNotesEn);
      baseNotesEn = cleanNotesStr(baseNotesEn);

      let topNotesAr = window.PerfumeI18n ? window.PerfumeI18n.translateNotes(topNotesEn, 'ar') : topNotesEn;
      let midNotesAr = window.PerfumeI18n ? window.PerfumeI18n.translateNotes(midNotesEn, 'ar') : midNotesEn;
      let baseNotesAr = window.PerfumeI18n ? window.PerfumeI18n.translateNotes(baseNotesEn, 'ar') : baseNotesEn;

      // Guaranteed Scent Pyramid: If any note level is still empty, auto-extract via intelligent NLP or accord harmonics
      if (!topNotesAr || !midNotesAr || !baseNotesAr) {
        const smartPyr = window.PerfumeI18n?.extractSmartPyramid(textToScan || microlinkData?.description || cleanName, category);
        if (smartPyr) {
          if (!topNotesAr) topNotesAr = smartPyr.top;
          if (!midNotesAr) midNotesAr = smartPyr.heart;
          if (!baseNotesAr) baseNotesAr = smartPyr.base;
        }
      }

      // 4. Main Accords & Performance
      let accordsList = [];
      let scrapedLongevity = '4';
      let scrapedSillage = '3';
      if (textToScan) {
        const accordsMatch = textToScan.match(/(?:main accords|scent dna|الأكوردات)\s*\n+([\s\S]*?)(?=\n\s*\n|###|---|\*\*|Performance|$)/i);
        if (accordsMatch) {
          accordsList = accordsMatch[1].split(/\n+/).map(s => s.trim().replace(/^(?:[-*•]|built from[^\n]*)\s*/i, '')).filter(s => s && !s.toLowerCase().includes('built from') && !s.toLowerCase().includes('main accord')).slice(0, 5);
        }
        if (/beast mode|12\+|10\+|very long lasting/i.test(textToScan)) scrapedLongevity = '5';
        else if (/moderate/i.test(textToScan)) scrapedLongevity = '3';
        if (/beast mode|enormous|strong/i.test(textToScan)) scrapedSillage = '4';
      }

      // 5. Bottle Images Extraction (Cover + Secondary Photos)
      const scrapedImages = [];
      if (textToScan) {
        const thumbMatches = [...textToScan.matchAll(/!\[(?:[^\]]*)\]\((https:\/\/fimgs\.net\/mdimg\/perfume-thumbs\/(?:dark-)?375x500\.[^)]+)\)/gi)];
        for (const tm of thumbMatches) {
          if (!scrapedImages.includes(tm[1])) scrapedImages.push(tm[1]);
        }
        if (!scrapedImages.length) {
          const generalMatches = [...textToScan.matchAll(/!\[(?:[^\]]*)\]\((https:\/\/fimgs\.net\/mdimg\/(?:perfume-thumbs|perfume)\/[^)]+\.(?:jpg|jpeg|webp|png))\)/gi)];
          for (const gm of generalMatches) {
            if (!scrapedImages.includes(gm[1]) && !gm[1].includes('avatari') && !gm[1].includes('sastojci')) {
              scrapedImages.push(gm[1]);
            }
          }
        }
      }
      if (microlinkData && microlinkData.image && microlinkData.image.url) {
        if (!scrapedImages.includes(microlinkData.image.url)) {
          scrapedImages.unshift(microlinkData.image.url);
        }
      }

      const primaryCoverImg = scrapedImages[0] || '';
      if (scrapedImages.length) {
        currentProductImages = [...scrapedImages.slice(0, 5)];
        renderAdminGallery();
      }

      // 6. Description
      let descText = '';
      if (topNotesAr || midNotesAr || baseNotesAr) {
        descText = `عطر فاخر ومميز، يفتتح بنفحات منعشة من ${topNotesAr || 'الحمضيات والأزهار النضرة'}، يتوسطه قلب عطري ينبض بـ ${midNotesAr || 'التوابل الدافئة والأخشاب'}، ويرتكز على قاعدة أصيلة تدوم طويلاً من ${baseNotesAr || 'المسك الفاخر والعنبر'}.`;
      } else if (microlinkData && microlinkData.description) {
        descText = microlinkData.description.slice(0, 250);
      } else {
        descText = `عطر استثنائي يجمع بين الفخامة والجاذبية والثبات العالي، مصمم ليعبر عن حضورك الآسر في كل مناسبة.`;
      }

      // 7. Populate Form Fields
      $('#prodName').value = arabicName || cleanName;
      $('#prodLatin').value = cleanName;
      $('#prodCategory').value = category;

      // Brand matching or creation
      if (detectedBrand) {
        let bExists = currentBrands.find(b =>
          (b.name_en && b.name_en.toLowerCase() === detectedBrand.toLowerCase()) ||
          (b.name_ar && b.name_ar === detectedBrand) ||
          (b.id && b.id.toLowerCase() === detectedBrand.toLowerCase())
        );
        if (!bExists) {
          const brandObj = Object.values(FAMOUS_BRANDS_MAP).find(bo => bo.en.toLowerCase() === detectedBrand.toLowerCase()) || { ar: detectedBrand, en: detectedBrand };
          const newBrand = {
            id: detectedBrand.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
            name_ar: brandObj.ar,
            name_en: brandObj.en,
            logo_url: ''
          };
          currentBrands.push(newBrand);
          try { localStorage.setItem('rooh-cached-brands', JSON.stringify(currentBrands)); } catch (_) {}
          renderBrandsTable();
        }
        populateBrandSelects(detectedBrand);
      }

      // Inspired By
      const inspiredText = detectedBrand ? `${cleanName} - ${detectedBrand}` : cleanName;
      $('#prodInspiredBy').value = inspiredText;

      // Pyramid Notes
      $('#prodTopNotes').value = topNotesAr;
      $('#prodMiddleNotes').value = midNotesAr;
      $('#prodBaseNotes').value = baseNotesAr;

      // Accords
      if (accordsList.length) {
        renderAdminAccordsChips(accordsList);
        const mainAccSelect = $('#prodMainAccord');
        if (mainAccSelect) {
          const firstAcc = accordsList[0].toLowerCase();
          for (let opt of mainAccSelect.options) {
            if (opt.value && firstAcc.includes(opt.value.toLowerCase())) {
              mainAccSelect.value = opt.value;
              break;
            }
          }
        }
      }

      // Image
      if (primaryCoverImg) {
        $('#prodImage').value = primaryCoverImg;
        if (manualImg) manualImg.value = '';
      }

      // Description
      $('#prodNotes').value = descText;

      // Longevity & Sillage
      $('#prodLongevity').value = scrapedLongevity;
      $('#prodSillage').value = scrapedSillage;

      // Feedback
      if (feedback) {
        feedback.style.display = 'flex';
        feedback.className = 'scrape-feedback success';
        feedback.innerHTML = isDirectText
          ? `<span>✓</span> <strong>تم استخراج البيانات من النص بنجاح!</strong> تم ملء الاسم، الهرم العطري، النوتات، والأكوردات. ضع سعر البيع والتكلفة ثم اضغط حفظ.`
          : `<span>✓</span> <strong>تم سحب البيانات بنجاح!</strong> تم ملء الاسم، النوتات، الصورة، والوصف. ضع سعر البيع والتكلفة ثم اضغط حفظ.`;
      }

      $('#prodPrice')?.focus();

    } catch (err) {
      console.error('URL Scraper Error:', err);
      if (feedback) {
        feedback.style.display = 'flex';
        feedback.className = 'scrape-feedback error';
        feedback.innerHTML = `<span>⚠️</span> تعذر سحب البيانات تلقائياً: ${escapeHtml(err.message || 'تأكد من صحة الرابط')}`;
      }
    } finally {
      if (fetchBtn) fetchBtn.classList.remove('loading');
    }
  }

  // URL Importer Event Handlers
  $('#btnScrapeUrl')?.addEventListener('click', handleScrapePerfumeUrl);
  $('#perfumeUrlInput')?.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleScrapePerfumeUrl();
    }
  });
  $('#perfumeUrlInput')?.addEventListener('input', e => {
    const clearBtn = $('#btnClearUrl');
    if (clearBtn) clearBtn.style.display = e.target.value ? 'block' : 'none';
  });
  $('#btnClearUrl')?.addEventListener('click', () => {
    const input = $('#perfumeUrlInput');
    if (input) {
      input.value = '';
      input.focus();
    }
    const clearBtn = $('#btnClearUrl');
    if (clearBtn) clearBtn.style.display = 'none';
    const feedback = $('#scrapeFeedback');
    if (feedback) {
      feedback.style.display = 'none';
      feedback.textContent = '';
      feedback.className = 'scrape-feedback';
    }
  });

  async function saveCatalogDiscount(button, percentage) {
    const products = currentProducts.filter(p => !p.name.startsWith('__system_'));
    if (!products.length) return;
    const message = percentage === null
      ? 'هل أنت متأكد من إزالة الخصومات المسجّلة لكل العطور والأحجام؟'
      : `هل تريد تطبيق خصم ${percentage}% على جميع أحجام العطور؟`;
    if (!confirm(message)) return;

    const text = button.textContent;
    button.disabled = true;
    button.textContent = 'جاري الحفظ…';
    let saved = 0;
    try {
      for (const p of products) {
        const d = unpackProductDetails(p);
        const discountedPrice = price => {
          const sale = Math.round(Number(price) * (1 - percentage / 100) * 100) / 100;
          return percentage !== null && sale > 0 && sale < Number(price) ? sale : null;
        };
        const sizes = d.sizes.map(size => ({ ...size, sale_price: discountedPrice(size.price) }));
        const metadata = {
          sale_price: sizes.length ? null : discountedPrice(p.price),
          discount_percent: sizes.length ? null : percentage,
          discount_badge: percentage === null ? null : `خصم ${percentage}%`,
          sizes,
        };
        const columns = Object.fromEntries(Object.entries(metadata).filter(([key]) => Object.hasOwn(p, key)));
        const notes = JSON.stringify({ ...productNotesObject(p.notes), ...metadata });
        await saveProductRow({ ...columns, notes }, p.id, unchangedProductNotes(p.notes));
        saved++;
      }
      alert(`تم تحديث التسعير لـ ${saved} عطر.`);
    } catch (error) {
      alert(`تم تحديث ${saved} من ${products.length} عطر. تعذر استكمال التحديث: ${error.message}`);
    } finally {
      renderProductsTable();
      button.disabled = false;
      button.textContent = text;
    }
  }

  $('#btnApplyBulkDiscount')?.addEventListener('click', event => {
    const input = $('#storewideDiscountPercent');
    const percentage = Number(input.value || 20);
    if (percentage < 1 || percentage > 99 || !input.checkValidity()) {
      input.reportValidity();
      return;
    }
    void saveCatalogDiscount(event.currentTarget, percentage);
  });
  $('#btnRemoveBulkDiscounts')?.addEventListener('click', event => {
    void saveCatalogDiscount(event.currentTarget, null);
  });

  // Handle Edit, Delete & Solar Orbit button clicks inside table
  $('#productsTable')?.addEventListener('click', async event => {
    const heroToggleBtn = event.target.closest('[data-toggle-hero]');
    if (heroToggleBtn) {
      const id = heroToggleBtn.dataset.toggleHero;
      const targetProduct = currentProducts.find(p => String(p.id) === String(id));
      if (!targetProduct) return;
      const willBeFeatured = !targetProduct.is_featured;

      // Manual selection for Hero Showcase
      targetProduct.is_featured = willBeFeatured;

      renderProductsTable();

      try {
        await supaFetch('products', {
          method: 'PATCH',
          filters: `&id=eq.${encodeURIComponent(id)}`,
          body: { is_featured: willBeFeatured }
        });
        window.RoohPrivacy?.publishCatalogChanges?.([targetProduct]);
      } catch (err) {
        console.warn('Could not sync hero status to remote database:', err);
      }
      return;
    }

    const duplicateBtn = event.target.closest('[data-duplicate]');
    const editBtn = event.target.closest('[data-edit]');
    const delBtn  = event.target.closest('[data-del]');

    if (duplicateBtn) {
      const id = duplicateBtn.dataset.duplicate;
      const product = currentProducts.find(p => String(p.id) === String(id));
      if (product) {
        const cloned = JSON.parse(JSON.stringify(product));
        cloned.id = '';
        cloned.name = cloned.name ? `${cloned.name} (نسخة)` : '';
        if (cloned.latin) cloned.latin = `${cloned.latin} (Copy)`;
        openProductModal(cloned, true /* isDuplicate */);
      }
      return;
    }

    if (editBtn) {
      const id = editBtn.dataset.edit;
      const product = currentProducts.find(p => String(p.id) === String(id));
      if (product) openProductModal(product);
    }

    if (delBtn) {
      const id = delBtn.dataset.del;
      const product = currentProducts.find(p => String(p.id) === String(id));
      const prodName = product ? product.name : 'هذا العطر';

      if (!confirm(`هل أنت متأكد من حذف عطر "${prodName}" نهائياً من المتجر؟`)) {
        return;
      }

      delBtn.disabled = true;
      delBtn.textContent = 'جاري الحذف…';

      try {
        await supaFetch('products', {
          method: 'DELETE',
          filters: `&id=eq.${encodeURIComponent(id)}`,
        });
        // Optimistic local update
        currentProducts = currentProducts.filter(p => String(p.id) !== String(id));
        renderProductsTable(currentProducts);
      } catch (err) {
        alert('تعذر حذف العطر: ' + err.message);
        loadProducts();
      }
    }
  });

  // تصغير وضغط الصورة محلياً بصيغة WebP الشفافة لتوفير الباندويث وسرعة المتجر
  function optimizeBlobToWebp(blob, maxDim = 900, quality = 0.85) {
    return new Promise((resolve, reject) => {
      const objUrl = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        try {
          let width = img.naturalWidth || img.width;
          let height = img.naturalHeight || img.height;
          if (width <= 0 || height <= 0) {
            URL.revokeObjectURL(objUrl);
            reject(new Error('أبعاد الصورة غير صالحة.'));
            return;
          }
          const scale = Math.max(width, height) > maxDim ? maxDim / Math.max(width, height) : 1;
          width = Math.max(1, Math.round(width * scale));
          height = Math.max(1, Math.round(height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.clearRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0, width, height);
          canvas.toBlob(outBlob => {
            URL.revokeObjectURL(objUrl);
            if (outBlob && outBlob.size > 0) {
              resolve(outBlob);
            } else {
              reject(new Error('تعذر تحويل الصورة إلى WebP'));
            }
          }, 'image/webp', quality);
        } catch (err) {
          URL.revokeObjectURL(objUrl);
          reject(err);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(objUrl);
        reject(new Error('ملف الصورة تالف أو غير صالح للعرض كصورة'));
      };
      img.src = objUrl;
    });
  }

  async function prepareOptimizedStorageUpload(file, { prefix = 'rooh', maxDim = 900, quality = 0.85 } = {}) {
    const uploadSec = window.RoohUploadSecurity;
    if (!uploadSec || typeof uploadSec.validateImageFile !== 'function') {
      throw new Error('تعذر تهيئة وحدة التحقق من أمن الملفات.');
    }
    const validation = await uploadSec.validateImageFile(file, { prefix });
    if (!validation.ok) {
      throw new Error(validation.message || 'ملف غير صالح.');
    }

    // Keep small GIFs or tiny already-optimized images intact; convert heavy PNG/JPG/WebP to compact WebP
    const shouldCompress = validation.mime !== 'image/gif' && (validation.mime !== 'image/webp' || file.size > 140 * 1024);
    if (shouldCompress) {
      try {
        const webpBlob = await optimizeBlobToWebp(file, maxDim, quality);
        if (webpBlob && webpBlob.size > 0 && (webpBlob.size < file.size || validation.mime === 'image/png')) {
          return {
            body: webpBlob,
            mime: 'image/webp',
            filename: uploadSec.buildSafeStorageFilename(prefix, 'webp'),
            validation,
          };
        }
      } catch (_) {}
    }
    return {
      body: file,
      mime: validation.mime,
      filename: validation.safeFilename,
      validation,
    };
  }

  function compressImage(file, maxWidth = 800, quality = 0.82) {
    return new Promise((resolve, reject) => {
      const allowedMimes = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif'];
      const mime = String(file?.type || '').trim().toLowerCase();
      if (!file || (mime && !allowedMimes.includes(mime))) {
        reject(new Error('صيغة الصورة غير مدعومة (يُسمح فقط بـ PNG و JPG و WEBP و GIF).'));
        return;
      }
      if (typeof file.size === 'number' && file.size > (window.RoohUploadSecurity?.MAX_UPLOAD_BYTES || 5 * 1024 * 1024)) {
        reject(new Error('حجم الصورة يتجاوز الحد الأقصى المسموح به (5 ميجابايت).'));
        return;
      }
      const reader = new FileReader();
      reader.onload = ev => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          let width = img.width;
          let height = img.height;
          if (width > maxWidth) {
            height = Math.round((height * maxWidth) / width);
            width = maxWidth;
          }
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.clearRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0, width, height);
          const webpUrl = canvas.toDataURL('image/webp', quality);
          resolve(webpUrl.startsWith('data:image/webp') ? webpUrl : canvas.toDataURL('image/jpeg', quality));
        };
        img.onerror = () => reject(new Error('ملف الصورة تالف أو غير صالح للعرض كصورة'));
        img.src = ev.target.result;
      };
      reader.onerror = () => reject(new Error('تعذر قراءة ملف الصورة'));
      reader.readAsDataURL(file);
    });
  }

  // Handle Form Submission (Add or Edit) with Image Upload
  prodForm?.addEventListener('submit', async event => {
    event.preventDefault();
    const sizeRows = $$('#adminSizesContainer .admin-size-row');
    const variants = window.RoohUtils.validateProductVariants(sizeRows.map(row => ({
      size: row.querySelector('.size-name-input').value,
      storedSize: row.dataset.storedSize,
      price: row.querySelector('.size-price-input').value,
      sale_price: row.querySelector('.size-sale-input').value,
    })));
    const variantsError = $('#productVariantsError');
    variantsError.hidden = !variants.error;
    if (variants.error) {
      const errors = {
        size: ['أدخل الحجم بالملي، مثل 5 أو 10.', '.size-name-input'],
        duplicate: ['الحجم ده موجود بالفعل. عدّل سعره أو احذف الصف المكرر.', '.size-name-input'],
        price: ['أدخل سعر بيع أكبر من صفر لكل حجم.', '.size-price-input'],
        sale_price: ['سعر الخصم لازم يكون أكبر من صفر وأقل من سعر البيع.', '.size-sale-input'],
      };
      const [message, selector] = errors[variants.error];
      variantsError.textContent = message;
      sizeRows[variants.index].querySelector(selector).focus();
      return;
    }
    const collectedSizes = variants.sizes;
    const sizeCosts = collectedSizes.map((size, index) => [size.size, sizeRows[index].querySelector('.size-cost-input').value]);
    const baseSale = $('#prodSalePrice');
    const basePrice = $('#prodPrice').value;
    if (!collectedSizes.length && Number(baseSale.value) > 0 && Number(baseSale.value) >= Number(basePrice)) {
      variantsError.textContent = 'سعر الخصم لازم يكون أقل من سعر البيع.';
      variantsError.hidden = false;
      baseSale.focus();
      return;
    }
    const pricing = window.RoohUtils.buildProductPricing(
      collectedSizes, sizeCosts, basePrice, baseSale.value, $('#prodCostPrice').value
    );
    const saveBtn = $('#saveProdBtn');
    saveBtn.disabled = true;
    saveBtn.textContent = 'جاري الحفظ…';
    formStatus.textContent = '';
    formStatus.className = '';

    const id = $('#productId').value.trim();
    const previousQuantity = unpackProductDetails(currentProducts.find(product => String(product.id) === id)).stock_quantity;
    const rawManualImgUrl = currentProductImages[0] || $('#prodImage').value.trim() || manualImg?.value.trim() || '';
    let imageUrl = rawManualImgUrl ? safeMediaUrl(rawManualImgUrl, '', { allowBlob: false }) : null;
    if (rawManualImgUrl && !imageUrl) {
      formStatus.className = 'error';
      formStatus.textContent = 'رابط الصورة غير آمن أو بصيغة محظورة.';
      saveBtn.disabled = false;
      saveBtn.innerHTML = id ? 'حفظ التعديلات <span>←</span>' : 'إضافة العطر <span>←</span>';
      return;
    }

    // رفع الصورة إلى Supabase Storage إذا اختار المستخدم ملف من جهازه
    if (selectedImageFile) {
      const uploadSec = window.RoohUploadSecurity;
      const validation = uploadSec && typeof uploadSec.validateImageFile === 'function'
        ? await uploadSec.validateImageFile(selectedImageFile, { prefix: 'rooh' })
        : { ok: false, message: 'تعذر تهيئة وحدة التحقق من أمن الملفات.' };

      if (!validation.ok) {
        formStatus.className = 'error';
        formStatus.textContent = validation.message || 'ملف الصورة غير صالح.';
        saveBtn.disabled = false;
        saveBtn.innerHTML = id ? 'حفظ التعديلات <span>←</span>' : 'إضافة العطر <span>←</span>';
        return;
      }

      saveBtn.textContent = 'جاري معالجة الصورة…';
      formStatus.className = '';
      formStatus.textContent = 'جاري رفع صورة العطر…';

      try {
        const prepared = await prepareOptimizedStorageUpload(selectedImageFile, { prefix: 'rooh', maxDim: 900, quality: 0.85 });
        const uploadRes = await uploadAdminStorageFile(prepared.filename, prepared.body, prepared.mime);
        if (uploadRes.status === 401 || uploadRes.status === 403) {
          throw new Error('انتهت جلسة الإدارة، يرجى إعادة تسجيل الدخول.');
        }

        if (uploadRes.ok) {
          imageUrl = `${SUPABASE_URL}/storage/v1/object/public/products/${prepared.filename}`;
        } else {
          // إذا لم يكن الـ bucket مفعل، نضغط الصورة المصرح بها ونحفظها مباشرة
          console.warn('Storage bucket not ready, using compressed image fallback');
          imageUrl = await compressImage(selectedImageFile);
        }
      } catch (uploadErr) {
        if (String(uploadErr?.message || '').includes('جلسة')) {
          formStatus.className = 'error';
          formStatus.textContent = uploadErr.message;
          saveBtn.disabled = false;
          saveBtn.innerHTML = id ? 'حفظ التعديلات <span>←</span>' : 'إضافة العطر <span>←</span>';
          return;
        }
        console.warn('Storage upload fallback:', uploadErr);
        try {
          imageUrl = await compressImage(selectedImageFile);
        } catch (compErr) {
          formStatus.className = 'error';
          formStatus.textContent = compErr?.message || 'فشل فحص أو معالجة ملف الصورة.';
          saveBtn.disabled = false;
          saveBtn.innerHTML = id ? 'حفظ التعديلات <span>←</span>' : 'إضافة العطر <span>←</span>';
          return;
        }
      }
    }

    const { price: rawPrice, salePrice: validSalePrice, cost: costPrice, storedCost } = pricing;
    const validBadge = $('#prodDiscountBadge')?.value.trim() || null;
    const validPercent = validSalePrice ? Math.round(((rawPrice - validSalePrice) / rawPrice) * 100) : null;
    const rawStock = $('#prodStockQuantity')?.value.trim();
    const stockQty = rawStock !== '' ? Math.max(0, parseInt(rawStock) || 0) : null;
    const inStockVal = stockQty !== null ? (stockQty > 0 && $('#prodInStock').checked) : $('#prodInStock').checked;

    const i18n = window.PerfumeI18n;
    const rawNotesVal = $('#prodNotes').value.trim() || '';
    const rawTopVal = $('#prodTopNotes').value.trim() || '';
    const rawMidVal = $('#prodMiddleNotes').value.trim() || '';
    const rawBaseVal = $('#prodBaseNotes').value.trim() || '';

    const autoDescAr = i18n ? i18n.translateDesc(rawNotesVal, 'ar', id, $('#prodName').value) : rawNotesVal;
    const autoDescEn = i18n ? i18n.translateDesc(rawNotesVal, 'en', id, $('#prodLatin').value || $('#prodName').value) : rawNotesVal;

    const autoTopAr = i18n ? i18n.translateNotes(rawTopVal, 'ar') : rawTopVal;
    const autoTopEn = i18n ? i18n.translateNotes(rawTopVal, 'en') : rawTopVal;
    const autoMidAr = i18n ? i18n.translateNotes(rawMidVal, 'ar') : rawMidVal;
    const autoMidEn = i18n ? i18n.translateNotes(rawMidVal, 'en') : rawMidVal;
    const autoBaseAr = i18n ? i18n.translateNotes(rawBaseVal, 'ar') : rawBaseVal;
    const autoBaseEn = i18n ? i18n.translateNotes(rawBaseVal, 'en') : rawBaseVal;

    // ── Category coercion ─────────────────────────────────────────────────────
    // The products table enforces a CHECK constraint (products_category_check)
    // that only allows: 'women', 'men', 'unisex'. The Gifts & Boxes category
    // is a storefront filter concept, not a DB category — gift boxes are
    // stored as regular products (with is_custom_box / box_items metadata).
    // Any unexpected or unsupported category value is normalized to 'unisex'
    // so the INSERT/PATCH never violates the check constraint.
    const VALID_CATEGORIES = ['women', 'men', 'unisex'];
    const rawCategory = $('#prodCategory').value;
    const category = VALID_CATEGORIES.includes(rawCategory) ? rawCategory : 'unisex';

    const payload = {
      name:        $('#prodName').value.trim(),
      latin:       $('#prodLatin').value.trim() || null,
      brand:       $('#prodBrand')?.value.trim() || null,
      price:       rawPrice,
      sale_price:  validSalePrice,
      cost_price:  costPrice,
      supplier_source: ($('#prodSupplierSource')?.value || 'المصدر 1'),
      discount_percent: validPercent,
      discount_badge:   validBadge,
      category:    category,
      notes:       rawNotesVal || null,
      image_url:   imageUrl,
      images:      currentProductImages.map(u => safeMediaUrl(u, '', { allowBlob: false })).filter(Boolean),
      sizes:       collectedSizes,
      tag:         $('#prodTag').value.trim() || null,
      top_notes:   rawTopVal || null,
      middle_notes:rawMidVal || null,
      base_notes:  rawBaseVal || null,
      inspired_by: $('#prodInspiredBy').value.trim() || null,
      longevity:   parseInt($('#prodLongevity').value) || 3,
      sillage:     parseInt($('#prodSillage').value) || 2,
      accords:     $('#prodAccords')?.value.trim() || null,
      main_accord: $('#prodMainAccord')?.value || null,
      seasons:     $('#prodSeasons')?.value || null,
      is_featured: $('#prodFeatured').checked,
      in_stock:    inStockVal,
      stock_quantity: stockQty,
      box_items:   $('#prodBoxItems')?.value.trim() || null,
      is_custom_box: Boolean($('#prodCustomBox')?.checked),
      extra_item_price: parseFloat($('#prodExtraPrice')?.value) || 0,
      max_box_items: parseInt($('#prodMaxItems')?.value) || 4,
    };

    try {
      const existing = id ? await fetchProductRow(id) : null;
      const { name, latin, price, category, image_url, tag, is_featured, in_stock, notes, ...metadata } = payload;
      // The public catalog projects these columns and reads the other fields from notes.
      const packedNotes = JSON.stringify({
        ...productNotesObject(existing?.notes),
        ...metadata,
        cost_price: storedCost,
        desc: notes || '',
        desc_ar: autoDescAr,
        desc_en: autoDescEn,
        top_notes_ar: autoTopAr,
        top_notes_en: autoTopEn,
        middle_notes_ar: autoMidAr,
        middle_notes_en: autoMidEn,
        base_notes_ar: autoBaseAr,
        base_notes_en: autoBaseEn,
      });
      const base = { name, latin, price, category, image_url, tag, is_featured, in_stock, notes: packedNotes };
      const supportedFields = existing || currentProducts[0];
      const optional = supportedFields
        ? Object.fromEntries(Object.entries(metadata).filter(([field]) => Object.hasOwn(supportedFields, field)))
        : {};
      const savedProduct = await saveProductRow({ ...base, ...optional }, id, existing ? unchangedProductNotes(existing.notes) : '');

      formStatus.className = 'saved';
      formStatus.textContent = id ? 'تم حفظ التعديلات بنجاح ✓' : 'تم إضافة العطر بنجاح ✓';

      if (id && String(unpackProductDetails(savedProduct).stock_quantity) !== String(previousQuantity)) {
        setInventoryQuantityDraft(id, undefined);
      }
      renderProductsTable();
      loadProducts();
      setTimeout(closeProductModal, 800);
    } catch (err) {
      console.error('Save product error:', err);
      formStatus.className = 'error';
      formStatus.textContent = 'خطأ أثناء الحفظ: ' + err.message;
    } finally {
      saveBtn.disabled = false;
      saveBtn.innerHTML = id ? 'حفظ التعديلات <span>←</span>' : 'إضافة العطر <span>←</span>';
    }
  });

  // ── Order Details & Invoice Modal ─────────────────────────────────────────
  const orderDetailsModal = $('#orderDetailsModal');
  const renderBostaOrder = window.Rou7BostaAdmin?.createPanel({
    panel: $('#bostaOrderPanel'),
    getAdminHeaders,
    connectionButton: $('#bostaConnectionBtn'),
    autoButton: $('#bostaAutoBtn'),
    connectionFeedback: $('#bostaConnectionFeedback'),
    getLanguage: () => adminLang,
    onUpdate: () => { void loadOrders(); },
  });

  function openOrderInvoice(order) {
    if (!order) return;
    $('#modalOrderNumber').textContent = `#${order.order_number || ''}`;
    $('#modalOrderDate').textContent = `تاريخ الطلب: ${formatArabicDateTime(order.created_at)}`;
    $('#modalOrderName').textContent = order.customer_name || 'غير مسجل';
    $('#modalOrderPhone').textContent = order.phone || 'غير مسجل';
    $('#modalOrderAddress').textContent = order.address || 'لم يتم إدخال عنوان محدد';
    $('#modalOrderTotal').textContent = money(order.total || 0);
    const whatsappStatus = $('#modalOrderWhatsAppState');
    const statusLabels = {
      pending: ['تأكيد واتساب قيد الانتظار', 'WhatsApp confirmation pending'],
      sending: ['جاري إرسال تأكيد واتساب', 'Sending WhatsApp confirmation'],
      accepted: ['واتساب قَبِل رسالة التأكيد للإرسال', 'WhatsApp accepted the confirmation for sending'],
      failed: ['تعذر إرسال تأكيد واتساب', 'WhatsApp confirmation failed'],
      needs_review: ['تأكيد واتساب يحتاج مراجعة', 'WhatsApp confirmation needs review'],
    };
    whatsappStatus.textContent = statusLabels[order.whatsapp_confirmation_state]?.[adminLang === 'en' ? 1 : 0] || '';
    whatsappStatus.hidden = !whatsappStatus.textContent;
    renderBostaOrder?.(order, adminLang);

    const cleanPhone = cleanPhoneForWhatsApp(order.phone);
    const waBtn = $('#modalOrderWaBtn');
    if (waBtn) {
      if (cleanPhone) {
        const waMsg = encodeURIComponent(`مرحباً، معك فريق رُوح بخصوص طلبك رقم ${order.order_number}`);
        const waHref = safeMediaUrl(`https://api.whatsapp.com/send?phone=${cleanPhone}&text=${waMsg}`, '');
        waBtn.href = waHref || '#';
        waBtn.rel = 'noopener noreferrer';
        waBtn.style.display = waHref ? 'inline-flex' : 'none';
      } else {
        waBtn.style.display = 'none';
      }
    }

    const itemsList = parseOrderItems(order.items);
    $('#modalOrderItemsTable').innerHTML = itemsList.length ? itemsList.map(it => {
      const price = Number(it.price || 0);
      const qty = Number(it.qty || 1);
      const rowTotal = price * qty;
      const size = it.selected_size || it.selectedSize || it.size;
      return `<tr>
        <td><strong>${escapeHtml(it.name || 'عطر رُوح')}</strong>${size ? `<div><bdi>${escapeHtml(size)}</bdi></div>` : ''}</td>
        <td>${arabicNum(qty)}</td>
        <td>${money(price)}</td>
        <td><strong>${money(rowTotal)}</strong></td>
      </tr>`;
    }).join('') : '<tr><td colspan="4" class="empty-table">لا توجد تفاصيل للعطور</td></tr>';

    orderDetailsModal?.classList.add('open');
  }

  function closeOrderModal() {
    orderDetailsModal?.classList.remove('open');
  }

  $('#orderModalClose')?.addEventListener('click', closeOrderModal);
  $('#closeInvoiceBtn')?.addEventListener('click', closeOrderModal);
  $('#printInvoiceBtn')?.addEventListener('click', () => window.print());
  orderDetailsModal?.addEventListener('click', e => {
    if (e.target === orderDetailsModal) closeOrderModal();
  });

  // Handle Order Status Changes
  $('#ordersTable')?.addEventListener('change', async event => {
    const select = event.target.closest('.status-select');
    if (!select) return;
    const id = select.dataset.statusId;
    const newStatus = select.value;
    const order = currentOrders.find(o => String(o.id) === id);
    if (!order || pendingOrderUpdates.has(id)) return;
    const previousStatus = order.status || 'pending';
    if (previousStatus === newStatus) return;
    select.value = previousStatus;
    select.disabled = true;
    pendingOrderUpdates.add(id);
    const feedback = $('#orderStatusFeedback');
    feedback.classList.remove('error');
    feedback.textContent = adminLang === 'ar' ? 'جاري حفظ حالة الطلب…' : 'Saving order status…';

    try {
      const statusFilter = order.status == null ? '&status=is.null' : `&status=eq.${encodeURIComponent(order.status)}`;
      const rows = await supaFetch('orders', {
        method: 'PATCH',
        filters: `&id=eq.${encodeURIComponent(id)}${statusFilter}`,
        body: { status: newStatus },
      });
      const saved = Array.isArray(rows) && rows.find(row => String(row.id) === id && row.status === newStatus);
      if (!saved) throw new Error('Order status was not confirmed by the server.');
      ++orderRequestVersion;
      const index = currentOrders.findIndex(row => String(row.id) === id);
      if (index !== -1) currentOrders[index] = { ...currentOrders[index], ...saved };
      feedback.textContent = adminLang === 'ar' ? 'تم حفظ حالة الطلب.' : 'Order status saved.';

      const updatedOrder = { ...order, ...saved, user_id: saved.user_id || order.user_id };
      if (updatedOrder.user_id && window.RoohAdminMessaging?.sendCustomerOrderStatusPush) {
        try {
          await window.RoohAdminMessaging.sendCustomerOrderStatusPush(updatedOrder, newStatus, {
            lang: adminLang,
            getAdminHeaders,
          });
        } catch (pushErr) {
          console.warn('Customer order status push notice:', pushErr);
        }
      }
      if (updatedOrder.user_id) {
        void loadCustomerMessagingData();
      }
    } catch (err) {
      console.warn('Status change notice:', err);
      feedback.classList.add('error');
      feedback.textContent = adminLang === 'ar' ? 'تعذر حفظ حالة الطلب. حدّث الطلبات وحاول تاني.' : 'Could not save the order status. Refresh the orders and try again.';
    } finally {
      pendingOrderUpdates.delete(id);
      if (document.body.classList.contains('admin-authenticated')) renderOrders(currentOrders);
    }
  });

  // Handle Order View Details, Customer Message Jump & Delete
  $('#ordersTable')?.addEventListener('click', async event => {
    const viewBtn = event.target.closest('[data-view-order]');
    const msgBtn  = event.target.closest('[data-message-order]');
    const delBtn  = event.target.closest('[data-del-order]');

    if (viewBtn) {
      const id = viewBtn.dataset.viewOrder;
      const order = currentOrders.find(o => String(o.id) === String(id));
      if (order) openOrderInvoice(order);
    }

    if (msgBtn) {
      const id = msgBtn.dataset.messageOrder;
      const order = currentOrders.find(o => String(o.id) === String(id));
      if (order && order.user_id) jumpToCustomerMessageComposer(order);
    }

    if (delBtn) {
      const id = delBtn.dataset.delOrder;
      const order = currentOrders.find(o => String(o.id) === String(id));
      const orderNum = order ? order.order_number : '';

      if (!confirm(`هل أنت متأكد من حذف الطلب رقم "${orderNum}" نهائياً؟`)) {
        return;
      }

      delBtn.disabled = true;
      delBtn.textContent = 'جاري الحذف…';

      try {
        deletedOrderIds.add(String(id));
        if (orderNum) deletedOrderIds.add(String(orderNum));
        try { localStorage.setItem('rooh-deleted-orders', JSON.stringify([...deletedOrderIds])); } catch (_) {}

        currentOrders = currentOrders.filter(o =>
          String(o.id) !== String(id) &&
          (!orderNum || String(o.order_number) !== String(orderNum))
        );
        renderOrders(currentOrders);

        // Attempt hard delete in Supabase orders table (both by id and order_number fallback)
        try {
          await supaFetch('orders', {
            method: 'DELETE',
            filters: `&id=eq.${encodeURIComponent(id)}`,
          });
        } catch (delErr) {
          console.warn('Remote orders DELETE notice (persisting via deleted registry):', delErr);
        }

        // Persist deletion registry to Supabase so it stays deleted across all devices even if RLS blocks DELETE
        await persistOrdersMeta();

        window.RoohUtils?.showToast?.(adminLang === 'ar'
          ? `تم حذف الطلب ${orderNum ? `#${orderNum}` : ''} بنجاح ✓`
          : `Order ${orderNum ? `#${orderNum}` : ''} deleted ✓`
        );
      } catch (err) {
        console.warn('Delete order notice:', err);
      }
    }
  });

  // ── Brand Management Module ──────────────────────────────────────────────
  const brandModal = $('#brandModal');
  const brandForm = $('#brandForm');
  const modalBrandTitle = $('#modalBrandTitle');
  const brandFormStatus = $('#brandFormStatus');
  let selectedBrandLogoFile = null;

  function findBrandObject(val) {
    if (!val) return null;
    const s = String(val).toLowerCase().trim();
    return currentBrands.find(b =>
      (b.id && b.id.toLowerCase() === s) ||
      (b.name_en && b.name_en.toLowerCase().trim() === s) ||
      (b.name_ar && b.name_ar.toLowerCase().trim() === s) ||
      (b.name_ar && s.includes(b.name_ar.toLowerCase().trim())) ||
      (b.name_en && s.includes(b.name_en.toLowerCase().trim()))
    );
  }

  function populateBrandSelects(selectedBrandVal = '') {
    const prodBrandSel = $('#prodBrand');
    if (prodBrandSel) {
      const currentSelected = selectedBrandVal || prodBrandSel.value || '';
      let opts = `<option value="">${adminLang === 'ar' ? '-- اختر البراند --' : '-- Select Brand --'}</option>`;
      let hasMatch = false;

      currentBrands.forEach(b => {
        const val = b.name_en || b.name_ar;
        const isSel = (currentSelected && (
          currentSelected.toLowerCase() === val.toLowerCase() ||
          currentSelected.toLowerCase() === b.name_ar.toLowerCase() ||
          currentSelected.toLowerCase() === (b.id || '').toLowerCase()
        ));
        if (isSel) hasMatch = true;
        opts += `<option value="${escapeHtml(val)}" ${isSel ? 'selected' : ''}>${escapeHtml(b.name_ar)} · ${escapeHtml(b.name_en)}</option>`;
      });

      if (currentSelected && !hasMatch) {
        opts += `<option value="${escapeHtml(currentSelected)}" selected>${escapeHtml(currentSelected)}</option>`;
      }
      prodBrandSel.innerHTML = opts;
    }

    const adminBrandFilter = $('#adminBrandFilter');
    if (adminBrandFilter) {
      const prevFilter = adminBrandFilter.value || 'all';
      let fOpts = `<option value="all">${adminLang === 'ar' ? 'كل البراندات' : 'All Brands'}</option>`;
      currentBrands.forEach(b => {
        const val = b.name_en || b.name_ar;
        const isSel = prevFilter.toLowerCase() === val.toLowerCase() || prevFilter.toLowerCase() === b.name_ar.toLowerCase();
        fOpts += `<option value="${escapeHtml(val)}" ${isSel ? 'selected' : ''}>${escapeHtml(b.name_ar)} · ${escapeHtml(b.name_en)}</option>`;
      });
      adminBrandFilter.innerHTML = fOpts;
    }
  }

  function renderBrandsTable() {
    const tableBody = $('#brandsTable');
    const badge = $('#brandBadge');
    if (badge) badge.textContent = arabicNum(currentBrands.length);

    if (!tableBody) return;

    if (!currentBrands.length) {
      tableBody.innerHTML = `<tr><td colspan="6" class="empty-table">${adminLang === 'ar' ? 'لا توجد ماركات مسجلة حالياً.' : 'No brands registered yet.'}</td></tr>`;
      return;
    }

    tableBody.innerHTML = currentBrands.map(b => {
      const count = currentProducts.filter(p => {
        const d = unpackProductDetails(p);
        const bObj = findBrandObject(p.brand || d.brand);
        return (bObj && bObj.id === b.id) ||
               (p.brand && (p.brand.toLowerCase() === b.name_en.toLowerCase() || p.brand.toLowerCase() === b.name_ar.toLowerCase())) ||
               (d.brand && (d.brand.toLowerCase() === b.name_en.toLowerCase() || d.brand.toLowerCase() === b.name_ar.toLowerCase()));
      }).length;

      const logoHtml = b.logo_url
        ? `<img src="${escapeHtml(safeMediaUrl(b.logo_url, 'assets/branding/2.svg'))}" alt="${escapeHtml(b.name_en)}" class="brand-table-logo" style="width:40px;height:40px;object-fit:contain;background:rgba(255,255,255,0.04);border-radius:6px;border:1px solid var(--line);padding:3px;">`
        : `<span style="font-size:22px;display:grid;place-items:center;width:40px;height:40px;background:rgba(255,255,255,0.04);border-radius:6px;border:1px solid var(--line);">🏷️</span>`;

      return `
        <tr role="row">
          <td class="admin-brand-logo" role="cell">${logoHtml}</td>
          <td class="admin-brand-ar" role="cell"><strong>${escapeHtml(b.name_ar)}</strong></td>
          <td class="admin-brand-en" role="cell"><span style="color:var(--muted);font-size:12px;">${escapeHtml(b.name_en)}</span></td>
          <td class="admin-brand-count" role="cell"><span class="badge" style="background:rgba(245,165,173,0.15);color:var(--pink);font-weight:600;">${arabicNum(count)} ${adminLang === 'ar' ? 'عطر' : 'perfumes'}</span></td>
          <td class="admin-brand-id" role="cell"><code style="font-size:11px;color:var(--muted);">${escapeHtml(b.id)}</code></td>
          <td class="admin-card-actions" role="cell">
            <div class="action-btns">
              <button type="button" class="btn-icon" data-edit-brand="${escapeHtml(b.id)}" aria-label="${adminLang === 'ar' ? 'تعديل البراند' : 'Edit Brand'}"><span aria-hidden="true">✏️</span><span class="admin-mobile-action-label">${adminLang === 'ar' ? 'تعديل' : 'Edit'}</span></button>
              <button type="button" class="btn-icon" data-del-brand="${escapeHtml(b.id)}" aria-label="${adminLang === 'ar' ? 'حذف البراند' : 'Delete Brand'}" style="color:#ff6b6b;"><span aria-hidden="true">🗑️</span><span class="admin-mobile-action-label">${adminLang === 'ar' ? 'حذف' : 'Delete'}</span></button>
            </div>
          </td>
        </tr>
      `;
    }).join('');
  }

  async function saveBrandsToSupa(brandsList) {
    const name = '__system_brands__';
    const existing = await window.RoohPrivacy.fetchPublicConfig(SUPABASE_URL, SUPABASE_ANON, name);
    currentBrands = await savePublicConfiguration(name, brandsList, existing != null);
    try { localStorage.setItem('rooh-cached-brands', JSON.stringify(currentBrands)); } catch (_) {}
    renderBrandsTable();
    populateBrandSelects();
    if (currentProducts && currentProducts.length) renderProductsTable(currentProducts);
  }

  function loadBrandsFromSupa(isManual = false) {
    const refreshBtn = $('#refreshBrandsBtn');
    if (refreshBtn && isManual) refreshBtn.classList.add('spinning');

    supaFetch('products', { filters: '&name=eq.__system_brands__' })
      .then(rows => {
        if (rows && rows.length && rows[0].notes) {
          try {
            const data = JSON.parse(rows[0].notes);
            if (Array.isArray(data)) {
              currentBrands = data;
              try { localStorage.setItem('rooh-cached-brands', JSON.stringify(data)); } catch (_) {}
              renderBrandsTable();
              populateBrandSelects();
              if (currentProducts && currentProducts.length) renderProductsTable(currentProducts);
            }
          } catch (e) {
            console.warn('Error parsing __system_brands__:', e);
          }
        } else if (!rows || !rows.length) {
          return saveBrandsToSupa(DEFAULT_BRANDS);
        }
      })
      .catch(err => console.warn('Supabase brands fetch error:', err))
      .finally(() => {
        if (refreshBtn) refreshBtn.classList.remove('spinning');
      });
  }

  function openBrandModal(brandObj = null) {
    if (!brandForm) return;
    brandForm.reset();
    selectedBrandLogoFile = null;
    const previewWrap = $('#brandLogoPreviewWrap');
    const previewImg = $('#brandLogoPreview');
    if (brandFormStatus) { brandFormStatus.textContent = ''; brandFormStatus.className = ''; }

    if (brandObj) {
      if (modalBrandTitle) modalBrandTitle.innerHTML = adminLang === 'ar' ? 'تعديل <em>البراند</em>' : 'Edit <em>Brand</em>';
      $('#brandId').value = brandObj.id;
      $('#brandNameAr').value = brandObj.name_ar || '';
      $('#brandNameEn').value = brandObj.name_en || '';
      $('#brandLogoUrl').value = brandObj.logo_url || '';
      $('#brandDesc').value = brandObj.description || '';

      if (brandObj.logo_url && previewWrap && previewImg) {
        previewImg.src = safeMediaUrl(brandObj.logo_url, '', { allowBlob: false });
        previewWrap.style.display = 'flex';
      } else if (previewWrap) {
        previewWrap.style.display = 'none';
      }
    } else {
      if (modalBrandTitle) modalBrandTitle.innerHTML = adminLang === 'ar' ? 'إضافة <em>براند جديد</em>' : 'Add <em>New Brand</em>';
      $('#brandId').value = '';
      if (previewWrap) previewWrap.style.display = 'none';
    }
    brandModal?.classList.add('open');
  }

  function closeBrandModal() {
    brandModal?.classList.remove('open');
    selectedBrandLogoFile = null;
    if (brandFormStatus) { brandFormStatus.textContent = ''; brandFormStatus.className = ''; }
  }

  $('#brandLogoFile')?.addEventListener('change', async e => {
    const file = e.target.files[0];
    if (!file) return;
    const uploadSec = window.RoohUploadSecurity;
    const previewWrap = $('#brandLogoPreviewWrap');
    const previewImg = $('#brandLogoPreview');
    const validation = uploadSec && typeof uploadSec.validateImageFile === 'function'
      ? await uploadSec.validateImageFile(file, { prefix: 'brand' })
      : { ok: false, message: 'تعذر تهيئة وحدة التحقق من أمن الملفات.' };

    if (!validation.ok) {
      selectedBrandLogoFile = null;
      e.target.value = '';
      if (previewImg) previewImg.src = '';
      if (previewWrap) previewWrap.style.display = 'none';
      if (brandFormStatus) {
        brandFormStatus.className = 'error';
        brandFormStatus.textContent = validation.message || 'ملف الشعار غير صالح.';
      }
      return;
    }

    if (brandFormStatus) {
      brandFormStatus.className = '';
      brandFormStatus.textContent = '';
    }
    selectedBrandLogoFile = file;
    if (previewWrap && previewImg) {
      previewImg.src = safeMediaUrl(URL.createObjectURL(file), '', { allowBlob: true });
      previewWrap.style.display = 'flex';
    }
  });

  $('#brandLogoUrl')?.addEventListener('input', e => {
    const val = e.target.value.trim();
    const previewWrap = $('#brandLogoPreviewWrap');
    const previewImg = $('#brandLogoPreview');
    const cleanPreview = val ? safeMediaUrl(val, '', { allowBlob: false }) : '';
    if (val && cleanPreview && previewWrap && previewImg) {
      previewImg.src = cleanPreview;
      previewWrap.style.display = 'flex';
    } else if (!selectedBrandLogoFile && previewWrap) {
      previewWrap.style.display = 'none';
    }
  });

  brandForm?.addEventListener('submit', async e => {
    e.preventDefault();
    const saveBtn = $('#saveBrandBtn');
    saveBtn.disabled = true;
    saveBtn.textContent = adminLang === 'ar' ? 'جاري الحفظ…' : 'Saving...';

    try {
      const id = $('#brandId').value.trim();
      const nameAr = $('#brandNameAr').value.trim();
      const nameEn = $('#brandNameEn').value.trim();
      const rawLogoUrl = $('#brandLogoUrl').value.trim() || '';
      let logoUrl = '';
      if (rawLogoUrl) {
        logoUrl = safeMediaUrl(rawLogoUrl, '', { allowBlob: false });
        if (!logoUrl) {
          throw new Error(adminLang === 'ar' ? 'رابط شعار البراند غير آمن أو بصيغة محظورة.' : 'Brand logo URL is unsafe or invalid.');
        }
      }
      const description = $('#brandDesc').value.trim();

      if (selectedBrandLogoFile) {
        const uploadSec = window.RoohUploadSecurity;
        const cleanName = nameEn.replace(/[^a-zA-Z0-9]/g, '_').toLowerCase() || 'brand';
        const validation = uploadSec && typeof uploadSec.validateImageFile === 'function'
          ? await uploadSec.validateImageFile(selectedBrandLogoFile, { prefix: `brand_${cleanName}` })
          : { ok: false, message: 'تعذر تهيئة وحدة التحقق من أمن الملفات.' };
        if (!validation.ok) {
          throw new Error(validation.message || 'ملف الشعار غير صالح.');
        }

        saveBtn.textContent = adminLang === 'ar' ? 'جاري رفع الشعار…' : 'Uploading logo...';
        try {
          const prepared = await prepareOptimizedStorageUpload(selectedBrandLogoFile, { prefix: `brand_${cleanName}`, maxDim: 400, quality: 0.86 });
          const uploadRes = await uploadAdminStorageFile(prepared.filename, prepared.body, prepared.mime);
          if (uploadRes.status === 401 || uploadRes.status === 403) {
            throw new Error('انتهت جلسة الإدارة، يرجى إعادة تسجيل الدخول.');
          }
          if (uploadRes.ok) {
            logoUrl = `${SUPABASE_URL}/storage/v1/object/public/products/${prepared.filename}`;
          } else {
            logoUrl = await compressImage(selectedBrandLogoFile, 400, 0.85);
          }
        } catch (brandUploadErr) {
          if (String(brandUploadErr?.message || '').includes('جلسة')) {
            throw brandUploadErr;
          }
          logoUrl = await compressImage(selectedBrandLogoFile, 400, 0.85);
        }
      }

      const generatedId = id || (nameEn.toLowerCase().replace(/[^a-z0-9]/g, '-') || `brand-${Date.now()}`);

      const details = { name_ar: nameAr, name_en: nameEn, logo_url: logoUrl, description };
      const nextBrands = id
        ? currentBrands.map(brand => brand.id === id ? { ...brand, ...details } : brand)
        : [...currentBrands, { id: generatedId, ...details, created_at: new Date().toISOString() }];
      await saveBrandsToSupa(nextBrands);

      if (brandFormStatus) {
        brandFormStatus.className = 'saved';
        brandFormStatus.textContent = adminLang === 'ar' ? 'تم حفظ البراند بنجاح! ✓' : 'Brand saved successfully! ✓';
      }

      setTimeout(() => {
        closeBrandModal();
        saveBtn.disabled = false;
        saveBtn.innerHTML = (adminLang === 'ar' ? 'حفظ البراند' : 'Save Brand') + ' <span>←</span>';
        populateBrandSelects(nameEn || nameAr);
      }, 500);

    } catch (err) {
      if (brandFormStatus) {
        brandFormStatus.className = 'error';
        brandFormStatus.textContent = err.message;
      }
      saveBtn.disabled = false;
      saveBtn.innerHTML = (adminLang === 'ar' ? 'حفظ البراند' : 'Save Brand') + ' <span>←</span>';
    }
  });

  $('#openAddBrand')?.addEventListener('click', () => openBrandModal());
  $('#brandModalClose')?.addEventListener('click', closeBrandModal);
  $('#cancelBrandBtn')?.addEventListener('click', closeBrandModal);
  $('#quickAddBrandBtn')?.addEventListener('click', () => openBrandModal());
  $('#refreshBrandsBtn')?.addEventListener('click', () => loadBrandsFromSupa(true));

  // Quick Brand Edit from Product Form
  $('#quickEditBrandBtn')?.addEventListener('click', () => {
    const selVal = $('#prodBrand')?.value || '';
    if (!selVal) {
      alert(adminLang === 'ar' ? 'يرجى اختيار براند من القائمة أولاً لتعديله.' : 'Please select a brand from the list first to edit.');
      return;
    }
    const bObj = findBrandObject(selVal);
    if (bObj) {
      openBrandModal(bObj);
    } else {
      alert(adminLang === 'ar' ? `تعذر العثور على بيانات البراند "${selVal}".` : `Brand "${selVal}" not found.`);
    }
  });

  // Quick Brand Delete from Product Form
  $('#quickDeleteBrandBtn')?.addEventListener('click', async () => {
    const selVal = $('#prodBrand')?.value || '';
    if (!selVal) {
      alert(adminLang === 'ar' ? 'يرجى اختيار براند من القائمة أولاً لحذفه.' : 'Please select a brand from the list first to delete.');
      return;
    }
    const bObj = findBrandObject(selVal);
    const bName = bObj ? (adminLang === 'en' ? (bObj.name_en || bObj.name_ar) : (bObj.name_ar || bObj.name_en)) : selVal;
    if (confirm(adminLang === 'ar' ? `هل أنت متأكد من حذف براند "${bName}" نهائياً من المتجر؟` : `Are you sure you want to permanently delete brand "${bName}"?`)) {
      const nextBrands = bObj
        ? currentBrands.filter(b => b.id !== bObj.id)
        : currentBrands.filter(b => b.name_en.toLowerCase() !== selVal.toLowerCase() && b.name_ar.toLowerCase() !== selVal.toLowerCase());
      try {
        await saveBrandsToSupa(nextBrands);
        $('#prodBrand').value = '';
      } catch (error) {
        alert(error.message);
      }
    }
  });

  // Auto-translate Description to Arabic
  $('#btnTranslateDescAr')?.addEventListener('click', () => {
    const notesEl = $('#prodNotes');
    if (!notesEl || !notesEl.value.trim()) {
      alert(adminLang === 'ar' ? 'يرجى كتابة وصف للعطر أولاً لترجمته.' : 'Please enter a description first to translate.');
      return;
    }
    const i18n = window.PerfumeI18n;
    if (i18n) {
      const prodName = $('#prodName')?.value || '';
      const prodId = $('#productId')?.value || '';
      const translated = i18n.translateDesc(notesEl.value, 'ar', prodId, prodName);
      if (translated) {
        notesEl.value = translated;
        const btn = $('#btnTranslateDescAr');
        const prev = btn.innerHTML;
        btn.innerHTML = '<span>✓</span> تم التعريب';
        setTimeout(() => { btn.innerHTML = prev; }, 1800);
      }
    }
  });

  // Auto-translate Description to English
  $('#btnTranslateDescEn')?.addEventListener('click', () => {
    const notesEl = $('#prodNotes');
    if (!notesEl || !notesEl.value.trim()) {
      alert(adminLang === 'ar' ? 'يرجى كتابة وصف للعطر أولاً لترجمته.' : 'Please enter a description first to translate.');
      return;
    }
    const i18n = window.PerfumeI18n;
    if (i18n) {
      const prodName = $('#prodName')?.value || $('#prodLatin')?.value || '';
      const prodId = $('#productId')?.value || '';
      const translated = i18n.translateDesc(notesEl.value, 'en', prodId, prodName);
      if (translated) {
        notesEl.value = translated;
        const btn = $('#btnTranslateDescEn');
        const prev = btn.innerHTML;
        btn.innerHTML = '<span>✓</span> Translated';
        setTimeout(() => { btn.innerHTML = prev; }, 1800);
      }
    }
  });

  // Auto-translate All Notes (Top, Heart, Base)
  $('#btnTranslateNotesAll')?.addEventListener('click', () => {
    const topInp = $('#prodTopNotes');
    const midInp = $('#prodMiddleNotes');
    const baseInp = $('#prodBaseNotes');
    const i18n = window.PerfumeI18n;
    if (!i18n) return;

    const sample = (topInp?.value || '') + (midInp?.value || '') + (baseInp?.value || '');
    if (!sample.trim()) {
      alert(adminLang === 'ar' ? 'يرجى إدخال نوتات القمة أو القلب أو القاعدة لترجمتها.' : 'Please enter notes to translate.');
      return;
    }

    const hasEnglish = /[a-zA-Z]/.test(sample);
    const targetLang = hasEnglish ? 'ar' : 'en';

    if (topInp && topInp.value) topInp.value = i18n.translateNotes(topInp.value, targetLang);
    if (midInp && midInp.value) midInp.value = i18n.translateNotes(midInp.value, targetLang);
    if (baseInp && baseInp.value) baseInp.value = i18n.translateNotes(baseInp.value, targetLang);

    const btn = $('#btnTranslateNotesAll');
    const prev = btn.innerHTML;
    btn.innerHTML = targetLang === 'ar' ? '<span>✓</span> تم تعريب النوتات' : '<span>✓</span> Notes Translated';
    setTimeout(() => { btn.innerHTML = prev; }, 1800);
  });

  // Auto-Suggest Harmonious Scent Pyramid
  $('#btnAutoSuggestPyramid')?.addEventListener('click', () => {
    const mainAcc = $('#prodMainAccord')?.value || '';
    const cat = $('#prodCategory')?.value || '';
    const i18n = window.PerfumeI18n;
    if (!i18n) return;

    const suggested = i18n.suggestPyramidByAccord(mainAcc || cat);
    const topInp = $('#prodTopNotes');
    const midInp = $('#prodMiddleNotes');
    const baseInp = $('#prodBaseNotes');

    if (topInp) topInp.value = suggested.top;
    if (midInp) midInp.value = suggested.heart;
    if (baseInp) baseInp.value = suggested.base;

    const btn = $('#btnAutoSuggestPyramid');
    if (btn) {
      const prev = btn.innerHTML;
      btn.innerHTML = '<span>✓</span> تم توليد الهرم العطري';
      setTimeout(() => { btn.innerHTML = prev; }, 1800);
    }
  });

  // Quick Note Chips Click Delegation
  document.addEventListener('click', e => {
    const chip = e.target.closest('.quick-note-chip');
    if (!chip) return;
    const container = chip.closest('.quick-note-chips');
    const targetId = container?.dataset?.target;
    const input = targetId ? document.getElementById(targetId) : null;
    if (!input) return;

    const noteText = chip.textContent.replace(/^\+\s*/, '').trim();
    const curVal = input.value.trim();
    if (!curVal) {
      input.value = noteText;
    } else {
      const items = curVal.split(/[,،]+/).map(s => s.trim()).filter(Boolean);
      if (!items.includes(noteText)) {
        input.value = curVal + '، ' + noteText;
      }
    }
    input.focus();
  });

  $('#brandsTable')?.addEventListener('click', e => {
    const editBtn = e.target.closest('[data-edit-brand]');
    const delBtn = e.target.closest('[data-del-brand]');
    if (editBtn) {
      const bId = editBtn.dataset.editBrand;
      const bObj = currentBrands.find(b => b.id === bId);
      if (bObj) openBrandModal(bObj);
    }
    if (delBtn) {
      const bId = delBtn.dataset.delBrand;
      const bObj = currentBrands.find(b => b.id === bId);
      const bName = bObj ? (adminLang === 'en' ? bObj.name_en : bObj.name_ar) : bId;
      if (confirm(adminLang === 'ar' ? `هل أنت متأكد من حذف براند "${bName}"؟` : `Are you sure you want to delete brand "${bName}"?`)) {
        saveBrandsToSupa(currentBrands.filter(b => b.id !== bId)).catch(error => alert(error.message));
      }
    }
  });

  // ── Manual Refresh & Search / Filter Listeners ───────────────────────────
  $('#refreshProdsBtn')?.addEventListener('click', () => loadProducts(true));

  async function optimizeLegacyStorageImages() {
    const btn = $('#optimizeStorageImgsBtn');
    const storagePrefix = `${SUPABASE_URL}/storage/v1/object/public/products/`;
    const isAr = adminLang === 'ar';

    // Gather unique non-WebP Storage URLs (or all Storage URLs >140KB) referenced in products & brands
    const candidateUrls = new Set();
    const parseMeta = p => {
      if (p?.notes && typeof p.notes === 'string' && p.notes.trim().startsWith('{')) {
        try { return JSON.parse(p.notes); } catch (_) {}
      }
      return {};
    };
    const collectUrl = u => {
      if (typeof u === 'string' && u.startsWith(storagePrefix)) {
        candidateUrls.add(u);
      }
    };

    (currentProducts || []).forEach(p => {
      collectUrl(p.image_url);
      if (Array.isArray(p.images)) p.images.forEach(collectUrl);
      const meta = parseMeta(p);
      if (Array.isArray(meta.images)) meta.images.forEach(collectUrl);
    });
    (currentBrands || []).forEach(b => collectUrl(b.logo_url));

    const urlsList = Array.from(candidateUrls).filter(u => !/\.webp(?:[?#]|$)/i.test(u));
    if (!urlsList.length) {
      window.RoohUtils?.showToast(isAr ? 'جميع الصور المرتبطة محسّنة بصيغة WebP بالفعل ✓' : 'All linked Storage images are already WebP ✓');
      return;
    }

    const ok = window.confirm(isAr
      ? `سيتم فحص وضغط ${urlsList.length} صورة من Supabase Storage إلى صيغة WebP خفيفة (مع الحفاظ على الخلفية الشفافة)، وتحديث روابط العطور تلقائياً ثم حذف النسخ القديمة الضخمة. متابعة؟`
      : `Optimize ${urlsList.length} Supabase Storage image(s) to compact WebP, update product links safely, and remove oversized originals?`);
    if (!ok) return;

    if (btn) {
      btn.disabled = true;
      btn.textContent = isAr ? 'جاري التحسين…' : 'Optimizing…';
    }

    let convertedCount = 0;
    let savedBytes = 0;
    const urlMap = new Map();

    try {
      for (let i = 0; i < urlsList.length; i++) {
        const oldUrl = urlsList[i];
        if (btn) btn.textContent = isAr ? `ضغط ${i + 1} / ${urlsList.length}…` : `Optimizing ${i + 1}/${urlsList.length}…`;

        const res = await fetch(oldUrl, { cache: 'no-store' });
        if (!res.ok) continue;
        const origBlob = await res.blob();
        if (origBlob.size <= 120 * 1024) continue;

        const webpBlob = await optimizeBlobToWebp(origBlob, 900, 0.84);
        if (!webpBlob || webpBlob.size >= origBlob.size * 0.88) continue;

        const newFile = window.RoohUploadSecurity.buildSafeStorageFilename('rooh_opt', 'webp');
        const upRes = await uploadAdminStorageFile(newFile, webpBlob, 'image/webp');
        if (!upRes.ok) continue;

        const newUrl = `${storagePrefix}${newFile}`;
        urlMap.set(oldUrl, newUrl);
        savedBytes += (origBlob.size - webpBlob.size);
        convertedCount++;
      }

      if (urlMap.size > 0) {
        const updatedProducts = [];
        for (const p of (currentProducts || [])) {
          let changed = false;
          const nextImageUrl = urlMap.get(p.image_url) || p.image_url;
          if (nextImageUrl !== p.image_url) changed = true;

          const nextTopImages = Array.isArray(p.images)
            ? p.images.map(u => { const rep = urlMap.get(u) || u; if (rep !== u) changed = true; return rep; })
            : null;

          let nextNotes = p.notes;
          const meta = parseMeta(p);
          if (Array.isArray(meta.images)) {
            const mapped = meta.images.map(u => { const rep = urlMap.get(u) || u; if (rep !== u) changed = true; return rep; });
            if (changed) {
              meta.images = mapped;
              nextNotes = JSON.stringify(meta);
            }
          }

          if (changed) {
            const patchBody = { image_url: nextImageUrl, notes: nextNotes };
            if (nextTopImages) patchBody.images = nextTopImages;
            try {
              await supaFetch('products', { method: 'PATCH', filters: `&id=eq.${encodeURIComponent(p.id)}`, body: patchBody });
            } catch (_) {
              await supaFetch('products', { method: 'PATCH', filters: `&id=eq.${encodeURIComponent(p.id)}`, body: { image_url: nextImageUrl, notes: nextNotes } });
            }
            updatedProducts.push(p.id);
          }
        }

        let brandsChanged = false;
        const nextBrands = (currentBrands || []).map(b => {
          const rep = urlMap.get(b.logo_url);
          if (rep && rep !== b.logo_url) {
            brandsChanged = true;
            return { ...b, logo_url: rep };
          }
          return b;
        });
        if (brandsChanged) {
          await saveBrandsToSupa(nextBrands);
        }

        // Only delete old oversized PNG/JPG files after DB links are updated cleanly
        for (const oldUrl of urlMap.keys()) {
          const oldName = oldUrl.slice(storagePrefix.length).split('?')[0];
          try { await deleteAdminStorageFile(oldName); } catch (_) {}
        }

        loadProducts(true);
        const savedMb = (savedBytes / (1024 * 1024)).toFixed(2);
        window.RoohUtils?.showToast(isAr
          ? `تم ضغط ${convertedCount} صورة وتوفير ${savedMb} MB وتحديث ${updatedProducts.length} عطر ✓`
          : `Compressed ${convertedCount} image(s), saved ${savedMb} MB across ${updatedProducts.length} product(s) ✓`);
      } else {
        window.RoohUtils?.showToast(isAr ? 'لم تتوفر صور كبيرة قابلة للتصغير أكثر من الحالي.' : 'No further size reduction available.');
      }
    } catch (err) {
      window.RoohUtils?.showToast((isAr ? 'تعذر إكمال الضغط: ' : 'Compression failed: ') + (err?.message || ''));
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = isAr ? '<span>⚡</span> ضغط الصور (WebP)' : '<span>⚡</span> Compress Images (WebP)';
      }
    }
  }

  $('#optimizeStorageImgsBtn')?.addEventListener('click', optimizeLegacyStorageImages);
  $('#refreshOrdersBtn')?.addEventListener('click', () => loadOrders(true));
  $('#refreshSalesBtn')?.addEventListener('click', () => {
    loadOrders(true);
    calculateSalesAnalytics();
    syncAdminTesselState();
  });
  $('#printSalesReportBtn')?.addEventListener('click', () => window.print());
  $('#statProfitCard')?.addEventListener('click', () => {
    window.location.hash = '#sales-panel';
  });
  $('#adminProdSearch')?.addEventListener('input', () => renderProductsTable());
  $('#adminCatFilter')?.addEventListener('change', () => {
    isHeroQuickActive = $('#adminCatFilter')?.value === '__featured__';
    const btn = $('#btnFeaturedQuickFilter') || $('#btnSolarQuickFilter');
    btn?.classList.toggle('active', isHeroQuickActive);
    renderProductsTable();
  });
  $('#adminBrandFilter')?.addEventListener('change', () => renderProductsTable());
  ($('#btnFeaturedQuickFilter') || $('#btnSolarQuickFilter'))?.addEventListener('click', () => {
    isHeroQuickActive = !isHeroQuickActive;
    const btn = $('#btnFeaturedQuickFilter') || $('#btnSolarQuickFilter');
    btn?.classList.toggle('active', isHeroQuickActive);
    const catSel = $('#adminCatFilter');
    if (catSel) catSel.value = isHeroQuickActive ? '__featured__' : 'all';
    renderProductsTable();
  });

  $('#btnClearHeroSelection')?.addEventListener('click', async event => {
    const btn = event.currentTarget;
    const previousFeatured = currentProducts.filter(p => Boolean(p.is_featured));
    if (!previousFeatured.length) return;
    btn.disabled = true;
    try {
      await supaFetch('products', {
        method: 'PATCH',
        filters: '&is_featured=eq.true',
        body: { is_featured: false }
      });
      previousFeatured.forEach(p => { p.is_featured = false; });
      isHeroQuickActive = false;
      const quickBtn = $('#btnFeaturedQuickFilter') || $('#btnSolarQuickFilter');
      quickBtn?.classList.remove('active');
      const catSel = $('#adminCatFilter');
      if (catSel && catSel.value === '__featured__') catSel.value = 'all';
      renderProductsTable();
      window.RoohPrivacy?.publishCatalogChanges?.(previousFeatured);
    } catch (err) {
      console.warn('Could not clear hero selections:', err);
    } finally {
      btn.disabled = false;
    }
  });

  // ── Sales Time Filter Buttons Listener ────────────────────────────────────
  $('#salesTimeFilters')?.addEventListener('click', e => {
    const btn = e.target.closest('.btn-time-filter');
    if (!btn) return;
    $('#salesTimeFilters').querySelectorAll('.btn-time-filter').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    calculateSalesAnalytics(btn.dataset.range);
  });

  // ── Admin Views & Tab Routing Engine (صفحات الداشبورد المستقلة) ────────────
  const ADMIN_PANEL_IDS = ['products-panel', 'brands-panel', 'campaign', 'homepage-panel', 'orders', 'customer-messages-panel', 'inventory-panel', 'sales-panel', 'traffic-panel'];

  function syncAdminTesselState() {
    const snapshot = {
      orders: typeof currentOrders !== 'undefined' ? currentOrders : [],
      products: typeof currentProducts !== 'undefined' ? currentProducts : [],
      customers: typeof currentCustomers !== 'undefined' ? currentCustomers : [],
      messages: typeof currentCustomerMessages !== 'undefined' ? currentCustomerMessages : [],
      campaign: typeof campaignRaw !== 'undefined' ? campaignRaw : {},
      lang: adminLang,
      authenticated: Boolean(document.body?.classList?.contains('admin-authenticated')),
      unpackDetailsFn: typeof unpackProductDetails === 'function' ? unpackProductDetails : null,
    };
    window.__roohAdminTesselSnapshot = snapshot;
    window.RoohAdminTessel?.syncState?.(snapshot);
  }

  function switchAdminView(targetHash) {
    const rawHash = (targetHash !== undefined ? targetHash : (window.location.hash || '#overview')).trim();
    const cleanHash = (rawHash.startsWith('#') ? rawHash.slice(1) : rawHash).toLowerCase() || 'overview';

    // Update active class on sidebar links
    document.querySelectorAll('.admin-sidebar .side-link').forEach(link => {
      const href = link.getAttribute('href');
      if (href && href.startsWith('#')) {
        const linkHash = href.slice(1).toLowerCase();
        link.classList.toggle('selected', linkHash === cleanHash || (cleanHash === 'overview' && linkHash === 'overview'));
      }
    });

    const welcomeEl = document.querySelector('.welcome');
    const statsGrid = document.querySelector('.stats-grid');
    const overviewStage = document.getElementById('tesselOverviewStage');
    const bottomBento = document.getElementById('tesselBottomBento');
    const topTitle = document.getElementById('adminTopTitle');

    const TITLES_MAP = {
      'overview': adminLang === 'ar' ? 'نظرة عامة' : 'Overview',
      'products-panel': adminLang === 'ar' ? 'إدارة العطور' : 'Fragrances',
      'brands-panel': adminLang === 'ar' ? 'إدارة البراندات' : 'Brands',
      'campaign': adminLang === 'ar' ? 'عطر اليوم والخصومات' : 'Daily Spotlight & Discounts',
      'homepage-panel': adminLang === 'ar' ? 'محرّر المتجر' : 'Store editor',
      'orders': adminLang === 'ar' ? 'إدارة الطلبات' : 'Orders',
      'customer-messages-panel': adminLang === 'ar' ? 'رسائل العملاء' : 'Customer Messages',
      'inventory-panel': adminLang === 'ar' ? 'إدارة المخزون' : 'Inventory',
      'sales-panel': adminLang === 'ar' ? 'تقارير المبيعات والأرباح' : 'Sales Analytics',
      'traffic-panel': adminLang === 'ar' ? 'تحليلات الزيارات' : 'Traffic Analytics'
    };
    if (topTitle) topTitle.textContent = TITLES_MAP[cleanHash] || (adminLang === 'ar' ? 'لوحة الإدارة' : 'Dashboard');

    if (cleanHash === 'overview') {
      if (welcomeEl) welcomeEl.style.display = '';
      if (statsGrid) statsGrid.style.display = '';
      if (overviewStage) overviewStage.style.display = '';
      if (bottomBento) bottomBento.style.display = '';
      ADMIN_PANEL_IDS.forEach(id => {
        const el = document.getElementById(id);
        if (el) el.style.display = overviewStage ? 'none' : (id === 'homepage-panel' ? 'none' : '');
      });
    } else {
      // In dedicated view (e.g. Sales Page, Orders, Products, Brands, Campaign, Inventory)
      if (welcomeEl) welcomeEl.style.display = 'none';
      if (statsGrid) statsGrid.style.display = 'none';
      if (overviewStage) overviewStage.style.display = 'none';
      if (bottomBento) bottomBento.style.display = 'none';
      ADMIN_PANEL_IDS.forEach(id => {
        const el = document.getElementById(id);
        if (el) {
          el.style.display = (id.toLowerCase() === cleanHash) ? 'block' : 'none';
        }
      });
      if (cleanHash === 'sales-panel') {
        calculateSalesAnalytics();
      } else if (cleanHash === 'traffic-panel') {
        calculateTrafficAnalytics();
      } else if (cleanHash === 'inventory-panel') {
        renderInventoryPanel();
      }
    }

    window.RoohAdminTessel?.onViewChange?.(cleanHash);
  }

  let adminDashboardInitialized = false;
  let adminRealtimeClient = null;
  let realtimePollTimer = null;
  let customerMsgRealtimeTimer = null;

  function showAdminAuthError(msg) {
    const errEl = $('#adminAuthError');
    if (!errEl) return;
    if (!msg) {
      errEl.hidden = true;
      errEl.textContent = '';
      return;
    }
    errEl.textContent = msg;
    errEl.hidden = false;
  }

  function getAuthReasonMessage(reason) {
    const isAr = adminLang === 'ar';
    if (reason === 'forbidden') {
      return isAr
        ? 'تم رفض الدخول: هذا الحساب لا يملك صلاحية الإدارة (role: admin).'
        : 'Access denied: this account does not have administrator permissions.';
    }
    if (reason === 'expired') {
      return isAr
        ? 'انتهت جلسة الإدارة. يرجى تسجيل الدخول مرة أخرى.'
        : 'Your admin session expired. Please sign in again.';
    }
    if (reason === 'network') {
      return isAr
        ? 'تعذر التحقق من الجلسة مع الخادم. تحقق من اتصال الإنترنت وسجل الدخول.'
        : 'Could not verify session with the server. Check connection and sign in.';
    }
    return '';
  }

  function setAdminMfaStep(mode = '', factors = []) {
    adminMfaMode = mode;
    $('#adminLoginForm').hidden = Boolean(mode);
    $('#adminMfaPanel').hidden = !mode;
    $('#adminMfaStart').hidden = mode !== 'setup';
    $('#adminMfaSetupDetails').hidden = mode !== 'enroll';
    $('#adminMfaForm').hidden = !['enroll', 'challenge'].includes(mode);
    $('#adminMfaChoice').hidden = factors.length < 2;
    const selector = $('#adminMfaFactor');
    selector.replaceChildren(...factors.map((factor, index) => new Option(
      factor.friendly_name || String(index + 1),
      factor.id
    )));
    $('#adminMfaCode').value = '';
    if (mode !== 'enroll') {
      adminMfaEnrollmentId = '';
      $('#adminMfaSecret').value = '';
      $('#adminMfaQr').removeAttribute('src');
      $('#adminMfaQr').hidden = true;
    }
    showAdminMfaError('');
    updateAuthGateLanguage();
    if (mode === 'challenge' || mode === 'enroll') $('#adminMfaCode').focus();
    else if (mode) $('#adminMfaTitle').focus();
  }

  function showAdminMfaError(message) {
    const output = $('#adminMfaError');
    output.textContent = message;
    output.hidden = !message;
  }

  function removeAdminSetupQuery() {
    const url = new URL(window.location.href);
    if (!url.searchParams.has('setup')) return;
    url.searchParams.delete('setup');
    window.history.replaceState(null, '', url);
  }

  function finishAdminSignIn(result) {
    if (result.requiresMfa) {
      setAdminMfaStep(result.mfaFactors.length ? 'challenge' : 'unsupported', result.mfaFactors);
    } else if (new URLSearchParams(window.location.search).get('setup') === 'mfa') {
      setAdminMfaStep('setup');
    } else {
      setAdminMfaStep();
      bootstrapAdminDashboard(result.user);
    }
  }

  function lockAdminDashboard(reason = '') {
    document.body.classList.remove('admin-authenticated');
    $('#adminMenuDialog')?.close();
    if (prodModal.classList.contains('open')) closeProductModal();
    setAdminMfaStep();
    adminDashboardInitialized = false;
    currentProducts = [];
    currentOrders = [];
    currentCustomers = [];
    currentCustomerMessages = [];
    selectedMessageOrderRef = null;
    customerMsgSending = false;
    ++customerMsgRequestVersion;
    ++orderPushVersion;
    orderPushRegistration = null;
    orderPushPublicKey = '';
    orderPushSubscription = null;
    orderPushCapabilities = { push: false, telegram: false };
    orderPushSettingsLoaded = false;
    orderAlertsTesting = false;
    orderAlertsTestResult = null;
    orderPushStatus = '';
    if ($('#orderPushBtn')) $('#orderPushBtn').disabled = true;
    if ($('#testOrderAlertsBtn')) $('#testOrderAlertsBtn').disabled = true;
    renderOrderPush();
    ++metaIntegrationVersion;
    metaIntegrationState = {
      loaded: false,
      enabled: false,
      pixelId: '',
      capiEnabled: false,
      whatsapp: false,
      metaError: false,
      waError: false,
    };
    clearTimeout(metaCatalogCopiedTimer);
    metaCatalogCopied = false;
    metaCatalogCopyManualHint = false;
    renderMetaIntegrationStatus();
    ++productRequestVersion;
    ++orderRequestVersion;
    ++trafficVersion;
    trafficRequest = null;
    serverTrafficEvents = null;
    inventoryDraftKey = '';
    inventoryQuantityDrafts.clear();

    if (realtimePollTimer) {
      clearInterval(realtimePollTimer);
      realtimePollTimer = null;
    }
    if (customerMsgRealtimeTimer) {
      clearTimeout(customerMsgRealtimeTimer);
      customerMsgRealtimeTimer = null;
    }
    if (adminRealtimeClient) {
      try { adminRealtimeClient.removeAllChannels?.(); } catch (_) {}
      adminRealtimeClient = null;
    }

    for (const selector of [
      '#productsTable', '#inventoryTable', '#ordersTable', '#customerMessagesTable', '#recentVisitorsBody',
      '#modalOrderItemsTable', '#modalOrderNumber', '#modalOrderDate', '#modalOrderName',
      '#modalOrderPhone', '#modalOrderAddress', '#modalOrderTotal', '#modalOrderWhatsAppState',
    ]) {
      const element = $(selector);
      if (element) element.textContent = '';
    }
    if (typeof resetCustomerMessagesUi === 'function') resetCustomerMessagesUi();
    $('#modalOrderWaBtn')?.removeAttribute('href');
    $('#productForm')?.reset();
    if ($('#adminUserEmail')) $('#adminUserEmail').textContent = adminLang === 'ar' ? 'مساحة الإدارة' : 'Admin';
    const passEl = $('#adminLoginPassword');
    if (passEl) {
      passEl.type = 'password';
      passEl.value = '';
    }
    $('#adminTogglePwVisibility')?.setAttribute('aria-pressed', 'false');

    document.querySelectorAll('.modal.open').forEach(m => m.classList.remove('open'));
    showAdminAuthError(getAuthReasonMessage(reason));
    syncAdminTesselState();
    $('#adminLoginEmail')?.focus();
  }

  function bootstrapAdminDashboard(verifiedUser) {
    document.body.classList.add('admin-authenticated');
    showAdminAuthError('');

    const userEmailEl = $('#adminUserEmail');
    if (userEmailEl && verifiedUser?.email) {
      userEmailEl.textContent = verifiedUser.email;
    }

    if (!adminDashboardInitialized) {
      adminDashboardInitialized = true;
      loadDeletedOrderIds();
      loadInventoryQuantityDrafts(verifiedUser.id);
      void initOrderPush();
      void loadMetaIntegrationStatus();
      populateCampaignInputs(readCampaignLocal());
      initStoreEditor();
      switchAdminView();
    }

    // Immediate Cache Render after Auth
    if (currentProducts.length) {
      renderProductsTable(currentProducts);
      renderInventoryPanel();
    }
    calculateSalesAnalytics('all');
    renderBrandsTable();
    populateBrandSelects();

    // Revalidate live data from Supabase with Admin Bearer Token
    loadCampaignFromSupa();
    loadOrders();
    loadProducts();
    loadBrandsFromSupa();
    loadCustomerMessagingData();
    startAdminRealtimeWhenReady();
    syncAdminTesselState();
  }

  // ── Realtime Setup via Supabase Client (Authenticated Only) ────────────────
  async function initAdminRealtime() {
    if (!window.supabase || !document.body.classList.contains('admin-authenticated')) return;
    if (adminRealtimeClient) return;
    try {
      const token = await getAdminHeaders().then(h => String(h.Authorization || '').replace(/^Bearer\s+/i, ''));
      if (!token || !document.body.classList.contains('admin-authenticated')) return;
      const supaClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        global: {
          headers: { Authorization: `Bearer ${token}` },
        },
      });
      supaClient.realtime?.setAuth?.(token);
      adminRealtimeClient = supaClient;
      supaClient.channel('admin-realtime-feed')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, payload => {
          const changedName = payload?.new?.name || payload?.old?.name;
          if (changedName === '__system_orders_meta__') {
            loadOrders();
            return;
          }
          loadProducts();
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => {
          loadOrders();
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'customer_messages' }, () => {
          if (customerMsgRealtimeTimer) clearTimeout(customerMsgRealtimeTimer);
          customerMsgRealtimeTimer = setTimeout(() => {
            customerMsgRealtimeTimer = null;
            void loadCustomerMessagingData();
          }, 250);
        })
        .subscribe();
    } catch (err) {
      console.warn('Realtime initialization error:', err);
    }
  }

  function startAdminRealtimeWhenReady() {
    if (window.supabase) {
      initAdminRealtime();
      return;
    }
    if (realtimePollTimer) clearInterval(realtimePollTimer);
    let tries = 0;
    realtimePollTimer = setInterval(() => {
      if (!document.body.classList.contains('admin-authenticated')) {
        clearInterval(realtimePollTimer);
        realtimePollTimer = null;
        return;
      }
      if (window.supabase) {
        clearInterval(realtimePollTimer);
        realtimePollTimer = null;
        initAdminRealtime();
      } else if (++tries > 12) {
        clearInterval(realtimePollTimer);
        realtimePollTimer = null;
      }
    }, 500);
  }

  window.addEventListener('hashchange', () => {
    if (document.body.classList.contains('admin-authenticated')) {
      switchAdminView();
      if (compactAdmin.matches) window.scrollTo(0, 0);
    }
  });

  function initAdminMenu() {
    const dialog = $('#adminMenuDialog');
    const toggle = $('#adminMenuToggle');
    const sidebar = $('.admin-sidebar');
    const securityLink = $('#adminSecuritySetup');
    if (!dialog || !toggle) return;

    function positionAdminMenu() {
      if (compactAdmin.matches) {
        dialog.append(sidebar);
        sidebar.append(securityLink);
      } else {
        dialog.close();
        dialog.before(sidebar);
        $('#adminTopLogoutBtn').before(securityLink);
      }
    }
    positionAdminMenu();
    compactAdmin.addEventListener('change', positionAdminMenu);
    toggle.addEventListener('click', () => {
      if (!compactAdmin.matches || !document.body.classList.contains('admin-authenticated') || dialog.open) return;
      dialog.showModal();
      toggle.setAttribute('aria-expanded', 'true');
      document.documentElement.classList.add('admin-menu-open');
    });
    dialog.addEventListener('click', event => {
      if (event.target === dialog || event.target.closest('a, .js-admin-logout')) dialog.close();
    });
    dialog.addEventListener('close', () => {
      toggle.setAttribute('aria-expanded', 'false');
      document.documentElement.classList.remove('admin-menu-open');
    });
  }
  initAdminMenu();

  // ── Auth Gate Event Wiring & Session Verification ──────────────────────────
  $('#adminMfaStart')?.addEventListener('click', async event => {
    const button = event.currentTarget;
    button.disabled = true;
    showAdminMfaError('');
    try {
      const enrollment = await adminAuth.enrollTotp();
      setAdminMfaStep('enroll');
      adminMfaEnrollmentId = enrollment.id;
      $('#adminMfaSecret').value = enrollment.secret;
      const svg = enrollment.qrCode.trim().replace(/^<\?xml[^?]*\?>\s*/i, '');
      if (/^<svg[\s>]/i.test(svg)) {
        const qr = $('#adminMfaQr');
        qr.src = 'data:image/svg+xml,' + encodeURIComponent(svg);
        qr.hidden = false;
      }
    } catch (err) {
      if (err?.code !== 'SESSION_CHANGED' && adminMfaMode === 'setup') {
        showAdminMfaError(adminLang === 'ar' ? 'تعذر بدء ربط تطبيق المصادقة. حاول مرة أخرى.' : 'Could not connect the authenticator app. Try again.');
      }
    } finally {
      button.disabled = false;
    }
  });

  $('#adminMfaForm')?.addEventListener('submit', async event => {
    event.preventDefault();
    const button = $('#adminMfaVerify');
    if (button.disabled) return;
    const code = $('#adminMfaCode').value.trim()
      .replace(/[٠-٩]/g, digit => String(digit.charCodeAt(0) - 0x660))
      .replace(/[۰-۹]/g, digit => String(digit.charCodeAt(0) - 0x6f0));
    const factorId = adminMfaEnrollmentId || $('#adminMfaFactor').value;
    showAdminMfaError('');
    button.disabled = true;
    try {
      const verified = await adminAuth.verifyTotp(factorId, code);
      removeAdminSetupQuery();
      finishAdminSignIn(verified);
    } catch (err) {
      if (err?.code === 'SESSION_CHANGED' || !adminMfaMode) return;
      const isAr = adminLang === 'ar';
      showAdminMfaError(err?.code === 'RATE_LIMITED'
        ? (isAr ? 'محاولات كثيرة. انتظر قليلًا وحاول مجددًا.' : 'Too many attempts. Wait and try again.')
        : (isAr ? 'تعذر تأكيد الكود. جرّب الكود الحالي من التطبيق.' : 'Could not verify the code. Try the current code from your app.'));
      $('#adminMfaCode').select();
    } finally {
      button.disabled = false;
    }
  });

  $('#adminMfaCancel')?.addEventListener('click', () => {
    removeAdminSetupQuery();
    void adminAuth?.signOut();
    lockAdminDashboard();
  });

  $('#adminTogglePwVisibility')?.addEventListener('click', () => {
    const passInput = $('#adminLoginPassword');
    const toggleBtn = $('#adminTogglePwVisibility');
    if (!passInput) return;
    const isHidden = passInput.type === 'password';
    passInput.type = isHidden ? 'text' : 'password';
    toggleBtn?.setAttribute('aria-pressed', String(isHidden));
  });

  $('#adminLoginForm')?.addEventListener('submit', async event => {
    event.preventDefault();
    const isAr = adminLang === 'ar';
    const emailInput = $('#adminLoginEmail');
    const passInput = $('#adminLoginPassword');
    const submitBtn = $('#adminLoginBtn');
    const btnText = $('#adminLoginBtnText');

    const email = (emailInput?.value || '').trim();
    const password = passInput?.value || '';

    if (!email || !password) {
      showAdminAuthError(isAr ? 'يرجى إدخال البريد الإلكتروني وكلمة المرور.' : 'Please enter your email and password.');
      return;
    }

    showAdminAuthError('');
    if (submitBtn) submitBtn.disabled = true;
    if (btnText) btnText.textContent = isAr ? 'جاري التحقق…' : 'Signing in…';

    try {
      const result = await adminAuth.signInWithPassword(email, password);
      if (passInput) passInput.value = '';
      finishAdminSignIn(result);
    } catch (err) {
      let msg;
      if (err?.code === 'NOT_ADMIN') {
        msg = getAuthReasonMessage('forbidden');
      } else if (err?.code === 'INVALID_CREDENTIALS') {
        msg = isAr ? 'البريد الإلكتروني أو كلمة المرور غير صحيحة.' : 'Invalid email or password.';
      } else if (err?.code === 'RATE_LIMITED') {
        msg = isAr ? 'محاولات كثيرة متتالية. انتظر قليلاً ثم أعد المحاولة.' : 'Too many attempts. Please wait and try again.';
      } else {
        msg = isAr ? 'تعذر تسجيل الدخول حالياً. تحقق من الاتصال أو البيانات.' : (err?.message || 'Sign-in failed.');
      }
      showAdminAuthError(msg);
    } finally {
      if (submitBtn) submitBtn.disabled = false;
      if (btnText) btnText.textContent = isAr ? 'تسجيل الدخول' : 'Sign In';
    }
  });

  $$('.js-admin-logout').forEach(btn => {
    btn.addEventListener('click', () => {
      void adminAuth?.signOut();
      lockAdminDashboard('');
    });
  });

  (async function initAdminAuthGate() {
    if (!adminAuth) {
      lockAdminDashboard('network');
      return;
    }
    const status = await adminAuth.restoreAndVerifySession();
    if (status?.reason === 'superseded') return;
    if ((status?.authenticated || status?.requiresMfa) && status.user) {
      finishAdminSignIn(status);
    } else {
      lockAdminDashboard(status?.reason === 'missing' ? '' : (status?.reason || ''));
    }
  })();
  // ── Traffic Analytics & Meta Integration Readiness ───────────────────

  function renderMetaIntegrationStatus() {
    const en = adminLang === 'en';
    const titleEl = $('#metaIntegrationTitle');
    const subEl = $('#metaIntegrationSub');
    const labelEl = $('#metaCatalogFeedLabel');
    const urlInput = $('#metaCatalogFeedUrl');
    const copyBtn = $('#copyMetaCatalogUrlBtn');
    const copyStatus = $('#metaCatalogCopyStatus');
    const pixelPill = $('#metaPixelStatusPill');
    const capiPill = $('#metaCapiStatusPill');
    const waPill = $('#metaWhatsappStatusPill');

    if (titleEl) titleEl.textContent = en ? 'Meta & WhatsApp Integration' : 'تكامل Meta وواتساب';
    if (subEl) {
      subEl.textContent = en
        ? 'Live readiness for Meta Pixel, Conversions API, WhatsApp, and Commerce catalog feed'
        : 'حالة ربط Pixel وConversions API وواتساب ورابط كتالوج المتجر';
    }
    if (labelEl) {
      labelEl.textContent = en ? 'Product Catalog Feed URL (Meta Commerce):' : 'رابط كتالوج المنتجات (Meta Commerce):';
    }
    if (urlInput) urlInput.value = META_CATALOG_FEED_URL;
    if (copyBtn) {
      copyBtn.textContent = metaCatalogCopied
        ? (en ? '✓ Copied' : '✓ تم النسخ')
        : (en ? 'Copy Catalog URL' : 'نسخ رابط الكتالوج');
    }
    if (copyStatus) {
      if (metaCatalogCopied) {
        copyStatus.textContent = en ? 'Catalog URL copied.' : 'تم نسخ رابط الكتالوج.';
        copyStatus.hidden = false;
      } else if (metaCatalogCopyManualHint) {
        copyStatus.textContent = en
          ? 'Press Ctrl+C to copy the selected URL.'
          : 'اضغط Ctrl+C لنسخ الرابط المحدد.';
        copyStatus.hidden = false;
      } else {
        copyStatus.textContent = '';
        copyStatus.hidden = true;
      }
    }

    const { loaded, enabled, pixelId, capiEnabled, whatsapp, metaError, waError } = metaIntegrationState;
    const setPill = (el, labelText, ready, hasError = false) => {
      if (!el) return;
      el.textContent = labelText;
      el.classList.toggle('is-ready', Boolean(loaded && !hasError && ready));
      el.classList.toggle('is-unconfigured', Boolean(loaded && (hasError || !ready)));
    };

    if (!loaded) {
      setPill(pixelPill, 'Meta Pixel: …', false);
      setPill(capiPill, 'Conversions API: …', false);
      setPill(waPill, 'WhatsApp Cloud API: …', false);
      return;
    }

    if (metaError) {
      setPill(pixelPill, en ? 'Meta Pixel: Unavailable' : 'Meta Pixel: تعذر الفحص', false, true);
      setPill(capiPill, en ? 'Conversions API: Unavailable' : 'Conversions API: تعذر الفحص', false, true);
    } else {
      setPill(
        pixelPill,
        enabled && pixelId
          ? (en ? `Meta Pixel: Active (${pixelId})` : `Meta Pixel: مفعّل (${pixelId})`)
          : (en ? 'Meta Pixel: Not configured' : 'Meta Pixel: غير مفعّل'),
        enabled && pixelId,
      );
      setPill(
        capiPill,
        capiEnabled
          ? (en ? 'Conversions API: Active' : 'Conversions API: مفعّل')
          : (en ? 'Conversions API: Not configured' : 'Conversions API: غير مفعّل'),
        capiEnabled,
      );
    }

    if (waError) {
      setPill(waPill, en ? 'WhatsApp Cloud API: Unavailable' : 'WhatsApp Cloud API: تعذر الفحص', false, true);
    } else {
      setPill(
        waPill,
        whatsapp
          ? (en ? 'WhatsApp Cloud API: Active' : 'WhatsApp Cloud API: مفعّل')
          : (en ? 'WhatsApp Cloud API: Optional (Not configured)' : 'WhatsApp Cloud API: اختياري (غير مفعّل)'),
        whatsapp,
      );
    }
  }

  async function loadMetaIntegrationStatus() {
    const version = ++metaIntegrationVersion;
    metaIntegrationState = {
      loaded: false,
      enabled: false,
      pixelId: '',
      capiEnabled: false,
      whatsapp: false,
      metaError: false,
      waError: false,
    };
    renderMetaIntegrationStatus();

    const makeOpts = () => (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? { signal: AbortSignal.timeout(5000) }
      : undefined);

    const [metaResult, waResult] = await Promise.allSettled([
      fetch('/api/commerce-events', makeOpts()),
      fetch('/api/order-notifications', makeOpts()),
    ]);
    if (version !== metaIntegrationVersion) return;

    const metaRes = metaResult.status === 'fulfilled' ? metaResult.value : null;
    const waRes = waResult.status === 'fulfilled' ? waResult.value : null;
    if (metaRes && !metaRes.ok) void metaRes.body?.cancel?.().catch(() => {});
    if (waRes && !waRes.ok) void waRes.body?.cancel?.().catch(() => {});

    const [metaData, waData] = await Promise.all([
      metaRes && metaRes.ok ? metaRes.json().catch(() => null) : Promise.resolve(null),
      waRes && waRes.ok ? waRes.json().catch(() => null) : Promise.resolve(null),
    ]);
    if (version !== metaIntegrationVersion) return;

    const metaError = !metaRes?.ok || !metaData || typeof metaData !== 'object';
    const waError = !waRes?.ok || !waData || typeof waData !== 'object';

    metaIntegrationState = {
      loaded: true,
      enabled: !metaError && Boolean(metaData.enabled && metaData.pixelId),
      pixelId: !metaError && typeof metaData.pixelId === 'string' ? metaData.pixelId.trim() : '',
      capiEnabled: !metaError && Boolean(metaData.capiEnabled),
      whatsapp: !waError && Boolean(waData.whatsapp),
      metaError,
      waError,
    };
    renderMetaIntegrationStatus();
  }

  $('#copyMetaCatalogUrlBtn')?.addEventListener('click', async () => {
    const feedInput = $('#metaCatalogFeedUrl');
    if (feedInput) {
      feedInput.value = META_CATALOG_FEED_URL;
      try { feedInput.select?.(); } catch (_) {}
    }
    let copied = false;
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(META_CATALOG_FEED_URL);
        copied = true;
      }
    } catch (_) {}
    if (!copied && typeof document?.execCommand === 'function') {
      try { copied = Boolean(document.execCommand('copy')); } catch (_) {}
    }
    clearTimeout(metaCatalogCopiedTimer);
    if (copied) {
      metaCatalogCopied = true;
      metaCatalogCopyManualHint = false;
      renderMetaIntegrationStatus();
      metaCatalogCopiedTimer = setTimeout(() => {
        metaCatalogCopied = false;
        renderMetaIntegrationStatus();
      }, 2200);
      window.RoohUtils?.showToast?.(
        adminLang === 'ar' ? 'تم نسخ رابط الكتالوج' : 'Catalog URL copied',
      );
      return;
    }

    metaCatalogCopied = false;
    metaCatalogCopyManualHint = true;
    renderMetaIntegrationStatus();
    if (feedInput) {
      try {
        feedInput.focus?.();
        feedInput.select?.();
      } catch (_) {}
    }
    metaCatalogCopiedTimer = setTimeout(() => {
      metaCatalogCopyManualHint = false;
      renderMetaIntegrationStatus();
    }, 4000);
    window.RoohUtils?.showToast?.(
      adminLang === 'ar' ? 'اضغط Ctrl+C لنسخ الرابط المحدد' : 'Press Ctrl+C to copy the selected URL',
    );
  });

  function loadTrafficAnalytics() {
    if (!document.body.classList.contains('admin-authenticated') || trafficRequest) return;
    const version = ++trafficVersion;
    const feedback = $('#trafficFeedback');
    const refresh = $('#refreshTrafficBtn');
    const exportBtn = $('#exportTrafficBtn');
    const updateFeedback = (ar, en, error = false) => {
      feedback.textContent = adminLang === 'ar' ? ar : en;
      feedback.classList.toggle('error', error);
    };
    updateFeedback('جاري تحميل بيانات الزيارات…', 'Loading visitor analytics…');
    refresh.disabled = true;
    exportBtn.disabled = true;
    refresh.classList.add('spinning');
    if (serverTrafficEvents === null) {
      $$('#trafficKpiGrid .kpi-value, #trafficBadge').forEach(element => { element.textContent = '—'; });
    }
    trafficRequest = (async () => {
      const events = [];
      const pageSize = 500;
      try {
        for (let offset = 0; ; ) {
          const rows = await supaFetch('traffic_events', {
            select: 'timestamp,event_type,session_id,path,product_id,product_name,product_price,items',
            filters: `&order=timestamp.desc,session_id.asc,event_type.asc&limit=${pageSize}&offset=${offset}`,
            reportPermissionError: true,
          });
          if (version !== trafficVersion) return;
          if (!Array.isArray(rows)) throw new Error('Invalid analytics response.');
          if (!rows.length) break;
          events.push(...rows);
          offset += rows.length;
        }
        serverTrafficEvents = events;
        calculateTrafficAnalytics();
        updateFeedback('', '');
      } catch (err) {
        if (version !== trafficVersion) return;
        console.warn('Traffic analytics request failed:', err);
        updateFeedback(
          serverTrafficEvents ? 'تعذر تحديث الزيارات. المعروض من آخر تحميل ناجح.' : 'تعذر تحميل بيانات الزيارات من الخادم.',
          serverTrafficEvents ? 'Could not refresh analytics. Showing the last successful load.' : 'Could not load analytics from the server.',
          true,
        );
      } finally {
        if (version === trafficVersion) {
          trafficRequest = null;
          refresh.disabled = false;
          exportBtn.disabled = serverTrafficEvents === null;
          refresh.classList.remove('spinning');
        }
      }
    })();
  }

  function filterEventsByRange(events, range) {
    const now = Date.now();
    const dayMs = 24 * 60 * 60 * 1000;

    if (range === 'today') {
      const todayStart = new Date().setHours(0, 0, 0, 0);
      return events.filter(e => new Date(e.timestamp).getTime() >= todayStart);
    } else if (range === 'week') {
      const weekStart = now - (7 * dayMs);
      return events.filter(e => new Date(e.timestamp).getTime() >= weekStart);
    } else if (range === 'month') {
      const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime();
      return events.filter(e => new Date(e.timestamp).getTime() >= monthStart);
    }
    return events;
  }

  function calculateTrafficAnalytics(range = trafficTimeRange) {
    trafficTimeRange = range;
    if (serverTrafficEvents === null) {
      loadTrafficAnalytics();
      return;
    }
    const filtered = filterEventsByRange(serverTrafficEvents, range);

    // Unique visitors by session_id
    const uniqueSessions = new Set(filtered.map(e => e.session_id)).size;

    // Event counts
    const pageViews = filtered.filter(e => e.event_type === 'page_view').length;
    const productViews = filtered.filter(e => e.event_type === 'product_view').length;
    const checkoutViews = filtered.filter(e => e.event_type === 'checkout_visit').length;
    const addToCarts = filtered.filter(e => e.event_type === 'add_to_cart').length;
    const ordersPlaced = filtered.filter(e => e.event_type === 'order_placed').length;

    // Conversion rate
    const conversionRate = uniqueSessions > 0 ? ((ordersPlaced / uniqueSessions) * 100).toFixed(2) : 0;

    // Render KPIs
    const kpiTotalViews = $('#kpiTotalViews');
    const kpiViewsSub = $('#kpiViewsSub');
    const kpiUniqueVisitors = $('#kpiUniqueVisitors');
    const kpiVisitorsSub = $('#kpiVisitorsSub');
    const kpiProductViews = $('#kpiProductViews');
    const kpiProductViewsSub = $('#kpiProductViewsSub');
    const kpiCheckoutViews = $('#kpiCheckoutViews');
    const kpiCheckoutSub = $('#kpiCheckoutSub');
    const kpiCompletedOrders = $('#kpiCompletedOrders');
    const kpiOrdersSub = $('#kpiOrdersSub');
    const kpiConversionRate = $('#kpiConversionRate');
    const kpiCrSub = $('#kpiCrSub');

    if (kpiTotalViews) kpiTotalViews.textContent = arabicNum(pageViews);
    if (kpiViewsSub) kpiViewsSub.textContent = 'مشاهدات الصفحات';
    if (kpiUniqueVisitors) kpiUniqueVisitors.textContent = arabicNum(uniqueSessions);
    if (kpiVisitorsSub) kpiVisitorsSub.textContent = 'جلسات فريدة';
    if (kpiProductViews) kpiProductViews.textContent = arabicNum(productViews);
    if (kpiProductViewsSub) kpiProductViewsSub.textContent = 'دخول لصفحات العطور';
    if (kpiCheckoutViews) kpiCheckoutViews.textContent = arabicNum(checkoutViews);
    if (kpiCheckoutSub) kpiCheckoutSub.textContent = 'وصلوا لل Checkout';
    if (kpiCompletedOrders) kpiCompletedOrders.textContent = arabicNum(ordersPlaced);
    if (kpiOrdersSub) kpiOrdersSub.textContent = 'تمت بنجاح';
    if (kpiConversionRate) kpiConversionRate.textContent = arabicNum(conversionRate) + '%';
    if (kpiCrSub) kpiCrSub.textContent = 'من زيارة لطلب';

    // Top Pages
    const pageMap = new Map();
    filtered.filter(e => e.event_type === 'page_view').forEach(e => {
      const path = e.path || '/';
      if (!pageMap.has(path)) {
        pageMap.set(path, { views: 0, sessions: new Set(), totalTime: 0, bounces: 0 });
      }
      const p = pageMap.get(path);
      p.views++;
      p.sessions.add(e.session_id);
    });

    // Calculate bounce rate (simplified: sessions with only 1 page view)
    const sessionPageCounts = new Map();
    filtered.filter(e => e.event_type === 'page_view').forEach(e => {
      const key = e.session_id;
      sessionPageCounts.set(key, (sessionPageCounts.get(key) || 0) + 1);
    });
    const bouncedSessions = Array.from(sessionPageCounts.values()).filter(c => c === 1).length;
    const totalSessionsForBounce = sessionPageCounts.size;
    const bounceRate = totalSessionsForBounce > 0 ? ((bouncedSessions / totalSessionsForBounce) * 100).toFixed(1) : 0;

    const sortedPages = Array.from(pageMap.entries())
      .sort((a, b) => b[1].views - a[1].views)
      .slice(0, 10);

    const topPagesBody = $('#topPagesBody');
    if (topPagesBody) {
      if (!sortedPages.length) {
        topPagesBody.innerHTML = `<tr><td colspan="5" class="empty-table">${adminLang === 'ar' ? 'لا توجد بيانات صفحات في هذه الفترة.' : 'No page data for this period.'}</td></tr>`;
      } else {
        topPagesBody.innerHTML = sortedPages.map(([path, data]) => {
          const pageBounce = totalSessionsForBounce > 0 ? ((data.sessions.size > 0 ? 0 : 0)) : 0;
          return `
            <tr role="row">
              <td role="cell"><code style="font-size:11px;">${escapeHtml(path)}</code></td>
              ${reportMetric('المشاهدات', 'Views', `<strong>${arabicNum(data.views)}</strong>`)}
              ${reportMetric('زوار فريدون', 'Unique visitors', arabicNum(data.sessions.size))}
              ${reportMetric('متوسط الوقت', 'Average time', '—')}
              ${reportMetric('معدل الارتداد', 'Bounce rate', `${arabicNum(bounceRate)}%`)}
            </tr>
          `;
        }).join('');
      }
    }

    // Top Products Traffic
    const productMap = new Map();
    filtered.filter(e => e.event_type === 'product_view').forEach(e => {
      const pid = e.product_id || 'unknown';
      const name = e.product_name || 'عطر غير معروف';
      const price = e.product_price || 0;
      if (!productMap.has(pid)) {
        productMap.set(pid, { name, views: 0, addToCarts: 0, orders: 0 });
      }
      productMap.get(pid).views++;
    });
    filtered.filter(e => e.event_type === 'add_to_cart').forEach(e => {
      const pid = e.product_id || 'unknown';
      if (productMap.has(pid)) {
        productMap.get(pid).addToCarts++;
      }
    });
    filtered.filter(e => e.event_type === 'order_placed').forEach(e => {
      if (e.items && Array.isArray(e.items)) {
        e.items.forEach(item => {
          const pid = item.id || 'unknown';
          if (productMap.has(pid)) {
            productMap.get(pid).orders++;
          }
        });
      }
    });

    const sortedProducts = Array.from(productMap.entries())
      .sort((a, b) => b[1].views - a[1].views)
      .slice(0, 10);

    const topProductsBody = $('#topProductsTrafficBody');
    if (topProductsBody) {
      if (!sortedProducts.length) {
        topProductsBody.innerHTML = `<tr><td colspan="4" class="empty-table">${adminLang === 'ar' ? 'لا توجد بيانات منتجات في هذه الفترة.' : 'No product data for this period.'}</td></tr>`;
      } else {
        topProductsBody.innerHTML = sortedProducts.map(([pid, data]) => {
          const cr = data.views > 0 ? ((data.orders / data.views) * 100).toFixed(1) : 0;
          return `
            <tr role="row">
              <td role="cell"><strong>${escapeHtml(data.name)}</strong></td>
              ${reportMetric('المشاهدات', 'Views', arabicNum(data.views))}
              ${reportMetric('إضافات للسلة', 'Added to bag', arabicNum(data.addToCarts))}
              ${reportMetric('معدل التحويل', 'Conversion rate', `${arabicNum(cr)}%`)}
            </tr>
          `;
        }).join('');
      }
    }

    // Recent Visitors (last 50 sessions with details)
    const sessionDetails = new Map();
    filtered.forEach(e => {
      const sid = e.session_id;
      if (!sessionDetails.has(sid)) {
        sessionDetails.set(sid, {
          lastSeen: e.timestamp,
          pages: new Set(),
          products: new Set(),
          checkoutVisit: false,
          orderPlaced: false
        });
      }
      const s = sessionDetails.get(sid);
      if (new Date(e.timestamp) > new Date(s.lastSeen)) s.lastSeen = e.timestamp;
      if (e.path) s.pages.add(e.path);
      if (e.product_name) s.products.add(e.product_name);
      if (e.event_type === 'checkout_visit') s.checkoutVisit = true;
      if (e.event_type === 'order_placed') s.orderPlaced = true;
    });

    const sortedVisitors = Array.from(sessionDetails.values())
      .sort((a, b) => new Date(b.lastSeen) - new Date(a.lastSeen))
      .slice(0, 50);

    const recentBody = $('#recentVisitorsBody');
    if (recentBody) {
      if (!sortedVisitors.length) {
        recentBody.innerHTML = `<tr><td colspan="5" class="empty-table">${adminLang === 'ar' ? 'لا توجد بيانات زوار في هذه الفترة.' : 'No visitor data for this period.'}</td></tr>`;
      } else {
        recentBody.innerHTML = sortedVisitors.map(data => {
          const time = new Date(data.lastSeen);
          const timeStr = `${String(time.getHours()).padStart(2,'0')}:${String(time.getMinutes()).padStart(2,'0')} ${String(time.getDate()).padStart(2,'0')}/${String(time.getMonth()+1).padStart(2,'0')}`;
          const pagesList = Array.from(data.pages).slice(0, 3).join(', ') || '—';
          const productsList = Array.from(data.products).slice(0, 3).join(', ') || '—';
          return `
            <tr role="row">
              <td role="cell"><bdi>${timeStr}</bdi></td>
              ${reportMetric('الصفحات', 'Pages', escapeHtml(pagesList))}
              ${reportMetric('العطور', 'Fragrances', escapeHtml(productsList))}
              ${reportMetric('وصل للدفع', 'Reached checkout', data.checkoutVisit ? '✓' : '—')}
              ${reportMetric('طلب', 'Placed an order', data.orderPlaced ? '✓' : '—')}
            </tr>
          `;
        }).join('');
      }
    }

    // Update traffic badge in sidebar
    const trafficBadge = $('#trafficBadge');
    if (trafficBadge) {
      trafficBadge.textContent = arabicNum(uniqueSessions);
    }
  }

  // Traffic Time Filter Buttons
  $('#trafficTimeFilters')?.querySelectorAll('.btn-time-filter').forEach(btn => {
    btn.addEventListener('click', () => {
      $('#trafficTimeFilters')?.querySelectorAll('.btn-time-filter').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      calculateTrafficAnalytics(btn.dataset.range);
    });
  });

  // Refresh Traffic Button
  $('#refreshTrafficBtn')?.addEventListener('click', loadTrafficAnalytics);

  // Export Traffic CSV
  $('#exportTrafficBtn')?.addEventListener('click', () => {
    if (!serverTrafficEvents) return;
    const filtered = filterEventsByRange(serverTrafficEvents, trafficTimeRange);
    if (!filtered.length) {
      window.RoohUtils?.showToast(adminLang === 'ar' ? 'لا توجد بيانات للتصدير' : 'No data to export');
      return;
    }
    const headers = ['Timestamp', 'Event Type', 'Session ID', 'Path', 'Product ID', 'Product Name', 'Product Price'];
    const rows = filtered.map(e => [
      e.timestamp,
      e.event_type,
      e.session_id,
      e.path,
      e.product_id || '',
      e.product_name || '',
      e.product_price || ''
    ]);
    const formatCsvCell = val => window.RoohUtils?.sanitizeCsvCell
      ? window.RoohUtils.sanitizeCsvCell(val)
      : `"${String(val ?? '').replace(/^(?:[\t\r]|[\x00-\x20]*[=+\-@])/, m => `'${m}`).replace(/"/g, '""')}"`;
    const csv = [headers.map(formatCsvCell).join(','), ...rows.map(r => r.map(formatCsvCell).join(','))].join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rooh-traffic-${trafficTimeRange}-${new Date().toISOString().slice(0,10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    window.RoohUtils?.showToast(adminLang === 'ar' ? 'تم تصدير ملف CSV' : 'CSV exported');
  });

  // ── 📦 نظام إدارة المخزون والمستودع التفاعلي وتتبع مصادر البضاعة ───────────

  function loadInventoryQuantityDrafts(userId) {
    inventoryQuantityDrafts.clear();
    inventoryDraftKey = `rooh-inventory-quantity:${userId}`;
    try {
      const entries = Object.entries(JSON.parse(sessionStorage.getItem(inventoryDraftKey) || '{}'));
      for (const [id, value] of entries) {
        if (typeof value === 'string') inventoryQuantityDrafts.set(id, value);
      }
    } catch (_) {}
  }

  function setInventoryQuantityDraft(id, value) {
    if (value === undefined) inventoryQuantityDrafts.delete(id);
    else inventoryQuantityDrafts.set(id, value);
    if (!inventoryDraftKey) return;
    try {
      if (inventoryQuantityDrafts.size) {
        sessionStorage.setItem(inventoryDraftKey, JSON.stringify(Object.fromEntries(inventoryQuantityDrafts)));
      } else {
        sessionStorage.removeItem(inventoryDraftKey);
      }
    } catch (_) {}
  }

  function rememberInventoryQuantity(input) {
    const value = input.value === input.dataset.savedQty ? undefined : input.value;
    setInventoryQuantityDraft(input.dataset.qtyId, value);
    const draftLabel = input.closest('td').querySelector('.inventory-quantity-draft');
    draftLabel.hidden = value === undefined;
  }

  function setInventorySaveStatus(ar, en, isError = false) {
    const status = $('#inventorySaveStatus');
    status.classList.toggle('error', isError);
    status.textContent = adminLang === 'ar' ? ar : en;
  }

  async function saveInventoryProduct(id, changes) {
    if (inventorySaving.has(id)) throw new Error('This product is already being saved.');
    inventorySaving.set(id, changes);
    try {
      const existing = await fetchProductRow(id);
      const body = { ...changes };
      const legacy = {};
      for (const field of ['supplier_source', 'stock_quantity']) {
        if (Object.hasOwn(changes, field) && !Object.hasOwn(existing, field)) {
          legacy[field] = body[field];
          delete body[field];
        }
      }
      const usesNotes = Object.keys(legacy).length > 0;
      if (usesNotes) body.notes = JSON.stringify({ ...productNotesObject(existing.notes), ...legacy });
      await saveProductRow(body, id, usesNotes ? unchangedProductNotes(existing.notes) : '');
      if (Object.hasOwn(changes, 'stock_quantity')) setInventoryQuantityDraft(id, undefined);
    } finally {
      inventorySaving.delete(id);
    }
  }

  async function applyInventoryChanges(ids, changes) {
    if (!ids.length) return;
    setInventorySaveStatus('جاري حفظ تعديلات المخزون…', 'Saving inventory changes…');
    const requests = ids.map(id => saveInventoryProduct(id, changes));
    renderInventoryPanel();
    const results = await Promise.allSettled(requests);
    const failures = results.filter(result => result.status === 'rejected');
    renderProductsTable();
    if (!failures.length) {
      setInventorySaveStatus('تم حفظ تعديلات المخزون ✓', 'Inventory changes saved ✓');
    } else {
      console.warn('Inventory changes not confirmed:', failures.map(result => result.reason));
      const savedCount = results.length - failures.length;
      setInventorySaveStatus(
        savedCount ? `اتحفظ ${arabicNum(savedCount)} من ${arabicNum(results.length)}. حدّث المخزون وحاول تاني.` : 'الخادم ما أكدش الحفظ. حدّث المخزون وحاول تاني.',
        savedCount ? `Saved ${savedCount} of ${results.length}. Refresh inventory and try again.` : 'The server did not confirm the save. Refresh inventory and try again.',
        true,
      );
    }
  }

  window.addEventListener('beforeunload', event => {
    if (inventorySaving.size) event.preventDefault();
  });

  function updateInventorySelectionBar() {
    const bar = $('#invSelectionBar');
    if (!bar) return;

    if (!selectedInvProductIds.size) {
      bar.style.display = 'none';
      return;
    }

    let selUnits = 0;
    let selSaleVal = 0;
    let selCostVal = 0;
    let selProfit = 0;
    let selCostedUnits = 0;

    selectedInvProductIds.forEach(id => {
      const p = currentProducts.find(item => String(item.id) === String(id));
      if (!p) return;
      const d = unpackProductDetails(p);
      const isAvail = p.in_stock !== false;
      const qty = d.stock_quantity !== '' && d.stock_quantity !== undefined ? parseInt(d.stock_quantity) : (isAvail ? 10 : 0);
      const { price: sellPrice } = window.RoohUtils.computeProductPrice(p, campaignRaw);
      const profit = window.RoohUtils.getPriceMargin(sellPrice, d.cost_price);

      selUnits += qty;
      selSaleVal += (qty * sellPrice);
      if (profit) {
        selCostVal += qty * Number(d.cost_price);
        selProfit += qty * profit.profit;
        selCostedUnits += qty;
      }
    });

    if ($('#selPerfumeCount')) $('#selPerfumeCount').textContent = arabicNum(selectedInvProductIds.size);
    if ($('#selUnitCount')) $('#selUnitCount').textContent = arabicNum(selUnits);
    if ($('#selTotalSale')) $('#selTotalSale').textContent = money(selSaleVal);
    if ($('#selTotalCost')) $('#selTotalCost').textContent = money(selCostVal);
    if ($('#selTotalProfit')) $('#selTotalProfit').textContent = selCostedUnits ? money(selProfit) : '—';

    bar.style.display = 'block';
  }

  function renderInventoryPanel() {
    const tableBody = $('#inventoryTable');
    if (!tableBody) return;

    const rawList = currentProducts.filter(p =>
      p.name !== '__system_announcements__' &&
      p.name !== '__system_brands__' &&
      p.name !== '__system_orders_meta__'
    );

    // Calculate Inventory Stats
    let totalUnits = 0;
    let inStockCount = 0;
    let lowStockCount = 0;
    let outOfStockCount = 0;
    let goodStockCount = 0;
    let totalValuation = 0;
    let totalCostValuation = 0;

    // 2-Sources breakdown counters
    let src1Units = 0, src1Count = 0, src1SaleVal = 0, src1CostVal = 0;
    let src2Units = 0, src2Count = 0, src2SaleVal = 0, src2CostVal = 0;

    rawList.forEach(p => {
      const d = unpackProductDetails(p);
      const isAvailable = p.in_stock !== false;
      const qtyRaw = d.stock_quantity !== '' && d.stock_quantity !== undefined ? parseInt(d.stock_quantity) : (isAvailable ? 10 : 0);
      const { price: priceVal } = window.RoohUtils.computeProductPrice(p, campaignRaw);
      const costVal = parseFloat(d.cost_price) || 0;
      const src = d.supplier_source || 'المصدر 1';

      if (isAvailable && qtyRaw > 0) {
        inStockCount++;
        totalUnits += qtyRaw;
        totalValuation += (qtyRaw * priceVal);
        totalCostValuation += (qtyRaw * costVal);

        if (qtyRaw <= 5) {
          lowStockCount++;
        } else {
          goodStockCount++;
        }
      } else {
        outOfStockCount++;
      }

      // Group by supplier source
      if (src === 'المصدر 2') {
        src2Count++;
        if (isAvailable && qtyRaw > 0) {
          src2Units += qtyRaw;
          src2SaleVal += (qtyRaw * priceVal);
          src2CostVal += (qtyRaw * costVal);
        }
      } else {
        src1Count++;
        if (isAvailable && qtyRaw > 0) {
          src1Units += qtyRaw;
          src1SaleVal += (qtyRaw * priceVal);
          src1CostVal += (qtyRaw * costVal);
        }
      }
    });

    const totalProfit = Math.max(0, totalValuation - totalCostValuation);
    const src1Profit = Math.max(0, src1SaleVal - src1CostVal);
    const src2Profit = Math.max(0, src2SaleVal - src2CostVal);

    // Update KPI cards
    if ($('#invTotalUnits')) $('#invTotalUnits').textContent = arabicNum(totalUnits);
    if ($('#invInStockCount')) $('#invInStockCount').textContent = arabicNum(inStockCount);
    if ($('#invLowStockCount')) $('#invLowStockCount').textContent = arabicNum(lowStockCount);
    if ($('#invOutOfStockCount')) $('#invOutOfStockCount').textContent = arabicNum(outOfStockCount);
    if ($('#invTotalValuation')) $('#invTotalValuation').textContent = money(totalValuation);
    if ($('#invTotalCostValuation')) $('#invTotalCostValuation').textContent = money(totalCostValuation);
    if ($('#invTotalExpectedProfit')) $('#invTotalExpectedProfit').textContent = '+' + money(totalProfit);

    // Update Two Sources Comparison Cards
    if ($('#src1SaleVal')) $('#src1SaleVal').textContent = money(src1SaleVal);
    if ($('#src1CostVal')) $('#src1CostVal').textContent = money(src1CostVal);
    if ($('#src1ProfitVal')) $('#src1ProfitVal').textContent = '+' + money(src1Profit);
    if ($('#src1Units')) $('#src1Units').textContent = arabicNum(src1Units) + ' ' + (adminLang === 'ar' ? 'قطعة' : 'pcs');
    if ($('#src1PerfumeCount')) $('#src1PerfumeCount').textContent = arabicNum(src1Count) + ' ' + (adminLang === 'ar' ? 'عطر' : 'perfumes');

    if ($('#src2SaleVal')) $('#src2SaleVal').textContent = money(src2SaleVal);
    if ($('#src2CostVal')) $('#src2CostVal').textContent = money(src2CostVal);
    if ($('#src2ProfitVal')) $('#src2ProfitVal').textContent = '+' + money(src2Profit);
    if ($('#src2Units')) $('#src2Units').textContent = arabicNum(src2Units) + ' ' + (adminLang === 'ar' ? 'قطعة' : 'pcs');
    if ($('#src2PerfumeCount')) $('#src2PerfumeCount').textContent = arabicNum(src2Count) + ' ' + (adminLang === 'ar' ? 'عطر' : 'perfumes');

    // Update badge in sidebar
    const invBadge = $('#inventoryBadge');
    if (invBadge) {
      const alertCount = lowStockCount + outOfStockCount;
      invBadge.textContent = arabicNum(alertCount || rawList.length);
      if (alertCount > 0) {
        invBadge.style.background = '#f59e0b';
        invBadge.style.color = '#fff';
      } else {
        invBadge.style.background = '';
        invBadge.style.color = '';
      }
    }

    // Filter counts
    if ($('#invFilterAllCount')) $('#invFilterAllCount').textContent = arabicNum(rawList.length);
    if ($('#invFilterSrc1Count')) $('#invFilterSrc1Count').textContent = arabicNum(src1Count);
    if ($('#invFilterSrc2Count')) $('#invFilterSrc2Count').textContent = arabicNum(src2Count);
    if ($('#invFilterLowCount')) $('#invFilterLowCount').textContent = arabicNum(lowStockCount);
    if ($('#invFilterOutCount')) $('#invFilterOutCount').textContent = arabicNum(outOfStockCount);
    if ($('#invFilterGoodCount')) $('#invFilterGoodCount').textContent = arabicNum(goodStockCount);

    // Low stock alert banner
    const alertBox = $('#inventoryAlertBox');
    if (alertBox) {
      if (lowStockCount > 0 || outOfStockCount > 0) {
        alertBox.style.display = 'flex';
        const alertMsg = adminLang === 'ar'
          ? `يوجد ${arabicNum(lowStockCount)} عطر أوشك على النفاد (أقل من 5 قطع) و ${arabicNum(outOfStockCount)} عطر نفد تماماً من المخزن.`
          : `There are ${lowStockCount} items low on stock (≤5 pcs) and ${outOfStockCount} out of stock.`;
        if ($('#inventoryAlertText')) $('#inventoryAlertText').textContent = alertMsg;
      } else {
        alertBox.style.display = 'none';
      }
    }

    // Filter items for table display
    const q = (inventorySearch || '').trim().toLowerCase();
    let filtered = rawList.filter(p => {
      const d = unpackProductDetails(p);
      const isAvail = p.in_stock !== false;
      const qty = d.stock_quantity !== '' && d.stock_quantity !== undefined ? parseInt(d.stock_quantity) : (isAvail ? 10 : 0);
      const src = d.supplier_source || 'المصدر 1';

      // Status & Source filters
      if (inventoryFilter === 'low' && !(isAvail && qty > 0 && qty <= 5)) return false;
      if (inventoryFilter === 'out' && !(!isAvail || qty === 0)) return false;
      if (inventoryFilter === 'instock' && !(isAvail && qty > 5)) return false;
      if (inventoryFilter === 'source1' && src !== 'المصدر 1') return false;
      if (inventoryFilter === 'source2' && src !== 'المصدر 2') return false;

      // Search filter
      if (q) {
        const nameMatch = (p.name || '').toLowerCase().includes(q);
        const latinMatch = (p.latin || '').toLowerCase().includes(q);
        const brandMatch = (d.brand || '').toLowerCase().includes(q);
        const catMatch = (p.category || '').toLowerCase().includes(q);
        const srcMatch = src.toLowerCase().includes(q);
        if (!nameMatch && !latinMatch && !brandMatch && !catMatch && !srcMatch) return false;
      }
      return true;
    });

    if (!filtered.length) {
      tableBody.innerHTML = `<tr><td colspan="9" class="empty-table">${adminLang === 'ar' ? 'لا توجد عطور تطابق معايير الفلترة المحددة' : 'No items match the selected filter'}</td></tr>`;
      updateInventorySelectionBar();
      return;
    }

    // Header checkbox sync
    const selectAllBox = $('#invSelectAll');
    if (selectAllBox) {
      const allFilteredSelected = filtered.every(p => selectedInvProductIds.has(String(p.id)));
      selectAllBox.checked = filtered.length > 0 && allFilteredSelected;
    }

    tableBody.innerHTML = filtered.map(p => {
      const d = unpackProductDetails(p);
      const id = String(p.id);
      const pending = inventorySaving.get(id);
      const disabled = pending ? 'disabled' : '';
      const isAvail = p.in_stock !== false;
      const qty = d.stock_quantity !== '' && d.stock_quantity !== undefined ? parseInt(d.stock_quantity) : (isAvail ? 10 : 0);
      const draftQty = inventoryQuantityDrafts.get(id) ?? qty;
      const { price: sellPrice, selectedSize } = window.RoohUtils.computeProductPrice(p, campaignRaw);
      const costPrice = d.cost_price;
      const margin = window.RoohUtils.getPriceMargin(sellPrice, costPrice);
      const src = pending?.supplier_source ?? d.supplier_source;
      const img = p.image_url || 'assets/branding/2.svg';
      const bObj = findBrandObject(p.brand || d.brand);
      const brand = bObj ? (adminLang === 'ar' ? bObj.ar : bObj.en) : (p.brand || d.brand || 'رُوح');
      const isChecked = selectedInvProductIds.has(String(p.id));

      // Stock status calculations
      let statusClass = 'good';
      let statusLabel = adminLang === 'ar' ? 'وفرة كافية' : 'In Stock';
      let barPct = Math.min(100, Math.max(8, (qty / 20) * 100));

      if (!isAvail || qty === 0) {
        statusClass = 'out';
        statusLabel = adminLang === 'ar' ? 'نفد من المخزن' : 'Out of Stock';
        barPct = 0;
      } else if (qty <= 5) {
        statusClass = 'low';
        statusLabel = adminLang === 'ar' ? 'أوشك على النفاد ⚠️' : 'Low Stock ⚠️';
        barPct = Math.max(12, (qty / 10) * 100);
      }

      return `
        <tr role="row" data-inv-id="${escapeHtml(p.id)}" class="${isChecked ? 'inv-selected-row' : ''}">
          <td class="admin-stock-check" role="cell" style="text-align:center;">
            <input type="checkbox" class="inv-row-check" data-check-id="${escapeHtml(p.id)}" ${isChecked ? 'checked' : ''} aria-label="تحديد هذا العطر">
          </td>
          <td class="admin-stock-photo" role="cell">
            <img src="${escapeHtml(safeMediaUrl(img, 'assets/branding/2.svg'))}" alt="${escapeHtml(p.name)}" class="table-thumb" style="width:48px;height:48px;object-fit:contain;background:var(--surface);border-radius:8px;padding:3px;border:1px solid var(--line);">
          </td>
          <td class="admin-stock-title" role="cell">
            <strong style="display:block;font-size:13.5px;color:var(--ink);">${escapeHtml(p.name)}</strong>
            ${p.latin ? `<span style="font-size:11px;color:var(--muted);display:block;">${escapeHtml(p.latin)}</span>` : ''}
            <span class="brand-pill" style="font-size:10.5px;padding:2px 8px;border-radius:12px;background:rgba(75,90,60,0.08);color:var(--color-secondary);">${escapeHtml(brand)}</span>
          </td>
          <td class="admin-stock-source" role="cell">
            <select class="inv-source-select" data-source-id="${escapeHtml(p.id)}" title="تغيير مصدر هذا العطر" ${disabled}>
              <option value="المصدر 1" ${src === 'المصدر 1' ? 'selected' : ''}>🏢 المصدر 1</option>
              <option value="المصدر 2" ${src === 'المصدر 2' ? 'selected' : ''}>🏢 المصدر 2</option>
            </select>
          </td>
          <td class="admin-stock-prices" role="cell">
            <div style="font-weight:700;color:var(--ink);">${money(sellPrice)}</div>
            ${selectedSize ? `<bdi class="admin-price-size">${escapeHtml(selectedSize)}</bdi>` : ''}
            ${margin ? `<div class="admin-product-cost ${margin.profit < 0 ? 'is-loss' : ''}">${adminLang === 'ar' ? 'التكلفة' : 'Cost'} ${money(costPrice)} · ${adminLang === 'ar' ? 'الربح' : 'Profit'} ${money(margin.profit)}</div>` : ''}
          </td>
          <td class="admin-stock-level" role="cell">
            <div class="stock-level-bar-wrap">
              <div class="stock-level-text ${statusClass}">
                <span>${statusLabel}</span>
                <span>${arabicNum(qty)} ${adminLang === 'ar' ? 'قطعة' : 'pcs'}</span>
              </div>
              <div class="stock-level-bar">
                <div class="stock-level-fill ${statusClass}" style="width:${barPct}%;"></div>
              </div>
            </div>
          </td>
          <td class="admin-stock-availability" role="cell">
            <button type="button" class="btn-stock-toggle ${isAvail ? 'in-stock' : 'out-of-stock'}" data-stock-toggle="${escapeHtml(p.id)}" title="${isAvail ? 'انقر لجعله غير متوفر' : 'انقر لجعله متوفر بالمخزن'}" ${disabled}>
              <span>${isAvail ? '● متوفر' : '○ نفد'}</span>
            </button>
          </td>
          <td class="admin-stock-quantity" role="cell">
            <div class="stock-qty-stepper">
              <button type="button" class="stock-step-btn" data-step="-1" aria-label="${adminLang === 'ar' ? 'تقليل الكمية' : 'Decrease quantity'}" ${disabled}>−</button>
              <input type="number" class="stock-qty-input" data-qty-id="${escapeHtml(p.id)}" data-saved-qty="${escapeHtml(qty)}" value="${escapeHtml(draftQty)}" min="0" step="1" inputmode="numeric" aria-label="${adminLang === 'ar' ? 'كمية المخزون' : 'Stock quantity'}" required ${disabled}>
              <button type="button" class="stock-step-btn" data-step="1" aria-label="${adminLang === 'ar' ? 'زيادة الكمية' : 'Increase quantity'}" ${disabled}>+</button>
            </div>
            <small class="inventory-quantity-draft" ${String(draftQty) === String(qty) ? 'hidden' : ''}>${adminLang === 'ar' ? 'مسودة · اضغط حفظ' : 'Draft · Click Save'}</small>
          </td>
          <td class="admin-card-actions" role="cell">
            <div class="action-btns">
              <button type="button" class="btn-stock-save" data-save-stock="${escapeHtml(p.id)}" title="${adminLang === 'ar' ? 'حفظ الكمية فوراً' : 'Save Quantity'}" ${disabled}>${pending ? (adminLang === 'ar' ? 'جاري الحفظ…' : 'Saving…') : (adminLang === 'ar' ? '💾 حفظ' : '💾 Save')}</button>
              <button type="button" class="btn-action" data-edit="${escapeHtml(p.id)}" aria-label="${adminLang === 'ar' ? 'تعديل كافة تفاصيل العطر' : 'Edit Perfume'}" ${disabled}><span aria-hidden="true">✏️</span><span class="admin-mobile-action-label"> ${adminLang === 'ar' ? 'تعديل العطر' : 'Edit fragrance'}</span></button>
            </div>
          </td>
        </tr>
      `;
    }).join('');

    updateInventorySelectionBar();
    syncAdminTesselState();
  }

  // Inventory Event Handlers
  $('#inventorySearchInput')?.addEventListener('input', e => {
    inventorySearch = e.target.value;
    renderInventoryPanel();
  });

  $('#inventory-panel')?.querySelectorAll('.inv-chip').forEach(chip => {
    chip.addEventListener('click', () => {
      $('#inventory-panel').querySelectorAll('.inv-chip').forEach(c => c.classList.remove('active'));
      chip.classList.add('active');
      inventoryFilter = chip.dataset.invFilter || 'all';
      renderInventoryPanel();
    });
  });

  // Source card quick filter buttons
  document.querySelectorAll('[data-source-filter]').forEach(btn => {
    btn.addEventListener('click', () => {
      const src = btn.dataset.sourceFilter;
      inventoryFilter = src;
      $('#inventory-panel')?.querySelectorAll('.inv-chip').forEach(c => {
        c.classList.toggle('active', c.dataset.invFilter === src);
      });
      renderInventoryPanel();
    });
  });

  $('#btnFilterLowStock')?.addEventListener('click', () => {
    $('#inventory-panel')?.querySelectorAll('.inv-chip').forEach(c => {
      c.classList.toggle('active', c.dataset.invFilter === 'low');
    });
    inventoryFilter = 'low';
    renderInventoryPanel();
  });

  $('#refreshInventoryBtn')?.addEventListener('click', () => {
    void loadProducts();
  });

  // Select all checkbox
  $('#invSelectAll')?.addEventListener('change', e => {
    const isChecked = e.target.checked;
    const rawList = currentProducts.filter(p =>
      p.name !== '__system_announcements__' &&
      p.name !== '__system_brands__' &&
      p.name !== '__system_orders_meta__'
    );
    const q = (inventorySearch || '').trim().toLowerCase();
    const visibleList = rawList.filter(p => {
      const d = unpackProductDetails(p);
      const isAvail = p.in_stock !== false;
      const qty = d.stock_quantity !== '' && d.stock_quantity !== undefined ? parseInt(d.stock_quantity) : (isAvail ? 10 : 0);
      const src = d.supplier_source || 'المصدر 1';
      if (inventoryFilter === 'low' && !(isAvail && qty > 0 && qty <= 5)) return false;
      if (inventoryFilter === 'out' && !(!isAvail || qty === 0)) return false;
      if (inventoryFilter === 'instock' && !(isAvail && qty > 5)) return false;
      if (inventoryFilter === 'source1' && src !== 'المصدر 1') return false;
      if (inventoryFilter === 'source2' && src !== 'المصدر 2') return false;
      if (q) {
        const nameMatch = (p.name || '').toLowerCase().includes(q);
        const latinMatch = (p.latin || '').toLowerCase().includes(q);
        const brandMatch = (d.brand || '').toLowerCase().includes(q);
        const catMatch = (p.category || '').toLowerCase().includes(q);
        const srcMatch = src.toLowerCase().includes(q);
        if (!nameMatch && !latinMatch && !brandMatch && !catMatch && !srcMatch) return false;
      }
      return true;
    });

    if (isChecked) {
      visibleList.forEach(p => selectedInvProductIds.add(String(p.id)));
    } else {
      visibleList.forEach(p => selectedInvProductIds.delete(String(p.id)));
    }
    renderInventoryPanel();
  });

  // Table change events: row checkbox & source dropdown
  $('#inventoryTable')?.addEventListener('change', async e => {
    // Row Checkbox
    const check = e.target.closest('.inv-row-check');
    if (check) {
      const id = String(check.dataset.checkId);
      if (check.checked) {
        selectedInvProductIds.add(id);
      } else {
        selectedInvProductIds.delete(id);
      }
      const tr = check.closest('tr');
      if (tr) tr.classList.toggle('inv-selected-row', check.checked);
      updateInventorySelectionBar();

      // Check header checkbox state
      const selectAllBox = $('#invSelectAll');
      if (selectAllBox) {
        const allChecks = document.querySelectorAll('.inv-row-check');
        selectAllBox.checked = allChecks.length > 0 && Array.from(allChecks).every(c => c.checked);
      }
      return;
    }

    // Source Selector
    const srcSelect = e.target.closest('.inv-source-select');
    if (srcSelect) {
      await applyInventoryChanges([srcSelect.dataset.sourceId], { supplier_source: srcSelect.value });
    }
  });

  for (const [button, source] of [['#bulkSetSource1', 'المصدر 1'], ['#bulkSetSource2', 'المصدر 2']]) {
    $(button)?.addEventListener('click', async () => {
      await applyInventoryChanges([...selectedInvProductIds], { supplier_source: source });
    });
  }

  $('#inventoryTable')?.addEventListener('input', event => {
    const input = event.target.closest('[data-qty-id]');
    if (input) rememberInventoryQuantity(input);
  });

  // Bulk clear selection
  $('#bulkClearSelection')?.addEventListener('click', () => {
    selectedInvProductIds.clear();
    const selectAllBox = $('#invSelectAll');
    if (selectAllBox) selectAllBox.checked = false;
    document.querySelectorAll('.inv-row-check').forEach(c => c.checked = false);
    document.querySelectorAll('.inv-selected-row').forEach(r => r.classList.remove('inv-selected-row'));
    updateInventorySelectionBar();
    syncAdminTesselState();
  });

  // Export Inventory CSV
  $('#exportInventoryBtn')?.addEventListener('click', () => {
    const rawList = currentProducts.filter(p =>
      p.name !== '__system_announcements__' &&
      p.name !== '__system_brands__' &&
      p.name !== '__system_orders_meta__'
    );
    if (!rawList.length) {
      window.RoohUtils?.showToast(adminLang === 'ar' ? 'لا توجد بيانات بالمخزون للتصدير' : 'No inventory data to export');
      return;
    }
    const headers = ['ID', 'Name', 'Latin Name', 'Brand', 'Category', 'Source', 'Price', 'Sale Price', 'Cost Price', 'In Stock', 'Stock Quantity', 'Stock Valuation'];
    const rows = rawList.map(p => {
      const d = unpackProductDetails(p);
      const isAvail = p.in_stock !== false;
      const qty = d.stock_quantity !== '' && d.stock_quantity !== undefined ? parseInt(d.stock_quantity) : (isAvail ? 10 : 0);
      const pricing = window.RoohUtils.computeProductPrice(p, campaignRaw);
      return [
        p.id,
        p.name || '',
        p.latin || '',
        d.brand || '',
        p.category || '',
        d.supplier_source || 'المصدر 1',
        pricing.originalPrice,
        pricing.hasDiscount ? pricing.price : '',
        d.cost_price,
        isAvail ? 'Yes' : 'No',
        qty,
        (qty * pricing.price)
      ];
    });
    const formatCsvCell = val => window.RoohUtils?.sanitizeCsvCell
      ? window.RoohUtils.sanitizeCsvCell(val)
      : `"${String(val ?? '').replace(/^(?:[\t\r]|[\x00-\x20]*[=+\-@])/, m => `'${m}`).replace(/"/g, '""')}"`;
    const csv = [headers.map(formatCsvCell).join(','), ...rows.map(r => r.map(formatCsvCell).join(','))].join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rooh-inventory-stock-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    window.RoohUtils?.showToast(adminLang === 'ar' ? 'تم تصدير كشف جرد المخزون بنجاح' : 'Inventory CSV exported successfully');
  });

  // Table actions: stepper, toggle, save
  $('#inventoryTable')?.addEventListener('click', async e => {
    const editBtn = e.target.closest('[data-edit]');
    if (editBtn) {
      const product = currentProducts.find(item => String(item.id) === editBtn.dataset.edit);
      if (product) openProductModal(product);
      return;
    }

    // Stepper + or -
    const stepBtn = e.target.closest('[data-step]');
    if (stepBtn) {
      const step = parseInt(stepBtn.dataset.step) || 0;
      const inp = stepBtn.closest('tr').querySelector('[data-qty-id]');
      if (inp) {
        let cur = parseInt(inp.value) || 0;
        cur = Math.max(0, cur + step);
        inp.value = cur;
        rememberInventoryQuantity(inp);
      }
      return;
    }

    // In Stock toggle button
    const toggleBtn = e.target.closest('[data-stock-toggle]');
    if (toggleBtn) {
      const id = toggleBtn.dataset.stockToggle;
      const targetProduct = currentProducts.find(p => String(p.id) === String(id));
      if (!targetProduct) return;
      const newInStock = targetProduct.in_stock === false;
      const quantity = unpackProductDetails(targetProduct).stock_quantity;
      if (newInStock && quantity !== '' && Number(quantity) === 0) {
        setInventorySaveStatus('اكتب كمية أكبر من صفر واحفظها عشان العطر يبقى متوفر.', 'Save a quantity above zero to make this product available.', true);
        return;
      }
      await applyInventoryChanges([id], { in_stock: newInStock });
      return;
    }

    // Save Stock Quantity
    const saveBtn = e.target.closest('[data-save-stock]');
    if (saveBtn) {
      const input = saveBtn.closest('tr').querySelector('[data-qty-id]');
      const quantity = input.valueAsNumber;
      if (!input.checkValidity() || !Number.isSafeInteger(quantity)) {
        setInventorySaveStatus('اكتب كمية صحيحة من صفر أو أكبر.', 'Enter a whole number of zero or more.', true);
        input.reportValidity();
        return;
      }
      rememberInventoryQuantity(input);
      await applyInventoryChanges([saveBtn.dataset.saveStock], { stock_quantity: quantity, in_stock: quantity > 0 });
    }
  });

  // ── 💬 Customer Messages & Push Controller ───────────────────────────────
  function replaceDomChildren(container, items) {
    if (!container) return;
    if (typeof container.replaceChildren === 'function') {
      container.replaceChildren(...items);
      return;
    }
    container.textContent = '';
    items.forEach(item => container.appendChild?.(item));
  }

  function createDomEl(tag, className, textContent) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (textContent !== undefined) el.textContent = String(textContent ?? '');
    return el;
  }

  function findCustomerById(userId) {
    if (!userId) return null;
    return currentCustomers.find(c => String(c.id) === String(userId)) || null;
  }

  function setCustomerMsgStatus(text, isError = false) {
    const statusEl = $('#customerMsgStatus');
    if (!statusEl) return;
    statusEl.classList.toggle('error', Boolean(isError));
    statusEl.textContent = text ? String(text) : '';
  }

  function renderCustomerOrderRefBadge() {
    const badgeEl = $('#customerOrderRefBadge');
    const textEl = $('#customerOrderRefText');
    const isBroadcast = Boolean($('#customerMsgBroadcast')?.checked);
    if (!badgeEl || !textEl) return;

    if (!isBroadcast && selectedMessageOrderRef?.id) {
      const refLabel = selectedMessageOrderRef.order_number || selectedMessageOrderRef.id;
      textEl.textContent = adminLang === 'ar'
        ? `مرتبط بالطلب: #${refLabel}`
        : `Linked to order: #${refLabel}`;
      badgeEl.hidden = false;
    } else {
      textEl.textContent = '';
      badgeEl.hidden = true;
    }
  }

  function renderCustomerRecipientMeta() {
    const metaEl = $('#customerRecipientMeta');
    if (!metaEl) return;
    const isBroadcast = Boolean($('#customerMsgBroadcast')?.checked);
    if (isBroadcast) {
      metaEl.textContent = adminLang === 'ar'
        ? `سيتم الإرسال إلى ${arabicNum(currentCustomers.length)} عميل مسجّل.`
        : `This message will be sent to ${currentCustomers.length} registered customer(s).`;
      metaEl.hidden = false;
      return;
    }
    const selectedId = $('#customerRecipientSelect')?.value || '';
    const customer = findCustomerById(selectedId);
    if (!customer) {
      metaEl.textContent = '';
      metaEl.hidden = true;
      return;
    }
    const ordersCount = arabicNum(customer.order_count || 0);
    const unreadCount = arabicNum(customer.unread_count || 0);
    metaEl.textContent = adminLang === 'ar'
      ? `${customer.email || customer.id} · ${ordersCount} طلبات · ${unreadCount} غير مقروءة`
      : `${customer.email || customer.id} · ${ordersCount} orders · ${unreadCount} unread`;
    metaEl.hidden = false;
  }

  function renderCustomerRecipientSelect(preferredUserId = '') {
    const selectEl = $('#customerRecipientSelect');
    if (!selectEl) return;
    const currentSelection = preferredUserId || selectEl.value || selectedMessageOrderRef?.user_id || '';
    const query = $('#customerSearchInput')?.value || '';
    const filtered = window.RoohAdminMessaging?.filterCustomers
      ? window.RoohAdminMessaging.filterCustomers(currentCustomers, query)
      : currentCustomers;

    const placeholderOpt = createDomEl(
      'option',
      '',
      adminLang === 'ar' ? '— اختر عميلاً مسجلاً —' : '— Select a registered customer —'
    );
    placeholderOpt.value = '';

    const options = [placeholderOpt];
    let hasCurrentInOptions = false;
    for (const customer of filtered) {
      if (!customer?.id) continue;
      if (String(customer.id) === String(currentSelection)) hasCurrentInOptions = true;
      const opt = document.createElement('option');
      opt.value = String(customer.id);
      const displayName = customer.full_name ? `${customer.full_name} (${customer.email || customer.id})` : (customer.email || customer.id);
      const orderLabel = adminLang === 'ar'
        ? `${arabicNum(customer.order_count || 0)} طلبات`
        : `${customer.order_count || 0} orders`;
      opt.textContent = `${displayName} · ${orderLabel}`;
      options.push(opt);
    }

    if (currentSelection && !hasCurrentInOptions) {
      const known = findCustomerById(currentSelection);
      const opt = document.createElement('option');
      opt.value = String(currentSelection);
      const fallbackLabel = known
        ? (known.full_name ? `${known.full_name} (${known.email || known.id})` : (known.email || known.id))
        : (selectedMessageOrderRef?.customer_name
          ? `${selectedMessageOrderRef.customer_name} (${currentSelection})`
          : String(currentSelection));
      opt.textContent = fallbackLabel;
      options.push(opt);
    }

    replaceDomChildren(selectEl, options);
    selectEl.value = currentSelection;
    renderCustomerRecipientMeta();
  }

  function syncCustomerComposerMode() {
    const isBroadcast = Boolean($('#customerMsgBroadcast')?.checked);
    const searchEl = $('#customerSearchInput');
    const selectEl = $('#customerRecipientSelect');
    const groupEl = $('#customerRecipientGroup');
    if (searchEl) searchEl.disabled = isBroadcast;
    if (selectEl) selectEl.disabled = isBroadcast;
    groupEl?.classList?.toggle('is-disabled', isBroadcast);
    renderCustomerOrderRefBadge();
    renderCustomerRecipientMeta();
  }

  function renderCustomerMessagesLog() {
    const tbody = $('#customerMessagesTable');
    const msgBadge = $('#customerMsgBadge');
    const countBadge = $('#customersCountBadge');

    if (msgBadge) msgBadge.textContent = arabicNum(currentCustomerMessages.length);
    if (countBadge) {
      countBadge.textContent = adminLang === 'ar'
        ? `${arabicNum(currentCustomers.length)} عملاء`
        : `${currentCustomers.length} customers`;
    }
    if (!tbody) return;

    if (!currentCustomerMessages.length) {
      const emptyRow = document.createElement('tr');
      const emptyCell = createDomEl(
        'td',
        'empty-table',
        adminLang === 'ar' ? 'لا توجد رسائل مرسلة للعملاء بعد.' : 'No customer messages sent yet.'
      );
      emptyCell.colSpan = 6;
      emptyCell.setAttribute('colspan', '6');
      emptyRow.appendChild(emptyCell);
      replaceDomChildren(tbody, [emptyRow]);
      syncAdminTesselState();
      return;
    }

    const rows = currentCustomerMessages.map(msg => {
      const tr = document.createElement('tr');
      tr.setAttribute('role', 'row');

      // 1. Customer cell
      const customerTd = createDomEl('td', 'cust-msg-recipient-cell');
      customerTd.setAttribute('role', 'cell');
      const customer = findCustomerById(msg.user_id);
      const primaryCustomerName = customer?.full_name || customer?.email || String(msg.user_id || '—');
      customerTd.appendChild(createDomEl('strong', '', primaryCustomerName));
      if (customer?.email && customer?.full_name) {
        const emailSmall = createDomEl('small', '', customer.email);
        emailSmall.setAttribute('dir', 'ltr');
        customerTd.appendChild(emailSmall);
      }
      tr.appendChild(customerTd);

      // 2. Order ref cell
      const orderTd = createDomEl('td', 'cust-msg-order-cell');
      orderTd.setAttribute('role', 'cell');
      if (msg.order_number) {
        orderTd.appendChild(createDomEl('span', 'order-num-pill', `#${msg.order_number}`));
      } else {
        orderTd.appendChild(createDomEl('span', 'cust-msg-muted', '—'));
      }
      tr.appendChild(orderTd);

      // 3. Category cell
      const catTd = createDomEl('td', 'cust-msg-cat-cell');
      catTd.setAttribute('role', 'cell');
      const catMeta = window.RoohAdminMessaging?.getCategoryMeta
        ? window.RoohAdminMessaging.getCategoryMeta(msg.category, adminLang)
        : { label: String(msg.category || ''), tone: 'support' };
      catTd.appendChild(createDomEl('span', `cust-msg-cat-pill is-${catMeta.tone}`, catMeta.label));
      tr.appendChild(catTd);

      // 4. Title & Body cell (strict textContent, zero innerHTML)
      const contentTd = createDomEl('td', 'cust-msg-content-cell');
      contentTd.setAttribute('role', 'cell');
      contentTd.appendChild(createDomEl('strong', 'cust-msg-title-text', msg.title || '—'));
      contentTd.appendChild(createDomEl('p', 'cust-msg-body-preview', msg.body || ''));
      tr.appendChild(contentTd);

      // 5. Read state cell
      const stateTd = createDomEl('td', 'cust-msg-state-cell');
      stateTd.setAttribute('role', 'cell');
      const isRead = Boolean(msg.is_read);
      stateTd.appendChild(createDomEl(
        'span',
        `cust-msg-read-pill ${isRead ? 'is-read' : 'is-unread'}`,
        isRead
          ? (adminLang === 'ar' ? 'مقروءة' : 'Read')
          : (adminLang === 'ar' ? 'غير مقروءة' : 'Unread')
      ));
      tr.appendChild(stateTd);

      // 6. Date cell
      const dateTd = createDomEl('td', 'cust-msg-date-cell');
      dateTd.setAttribute('role', 'cell');
      dateTd.appendChild(createDomEl('small', 'cust-msg-muted', formatArabicDateTime(msg.created_at)));
      tr.appendChild(dateTd);

      return tr;
    });

    replaceDomChildren(tbody, rows);
    syncAdminTesselState();
  }

  function renderCustomerMessagesPanelCopy() {
    const isAr = adminLang === 'ar';
    const searchEl = $('#customerSearchInput');
    if (searchEl) {
      searchEl.placeholder = isAr
        ? '🔍 ابحث بالاسم أو البريد الإلكتروني...'
        : '🔍 Search by name or email...';
    }
    const titleEl = $('#customerMsgTitle');
    if (titleEl) {
      titleEl.placeholder = isAr
        ? 'مثال: تحديث بخصوص طلبك أو عرض خاص'
        : 'e.g. Order update or special offer';
    }
    const bodyEl = $('#customerMsgBody');
    if (bodyEl) {
      bodyEl.placeholder = isAr
        ? 'اكتب رسالتك للعميل هنا...'
        : 'Write your message to the customer here...';
    }
    const catSelect = $('#customerMsgCategory');
    if (catSelect) {
      const savedCat = catSelect.value || 'order_update';
      const catValues = ['order_update', 'support', 'promo', 'announcement'];
      const catOptions = catValues.map(val => {
        const meta = window.RoohAdminMessaging?.getCategoryMeta
          ? window.RoohAdminMessaging.getCategoryMeta(val, adminLang)
          : { label: val };
        const opt = document.createElement('option');
        opt.value = val;
        opt.textContent = meta.label;
        return opt;
      });
      replaceDomChildren(catSelect, catOptions);
      catSelect.value = catValues.includes(savedCat) ? savedCat : 'order_update';
    }
    renderCustomerRecipientSelect();
    syncCustomerComposerMode();
    renderCustomerMessagesLog();
  }

  function resetCustomerMessagesUi() {
    $('#customerMessageForm')?.reset();
    if ($('#customerMsgBroadcast')) $('#customerMsgBroadcast').checked = false;
    if ($('#customerMsgSendPush')) $('#customerMsgSendPush').checked = false;
    if ($('#customerMsgCategory')) $('#customerMsgCategory').value = 'order_update';
    if ($('#customerMsgBadge')) $('#customerMsgBadge').textContent = arabicNum(0);
    if ($('#customersCountBadge')) {
      $('#customersCountBadge').textContent = adminLang === 'ar' ? `${arabicNum(0)} عملاء` : '0 customers';
    }
    setCustomerMsgStatus('');
    renderCustomerRecipientSelect('');
    syncCustomerComposerMode();
  }

  async function loadCustomerMessagingData(isManual = false) {
    if (!document.body.classList.contains('admin-authenticated')) return;
    const version = ++customerMsgRequestVersion;
    const refreshBtn = $('#refreshCustomerMessagesBtn');
    if (refreshBtn && isManual) refreshBtn.classList.add('spinning');

    try {
      const fetchCustomers = async () => {
        const headers = await getAdminHeaders({ 'Content-Type': 'application/json' });
        const signal = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
          ? AbortSignal.timeout(8000)
          : undefined;
        const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/rooh_admin_list_customers`, {
          method: 'POST',
          cache: 'no-store',
          signal,
          headers,
          body: '{}',
        });
        if (res.status === 401 || res.status === 403) {
          adminAuth?.handleAuthHttpStatus(res.status, headers.Authorization);
        }
        if (!res.ok) throw new Error(await res.text());
        const data = await res.json();
        return Array.isArray(data) ? data : [];
      };

      const fetchMessages = async () => {
        const rows = await supaFetch('customer_messages', {
          select: 'id,user_id,order_id,order_number,category,title,body,is_read,created_at',
          filters: '&order=created_at.desc&limit=50',
          reportPermissionError: true,
        });
        return Array.isArray(rows) ? rows : [];
      };

      const [custResult, msgResult] = await Promise.allSettled([fetchCustomers(), fetchMessages()]);
      if (version !== customerMsgRequestVersion || !document.body.classList.contains('admin-authenticated')) return;

      if (custResult.status === 'fulfilled') {
        currentCustomers = custResult.value;
      } else {
        console.warn('Customer directory fetch notice:', custResult.reason);
      }

      if (msgResult.status === 'fulfilled') {
        currentCustomerMessages = msgResult.value;
      } else {
        console.warn('Customer messages fetch notice:', msgResult.reason);
      }

      renderCustomerRecipientSelect();
      renderCustomerMessagesLog();

      if ((custResult.status === 'rejected' || msgResult.status === 'rejected') && isManual) {
        setCustomerMsgStatus(
          adminLang === 'ar'
            ? 'تعذر تحميل بيانات رسائل العملاء. تحقق من الاتصال.'
            : 'Could not load customer messaging data. Check your connection.',
          true
        );
      } else if (isManual && $('#customerMsgStatus')?.classList?.contains('error')) {
        setCustomerMsgStatus('');
      }
    } finally {
      if (refreshBtn) refreshBtn.classList.remove('spinning');
    }
  }

  function jumpToCustomerMessageComposer(order) {
    if (!order || !order.user_id) return;
    const broadcastBox = $('#customerMsgBroadcast');
    if (broadcastBox) broadcastBox.checked = false;
    const searchEl = $('#customerSearchInput');
    if (searchEl) searchEl.value = '';

    selectedMessageOrderRef = {
      id: String(order.id),
      order_number: String(order.order_number || ''),
      user_id: String(order.user_id),
      customer_name: String(order.customer_name || ''),
    };

    const catEl = $('#customerMsgCategory');
    if (catEl) catEl.value = 'order_update';

    renderCustomerRecipientSelect(String(order.user_id));
    syncCustomerComposerMode();
    setCustomerMsgStatus('');

    const panel = $('#customer-messages-panel');
    if (panel && panel.style?.display === 'none') {
      switchAdminView('#customer-messages-panel');
      try { window.location.hash = '#customer-messages-panel'; } catch (_) {}
    }
    panel?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    $('#customerMsgTitle')?.focus?.();
  }

  $('#refreshCustomerMessagesBtn')?.addEventListener('click', () => {
    void loadCustomerMessagingData(true);
  });

  $('#customerSearchInput')?.addEventListener('input', () => {
    renderCustomerRecipientSelect();
  });

  $('#customerRecipientSelect')?.addEventListener('change', event => {
    const chosenId = event.currentTarget?.value || '';
    if (selectedMessageOrderRef && String(selectedMessageOrderRef.user_id) !== String(chosenId)) {
      selectedMessageOrderRef = null;
      renderCustomerOrderRefBadge();
    }
    renderCustomerRecipientMeta();
  });

  $('#customerMsgBroadcast')?.addEventListener('change', () => {
    syncCustomerComposerMode();
  });

  $('#clearCustomerOrderRef')?.addEventListener('click', () => {
    selectedMessageOrderRef = null;
    renderCustomerOrderRefBadge();
  });

  $('#customerMessageForm')?.addEventListener('submit', async event => {
    event.preventDefault();
    if (customerMsgSending || !document.body.classList.contains('admin-authenticated')) return;
    const messaging = window.RoohAdminMessaging;
    if (!messaging) return;

    const broadcast = Boolean($('#customerMsgBroadcast')?.checked);
    const userId = $('#customerRecipientSelect')?.value || '';
    const category = $('#customerMsgCategory')?.value || '';
    const title = $('#customerMsgTitle')?.value || '';
    const body = $('#customerMsgBody')?.value || '';
    const sendPush = Boolean($('#customerMsgSendPush')?.checked);
    const orderId = (!broadcast && selectedMessageOrderRef && String(selectedMessageOrderRef.user_id) === String(userId))
      ? selectedMessageOrderRef.id
      : null;

    const input = { userId, broadcast, orderId, category, title, body };
    const check = messaging.validateAdminMessageInput(input);
    if (!check.ok) {
      const errorMessages = {
        INVALID_RECIPIENT: ['اختار عميل مسجّل أولاً أو فعّل الإرسال الجماعي.', 'Select a registered customer or enable Broadcast.'],
        INVALID_CATEGORY: ['اختار تصنيف الرسالة.', 'Choose a message category.'],
        INVALID_TITLE: ['اكتب عنواناً للرسالة (بحد أقصى ١٦٠ حرف).', 'Enter a message title (up to 160 characters).'],
        INVALID_BODY: ['اكتب نص الرسالة (بحد أقصى ٢٠٠٠ حرف).', 'Enter a message body (up to 2000 characters).'],
        INVALID_ORDER: ['مرجع الطلب المرتبط غير صالح.', 'Linked order reference is invalid.'],
      };
      const pair = errorMessages[check.code] || ['راجع بيانات الرسالة.', 'Check message details.'];
      setCustomerMsgStatus(adminLang === 'ar' ? pair[0] : pair[1], true);
      return;
    }

    const submitBtn = $('#customerMsgSubmitBtn');
    customerMsgSending = true;
    if (submitBtn) submitBtn.disabled = true;
    setCustomerMsgStatus(adminLang === 'ar' ? 'جاري إرسال الرسالة…' : 'Sending message…');

    try {
      const result = await messaging.sendAdminCustomerMessage({
        supabaseUrl: SUPABASE_URL,
        getAdminHeaders,
        onAuthError: (status, authHeader) => adminAuth?.handleAuthHttpStatus(status, authHeader),
        input,
        sendPush,
        lang: adminLang,
      });

      if ($('#customerMsgTitle')) $('#customerMsgTitle').value = '';
      if ($('#customerMsgBody')) $('#customerMsgBody').value = '';
      selectedMessageOrderRef = null;
      renderCustomerOrderRefBadge();

      let statusText = adminLang === 'ar'
        ? `تم حفظ وإرسال الرسالة إلى ${arabicNum(result.sent)} عميل ✓`
        : `Message sent to ${result.sent} customer(s) ✓`;
      if (sendPush && result.pushResult) {
        if (result.pushResult.ok) {
          statusText += adminLang === 'ar'
            ? ` · تم إرسال ${arabicNum(result.pushResult.sent)} إشعار متصفح.`
            : ` · Push sent to ${result.pushResult.sent} device(s).`;
        } else {
          statusText += adminLang === 'ar'
            ? ' · تم حفظ الرسالة، لكن تعذر إرسال إشعار المتصفح حالياً.'
            : ' · Inbox message saved, though browser push could not be sent.';
        }
      }
      setCustomerMsgStatus(statusText, false);
      await loadCustomerMessagingData();
    } catch (err) {
      console.warn('Customer message send notice:', err);
      const errMsg = adminLang === 'ar'
        ? 'تعذر إرسال الرسالة. راجع الصلاحيات والبيانات وحاول تاني.'
        : 'Could not send the message. Check permissions and try again.';
      setCustomerMsgStatus(errMsg, true);
    } finally {
      customerMsgSending = false;
      if (submitBtn) submitBtn.disabled = false;
    }
  });

  // ─────────────────────────────────────────────────────────────────────────
})();
