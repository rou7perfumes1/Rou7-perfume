(() => {
  'use strict';

  const title = ['العنوان', 'Heading'];
  const text = ['النص', 'Text'];
  const field = (key, selector, label = title, multiline = false, defaults) => ({ key, selector, label, multiline, defaults });
  const section = (id, label, fields = [], required = false, image = null) => ({ id, label, fields, required, image });
  // A section photo the admin can swap or hide. src is the photo the page ships with ('' = none until one is added).
  const photo = (selector, src = '') => ({ selector, src });
  const copy = (key, ar, en) => field(key, `[data-store-copy="${key}"]`, key === 'title' ? title : text, key !== 'title', [ar, en]);
  const delivery = window.RoohConstants.DELIVERY_TERMS;

  const pages = {
    home: {
      label: ['الرئيسية', 'Home'], templates: [['عرض مميز', 'Showcase'], ['عرض هادئ', 'Compact']],
      sections: [
        section('home', ['واجهة العطر المميز', 'Featured fragrance']),
        section('brand-strip', ['شريط البراندات', 'Brand strip'], [copy('title', 'البراندات', 'Brands')]),
        section('customPerfumeSection', ['طلب توفير عطر', 'Fragrance sourcing'], [
          field('title', '[data-i18n-html="cp_title"]'),
          field('text', '[data-i18n="cp_desc"]', text, true),
          field('cta', '[data-i18n="cp_cta"]', ['نص الزر', 'Button label'])
        ]),
        section('collection', ['كل العطور', 'All Fragrances'], [
          field('title', '[data-i18n-html="coll_title"]')
        ]),
        section('story', ['عطر اليوم', 'Fragrance spotlight'], [
          field('title', '#storyHeading'), field('text', '#storyDescription', text, true)
        ]),
        section('customer-reviews', ['آراء العملاء', 'Customer reviews']),
        section('quoteBand', ['اقتباس رُوح', 'Brand quote'], [
          field('text', '[data-i18n-html="quote_text"]', text, true),
          field('caption', '[data-i18n="quote_caption"]', ['النص التعريفي', 'Attribution'])
        ]),
        section('newsletterSection', ['الاشتراك في الرسائل', 'Newsletter'], [
          field('title', '[data-i18n-html="news_title"]'),
          field('text', '[data-i18n="news_text"]', text, true)
        ])
      ]
    },
    shop: {
      label: ['المتجر', 'Shop'], templates: [['شبكة العطور', 'Catalog grid'], ['كروت واسعة', 'Large cards']],
      sections: [
        section('shop-intro', ['مقدمة المتجر', 'Shop introduction'], [
          copy('title', 'تسوّق العطور', 'Shop fragrances'),
          copy('text', 'اكتشف عطرًا يناسب ذوقك. صفِّ المجموعة حسب الفئة أو العلامة التجارية.', 'Find a fragrance that suits your taste. Filter by category or brand to explore the collection.')
        ]),
        section('collection', ['مجموعة العطور والفلاتر', 'Fragrance catalog and filters'], [
          field('title', '[data-i18n-html="coll_title"]')
        ], true)
      ]
    },
    brands: {
      label: ['البراندات', 'Brands'], templates: [['شبكة البراندات', 'Brand grid'], ['كروت واسعة', 'Large cards']],
      sections: [
        section('brands-directory', ['البراندات', 'Brand directory'], [
          copy('title', 'كل البراندات', 'All Brands'),
          copy('text', 'اختار البراند عشان تشوف العطور المتاحة منه.', 'Choose a brand to see its available fragrances.')
        ], true)
      ]
    },
    product: {
      label: ['تفاصيل العطر', 'Product'], templates: [['صورة ومعلومات', 'Editorial split'], ['عرض رأسي', 'Stacked']],
      sections: [
        section('product-details', ['الصورة والسعر والشراء', 'Gallery, price, and purchase'], [], true),
        section('product-notes', ['النوتات والتحليل', 'Fragrance notes'], [field('title', '.analysis-heading')]),
        section('product-reviews', ['تقييمات العملاء', 'Customer reviews'], [field('title', 'h2')]),
        section('product-related', ['عطور مقترحة', 'Related fragrances'], [field('title', 'h2')])
      ]
    },
    about: {
      label: ['عن رُوح', 'About'], templates: [['صورة ونص', 'Editorial split'], ['قصة في المنتصف', 'Centered story']],
      sections: [
        section('about-intro', ['واجهة عن رُوح', 'About introduction'], [
          copy('title', 'عطر يلامس أعماقك', 'A fragrance that feels like you'),
          copy('text', 'رُوح مساحة لاكتشاف العطور التي تشبهك، من أول نفحة إلى آخر أثر.', 'Rou7 is a place to discover fragrances that feel like you, from the first impression to the notes that linger.')
        ], false, photo('.store-about-image', 'assets/products/nude-coral-png.webp')),
        section('about-story', ['حكايتنا', 'Our story'], [
          copy('title', 'حكاية رُوح', 'Our story'),
          copy('text', 'بدأت حكايتنا بفكرة بسيطة: لكل شخص رائحة تشبهه. نعرض النوتات والأحجام والتفاصيل حتى تختار عطرك على مهلك.', 'Rou7 started with a simple idea: everyone has a scent that feels like their own. We share notes, sizes, and details so you can choose at your own pace.')
        ]),
        section('about-help', ['المساعدة في اختيار العطر', 'Fragrance advice'], [
          copy('title', 'محتاج مساعدة تختار؟', 'Need help choosing?'),
          copy('text', 'شاركنا العطور أو النوتات اللي بتحبها، ونساعدك تلاقي اختيار مناسب.', 'Tell us what you like, and we can help you find a fragrance that suits you.')
        ])
      ]
    },
    reviews: {
      label: ['آراء العملاء', 'Reviews'], templates: [['شبكة الصور', 'Photo grid'], ['شريط أفقي', 'Scrolling rail']],
      sections: [
        section('customer-reviews', ['صور وآراء العملاء', 'Customer photos and reviews'], [], true)
      ]
    },
    policies: {
      label: ['سياسات المتجر', 'Policies'], templates: [['دليل بسيط', 'Reading guide'], ['بطاقات', 'Policy cards']],
      sections: [
        section('policies-intro', ['مقدمة السياسات', 'Policies introduction'], [
          copy('title', 'سياسات المتجر', 'Store policies'),
          copy('text', 'معلومات عن التوصيل والدفع والاستبدال والخصوصية.', 'Information about delivery, payment, exchanges, and privacy.')
        ]),
        section('policies-delivery', ['الشحن والدفع', 'Delivery and payment'], [
          copy('title', 'الشحن والدفع', 'Delivery and payment'),
          copy('text', `${delivery.ar.fee}\n${delivery.ar.timing}\n${delivery.ar.payment}`, `${delivery.en.fee}\n${delivery.en.timing}\n${delivery.en.payment}`)
        ]),
        section('policies-returns', ['الاستبدال والاسترجاع', 'Returns and exchanges'], [
          copy('title', 'الاستبدال والاسترجاع', 'Returns and exchanges'),
          copy('text', 'لو عندك شك إن العطر غير أصلي، أو وصلك تالف أو مختلف عن الطلب، تواصل معنا برقم الطلب ووضّح سبب المشكلة وكيف اتحققت منها.\nأرفق أي صور أو فيديو متاح. بننصح بتصوير فتح الشحنة لتوثيق حالتها.\nالاستبدال متاح في الحالات التي يقررها القانون، وتُطبق حقوق المستهلك المقررة في الاسترجاع.', 'If you believe the fragrance is not authentic, or if your item arrives damaged or differs from your order, contact us with your order number and explain how you identified the issue.\nInclude any photos or video you have. We recommend recording the opening of the parcel to document its condition.\nExchanges and returns are handled in line with applicable consumer rights.')
        ]),
        section('policies-privacy', ['الخصوصية', 'Privacy'], [
          copy('title', 'الخصوصية', 'Privacy'),
          copy('text', 'بنستخدم اسمك ورقم تليفونك وعنوانك لتسجيل الطلب والتوصيل، وبريدك الإلكتروني لو اخترت الاشتراك في أخبار رُوح. روابط وأزرار واتساب بتفتح محادثة مباشرة أو بتجهّز رسالة برقم الطلب، وإذا اخترت استلام تأكيد الطلب عبر واتساب بنرسل رقم الطلب وقيمته لتأكيده.\nبنسجّل زيارات الصفحات وتفاعلات التسوّق بمعرّف جلسة عشوائي عشان نفهم استخدام المتجر. كما نستخدم Meta Pixel وConversions API (بمعرّفات تصفح ونقر وإشارات مشفّرة SHA-256 عند تأكيد الطلب) لقياس أداء الإعلانات وملاءمة الكتالوج دون مشاركة كلمات مرور أو بيانات دفع. بيانات الطلبات والتحليلات بتتخزّن في Supabase. تواصل مع فريق رُوح لأي استفسار أو طلب متعلق ببياناتك.', 'We use your name, phone number, and address to process and deliver your order, and your email address if you subscribe. WhatsApp buttons open a chat or prepare a message with your order reference, and if you opt in at checkout, we send your order reference and total via WhatsApp to confirm your order.\nWe measure page views and shopping interactions using a random session identifier. We also use Meta Pixel and Conversions API (with browsing/click identifiers and SHA-256 hashed contact fields on confirmed orders) to measure ad performance and catalog relevance without sharing passwords or payment details. Order and analytics data are stored in Supabase. Contact the Rou7 team about your data or privacy requests.')
        ])
      ]
    },
    checkout: {
      label: ['إتمام الطلب', 'Checkout'], templates: [['ملخص بجانب النموذج', 'Form and summary'], ['عرض رأسي', 'Stacked']],
      sections: [
        section('checkout-intro', ['مقدمة إتمام الطلب', 'Checkout introduction'], [
          copy('title', 'إتمام الطلب', 'Checkout'),
          copy('text', 'راجع العطور في طلبك وأضف بيانات التوصيل.', 'Review your fragrances and add your delivery details.')
        ]),
        section('checkout-delivery', ['بيانات التوصيل', 'Delivery form'], [field('title', '#checkoutTitle')], true),
        section('checkout-review', ['ملخص الطلب', 'Order summary'], [copy('title', 'ملخص الطلب', 'Order summary')], true)
      ]
    }
  };

  const themeFields = {
    background: ['لون الخلفية', 'Background color'],
    ink: ['لون النص', 'Text color'],
    accent: ['لون التمييز', 'Accent color']
  };
  const themeDefaults = { background: '#e3d8c5', ink: '#4b5a3c', accent: '#ff8f3a' };
  const sharedFields = {
    nav_home: ['رابط الرئيسية', 'Home link'],
    nav_collection: ['رابط المتجر', 'Shop link'],
    nav_story: ['رابط حكايتنا', 'About link'],
    nav_policies: ['رابط السياسات', 'Policies link'],
    footer_tagline: ['وصف المتجر في التذييل', 'Footer tagline']
  };
  // The storefront and the editor use the same translations for editable copy.
  const translatedCopy = {
    cp_title: ['لو في عطر مش موجود ومحتاجه… <em>نقدر نوفّره لك</em>', 'Can’t find your favorite perfume? <em>We can provide it for you</em>'],
    cp_desc: ['بتدور على عطر معين (ماركة عالمية، نيش، أو نادر) ومش لاقيه في متجرنا؟ ابعتلنا اسمه أو صورته على واتساب وهنوفّرها لك فوراً بأفضل سعر، وأصلية مضمونة ١٠٠٪.', 'Searching for a specific fragrance (designer, niche, or rare) not listed in our store? Message us on WhatsApp with its name or photo and we will source it for you at the best price with 100% authenticity guaranteed.'],
    cp_cta: ['اطلب توفير عطرك عبر واتساب', 'Request Your Perfume on WhatsApp'],
    coll_title: ['كل <em>العطور</em>', 'All <em>Fragrances</em>'],
    story_title: ['العطر لغةٌ<br>تسبق <em>الكلام</em>', 'Fragrance is a language<br>before <em>words</em>'],
    story_text: ['بدأت حكايتنا من إيمان بسيط: لكل شخص رائحة تشبه روحه. نمزج نفحات مختارة بعناية لنصنع عطوراً صادقة، قريبة منك، وتترك أثراً جميلاً أينما ذهبت.', 'Our story began with a simple belief: everyone has a scent that mirrors their soul. We blend carefully chosen notes to craft authentic, intimate perfumes that leave a memorable trace wherever you go.'],
    quote_text: ['“بعض الحكايات لا تُروى… <em>بل تُشمّ.</em>”', '“Some stories aren\'t told… <em>they are smelled.</em>”'],
    quote_caption: ['رُوح · عطر يلامس أعماقك', 'Rou7 · A Scent Touching Your Depths'],
    news_title: ['خلي <em>حكايتك تكمل</em>', 'Let your story <em>unfold</em>'],
    news_text: ['اشترك لتصلك أخبار مجموعاتنا الجديدة ولمسات صغيرة من عالم العطور.', 'Subscribe to receive our latest collections and subtle touches from the world of fragrance.'],
    checkout_title: ['بيانات <em>التوصيل</em>', 'Delivery <em>Details</em>'],
    analysis_heading: ['البصمة العطرية <em>والهرم العطري</em>', 'Scent DNA <em>& Fragrance Pyramid</em>'],
    reviews_heading: ['تقييمات <em>العملاء</em>', 'Customer <em>Reviews</em>'],
    related_heading: ['عطور أخرى <em>قد تلامس روحك</em>', 'Other Fragrances <em>You Might Love</em>'],
    nav_home: ['الرئيسية', 'Home'],
    nav_collection: ['تسوق العطور', 'Shop Fragrances'],
    nav_story: ['حكايتنا', 'Our Story'],
    nav_policies: ['سياسات المتجر', 'Store policies'],
    footer_tagline: ['عطر يلامس أعماقك.<br>رائحة تُشبهك، وذكرى تبقى.', 'A scent that touches your depths.<br>A fragrance like you, a memory that lasts.']
  };
  const productFooterEn = 'In every note a story, in every trace a memory.<br>A scent crafted to resemble you.';
  const headingTranslations = {
    'checkout-delivery': 'checkout_title', 'product-notes': 'analysis_heading',
    'product-reviews': 'reviews_heading', 'product-related': 'related_heading'
  };
  const previewKey = 'rooh-layout-preview:';
  const previewQuery = new URLSearchParams(location.search);
  const extraSection = id => section(id, ['قسم نصي', 'Text section'], [
    copy('title', 'عنوان القسم', 'Section heading'), copy('text', '', '')
  ], false, photo('[data-store-image]'));
  // Uploaded photos live on https (Supabase storage); shipped ones under assets/. Anything else is dropped.
  const imageSource = value => typeof value === 'string' && value.length <= 600 &&
    (/^https:\/\/[^\s"'<>()\\]+$/.test(value) || /^assets\/[a-z0-9/_.-]+$/i.test(value)) ? value : '';
  const isExtra = id => typeof id === 'string' && /^text-[a-z0-9-]{1,40}$/.test(id);
  const local = (pair, lang) => pair[lang === 'en' ? 1 : 0];
  const toText = (value, limit) => typeof value === 'string' ? value.slice(0, limit) : '';

  function translationText(key, lang, page) {
    if (key === 'footer_tagline' && page === 'product' && lang === 'en') return productFooterEn;
    return translatedCopy[key] ? local(translatedCopy[key], lang) : '';
  }

  function translationDefaults(lang, page) {
    return Object.fromEntries(Object.keys(translatedCopy).map(key => [key, translationText(key, lang, page)]));
  }

  const editableCopy = (html, multiline) => html.replace(/<\/?em>/g, '*').replace(/<br>/g, multiline ? '\n' : ' ');

  function spotlightProduct(products, config) {
    const available = products.filter(product => product.in_stock !== false &&
      !['__system_announcements__', '__system_brands__', '__system_orders_meta__'].includes(product.name));
    const preferred = window.RoohUtils?.resolveSpotlightTargetId(products, config) || config.spotlight_perfume_id;
    return available.find(product => String(product.id) === String(preferred)) || available[0];
  }

  function spotlightCopy(key, lang, config, product) {
    const i18n = window.PerfumeI18n;
    if (key === 'title') {
      if (config.spotlight_active !== false && config.spotlight_title) return config.spotlight_title;
      return editableCopy(translationText('story_title', lang), true);
    }
    if (config.spotlight_active !== false && config.spotlight_desc) {
      const name = lang === 'en' ? product?.latin || product?.name : product?.name;
      return i18n?.translateDesc(config.spotlight_desc, lang, product?.id, name) || config.spotlight_desc;
    }
    if (!product) return translationText('story_text', lang);
    return i18n?.getLocalizedProduct(product, lang)?.desc || local([
      'عطر فاخر صُنع بعناية ليعكس حضورك المتميز ويترك أثراً لا يُنسى في كل لحظة.',
      'An exquisite fragrance meticulously blended to reflect your unique presence and leave an indelible impression.'
    ], lang);
  }

  function defaultText(sectionId, f, lang, config = {}, product) {
    if (f.defaults) return local(f.defaults, lang);
    if (sectionId === 'story') return spotlightCopy(f.key, lang, config, product);
    const key = /data-i18n(?:-html)?="([a-z_]+)"/.exec(f.selector)?.[1] || headingTranslations[sectionId];
    return editableCopy(translationText(key, lang), f.multiline);
  }

  const sharedDefault = (key, lang, page) => editableCopy(translationText(key, lang, page), key === 'footer_tagline');

  function definitions(page, state) {
    return [...pages[page].sections, ...(state?.extras || []).map(extraSection)];
  }

  function normalize(raw = {}, legacyHome) {
    const result = { version: 1, pages: {}, theme: {}, shared: {} };
    for (const id of Object.keys(pages)) {
      const source = raw?.pages?.[id] || (id === 'home' ? legacyHome : null) || {};
      const extras = Array.isArray(source.extras) ? [...new Set(source.extras.filter(isExtra))].slice(0, 8) : [];
      const available = definitions(id, { extras });
      const ids = available.map(item => item.id);
      const order = Array.isArray(source.order) ? source.order.filter(key => ids.includes(key)) : [];
      if (id === 'home' && !raw?.pages?.home && legacyHome && !order.includes('home')) order.unshift('home');
      if (id === 'home' && order.includes('home') && !order.includes('brand-strip')) {
        order.splice(order.indexOf('home') + 1, 0, 'brand-strip');
      }
      // A saved home order from before the reviews section existed: place it before the quote, not at the end.
      if (id === 'home' && order.length && !order.includes('customer-reviews')) {
        const at = order.indexOf('quoteBand');
        order.splice(at < 0 ? order.length : at, 0, 'customer-reviews');
      }
      const sections = {};
      for (const def of available) {
        const item = source.sections?.[def.id];
        const entry = { visible: def.required || item?.visible !== false };
        if (def.image) {
          entry.image = imageSource(item?.image);
          entry.image_hidden = item?.image_hidden === true;
          entry.image_fit = item?.image_fit === 'cover' ? 'cover' : 'contain';
        }
        for (const f of def.fields) {
          for (const lang of ['ar', 'en']) entry[`${f.key}_${lang}`] = toText(item?.[`${f.key}_${lang}`], f.multiline ? 4000 : 180);
        }
        sections[def.id] = entry;
      }
      result.pages[id] = {
        order: [...new Set([...order, ...ids])], sections, extras,
        template: source.template === 'alternate' ? 'alternate' : 'default',
        elements: window.Rou7VisualLayout?.normalize(source.elements) || {}
      };
    }
    for (const key of Object.keys(themeFields)) {
      const color = raw?.theme?.[key];
      result.theme[key] = typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color) ? color : '';
    }
    for (const key of Object.keys(sharedFields)) {
      for (const lang of ['ar', 'en']) {
        const fieldName = `${key}_${lang}`;
        result.shared[fieldName] = toText(raw?.shared?.[fieldName], key === 'footer_tagline' ? 320 : 50);
      }
    }
    return result;
  }

  function currentPage() {
    if (window.RoohUtils?.storePageFromLocation) return window.RoohUtils.storePageFromLocation(location.pathname, location.search);
    if (location.pathname.endsWith('/product.html') || location.pathname.startsWith('/perfume/')) return 'product';
    const page = location.pathname.replace(/^\/|\/$/g, '') || new URLSearchParams(location.search).get('page');
    return ['shop', 'brands', 'about', 'reviews', 'policies', 'checkout'].includes(page) ? page : 'home';
  }

  // Clean store addresses: "/", "/shop", "/perfume/<id>" (the product page sends an id link on to its name).
  function href(page, productId) {
    if (page === 'home') return '/';
    if (page === 'product') return productId ? `/perfume/${encodeURIComponent(productId)}` : '/shop';
    return `/${page}`;
  }

  function preview(token = previewQuery.get('layout-preview')) {
    if (!token || !/^[a-z0-9-]{8,60}$/i.test(token)) return null;
    for (const getStorage of [() => sessionStorage, () => localStorage]) {
      try {
        const draft = JSON.parse(getStorage().getItem(previewKey + token));
        if (draft?.expires > Date.now()) return { ...draft, token };
      } catch { /* A storage area may be unavailable. */ }
    }
    return null;
  }

  function createPreview(layout, url, lang, mode = 'preview') {
    const storage = mode === 'visual' ? localStorage : sessionStorage;
    for (const key of Object.keys(storage)) {
      if (!key.startsWith(previewKey)) continue;
      try {
        if (!(JSON.parse(storage.getItem(key))?.expires > Date.now())) storage.removeItem(key);
      } catch { storage.removeItem(key); }
    }
    const token = crypto.randomUUID();
    const target = new URL(url, location.href);
    target.searchParams.set('layout-preview', token);
    storage.setItem(previewKey + token, JSON.stringify({ layout, lang, mode, expires: Date.now() + (mode === 'visual' ? 14400000 : 900000) }));
    return target.href;
  }

  function previewHref(url, activePreview) {
    if (activePreview?.mode !== 'preview') return url;
    const target = new URL(url, location.href);
    const storefrontPaths = ['/', '/index.html', '/product.html', '/shop', '/brands', '/about', '/reviews', '/policies', '/checkout'];
    if (target.origin !== location.origin || !(storefrontPaths.includes(target.pathname) || target.pathname.startsWith('/perfume/'))) return url;
    target.searchParams.set('layout-preview', activePreview.token);
    return target.href;
  }

  const initialPreview = preview();
  if (initialPreview?.mode === 'preview') {
    document.addEventListener('click', event => {
      const link = event.target.closest?.('a[href]:not([download])');
      if (link) link.href = previewHref(link.href, initialPreview);
    }, true);
  }

  function saveVisualDraft(token, page, elements) {
    const draft = preview(token);
    if (draft?.mode !== 'visual' || !Object.hasOwn(pages, page)) return false;
    const layout = normalize(draft.layout);
    layout.pages[page].elements = window.Rou7VisualLayout.normalize(elements);
    localStorage.setItem(previewKey + token, JSON.stringify({ ...draft, layout, editedPage: page, saved: Date.now() }));
    return true;
  }

  const fieldState = new WeakMap();

  function setField(element, value, lang) {
    const old = fieldState.get(element);
    const current = element.innerHTML;
    const base = old && old.lang === lang && old.applied === current ? old.base : current;
    if (value && element.matches('[data-i18n-html], #storyHeading')) {
      const parts = value.trim().split(/(\*[^*\n]+\*|\r?\n)/);
      element.replaceChildren(...parts.map(part => {
        if (part === '\n' || part === '\r\n') return document.createElement('br');
        if (!part.startsWith('*') || !part.endsWith('*') || part.length < 3) return part;
        const emphasis = document.createElement('em');
        emphasis.textContent = part.slice(1, -1);
        return emphasis;
      }));
    } else if (value) element.textContent = value.trim();
    else if (current !== base) element.innerHTML = base;
    fieldState.set(element, { lang, base, applied: element.innerHTML });
  }

  function addTextSection(main, id) {
    const block = document.createElement('section');
    block.dataset.storeSection = id;
    block.dataset.storeCustom = '';
    block.className = 'store-text-block';
    const heading = document.createElement('h2');
    heading.dataset.storeCopy = 'title';
    const paragraph = document.createElement('p');
    paragraph.dataset.storeCopy = 'text';
    const copyBox = document.createElement('div');
    copyBox.className = 'store-text-copy';
    copyBox.append(heading, paragraph);
    const figure = document.createElement('figure');
    figure.className = 'store-section-image';
    figure.dataset.storeImage = '';
    figure.hidden = true;
    const image = document.createElement('img');
    image.alt = '';
    image.loading = 'lazy';
    image.decoding = 'async';
    figure.append(image);
    block.append(copyBox, figure);
    main.append(block);
    return block;
  }

  // Swap, hide or bring back a section photo; the section drops to one column when it has none.
  function setImage(block, def, entry) {
    const figure = block.querySelector(def.image.selector);
    const image = figure?.querySelector('img');
    if (!image) return;
    const src = entry.image_hidden ? '' : entry.image || def.image.src;
    figure.hidden = !src;
    block.classList.toggle('no-image', !src);
    figure.dataset.fit = entry.image && entry.image_fit === 'cover' ? 'cover' : 'contain';
    figure.toggleAttribute('data-custom', Boolean(entry.image));
    if (src && image.getAttribute('src') !== src) {
      image.removeAttribute('width');
      image.removeAttribute('height');
      image.src = src;
    }
  }

  function apply(config, lang, activePreview = preview()) {
    const main = document.querySelector('[data-store-main]');
    if (!main) return;
    const page = currentPage();
    const layout = normalize(activePreview?.layout || config?.store_layout, config?.home_layout);
    const state = layout.pages[page];
    const existing = new Map([...main.children].filter(el => el.dataset.storeSection).map(el => [el.dataset.storeSection, el]));
    for (const [id, node] of existing) {
      if (node.hasAttribute('data-store-custom') && !state.extras.includes(id)) {
        node.remove();
        existing.delete(id);
      } else node.hidden = true;
    }
    const defs = new Map(definitions(page, state).map(def => [def.id, def]));
    for (const id of state.order) {
      const def = defs.get(id);
      const block = existing.get(id) || (isExtra(id) ? addTextSection(main, id) : null);
      if (!block) continue;
      block.hidden = !state.sections[id].visible;
      main.append(block);
      if (def.image) setImage(block, def, state.sections[id]);
      for (const f of def.fields) {
        const element = block.querySelector(f.selector);
        if (!element) continue;
        const value = state.sections[id][`${f.key}_${lang}`]?.trim();
        if (id === 'collection' && page === 'shop' && f.key === 'title') {
          block.classList.toggle('has-custom-catalog-heading', Boolean(value));
        }
        if (id === 'story' && config?.spotlight_active !== false &&
            ((f.key === 'title' && config?.spotlight_title) || (f.key === 'text' && config?.spotlight_desc))) continue;
        if (f.defaults) {
          const content = value || local(f.defaults, lang);
          if (element.matches('.store-policy-list')) {
            const items = content.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
            element.replaceChildren(...items.map(line => {
              const item = document.createElement('li');
              item.textContent = line;
              return item;
            }));
          } else {
            element.textContent = content;
          }
        } else {
          setField(element, value, lang);
        }
      }
    }
    const checkoutActions = page === 'checkout' ? main.querySelector('#checkoutActions') : null;
    if (checkoutActions) main.append(checkoutActions);
    document.body.dataset.storePage = page;
    if (typeof document.documentElement?.removeAttribute === 'function') document.documentElement.removeAttribute('data-store-booting');
    document.body.dataset.storeTemplate = state.template;
    document.body.toggleAttribute('data-store-preview', Boolean(activePreview || previewQuery.has('layout-preview')));
    document.body.toggleAttribute('data-store-preview-expired', !activePreview && previewQuery.has('layout-preview'));
    document.querySelector('.store-preview-note')?.setAttribute('aria-label', local(['معاينة المتجر', 'Store preview'], lang));
    window.Rou7VisualLayout?.use(state.elements, lang);
    for (const [key, variables] of Object.entries({
      background: ['--rooh-bg', '--color-primary'], ink: ['--rooh-ink', '--rooh-ink-deep', '--color-secondary'], accent: ['--rooh-accent', '--color-accent']
    })) {
      for (const variable of variables) {
        if (layout.theme[key]) document.documentElement.style.setProperty(variable, layout.theme[key]);
        else document.documentElement.style.removeProperty(variable);
      }
    }
    for (const nav of document.querySelectorAll('[data-store-nav]')) {
      const active = nav.dataset.storeNav === page;
      nav.classList.toggle('active', active);
      if (active) nav.setAttribute('aria-current', 'page');
      else nav.removeAttribute('aria-current');
    }
    for (const key of Object.keys(sharedFields)) {
      const value = layout.shared[`${key}_${lang}`]?.trim();
      for (const element of document.querySelectorAll(`[data-i18n="${key}"], [data-i18n-html="${key}"]`)) {
        setField(element, value, lang);
      }
    }
    const pageSeo = window.RoohUtils?.storePageSeo?.(page, lang);
    if (pageSeo) document.title = pageSeo.title;
    else if (page !== 'home' && page !== 'product') document.title = `${local(pages[page].label, lang)} · Rou7 Perfume`;
  }

  window.Rou7StoreLayout = { pages, themeFields, themeDefaults, sharedFields, defaultText, sharedDefault, translationDefaults, spotlightProduct, spotlightCopy, definitions, normalize, imageSource, currentPage, href, local, preview, createPreview, previewHref, saveVisualDraft, apply, previewKey };
})();
