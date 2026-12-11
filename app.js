(() => {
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

  // Early loader dismissal failsafe
  setTimeout(() => {
    const ldr = document.getElementById('loader');
    if (ldr && !ldr.classList.contains('done')) ldr.classList.add('done');
  }, 400);

  // ── Bilingual / i18n Translations ─────────────────────────────────────────
  const I18N = {
    ar: {
      site_title: 'رُوح | Rou7 Perfume — عطر يلامس أعماقك',
      site_desc: 'رُوح | Rou7 Perfume — اكتشف عطرك، واترك أثراً لا يُنسى.',
      nav_home: 'الرئيسية',
      nav_collection: 'تسوق العطور',
      nav_story: 'حكايتنا',
      nav_tracking: 'تتبع طلبك',
      nav_contact: 'تواصل معنا',
      search_placeholder: 'ابحث عن عطرك المفضل…',
      theme_toggle_mobile: 'تغيير المظهر',
      cart_title: 'سلة التسوق',
      cart_empty_title: 'سلتك فارغة حالياً',
      cart_empty_desc: 'استكشف مجموعتنا واختر عطرك المفضل.',
      cart_continue: 'العودة للمجموعة',
      cart_total: 'إجمالي العطور',
      cart_checkout: 'إتمام الطلب',
      cart_shipping_note: DELIVERY_TERMS.ar.fee,
      hero_eyebrow: 'عطور صُنعت لتُشبهك',
      hero_scroll_heading: 'تصفح <em>عطور رُوح</em>',
      hero_title: 'عطرك…<br>حكاية <em>روحك</em>',
      hero_text: 'في كل نفحة حكاية، وفي كل أثر ذكرى. اكتشف عالماً من العطور التي تعبّر عنك وتبقى معك.',
      hero_cta: 'اكتشف مجموعتنا',
      hero_note: 'صُنعت بحب،<br>لتبقى في الذاكرة',
      hero_featured_tag: 'Rou7 · عطر مميز',
      val_1: 'تركيبات غنية تدوم طويلاً',
      val_2: 'خامات مختارة بعناية',
      val_3: 'صُنع بحب في مصر',
      val_4: 'هدية تحكي عنك',
      val_custom: 'لو في عطر مش موجود ومحتاجه نقدر نوفّره لك',
      cp_title: 'لو في عطر مش موجود ومحتاجه… <em>نقدر نوفّره لك</em>',
      cp_desc: 'بتدور على عطر معين (ماركة عالمية، نيش، أو نادر) ومش لاقيه في متجرنا؟ ابعتلنا اسمه أو صورته على واتساب وهنوفّرها لك فوراً بأفضل سعر، وأصلية مضمونة ١٠٠٪.',
      cp_feat_1: 'نوفر لك أي عطر أصلي غير متوفر بالمتجر',
      cp_feat_2: 'ضمان أعلى ثبات وجودة وأفضل سعر فوري',
      cp_feat_3: 'شحن سريع وتغليف فاخر حتى باب بيتك',
      cp_cta: 'اطلب توفير عطرك عبر واتساب',
      cp_consult_note: 'رد وتأكيد فوري على مدار الساعة',
      nav_custom: 'طلب توفير عطر',
      mood_nature_playing: 'همس الطبيعة: شغال 🍃',
      mood_nature_paused: 'همس الطبيعة',
      coll_title: 'كل <em>العطور</em>',
      coll_all_link: 'تسوّق الآن',
      brands_view_all: 'عرض الكل',
      brands_all: 'كل البراندات',
      brands_loading: 'جارٍ تحميل البراندات…',
      brands_empty: 'مفيش براندات متاحة حاليًا.',
      brands_unavailable: 'تعذّر تحميل البراندات. جرّب تحديث الصفحة.',
      filter_all: 'الكل',
      filter_women: 'نسائي',
      filter_men: 'رجالي',
      nav_policies: 'سياسات المتجر',
    preview_notice: 'معاينة خاصة. التغييرات لسه ما اتنشرتش.',
    preview_expired: 'المعاينة انتهت. افتح معاينة جديدة من المحرّر.',
    preview_back: 'الرجوع للمحرّر',
    checkout_subtotal: 'إجمالي العطور',
    checkout_shipping_help: DELIVERY_TERMS.ar.timing,
    checkout_forward_arrow: '←',
    checkout_loading_item: 'جاري تحميل العطر',
    checkout_bosta_shipping: 'الشحن',
    checkout_bosta_total: 'الإجمالي عند الاستلام',
    checkout_bosta_privacy: 'تُشارك بيانات التوصيل مع بوسطة لتنفيذ الشحنة.',
    checkout_whatsapp_consent: 'أوافق على مشاركة رقمي مع واتساب لاستلام تأكيد الطلب من رُوح.',
    checkout_bosta_changed: 'إجمالي الطلب اتغيّر. راجعه وأكّد الطلب.',
    checkout_coupon_label: 'كود خصم (اختياري)',
    checkout_coupon_apply: 'تطبيق',
    checkout_coupon_discount: 'خصم الكوبون',
    checkout_coupon_applied: 'الكوبون اتطبّق.',
    checkout_coupon_removed: 'الكوبون اتشال.',
    COUPON_INVALID: 'الكود ده مش صحيح.',
    COUPON_EXPIRED: 'الكود ده خلص أو لسه ما بدأش.',
    COUPON_MIN_SUBTOTAL: 'الكود ده محتاج إجمالي أكبر.',
    COUPON_USED_UP: 'الكود ده اتستخدم بالكامل.',
    COUPON_ALREADY_USED: 'الكود ده اتستخدم قبل كده بنفس الرقم.',
    COUPON_RATE_LIMITED: 'محاولات كتير. جرّب الكود تاني بعد شوية.',
    checkout_bosta_pending: 'جارٍ التحقق من محاولة الطلب السابقة. تواصل معنا لو ما ظهرش رقم الطلب.',
    checkout_bosta_tracking: 'رقم تتبع بوسطة',
    filter_unisex: 'للجنسين',
    filter_decants: 'تقسيمات',
    filter_boxes: 'بوكسات',
    box_pieces: n => `بوكس · ${n} قطع`,
    box_pieces_only: 'اشتري القطع',
    decants_only: 'تقسيمات فقط',
      quick_add: 'أضف إلى السلة',
      variant_choose_size: 'اختار الحجم',
      no_results: 'ملقيناش عطرك… جرّب كلمة تانية.',
      story_title: 'العطر لغةٌ<br>تسبق <em>الكلام</em>',
      story_text: 'بدأت حكايتنا من إيمان بسيط: لكل شخص رائحة تشبه روحه. نمزج نفحات مختارة بعناية لنصنع عطوراً صادقة، قريبة منك، وتترك أثراً جميلاً أينما ذهبت.',
      story_signature: 'مع كل الحب، <span>فريق رُوح</span>',
      story_link: 'اكتشف فلسفة رُوح',
      spotlight_badge_default: 'عطر اليوم المميز',
      spotlight_price_label: 'السعر بالعرض:',
      spotlight_quick_buy: 'أضف إلى السلة بالعرض',
      spotlight_explore_notes: 'تحليل النوتات',
      spotlight_save_prefix: 'وفر',
      hero_badge: 'عطر الواجهة الرئيسي · تحفة رُوح',
      hero_explore: 'استكشف العطر',
      hero_add: '+ أضف إلى السلة',
      quote_text: '“بعض الحكايات لا تُروى… <em>بل تُشمّ.</em>”',
      quote_caption: 'رُوح · عطر يلامس أعماقك',
      news_title: 'خلي <em>حكايتك تكمل</em>',
      news_text: 'اشترك لتصلك أخبار مجموعاتنا الجديدة ولمسات صغيرة من عالم العطور.',
      news_label: 'بريدك الإلكتروني',
      news_placeholder: 'name@example.com',
      news_disclaimer: 'بالاشتراك، أنت توافق على استقبال رسائل رُوح.',
      footer_tagline: 'عطر يلامس أعماقك.<br>رائحة تُشبهك، وذكرى تبقى.',
      footer_rights: '© ٢٠٢٦ رُوح | Rou7 Perfume. جميع الحقوق محفوظة.',
      footer_made: 'صُنع بحب في مصر',
      checkout_title: 'بيانات <em>التوصيل</em>',
      checkout_order_total: 'إجمالي طلبك:',
      checkout_name_label: 'الاسم بالكامل',
      checkout_name_ph: 'اسمك',
      checkout_phone_label: 'رقم الهاتف',
      checkout_governorate_label: 'المحافظة',
      checkout_governorate_placeholder: 'اختار المحافظة',
      checkout_district_label: 'المنطقة',
      checkout_district_placeholder: 'اختار المنطقة',
      checkout_location_search: 'اكتب للبحث',
      checkout_location_empty: 'مفيش نتائج مطابقة.',
      checkout_location_options: 'خيارات التوصيل',
      checkout_location_loading: 'جاري تحميل مناطق التوصيل…',
      checkout_location_error: 'تعذّر تحميل قائمة التوصيل من بوسطة.',
      checkout_location_retry: 'إعادة التحميل',
      checkout_address_label: 'العنوان بالتفصيل',
      checkout_address_ph: 'اسم الشارع، رقم العمارة، الدور والشقة',
      checkout_submit: 'تأكيد الطلب',
      checkout_submitting: 'جاري الإرسال…',
      success_title: 'شكراً لاختيارك <em>رُوح</em>',
      success_order_msg: 'تم تسجيل طلبك بنجاح. رقم الطلب:',
      success_wa_note: 'لو محتاج مساعدة بخصوص طلبك، تواصل معانا على واتساب.',
      success_wa_btn: 'تواصل على واتساب',
      success_back_btn: 'العودة للتسوق',
      track_title: 'تتبع <em>طلبك</em>',
      track_subtext: 'أدخل رقم الطلب وآخر ٤ أرقام من رقم الهاتف الذي سجّلت به الطلب.',
      track_label: 'رقم الطلب',
      track_phone_label: 'آخر ٤ أرقام من رقم الهاتف',
      track_phone_ph: 'مثال: 1234',
      track_invalid_phone: 'يرجى إدخال آخر ٤ أرقام من رقم الهاتف بشكل صحيح.',
      track_submit: 'عرض حالة الطلب',
      track_searching: 'جاري البحث…',
      track_not_found: 'لم نجد هذا الطلب. راجع رقم الطلب وآخر ٤ أرقام من الهاتف أو تواصل معنا للمساعدة.',
      checkout_invalid_qty: 'كمية غير صالحة في السلة. يرجى اختيار كمية صحيحة.',
      checkout_invalid_name: 'اكتب اسمك الكامل.',
      checkout_invalid_phone: 'راجع رقم التليفون واكتبه كاملًا.',
      checkout_invalid_governorate: 'اختار المحافظة من القائمة.',
      checkout_invalid_district: 'اختار المنطقة من القائمة.',
      checkout_invalid_address: 'اكتب عنوان التوصيل بالتفصيل.',
      checkout_stock_error: 'بعض المنتجات أو الكميات غير متوفرة. راجع السلة قبل تأكيد الطلب.',
      checkout_stock_adjusted: 'اتحدّثت السلة حسب المخزون المتاح. راجع المنتجات والكميات قبل تأكيد الطلب.',
      checkout_rpc_error: 'تعذّر تسجيل الطلب. حاول مرة تانية.',
      wa_tooltip: 'تواصل معنا عبر واتساب',
      wa_inquiry_msg: 'مرحباً رُوح | Rou7-perfume، أود الاستفسار عن عطوركم 🌸',
      toast_added: 'اتضاف عطرك للسلة',
      toast_newsletter: 'أهلاً بك في حكاية رُوح',
      toast_newsletter_error: 'تعذر تسجيل الاشتراك. جرّب مرة تانية.',
      lang_btn_code: 'EN',
      lang_btn_mobile: 'English',
      lang_switch_title: 'Switch to English',
      finder_badge: 'مستشار رُوح الذكي',
      finder_title: 'محتار في اختيار عطرك؟ <em>دعنا نساعدك</em>',
      finder_desc: 'أجب عن ٣ أسئلة سريعة وسنختار لك العطر الأقرب لروحك وشخصيتك بأعلى نسبة تطابق.',
      finder_cta: 'ابدأ الاستشارة العطرية ✨',
      reviews_eyebrow: 'تجارب حقيقية',
      reviews_title: 'ماذا يقول <em>عملاء رُوح؟</em>',
      sort_featured: 'الأكثر تميزًا',
      sort_newest: 'أحدث الإصدارات',
      sort_bestsellers: 'الأكثر مبيعًا',
      sort_price_asc: 'السعر: من الأقل للأعلى',
      sort_price_desc: 'السعر: من الأعلى للأقل',
      sort_name: 'الاسم أبجدياً',
      added_to_cart: '✓ تمت الإضافة',
      quick_view: 'نظرة سريعة 👁️',
      mood_eyebrow: 'بوابة اللحظات والمشاعر العطرية',
      mood_main_title: 'اختَر <em>شعورك أو لحظتك</em>… وسندلّك على عطرك',
      mood_subtitle: 'العطر ليس مجرد نفحات، بل شعور يتجسد وذكرى تدوم. انقر على أي لحظة لترى العطور التي تليق بها وتعيش أجواءها:',
      mood_sound_text: 'همس الأجواء',
      mood_reset: 'عرض الكل',
      mood_tag_winter: 'دفء واسترخاء',
      mood_title_winter: 'سهرة شتوية دافئة',
      mood_desc_winter: 'فانيليا مخملية، أخشاب دافئة، وعنبر بلسمي',
      mood_tag_majestic: 'فخامة وهيبة',
      mood_title_majestic: 'حضور رسمي استثنائي',
      mood_desc_majestic: 'عود ملكي، جلود فاخرة، وتوابل شرقية دافئة',
      mood_tag_morning: 'انتعاش وطاقة',
      mood_title_morning: 'صباح مشرق وثقة',
      mood_desc_morning: 'حمضيات متألقة، زهور بيضاء، ونقاء أثيري',
      mood_tag_romantic: 'جاذبية وسحر',
      mood_title_romantic: 'غموض رومانسي ساحر',
      mood_desc_romantic: 'مسك حريري، بودرة الورد، وتوت العليق الأسود',
      mood_tag_aquatic: 'حرية وانطلاق',
      mood_title_aquatic: 'نسيم البحر وحرية الصيف',
      mood_desc_aquatic: 'رذاذ مائي أروماتك، نسيم البحر، ونقاء أزرق',
      mab_close: '✕ رجوع لكافة العطور',
      mab_title_active: 'أجواء اللحظة مفعلة',
      mab_desc_active: 'نعرض لك العطور المختارة بعناية لترافق هذا الشعور',
    },
    en: {
      site_title: 'Rou7 Perfume — A Scent Touching Your Depths',
      site_desc: 'Rou7 Perfume — Discover your fragrance, leave an unforgettable trace.',
      nav_home: 'Home',
      nav_collection: 'Shop Fragrances',
      nav_story: 'Our Story',
      nav_tracking: 'Track Order',
      nav_contact: 'Contact Us',
      search_placeholder: 'Search your favorite fragrance…',
      theme_toggle_mobile: 'Toggle Theme',
      cart_title: 'Shopping Bag',
      cart_empty_title: 'Your bag is currently empty',
      cart_empty_desc: 'Explore our collection and pick your signature scent.',
      cart_continue: 'Return to Collection',
      cart_total: 'Fragrances subtotal',
      cart_checkout: 'Proceed to Checkout',
      cart_shipping_note: DELIVERY_TERMS.en.fee,
      hero_eyebrow: 'Fragrances Crafted to Resemble You',
      hero_scroll_heading: 'Explore <em>Rou7 Fragrances</em>',
      hero_title: 'Your Scent…<br>The Essence of <em>Your Soul</em>',
      hero_text: 'In every note a story, in every trace a memory. Discover a world of fragrances that express who you are and linger with you.',
      hero_cta: 'Explore Collection',
      hero_note: 'Crafted with love,<br>made to be remembered',
      hero_featured_tag: 'Rou7 · FEATURED',
      val_1: 'Long-lasting rich formulas',
      val_2: 'Carefully selected essences',
      val_3: 'Crafted with love in Egypt',
      val_4: 'A gift that speaks of you',
      val_custom: 'Looking for a scent not listed? We can provide it for you',
      cp_title: 'Can’t find your favorite perfume? <em>We can provide it for you</em>',
      cp_desc: 'Searching for a specific fragrance (designer, niche, or rare) not listed in our store? Message us on WhatsApp with its name or photo and we will source it for you at the best price with 100% authenticity guaranteed.',
      cp_feat_1: 'We source any authentic perfume not listed',
      cp_feat_2: 'Guaranteed highest longevity & best instant price',
      cp_feat_3: 'Express shipping & luxury royal packaging',
      cp_cta: 'Request Your Perfume on WhatsApp',
      cp_consult_note: 'Instant 24/7 response & inquiry confirmation',
      nav_custom: 'Request a Scent',
      mood_nature_playing: 'Nature Sounds: On 🍃',
      mood_nature_paused: 'Nature Sounds',
      coll_title: 'All <em>Fragrances</em>',
      coll_all_link: 'Shop now',
      brands_view_all: 'View all',
      brands_all: 'All Brands',
      brands_loading: 'Loading brands…',
      brands_empty: 'No brands are available right now.',
      brands_unavailable: 'Could not load brands. Try refreshing the page.',
      filter_all: 'All',
      filter_women: 'For Her',
      filter_men: 'For Him',
      nav_policies: 'Store policies',
    preview_notice: 'Private preview. Changes are still a draft.',
    preview_expired: 'This preview has expired. Open a new preview from the editor.',
    preview_back: 'Back to the editor',
    checkout_subtotal: 'Fragrance subtotal',
    checkout_shipping_help: DELIVERY_TERMS.en.timing,
    checkout_forward_arrow: '→',
    checkout_loading_item: 'Loading fragrance',
    checkout_bosta_shipping: 'Shipping',
    checkout_bosta_total: 'Total due on delivery',
    checkout_bosta_privacy: 'Delivery details are shared with Bosta to fulfil your shipment.',
    checkout_whatsapp_consent: 'I agree to share my phone number with WhatsApp to receive an order confirmation from Rou7.',
    checkout_bosta_changed: 'The order total changed. Review it and confirm your order.',
    checkout_coupon_label: 'Discount code (optional)',
    checkout_coupon_apply: 'Apply',
    checkout_coupon_discount: 'Coupon discount',
    checkout_coupon_applied: 'Coupon applied.',
    checkout_coupon_removed: 'Coupon removed.',
    COUPON_INVALID: 'This code is not valid.',
    COUPON_EXPIRED: 'This code has ended or has not started yet.',
    COUPON_MIN_SUBTOTAL: 'This code needs a larger order total.',
    COUPON_USED_UP: 'This code has been fully used.',
    COUPON_ALREADY_USED: 'This code was already used with this phone number.',
    COUPON_RATE_LIMITED: 'Too many tries. Try the code again in a few minutes.',
    checkout_bosta_pending: 'The previous order attempt needs to be checked. Contact us if you did not receive an order number.',
    checkout_bosta_tracking: 'Bosta tracking number',
    filter_unisex: 'Unisex',
    filter_decants: 'Decants',
    filter_boxes: 'Boxes',
    box_pieces: n => `Box · ${n} pieces`,
    box_pieces_only: 'Buy the pieces',
    decants_only: 'Decants only',
      quick_add: 'Add to bag',
      variant_choose_size: 'Choose size',
      no_results: 'No fragrance found… Try another search.',
      story_title: 'Fragrance is a language<br>before <em>words</em>',
      story_text: 'Our story began with a simple belief: everyone has a scent that mirrors their soul. We blend carefully chosen notes to craft authentic, intimate perfumes that leave a memorable trace wherever you go.',
      story_signature: 'With all love, <span>Rou7 Team</span>',
      story_link: 'Discover Rou7 Philosophy',
      spotlight_badge_default: 'Scent of the Day',
      spotlight_price_label: 'Special Deal:',
      spotlight_quick_buy: 'Add to Bag with Offer',
      spotlight_explore_notes: 'Scent Analysis',
      spotlight_save_prefix: 'Save',
      hero_badge: 'Signature Masterpiece · Featured Fragrance',
      hero_explore: 'Explore Scent',
      hero_add: '+ Add to Bag',
      quote_text: '“Some stories aren\'t told… <em>they are smelled.</em>”',
      quote_caption: 'Rou7 · A Scent Touching Your Depths',
      news_title: 'Let your story <em>unfold</em>',
      news_text: 'Subscribe to receive our latest collections and subtle touches from the world of fragrance.',
      news_label: 'Your Email Address',
      news_placeholder: 'name@example.com',
      news_disclaimer: 'By subscribing, you agree to receive letters from Rou7.',
      footer_tagline: 'A scent that touches your depths.<br>A fragrance like you, a memory that lasts.',
      footer_rights: '© 2026 Rou7 Perfume. All rights reserved.',
      footer_made: 'Crafted with love in Egypt',
      checkout_title: 'Delivery <em>Details</em>',
      checkout_order_total: 'Order total:',
      checkout_name_label: 'Full Name',
      checkout_name_ph: 'Your Name',
      checkout_phone_label: 'Phone Number',
      checkout_governorate_label: 'Governorate',
      checkout_governorate_placeholder: 'Select governorate',
      checkout_district_label: 'District',
      checkout_district_placeholder: 'Select district',
      checkout_location_search: 'Type to search',
      checkout_location_empty: 'No matching locations.',
      checkout_location_options: 'Delivery options',
      checkout_location_loading: 'Loading delivery areas…',
      checkout_location_error: 'Could not load delivery areas from Bosta.',
      checkout_location_retry: 'Retry',
      checkout_address_label: 'Detailed Address',
      checkout_address_ph: 'Street, building, floor and apartment',
      checkout_submit: 'Confirm Order',
      checkout_submitting: 'Submitting…',
      success_title: 'Thank you for choosing <em>Rou7</em>',
      success_order_msg: 'Your order was registered successfully. Order number:',
      success_wa_note: 'Contact us on WhatsApp if you need help with your order.',
      success_wa_btn: 'Contact us on WhatsApp',
      success_back_btn: 'Continue Shopping',
      track_title: 'Track <em>Your Order</em>',
      track_subtext: 'Enter your order number and the last 4 digits of the order phone number.',
      track_label: 'Order Number',
      track_phone_label: 'Last 4 Digits of Phone',
      track_phone_ph: 'e.g. 1234',
      track_invalid_phone: 'Please enter the last 4 digits of your phone number.',
      track_submit: 'Check Status',
      track_searching: 'Searching…',
      track_not_found: 'Order not found. Please check the order number and last 4 phone digits.',
      checkout_invalid_qty: 'Invalid quantity in your bag. Please choose a valid integer quantity.',
      checkout_invalid_name: 'Enter your full name.',
      checkout_invalid_phone: 'Check that your phone number is complete.',
      checkout_invalid_governorate: 'Select a governorate from the list.',
      checkout_invalid_district: 'Select a district from the list.',
      checkout_invalid_address: 'Enter your full delivery address.',
      checkout_stock_error: 'Some items or quantities are unavailable. Review your bag before confirming.',
      checkout_stock_adjusted: 'Your bag was updated to match available stock. Review the items and quantities before confirming.',
      checkout_rpc_error: 'Could not place the order. Please try again.',
      wa_tooltip: 'Chat with us on WhatsApp',
      wa_inquiry_msg: 'Hello Rou7-perfume, I would like to inquire about your fragrances 🌸',
      toast_added: 'Added to your shopping bag',
      toast_newsletter: 'Welcome to the story of Rou7',
      toast_newsletter_error: 'Could not subscribe. Please try again.',
      lang_btn_code: 'عربي',
      lang_btn_mobile: 'العربية',
      lang_switch_title: 'التبديل إلى اللغة العربية',
      finder_badge: 'Rou7 Scent Advisor',
      finder_title: 'Unsure which fragrance fits? <em>Let us guide you</em>',
      finder_desc: 'Answer 3 quick questions and we will match you with the perfume that resonates with your soul.',
      finder_cta: 'Start Scent Quiz ✨',
      reviews_eyebrow: 'Real Experiences',
      reviews_title: 'What our clients say <em>about Rou7</em>',
      sort_featured: 'Featured',
      sort_newest: 'Latest Release',
      sort_bestsellers: 'Best Sellers',
      sort_price_asc: 'Price: Low to High',
      sort_price_desc: 'Price: High to Low',
      sort_name: 'Name Alphabetical',
      added_to_cart: '✓ Added',
      quick_view: 'Quick View 👁️',
      mood_eyebrow: 'Scent Mood & Atmosphere Portal',
      mood_main_title: 'Choose <em>Your Mood or Moment</em>… Discover Your Scent',
      mood_subtitle: 'A fragrance is more than notes—it is an embodied memory. Pick any atmosphere to reveal matching scents:',
      mood_sound_text: 'Atmosphere Audio',
      mood_reset: 'Show All',
      mood_tag_winter: 'Warmth & Cozy',
      mood_title_winter: 'Cozy Winter Evening',
      mood_desc_winter: 'Velvet vanilla, warm woods & balsamic amber',
      mood_tag_majestic: 'Prestige & Presence',
      mood_title_majestic: 'Distinguished Black-Tie',
      mood_desc_majestic: 'Royal oud, luxury leather & warm spices',
      mood_tag_morning: 'Fresh Energy & Radiance',
      mood_title_morning: 'Radiant Morning Drive',
      mood_desc_morning: 'Sparkling citrus, white florals & ethereal purity',
      mood_tag_romantic: 'Allure & Romance',
      mood_title_romantic: 'Romantic Twilight Mystery',
      mood_desc_romantic: 'Silky musk, rose powder & dark blackberries',
      mood_tag_aquatic: 'Sea Breeze & Freedom',
      mood_title_aquatic: 'Mediterranean Sea Breeze',
      mood_desc_aquatic: 'Aromatic sea mist, ocean spray & azure freshness',
      mab_close: '✕ Back to All Fragrances',
      mab_title_active: 'Atmosphere Active',
      mab_desc_active: 'Displaying curated fragrances tailored to this feeling',
    }
  };

  const storeLayout = window.Rou7StoreLayout;
  const storePage = storeLayout?.currentPage() || 'home';
  // An old ?page= link: show the clean address (/shop, /brands...) and keep the other filters.
  if (storePage !== 'home' && storePage !== 'product' && new URLSearchParams(location.search).has('page')) {
    try {
      const cleanUrl = new URL(location.href);
      cleanUrl.pathname = window.RoohUtils?.storePagePath?.(storePage) || `/${storePage}`;
      cleanUrl.searchParams.delete('page');
      history.replaceState(history.state, '', cleanUrl);
    } catch (_) { /* the address stays as it is */ }
  }
  const storeLayoutPreview = storeLayout?.preview();
  let checkoutSubmitting = false;
  const checkoutLocationPickers = new Map();
  let checkoutStockMessage = '';
  let checkoutSubtotal = 0;
  // { code, discount, subtotal }: the subtotal the discount was checked against.
  let appliedCoupon = null;
  // The subtotal a coupon check is running for, so a re-render does not start the same check again.
  let couponCheckFor = null;
  // The saved welcome code is put in the coupon field once per page load, so removing it sticks.
  let welcomeCouponTried = false;
  // check_coupon and create_public_order answer a wrong code with { error } (so the try is counted).
  const couponError = code => Object.assign(new Error(code), { code: code === 'RATE_LIMITED' ? 'COUPON_RATE_LIMITED' : code });
  let currentLang = 'ar';
  try { currentLang = storeLayoutPreview?.lang || localStorage.getItem('rooh-lang') || 'ar'; } catch (_) {}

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
        brand_ar: 'ماتيير بريمير ماتير premiere',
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
        brand_ar: 'ابراق إبراق ibraq',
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
        brand_ar: 'روح رُوح rou7',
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
        brand_ar: 'روح رُوح rou7',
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
        brand_ar: 'روح رُوح rou7',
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
    },
    {
      id: 'gift-box-royal-duo',
      name: 'بوكس رُوح الملكي (عطرين فاخرين + بوكس إهداء)',
      latin: 'Rou7 Royal Duo Gift Box',
      brand: 'رُوح',
      price: 2800,
      category: 'gifts',
      tag: '🎁 هدايا فاخرة',
      image_url: 'assets/branding/2.svg',
      is_featured: true,
      in_stock: true,
      sort_order: 10,
      notes: JSON.stringify({
        brand: 'رُوح',
        brand_ar: 'روح رُوح rou7',
        desc: 'بوكس إهداء فاخر مخملي من دار رُوح يحتوي على عطرين من اختيارك (٥٠ مل) بتغليف ملكي مع كارت إهداء خاص وريبون ذهبي راقٍ.',
        box_items: 'عطرين فاخرين ٥٠ مل من اختيارك + كارت إهداء وتغليف ملكي',
        is_custom_box: true,
        extra_item_price: 1200,
        max_box_items: 4,
        top_notes: 'نوتات عطرية فاخرة',
        middle_notes: 'عطور رُوح الخاصة',
        base_notes: 'تغليف ملكي أسود وذهبي',
        inspired_by: 'مجموعة رُوح الحصرية للإهداء',
        longevity: 5,
        sillage: 5,
        accords: 'Gift, Luxury, Oriental, Royal',
        main_accord: 'Gift',
        seasons: 'all,night,day'
      })
    },
    {
      id: 'gift-box-elite-trio',
      name: 'بوكس نخبة رُوح الثلاثي (٣ عطور + تغليف إهداء)',
      latin: 'Rou7 Elite Trio Luxury Box',
      brand: 'رُوح',
      price: 3900,
      category: 'gifts',
      tag: '✨ الأكثر طلباً',
      image_url: 'assets/branding/2.svg',
      is_featured: true,
      in_stock: true,
      sort_order: 11,
      notes: JSON.stringify({
        brand: 'رُوح',
        brand_ar: 'روح رُوح rou7',
        desc: 'المجموعة الكاملة لأرقى إبداعات رُوح العطرية؛ ٣ عطور بحجم ٥٠ مل داخل بوكس جلدي فاخر مع بطاقة إهداء مختومة بالذهب.',
        box_items: '٣ عطور بحجم ٥٠ مل + عينات مجانية + بوكس ملكي كبير وكارت إهداء',
        is_custom_box: true,
        extra_item_price: 1200,
        max_box_items: 5,
        top_notes: 'مجموعة متكاملة من أرقى النوتات',
        middle_notes: 'نوتات شرقية وفرنسية ساحرة',
        base_notes: 'ثبات وفوحان استثنائي',
        inspired_by: 'مجموعة النخبة للإهداء',
        longevity: 5,
        sillage: 5,
        accords: 'Gift, Luxury, Trio, Exclusive',
        main_accord: 'Gift',
        seasons: 'all,night,day'
      })
    }
  ];

  const catalogCacheKey = window.RoohConstants?.STORAGE_KEYS?.CACHED_PRODUCTS || 'rooh-public-catalog';
  let products = [];
  // Clean product link, e.g. "/perfume/spanish-tobacco"; takes a product or its id.
  function productHref(productOrId) {
    const id = String(productOrId && typeof productOrId === 'object' ? productOrId.id : productOrId ?? '');
    const product = products.find(p => String(p.id) === id) || (productOrId && typeof productOrId === 'object' ? productOrId : { id });
    return window.RoohUtils?.productPath ? window.RoohUtils.productPath(product, products) : `/perfume/${encodeURIComponent(id)}`;
  }
  try {
    const cachedP = localStorage.getItem(catalogCacheKey);
    if (cachedP && window.RoohPrivacy) {
      const parsed = JSON.parse(cachedP);
      if (Array.isArray(parsed) && parsed.length) {
        products = window.RoohPrivacy.sanitizePublicCatalog(parsed);
      }
    }
  } catch (_) {}
  if (!products.length) {
    products = [...DEFAULT_PRODUCTS];
  }
  const PROMO_KEY = 'rooh-promo';
  const arabicDigits = value => String(value).replace(/[0-9]/g, d => '٠١٢٣٤٥٦٧٨٩'[d]);
  const formatDigits = value => currentLang === 'ar' ? arabicDigits(value) : String(value);
  const moneyAmount = value => formatDigits(Number(value || 0).toLocaleString('en-US'));
  const moneyCurrency = () => currentLang === 'ar' ? 'ج.م' : 'EGP';
  const money = value => `${moneyAmount(value)} ${moneyCurrency()}`;

  let cart = [];
  try {
    const rawCart = JSON.parse(localStorage.getItem('rooh-cart') || '[]');
    cart = window.RoohOrderSecurity ? window.RoohOrderSecurity.sanitizeCartArray(rawCart) : (Array.isArray(rawCart) ? rawCart : []);
  } catch (_) {}
  const shopParams = new URLSearchParams(location.search);
  const requestedCategory = storePage === 'shop' ? shopParams.get('category') : null;
  let activeFilter = ['men', 'women', 'unisex', 'decants', 'boxes'].includes(requestedCategory) ? requestedCategory : 'all';
  let activeBrand = storePage === 'shop' ? (shopParams.get('brand') || '').trim().slice(0, 180) || 'all' : 'all';
  let query = (shopParams.get('q') || '').slice(0, 120);
  // Extra shop filters, kept in the URL (?cat=&family=&type=&size=&price=) so a category page has its own link.
  const refine = { cat: '', family: '', type: '', size: '', price: '' };
  if (storePage === 'shop') {
    for (const key of Object.keys(refine)) refine[key] = (shopParams.get(key) || '').trim().slice(0, 80);
  }
  // refine = picks in the search bar (drive its suggestions); gridRefine = what the collection shows.
  const gridRefine = { ...refine };
  let categories = [];
  let toastTimer;

  // ── Brands Registry Setup ──────────────────────────────────────────────────
  let brands = [];
  let catalogStatus = 'loading';
  let renderedBrandCards = '';
  try {
    const cachedB = localStorage.getItem('rooh-cached-brands');
    if (cachedB) {
      const parsed = JSON.parse(cachedB);
      if (Array.isArray(parsed) && parsed.length) brands = parsed;
    }
  } catch (_) {}

  function brandKey(value) {
    return String(value ?? '').trim().toLowerCase();
  }

  const BRAND_AR_FALLBACKS = {
    'rou7': 'رُوح',
    'matiere premiere': 'ماتيير بريمير',
    'matière première': 'ماتيير بريمير',
    'matiere-premiere': 'ماتيير بريمير',
    'ibraq': 'إبراق',
    'ابراق': 'إبراق',
    'afnan': 'أفنان',
    'افنان': 'أفنان',
    'assaf': 'عساف',
    'le bonheur': 'لابونير',
    'le-bonheur': 'لابونير',
    'laverne': 'لافيرن',
    'dkhoni': 'دخوني',
    'nautica': 'نوتكا',
    'arabian oud': 'العربية للعود',
    'arabian-oud': 'العربية للعود'
  };

  function findBrand(val) {
    const key = brandKey(val);
    if (!key) return null;
    return brands.find(brand => [brand.id, brand.name_en, brand.name_ar].some(name => brandKey(name) === key))
      || brands.find(brand => [brand.name_ar, brand.name_en].some(name => brandKey(name) && key.includes(brandKey(name))));
  }

  const themeButton = $('#themeToggle');

  function setTheme(theme, persist = true) {
    document.body.classList.add('light');
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = '#DCE1DE';
    $$('.brand-logo').forEach(image => {
      image.src = 'assets/branding/1.svg';
    });
    if (persist) {
      try { localStorage.setItem('rooh-theme', 'light'); } catch (_) {}
    }
  }
  setTheme('light', true);

  function setLanguage(lang, persist = true) {
    currentLang = lang === 'en' ? 'en' : 'ar';
    document.documentElement.lang = currentLang;
    document.documentElement.dir  = currentLang === 'ar' ? 'rtl' : 'ltr';
    window.RoohStoreNavigation?.setLanguage(currentLang);

    const t = I18N[currentLang];
    document.title = t.site_title;
    const descMeta = document.querySelector('meta[name="description"]');
    if (descMeta) descMeta.content = t.site_desc;
    const canonUrl = `https://rou7-perfumes.vercel.app${window.RoohUtils?.storePagePath?.(storePage) || '/'}`;
    const canonEl = document.getElementById('canonicalLink') || document.querySelector('link[rel="canonical"]');
    if (canonEl) canonEl.href = canonUrl;
    const ogUrlEl = document.querySelector('meta[property="og:url"]');
    if (ogUrlEl) ogUrlEl.content = canonUrl;

    // Apply translations across all tagged elements
    $$('[data-i18n]').forEach(el => {
      const key = el.dataset.i18n;
      if (key === 'announcement' && currentAnnouncements && currentAnnouncements.top_bar && currentAnnouncements.top_bar_active !== false) {
        el.textContent = currentAnnouncements.top_bar;
        return;
      }
      if (key && key.startsWith('val_') && currentAnnouncements && Array.isArray(currentAnnouncements.values_strip) && currentLang === 'ar') {
        const valIdx = parseInt(key.replace('val_', ''), 10) - 1;
        if (currentAnnouncements.values_strip[valIdx] && currentAnnouncements.values_strip[valIdx].trim()) {
          el.textContent = currentAnnouncements.values_strip[valIdx].trim();
          return;
        }
      }
      if (t[key]) {
        if (t[key].includes('<') || t[key].includes('&')) {
          el.innerHTML = t[key];
        } else {
          el.textContent = t[key];
        }
      }
    });

    $$('[data-i18n-html]').forEach(el => {
      const key = el.dataset.i18nHtml;
      if (t[key]) el.innerHTML = t[key];
    });

    $$('[data-i18n-ph]').forEach(el => {
      const key = el.dataset.i18nPh;
      if (t[key]) el.placeholder = t[key];
    });

    $$('#checkoutForm option[data-location-name]').forEach(option => {
      option.textContent = currentLang === 'ar' ? option.dataset.locationNameAr : option.dataset.locationName;
    });

    // Update switcher buttons
    const langText = $('#langText');
    if (langText) langText.textContent = t.lang_btn_code;
    const langToggle = $('#langToggle');
    if (langToggle) {
      langToggle.setAttribute('title', t.lang_switch_title);
      langToggle.setAttribute('aria-label', t.lang_switch_title);
    }
    const mobileLangText = $('#mobileLangText');
    if (mobileLangText) mobileLangText.textContent = t.lang_btn_mobile;

    // Update floating WhatsApp link
    const waFloat = $('#whatsappFloat');
    if (waFloat) {
      waFloat.href = `${WHATSAPP_BASE_URL}&text=${encodeURIComponent(t.wa_inquiry_msg)}`;
    }

    if (persist && !storeLayoutPreview) {
      try { localStorage.setItem('rooh-lang', currentLang); } catch (_) {}
    }

    updateMoodPortalLang();
    renderProducts();
    renderHeroProduct();
    renderStorySpotlight();
    updateCart();
    if (typeof quizModal !== 'undefined' && quizModal && quizModal.classList.contains('open')) {
      renderQuizStep();
    }
    applyStoreLayout();
  }

  function updateMoodPortalLang() {
    if (activeMood && MOOD_PROFILES[activeMood]) {
      const prof = MOOD_PROFILES[activeMood];
      const isAr = currentLang === 'ar';
      const mabTitle = $('#mabTitle');
      const mabDesc = $('#mabDesc');
      if (mabTitle) mabTitle.textContent = isAr ? `أجواء اللحظة: ${prof.ar}` : `Atmosphere: ${prof.en}`;
      if (mabDesc) mabDesc.textContent = isAr ? `نعرض لك العطور المختارة بعناية لترافق ${prof.ar}` : `Showcasing fragrances harmonized with ${prof.en}`;
    }
  }

  function escapeHtml(value) {
    if (value === null || value === undefined) return '';
    return String(value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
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

  function openProductDetails(id) {
    if (!id) return;
    window.location.href = `${productHref(id)}`;
  }

  // ── Web Audio Engine for Homepage & Mood Portal ──────────────────
  class PerfumeAudioEngine {
    constructor() {
      this.ctx = null;
      this.ambientNodes = [];
      this.activeMood = null;
    }

    ensureContext() {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) this.ctx = new AudioCtx();
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume();
      }
      return this.ctx;
    }

    stopAmbient() {
      if (this.ambientTimers) {
        this.ambientTimers.forEach(t => clearInterval(t));
        this.ambientTimers = [];
      }
      this.ambientNodes.forEach(n => {
        try {
          if (n.stop) n.stop();
          if (n.disconnect) n.disconnect();
        } catch (_) {}
      });
      this.ambientNodes = [];
      this.activeMood = null;
    }

    createPinkNoiseBuffer(ctx, duration = 3.5) {
      const total = Math.floor(ctx.sampleRate * duration);
      const buffer = ctx.createBuffer(1, total, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < total; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.085;
        b6 = white * 0.115926;
      }
      return buffer;
    }

    createBrownNoiseBuffer(ctx, duration = 3.5) {
      const total = Math.floor(ctx.sampleRate * duration);
      const buffer = ctx.createBuffer(1, total, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      let lastOut = 0.0;
      for (let i = 0; i < total; i++) {
        const white = Math.random() * 2 - 1;
        data[i] = (lastOut + (0.02 * white)) / 1.02;
        lastOut = data[i];
        data[i] *= 1.8;
      }
      return buffer;
    }

    createFireplaceCrackleBuffer(ctx, duration = 3.0) {
      const total = Math.floor(ctx.sampleRate * duration);
      const buffer = ctx.createBuffer(1, total, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < total; i++) {
        data[i] = (Math.random() * 2 - 1) * 0.003;
      }
      const numPops = 70;
      for (let p = 0; p < numPops; p++) {
        const startIdx = Math.floor(Math.random() * (total - 500));
        const popLen = Math.floor(ctx.sampleRate * (0.002 + Math.random() * 0.004));
        const amp = 0.25 + Math.random() * 0.7;
        const sign = Math.random() > 0.5 ? 1 : -1;
        for (let j = 0; j < popLen; j++) {
          const t = j / ctx.sampleRate;
          const decay = Math.exp(-t * 1200);
          data[startIdx + j] += (Math.random() * 2 - 1) * decay * amp * sign;
        }
      }
      return buffer;
    }

    createCricketsBuffer(ctx, duration = 3.0) {
      const total = Math.floor(ctx.sampleRate * duration);
      const buffer = ctx.createBuffer(1, total, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      const chirpStarts = [0.25, 1.6];
      chirpStarts.forEach(startSec => {
        const startIdx = Math.floor(startSec * ctx.sampleRate);
        const packetLen = Math.floor(0.32 * ctx.sampleRate);
        for (let i = 0; i < packetLen; i++) {
          const t = i / ctx.sampleRate;
          const carrier = Math.sin(2 * Math.PI * 4500 * t);
          const mod = Math.max(0, Math.sin(2 * Math.PI * 30 * t));
          const env = Math.sin(Math.PI * (i / packetLen));
          data[startIdx + i] += carrier * mod * env * 0.07;
        }
      });
      return buffer;
    }

    playMoodAmbient(moodKey) {
      this.stopAmbient();
      if (!moodKey) return;

      try {
        const ctx = this.ensureContext();
        if (!ctx) return;
        this.activeMood = moodKey;
        this.ambientTimers = [];

        const masterGain = ctx.createGain();
        masterGain.gain.setValueAtTime(0.001, ctx.currentTime);
        masterGain.gain.linearRampToValueAtTime(0.12, ctx.currentTime + 0.9);
        masterGain.connect(ctx.destination);
        this.ambientNodes.push(masterGain);

        // 1. Winter Cozy: Warm crackling wood fire + soft cozy rain
        if (moodKey === 'winter_cozy') {
          const brownBuf = this.createBrownNoiseBuffer(ctx, 3.5);
          const rumble = ctx.createBufferSource();
          rumble.buffer = brownBuf;
          rumble.loop = true;
          const rumbleFilter = ctx.createBiquadFilter();
          rumbleFilter.type = 'lowpass';
          rumbleFilter.frequency.setValueAtTime(160, ctx.currentTime);
          const rumbleGain = ctx.createGain();
          rumbleGain.gain.value = 0.35;
          rumble.connect(rumbleFilter);
          rumbleFilter.connect(rumbleGain);
          rumbleGain.connect(masterGain);
          rumble.start();
          this.ambientNodes.push(rumble);

          const crackleBuf = this.createFireplaceCrackleBuffer(ctx, 3.0);
          const crackleSrc = ctx.createBufferSource();
          crackleSrc.buffer = crackleBuf;
          crackleSrc.loop = true;
          const crackleFilter = ctx.createBiquadFilter();
          crackleFilter.type = 'highpass';
          crackleFilter.frequency.setValueAtTime(900, ctx.currentTime);
          const crackleGain = ctx.createGain();
          crackleGain.gain.value = 0.55;
          crackleSrc.connect(crackleFilter);
          crackleFilter.connect(crackleGain);
          crackleGain.connect(masterGain);
          crackleSrc.start();
          this.ambientNodes.push(crackleSrc);

          const rainBuf = this.createPinkNoiseBuffer(ctx, 3.0);
          const rainSrc = ctx.createBufferSource();
          rainSrc.buffer = rainBuf;
          rainSrc.loop = true;
          const rainFilter = ctx.createBiquadFilter();
          rainFilter.type = 'bandpass';
          rainFilter.frequency.setValueAtTime(750, ctx.currentTime);
          rainFilter.Q.value = 0.9;
          const rainGain = ctx.createGain();
          rainGain.gain.value = 0.22;
          rainSrc.connect(rainFilter);
          rainFilter.connect(rainGain);
          rainGain.connect(masterGain);
          rainSrc.start();
          this.ambientNodes.push(rainSrc);

        // 2. Majestic Power: Desert night breeze & serene wind over dunes
        } else if (moodKey === 'majestic_power') {
          const windBuf = this.createBrownNoiseBuffer(ctx, 4.0);
          const windSrc = ctx.createBufferSource();
          windSrc.buffer = windBuf;
          windSrc.loop = true;
          const windFilter = ctx.createBiquadFilter();
          windFilter.type = 'bandpass';
          windFilter.frequency.setValueAtTime(220, ctx.currentTime);
          windFilter.Q.value = 2.0;

          const lfo = ctx.createOscillator();
          lfo.frequency.setValueAtTime(0.07, ctx.currentTime);
          const lfoFilterGain = ctx.createGain();
          lfoFilterGain.gain.value = 90;
          lfo.connect(lfoFilterGain);
          lfoFilterGain.connect(windFilter.frequency);

          const windGain = ctx.createGain();
          windGain.gain.value = 0.45;
          windSrc.connect(windFilter);
          windFilter.connect(windGain);
          windGain.connect(masterGain);
          windSrc.start();
          lfo.start();
          this.ambientNodes.push(windSrc, lfo);

        // 3. Morning Radiance: Fresh garden breeze + natural birdsong chirps
        } else if (moodKey === 'morning_radiance') {
          const breezeBuf = this.createPinkNoiseBuffer(ctx, 3.0);
          const breezeSrc = ctx.createBufferSource();
          breezeSrc.buffer = breezeBuf;
          breezeSrc.loop = true;
          const breezeFilter = ctx.createBiquadFilter();
          breezeFilter.type = 'bandpass';
          breezeFilter.frequency.setValueAtTime(1400, ctx.currentTime);
          breezeFilter.Q.value = 0.7;
          const breezeGain = ctx.createGain();
          breezeGain.gain.value = 0.32;
          breezeSrc.connect(breezeFilter);
          breezeFilter.connect(breezeGain);
          breezeGain.connect(masterGain);
          breezeSrc.start();
          this.ambientNodes.push(breezeSrc);

          const triggerBirdChirp = () => {
            if (!this.activeMood || this.activeMood !== 'morning_radiance') return;
            try {
              const now = ctx.currentTime;
              const osc = ctx.createOscillator();
              const g = ctx.createGain();
              const dur = 0.075;
              osc.type = 'sine';
              osc.frequency.setValueAtTime(4300, now);
              osc.frequency.exponentialRampToValueAtTime(2500, now + dur);
              g.gain.setValueAtTime(0.001, now);
              g.gain.linearRampToValueAtTime(0.045, now + 0.012);
              g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
              osc.connect(g);
              g.connect(masterGain);
              osc.start(now);
              osc.stop(now + dur + 0.02);

              if (Math.random() > 0.35) {
                const t2 = now + 0.11;
                const dur2 = 0.06;
                const osc2 = ctx.createOscillator();
                const g2 = ctx.createGain();
                osc2.type = 'sine';
                osc2.frequency.setValueAtTime(3600, t2);
                osc2.frequency.exponentialRampToValueAtTime(2900, t2 + dur2);
                g2.gain.setValueAtTime(0.001, t2);
                g2.gain.linearRampToValueAtTime(0.035, t2 + 0.01);
                g2.gain.exponentialRampToValueAtTime(0.0001, t2 + dur2);
                osc2.connect(g2);
                g2.connect(masterGain);
                osc2.start(t2);
                osc2.stop(t2 + dur2 + 0.02);
              }
            } catch (_) {}
          };

          setTimeout(triggerBirdChirp, 400);
          const birdTimer = setInterval(triggerBirdChirp, 3200);
          this.ambientTimers.push(birdTimer);

        // 4. Romantic Twilight: Gentle rain patter on leaves & night garden crickets
        } else if (moodKey === 'romantic_twilight') {
          const rainBuf = this.createPinkNoiseBuffer(ctx, 3.5);
          const rainSrc = ctx.createBufferSource();
          rainSrc.buffer = rainBuf;
          rainSrc.loop = true;
          const rainFilter = ctx.createBiquadFilter();
          rainFilter.type = 'lowpass';
          rainFilter.frequency.setValueAtTime(1100, ctx.currentTime);
          const rainGain = ctx.createGain();
          rainGain.gain.value = 0.38;
          rainSrc.connect(rainFilter);
          rainFilter.connect(rainGain);
          rainGain.connect(masterGain);
          rainSrc.start();
          this.ambientNodes.push(rainSrc);

          const cricketBuf = this.createCricketsBuffer(ctx, 3.0);
          const cricketSrc = ctx.createBufferSource();
          cricketSrc.buffer = cricketBuf;
          cricketSrc.loop = true;
          const cricketFilter = ctx.createBiquadFilter();
          cricketFilter.type = 'bandpass';
          cricketFilter.frequency.setValueAtTime(4500, ctx.currentTime);
          cricketFilter.Q.value = 3.0;
          const cricketGain = ctx.createGain();
          cricketGain.gain.value = 0.35;
          cricketSrc.connect(cricketFilter);
          crackleFilter = null;
          cricketFilter.connect(cricketGain);
          cricketGain.connect(masterGain);
          cricketSrc.start();
          this.ambientNodes.push(cricketSrc);

        // 5. Aquatic Freedom: Rolling ocean waves crashing softly and receding with sea foam
        } else if (moodKey === 'aquatic_freedom') {
          const oceanBuf = this.createBrownNoiseBuffer(ctx, 4.0);
          const oceanSrc = ctx.createBufferSource();
          oceanSrc.buffer = oceanBuf;
          oceanSrc.loop = true;

          const oceanFilter = ctx.createBiquadFilter();
          oceanFilter.type = 'bandpass';
          oceanFilter.frequency.setValueAtTime(320, ctx.currentTime);
          oceanFilter.Q.value = 1.9;

          const swellLfo = ctx.createOscillator();
          swellLfo.frequency.setValueAtTime(0.12, ctx.currentTime);
          const swellFreqMod = ctx.createGain();
          swellFreqMod.gain.value = 240;
          swellLfo.connect(swellFreqMod);
          swellFreqMod.connect(oceanFilter.frequency);

          const oceanGain = ctx.createGain();
          oceanGain.gain.value = 0.38;

          oceanSrc.connect(oceanFilter);
          oceanFilter.connect(oceanGain);
          oceanGain.connect(masterGain);
          oceanSrc.start();
          swellLfo.start();
          this.ambientNodes.push(oceanSrc, swellLfo);

          const foamBuf = this.createPinkNoiseBuffer(ctx, 3.0);
          const foamSrc = ctx.createBufferSource();
          foamSrc.buffer = foamBuf;
          foamSrc.loop = true;
          const foamFilter = ctx.createBiquadFilter();
          foamFilter.type = 'highpass';
          foamFilter.frequency.setValueAtTime(2600, ctx.currentTime);
          const foamGain = ctx.createGain();
          foamGain.gain.value = 0.08;
          foamSrc.connect(foamFilter);
          foamFilter.connect(foamGain);
          foamGain.connect(masterGain);
          foamSrc.start();
          this.ambientNodes.push(foamSrc);
        }
      } catch (err) {
        console.warn('Mood nature audio failed:', err);
      }
    }
  }

  const homeAudio = new PerfumeAudioEngine();
  let activeMood = null;
  let isMoodAudioPlaying = false;

  const MOOD_PROFILES = {
    winter_cozy: {
      ar: 'سهرة شتوية دافئة',
      en: 'Cozy Winter Evening',
      icon: '☕',
      badgeAr: '✨ خيارك المثالي لسهرة الشتاء',
      badgeEn: '✨ Perfect for a cozy winter evening',
      auraColor: '#e07a5f',
      keywords: ['vanilla', 'sweet', 'amber', 'woody', 'tonka', 'warm', 'عنبر', 'فانيليا', 'خشب', 'تونكا', 'دافئ', 'شتاء', 'خريف', 'winter', 'fall']
    },
    majestic_power: {
      ar: 'حضور رسمي استثنائي',
      en: 'Majestic Official Presence',
      icon: '👑',
      badgeAr: '👑 هيبة وفخامة لا تُنسى',
      badgeEn: '👑 Unforgettable Majestic Presence',
      auraColor: '#d4af37',
      keywords: ['oriental', 'leather', 'smoky', 'spicy', 'woody', 'oud', 'patchouli', 'عود', 'جلود', 'بخور', 'توابل', 'شرقي', 'باتشولي', 'صندل']
    },
    morning_radiance: {
      ar: 'صباح مشرق وثقة متجددة',
      en: 'Radiant Morning & Fresh Energy',
      icon: '🌅',
      badgeAr: '☀️ إشراقة صباحية مفعمة بالطاقة',
      badgeEn: '☀️ Radiant Morning Freshness',
      auraColor: '#f6bd60',
      keywords: ['citrus', 'floral', 'fresh', 'bergamot', 'orange blossom', 'neroli', 'حمضيات', 'منعش', 'برغموت', 'زهور', 'نقاء', 'spring', 'summer', 'ربيع', 'صيف', 'نهاري']
    },
    romantic_twilight: {
      ar: 'غموض رومانسي ساحر',
      en: 'Romantic Twilight & Sensual Night',
      icon: '🌙',
      badgeAr: '🌙 جاذبية رومانسية مخملية',
      badgeEn: '🌙 Velvet Romantic Allure',
      auraColor: '#f5a5ad',
      keywords: ['rose', 'powdery', 'musk', 'musky', 'berry', 'sweet', 'floral', 'ورد', 'بودري', 'مسك', 'رومانسي', 'توت', 'ناعم', 'سهرة', 'night']
    },
    aquatic_freedom: {
      ar: 'نسيم البحر وحرية الصيف',
      en: 'Aquatic Breeze & Summer Freedom',
      icon: '🌊',
      badgeAr: '🌊 نسيم منعش يمنحك شعور الحرية',
      badgeEn: '🌊 Refreshing Aquatic Breeze',
      auraColor: '#48cae4',
      keywords: ['aquatic', 'marine', 'fresh', 'sea', 'citrus', 'mint', 'aromatic', 'مائي', 'بحر', 'منعش', 'صيفي', 'نعناع', 'أروماتك']
    }
  };

  function getProductMoodScore(product, moodKey) {
    if (!moodKey || !MOOD_PROFILES[moodKey]) return 0;
    const profile = MOOD_PROFILES[moodKey];
    const d = unpackProduct(product);
    const text = `${product.name} ${product.latin || ''} ${product.notes || ''} ${d.accords || ''} ${d.seasons || ''} ${d.main_accord || ''} ${d.top_notes || ''} ${d.middle_notes || ''} ${d.base_notes || ''} ${d.inspired_by || ''}`.toLowerCase();
    let score = 0;
    for (const kw of profile.keywords) {
      if (text.includes(kw.toLowerCase())) score += 10;
    }
    return score;
  }

  // ── Announcements & Campaign Management ──────────────────────────────
  let promoTimer;
  let currentAnnouncements = null;
  let currentSpotlightPerfume = null;

  function renderStorySpotlight() {
    if (storePage !== 'home') return;
    const storySection = $('#story');
    if (!storySection) return;

    const available = (products || []).filter(p => p.name !== '__system_announcements__' && p.name !== '__system_brands__' && p.name !== '__system_orders_meta__' && p.in_stock !== false);
    if (!available.length) return;

    const data = currentAnnouncements || {};
    const spotlightTargetId = window.RoohUtils?.resolveSpotlightTargetId?.(products, data) || '';
    let target = spotlightTargetId
      ? available.find(p => String(p.id) === String(spotlightTargetId))
      : null;
    if (!target && data.spotlight_perfume_id) {
      target = available.find(p => String(p.id) === String(data.spotlight_perfume_id));
    }
    if (!target) {
      target = available[0];
    }
    currentSpotlightPerfume = target;

    // Bottle Wrapper & Image Links
    const storyBottleWrap = $('#storyBottleWrapper');
    if (storyBottleWrap && target) {
      storyBottleWrap.href = `${productHref(target.id)}`;
      storyBottleWrap.setAttribute('title', currentLang === 'ar' ? `عرض تفاصيل وتحليل عطر ${target.name}` : `View fragrance profile for ${target.latin || target.name}`);
      storyBottleWrap.onclick = (e) => {
        if (!e.ctrlKey && !e.metaKey && !e.shiftKey) {
          e.preventDefault();
          openProductDetails(target.id);
        }
      };
      // Instant touch navigation on mobile devices without tap delay or swipe conflicts
      let touchMoved = false;
      storyBottleWrap.ontouchstart = () => { touchMoved = false; };
      storyBottleWrap.ontouchmove = () => { touchMoved = true; };
      storyBottleWrap.ontouchend = (e) => {
        if (!touchMoved) {
          e.preventDefault();
          openProductDetails(target.id);
        }
      };
    }

    // Bottle Image
    const bottleImg = $('#storyProductImage');
    const safeBottleSrc = safeMediaUrl(target.image_url, '');
    if (bottleImg && safeBottleSrc) {
      applyCorsAttrIfStorage(bottleImg, safeBottleSrc);
      bottleImg.src = safeBottleSrc;
      bottleImg.alt = target.name;
      bottleImg.style.cursor = 'pointer';
      bottleImg.onclick = (e) => {
        e.stopPropagation();
        openProductDetails(target.id);
      };
    }

    // Badge
    const badgeEl = $('#storyOfferBadge');
    if (badgeEl) {
      const badgeText = data.spotlight_badge || I18N[currentLang].spotlight_badge_default || '✨ عطر اليوم المميز';
      badgeEl.textContent = badgeText;
      badgeEl.style.display = data.spotlight_active !== false ? '' : 'none';
      badgeEl.style.cursor = 'pointer';
      badgeEl.onclick = (e) => {
        e.stopPropagation();
        openProductDetails(target.id);
      };
    }

    // Headings / Content
    const headingEl = $('#storyHeading');
    const descEl = $('#storyDescription');
    const d = unpackProduct(target);
    const prodName = currentLang === 'en' ? (target.latin || target.name) : target.name;

    if (headingEl) {
      if (data.spotlight_title && data.spotlight_active !== false) {
        headingEl.innerHTML = escapeHtml(data.spotlight_title);
      } else {
        const ovT = getHomeText('story', 'title');
        headingEl.innerHTML = ovT
          ? formatHomeText(ovT)
          : (currentLang === 'ar'
            ? `العطر لغةٌ<br>تسبق <em>الكلام</em>`
            : `Fragrance is a language<br>before <em>words</em>`);
      }
    }

    if (descEl) {
      if (data.spotlight_desc && data.spotlight_active !== false) {
        descEl.textContent = currentLang === 'ar'
          ? (window.PerfumeI18n ? window.PerfumeI18n.translateDesc(data.spotlight_desc, 'ar', target.id, target.name) : data.spotlight_desc)
          : (window.PerfumeI18n ? window.PerfumeI18n.translateDesc(data.spotlight_desc, 'en', target.id, target.latin || target.name) : data.spotlight_desc);
      } else {
        const ovD = getHomeText('story', 'text');
        if (ovD) {
          descEl.textContent = ovD;
        } else {
          const localized = window.PerfumeI18n ? window.PerfumeI18n.getLocalizedProduct(target, currentLang) : null;
          descEl.textContent = (localized && localized.desc) ? localized.desc : (currentLang === 'ar' ? 'عطر فاخر صُنع بعناية ليعكس حضورك المتميز ويترك أثراً لا يُنسى في كل لحظة.' : 'An exquisite fragrance meticulously blended to reflect your unique presence and leave an indelible impression.');
        }
      }
    }

    // Spotlight Box & Pricing
    const box = $('#storySpotlightBox');
    const quickAddBtn = $('#storyQuickAddBtn');
    const detailsBtn = $('#storyDetailsBtn');
    const currentPriceEl = $('#storyCurrentPrice');
    const oldPriceEl = $('#storyOldPrice');
    const discountTag = $('#storyDiscountTag');
    const priceLabel = $('#storyPriceLabel');
    const quickAddText = $('#storyQuickAddText');

    if (box) {
      const isActive = data.spotlight_active !== false;
      box.hidden = !isActive;
      if (isActive) {
        // Use pricing engine to account for product sale_price, storewide discount, and custom spotlight_price
        const pricing = computeProductPrice(target, data);
        const customSpotlightPrice = Number(data.spotlight_price);

        let activePrice = pricing.price;
        let originalPrice = pricing.originalPrice || target.price;
        let hasDiscount = pricing.hasDiscount;
        let discountBadge = pricing.discountBadge;
        let savedAmount = pricing.savedAmount;

        // Custom spotlight price takes precedence if lower than original price
        if (customSpotlightPrice && customSpotlightPrice > 0 && customSpotlightPrice < originalPrice) {
          activePrice = customSpotlightPrice;
          hasDiscount = true;
          savedAmount = originalPrice - customSpotlightPrice;
          const pct = Math.round((savedAmount / originalPrice) * 100);
          discountBadge = currentLang === 'ar' ? `خصم ${arabicDigits(pct)}٪` : `${pct}% OFF`;
        }

        if (priceLabel) {
          priceLabel.textContent = hasDiscount
            ? (I18N[currentLang].spotlight_price_label || (currentLang === 'ar' ? 'السعر بالعرض:' : 'Offer Price:'))
            : (currentLang === 'ar' ? 'السعر:' : 'Price:');
        }

        if (currentPriceEl) currentPriceEl.textContent = money(activePrice);

        // Dynamic accent color shift based on product's main accord
        const accordColors = {
          sweet: '#EC407A', woody: '#8B5A2B', vanilla: '#D4A373',
          oriental: '#8E24AA', amber: '#C58F28', spicy: '#E65100',
          fresh: '#00ACC1', floral: '#E91E63', citrus: '#FBC02D',
          oud: '#4A2C11', tobacco: '#795548', musky: '#90A4AE',
          fruity: '#FB8C00', aquatic: '#0288D1', leather: '#5D4037',
          powdery: '#78909C', aromatic: '#43A047'
        };
        const d = unpackProduct(target);
        const mainAccord = (d.main_accord || '').toLowerCase();
        const accordColor = accordColors[mainAccord] || '#f5a5ad';
        document.documentElement.style.setProperty('--story-accent', accordColor);
        const storyArt = $('#storyArt');
        if (storyArt) {
          storyArt.style.setProperty('--story-accent', accordColor);
        }

        if (oldPriceEl) {
          if (hasDiscount && originalPrice > activePrice) {
            oldPriceEl.style.display = 'inline-block';
            oldPriceEl.textContent = money(originalPrice);
          } else {
            oldPriceEl.style.display = 'none';
          }
        }

        if (discountTag) {
          if (hasDiscount && savedAmount > 0) {
            discountTag.style.display = 'inline-flex';
            const saveText = currentLang === 'ar' ? `وفر ${money(savedAmount)}` : `Save ${money(savedAmount)}`;
            discountTag.textContent = discountBadge ? `${discountBadge} · ${saveText}` : saveText;
          } else {
            discountTag.style.display = 'none';
          }
        }

        if (quickAddText) {
          quickAddText.textContent = hasDiscount
            ? (I18N[currentLang].spotlight_quick_buy || (currentLang === 'ar' ? 'أضف إلى السلة بالعرض' : 'Add to Bag with Offer'))
            : (I18N[currentLang].add_to_bag || (currentLang === 'ar' ? 'أضف إلى السلة' : 'Add to Bag'));
        }

        // Action Buttons
        if (quickAddBtn) {
          quickAddBtn.onclick = (e) => {
            e.stopPropagation();
            addToCart(target.id, quickAddBtn, hasDiscount ? activePrice : null);
          };
        }
        if (detailsBtn) {
          detailsBtn.onclick = (e) => {
            e.stopPropagation();
            openProductDetails(target.id);
          };
        }
      }
    }
  }

  function initStoryParallax() {
    const storyArt = $('#storyArt');
    const storyBottleWrap = $('#storyBottleWrapper');
    const ring1 = document.querySelector('.story-ring.ring-1');
    const ring2 = document.querySelector('.story-ring.ring-2');

    if (!storyArt || !storyBottleWrap) return;

    // Only run hover parallax on fine pointers (desktop mouse) to prevent canceling mobile touch taps
    if (window.matchMedia && window.matchMedia('(pointer: fine)').matches) {
      storyArt.addEventListener('mousemove', e => {
        const rect = storyArt.getBoundingClientRect();
        const x = ((e.clientX - rect.left) / rect.width) - 0.5;
        const y = ((e.clientY - rect.top) / rect.height) - 0.5;

        storyBottleWrap.style.transform = `perspective(700px) rotateY(${x * 24}deg) rotateX(${-y * 24}deg) translateY(-8px) scale(1.05)`;
        if (ring1) ring1.style.transform = `translate(${x * -20}px, ${y * -20}px)`;
        if (ring2) ring2.style.transform = `translate(${x * 15}px, ${y * 15}px)`;
      });

      storyArt.addEventListener('mouseleave', () => {
        storyBottleWrap.style.transform = '';
        if (ring1) ring1.style.transform = '';
        if (ring2) ring2.style.transform = '';
      });
    }

    storyArt.addEventListener('click', e => {
      if (e.target.closest('#storyQuickAddBtn, #storyDetailsBtn')) return;
      const targetId = (currentSpotlightPerfume && currentSpotlightPerfume.id) || (products && products[0] && products[0].id);
      if (targetId) {
        openProductDetails(targetId);
      }
    });

    // Generate floating particles
    const particlesContainer = $('#storyParticles');
    if (particlesContainer) {
      for (let i = 0; i < 12; i++) {
        const p = document.createElement('div');
        p.className = 'story-particle';
        p.style.left = `${Math.random() * 100}%`;
        p.style.top = `${Math.random() * 100}%`;
        p.style.animationDelay = `${Math.random() * 8}s`;
        p.style.animationDuration = `${6 + Math.random() * 4}s`;
        particlesContainer.appendChild(p);
      }
    }
  }

  function formatHomeText(value) {
    return escapeHtml(value).replace(/\*(.+?)\*/g, '<em>$1</em>').replace(/\n/g, '<br>');
  }

  function getHomeText(sectionId, field) {
    const config = storeLayoutPreview?.layout || currentAnnouncements?.store_layout;
    const section = (config?.pages?.home || currentAnnouncements?.home_layout)?.sections?.[sectionId];
    const value = section?.[field + '_' + currentLang];
    return typeof value === 'string' ? value.trim() : '';
  }

  function applyStoreLayout() {
    storeLayout?.apply(currentAnnouncements, currentLang, storeLayoutPreview);
    const legacyCollection = currentAnnouncements?.home_layout?.sections?.collection;
    const finder = $('#scentFinderBanner');
    const mood = $('#moodPortalSection');
    if (finder) finder.style.display = legacyCollection?.show_finder === false ? 'none' : '';
    if (mood) mood.style.display = legacyCollection?.show_mood === false ? 'none' : '';
  }

  function scrollToCollection() {
    const collection = $('#collection');
    if (collection?.hidden && storeLayout) {
      const target = new URL(storeLayout.href('shop'), location.href);
      if (query) target.searchParams.set('q', query);
      target.hash = 'collection';
      location.assign(target.href);
    } else collection?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function applyAnnouncements(data) {
    if (!data) return;
    currentAnnouncements = data;
    clearTimeout(promoTimer);

    // 1. Top Announcement Bar
    const topBar = document.querySelector('.announcement') || $('#topAnnouncement');
    if (topBar) {
      if (data.top_bar_active === false || !String(data.top_bar || '').trim()) {
        topBar.style.display = 'none';
      } else {
        topBar.style.display = '';
        const textEl = topBar.querySelector('[data-i18n="announcement"]') || topBar.querySelector('.announcement-content') || $('#topAnnouncementText');
        if (data.top_bar && textEl) {
          textEl.textContent = data.top_bar;
        }
      }
    }

    // 2. Main Promo Banner
    const banner = $('#promoBanner');
    if (banner) {
      const now = Date.now();
      const startsAt = data.promo_starts_at ? new Date(data.promo_starts_at).getTime() : -Infinity;
      const endsAt = data.promo_ends_at ? new Date(data.promo_ends_at).getTime() : Infinity;
      const hasValidSchedule = startsAt < endsAt;
      const visible = Boolean(data.promo_active !== false && data.promo_title && hasValidSchedule && now >= startsAt && now < endsAt);
      banner.hidden = !visible;
      if (visible) {
        if ($('#promoTitle')) $('#promoTitle').textContent = data.promo_title;
        if ($('#promoDetails')) {
          $('#promoDetails').textContent = data.promo_details || '';
          $('#promoDetails').hidden = !data.promo_details;
        }
      }
      const nextChange = now < startsAt ? startsAt : endsAt;
      if (data.promo_active !== false && hasValidSchedule && Number.isFinite(nextChange) && nextChange > now) {
        promoTimer = setTimeout(() => applyAnnouncements(data), Math.min(nextChange - now + 50, 2147483647));
      }
    }

    // 3. Dynamic Story Spotlight Fragrance & Storewide Discount Re-render
    renderStorySpotlight();
    renderProducts();

    // 4. Values & Marquee Strip Customization
    if (currentLang === 'ar') {
      const stripEls = document.querySelectorAll('.values-strip > div > span[data-i18n], .values > div > span[data-i18n]');
      const rawItems = Array.isArray(data.values_strip) && data.values_strip.length
        ? data.values_strip
        : [data.ticker_item_3, data.ticker_item_2, data.ticker_item_1, data.ticker_item_4, data.ticker_item_5];
      const items = rawItems
        .map(v => String(v || '').trim())
        .filter(v => v && v !== '\u0647\u0639\u0639');
      if (items.length) {
        stripEls.forEach((el, idx) => {
          if (items[idx]) {
            el.textContent = items[idx];
          }
        });
      }
    }

    // 5. Dynamic Homepage Sections Layout & Overrides
    applyStoreLayout();
  }

  function loadAnnouncements(useCache = false) {
    try {
      const stored = useCache && (localStorage.getItem('rooh-announcements') || localStorage.getItem('rooh-campaign-settings') || localStorage.getItem('rooh-promo'));
      if (stored) {
        const parsed = JSON.parse(stored);
        applyAnnouncements({
          top_bar: parsed.top_bar,
          top_bar_active: parsed.top_bar_active !== false,
          promo_title: parsed.promo_title || parsed.title,
          promo_details: parsed.promo_details !== undefined ? parsed.promo_details : parsed.details,
          promo_starts_at: parsed.promo_starts_at || parsed.startsAt,
          promo_ends_at: parsed.promo_ends_at || parsed.endsAt,
          promo_active: parsed.promo_active !== undefined ? parsed.promo_active : (parsed.active !== false),
          spotlight_perfume_id: parsed.spotlight_perfume_id,
          spotlight_badge: parsed.spotlight_badge,
          spotlight_price: parsed.spotlight_price,
          spotlight_title: parsed.spotlight_title,
          spotlight_desc: parsed.spotlight_desc,
          spotlight_active: parsed.spotlight_active !== false,
          storewide_discount_active: parsed.storewide_discount_active || false,
          storewide_discount_percent: parsed.storewide_discount_percent || '',
          storewide_discount_scope: parsed.storewide_discount_scope || 'only_no_custom',
          storewide_discount_badge: parsed.storewide_discount_badge || '',
          values_strip: parsed.values_strip || null,
          home_layout: parsed.home_layout || null,
          store_layout: parsed.store_layout
        });
      }
    } catch (_) {}

    const fetchConf = window.RoohPrivacy
      ? window.RoohPrivacy.fetchPublicConfig(SUPABASE_URL, SUPABASE_ANON, '__system_announcements__')
      : Promise.resolve(null);
    return fetchConf
      .then(data => {
        if (data && typeof data === 'object' && JSON.stringify(data) !== JSON.stringify(currentAnnouncements)) {
          try { localStorage.setItem('rooh-announcements', JSON.stringify(data)); } catch (_) {}
          applyAnnouncements(data);
        }
      })
      .catch(err => console.warn('Announcements fetch error:', err));
  }

  function loadBrands() {
    const fetchBrands = window.RoohPrivacy
      ? window.RoohPrivacy.fetchPublicConfig(SUPABASE_URL, SUPABASE_ANON, '__system_brands__')
      : Promise.resolve(null);
    return fetchBrands
      .then(data => {
        if (Array.isArray(data) && JSON.stringify(data) !== JSON.stringify(brands)) {
          brands = data;
          try { localStorage.setItem('rooh-cached-brands', JSON.stringify(data)); } catch (_) {}
          renderProducts();
        }
      })
      .catch(() => {});
  }

  function loadCategories() {
    // Inside .then so a missing fetch cannot break page start-up.
    return Promise.resolve()
      .then(() => fetch(`${SUPABASE_URL}/rest/v1/rpc/get_public_categories`, {
        method: 'POST',
        headers: { apikey: SUPABASE_ANON, Authorization: `Bearer ${SUPABASE_ANON}`, 'Content-Type': 'application/json' },
        body: '{}',
      }))
      .then(res => (res.ok ? res.json() : []))
      .then(data => {
        if (Array.isArray(data) && data.length) {
          categories = data;
          renderProducts();
        }
      })
      .catch(() => {});
  }

  const CONCENTRATION_LABELS = {
    edc: ['كولونيا', 'Eau de Cologne'],
    edt: ['أو دو تواليت', 'Eau de Toilette'],
    edp: ['أو دو بارفان', 'Eau de Parfum'],
    parfum: ['بارفان', 'Parfum'],
    extrait: ['إكستريه دو بارفان', 'Extrait de Parfum'],
    oil: ['زيت عطري', 'Perfume oil'],
  };

  function renderRefineControls(catalog) {
    const ar = currentLang === 'ar';
    const facets = catalog.map(productFacets);
    const uniq = values => [...new Set(values.filter(Boolean))];
    const name = c => c[`name_${currentLang}`] || c.name_ar;
    const fill = (id, allLabel, options) => {
      const sel = $(id);
      if (!sel) return;
      const key = sel.dataset.refine;
      sel.hidden = options.length < (key === 'cat' ? 1 : 2);
      const html = `<option value="">${escapeHtml(allLabel)}</option>`
        + options.map(([value, label]) => `<option value="${escapeHtml(value)}">${escapeHtml(label)}</option>`).join('');
      if (sel.dataset.html !== html) {
        sel.innerHTML = html;
        sel.dataset.html = html;
      }
      sel.value = options.some(([value]) => value === refine[key]) ? refine[key] : '';
    };
    const tops = categories.filter(c => !c.parent_id || !categories.some(p => String(p.id) === String(c.parent_id)));
    fill('#refineCategory', ar ? 'كل الأقسام' : 'All categories', tops.flatMap(top => [
      [top.slug, name(top)],
      ...categories.filter(c => String(c.parent_id) === String(top.id)).map(c => [c.slug, `— ${name(c)}`]),
    ]));
    fill('#refineFamily', ar ? 'كل العائلات العطرية' : 'All scent families',
      uniq(facets.flatMap(f => f.families)).sort().map(v => [v, getAccordMeta(v)[currentLang] || v]));
    fill('#refineType', ar ? 'كل التركيزات' : 'All concentrations',
      uniq(facets.map(f => f.type)).map(v => [v, (CONCENTRATION_LABELS[v] || [v, v])[ar ? 0 : 1]]));
    fill('#refineSize', ar ? 'كل الأحجام' : 'All sizes',
      uniq(facets.flatMap(f => f.sizes)).sort((a, b) => a - b).map(v => [String(v), `${formatDigits(v)} ${ar ? 'مل' : 'ml'}`]));
    fill('#refinePrice', ar ? 'كل الأسعار' : 'Any price', PRICE_BANDS.map(band => {
      const [lo, hi] = band.split('-').map(Number);
      const label = !lo ? (ar ? `أقل من ${moneyAmount(hi)} ${moneyCurrency()}` : `Under ${money(hi)}`)
        : !hi ? (ar ? `أكثر من ${moneyAmount(lo)} ${moneyCurrency()}` : `Over ${money(lo)}`)
        : (ar ? `من ${moneyAmount(lo)} إلى ${moneyAmount(hi)} ${moneyCurrency()}` : `${money(lo)} – ${money(hi)}`);
      return [band, label];
    }));
  }

  function renderCategoryHeading(category, brandShown) {
    const box = $('#shopCategoryHeading');
    if (!box) return;
    const show = Boolean(category) && !brandShown;
    box.hidden = !show;
    if (!show) return;
    $('#shopIntroCopy').hidden = true;
    const name = c => c[`name_${currentLang}`] || c.name_ar;
    $('#shopCategoryName').textContent = name(category);
    const desc = category[`description_${currentLang}`] || '';
    $('#shopCategoryDesc').textContent = desc;
    $('#shopCategoryDesc').hidden = !desc;
    const parent = categories.find(c => String(c.id) === String(category.parent_id));
    const links = [
      ...(parent ? [[parent, `← ${name(parent)}`]] : []),
      ...categories.filter(c => String(c.parent_id) === String(category.id)).map(c => [c, name(c)]),
    ];
    const nav = $('#shopSubcategories');
    nav.hidden = !links.length;
    nav.innerHTML = links.map(([c, label]) =>
      `<a class="shop-subcategory" href="/shop?cat=${encodeURIComponent(c.slug)}#collection">${escapeHtml(label)}</a>`).join('');
  }

  $$('[data-refine]').forEach(sel => sel.addEventListener('change', () => {
    refine[sel.dataset.refine] = sel.value;
    // Only the suggestions under the search input change; the collection waits for Enter / "view all".
    renderSearchDropdown($('#searchInput')?.value || '');
  }));

  function syncRefineUrl() {
    if (storePage !== 'shop') return;
    const url = new URL(location.href);
    for (const [name, value] of Object.entries(gridRefine)) {
      if (value) url.searchParams.set(name, value);
      else url.searchParams.delete(name);
    }
    history.replaceState(history.state, '', url);
  }

  function clearRefine() {
    for (const key of ['family', 'type', 'size', 'price']) refine[key] = gridRefine[key] = '';
    $$('[data-refine]').forEach(sel => { sel.value = refine[sel.dataset.refine] || ''; });
    syncRefineUrl();
  }

  // Enter or "view all": the typed search and the picks now filter the collection.
  function applySearchToGrid(text) {
    query = text;
    Object.assign(gridRefine, refine);
    activeFilter = 'all';
    setActiveBrand('all');
    $$('.filter').forEach(button => button.classList.toggle('active', button.dataset.filter === 'all'));
    const brandSel = $('#collectionBrandFilter');
    if (brandSel) brandSel.value = 'all';
    syncRefineUrl();
    renderProducts();
  }

  // From pages without the collection, "view all" opens the shop with the search and picks applied.
  function openShopWithFilters() {
    const params = new URLSearchParams({ page: 'shop' });
    if (query) params.set('q', query);
    for (const [name, value] of Object.entries(refine)) if (value) params.set(name, value);
    const href = `index.html?${params}#collection`;
    location.assign(storeLayout?.previewHref(href, storeLayoutPreview) || href);
  }

  loadAnnouncements(true);
  loadBrands();
  loadCategories();
  initStoryParallax();
  initMoodPortal();

  // ── Hero Perfume Carousel with Floating Notes ──────────────────────
  let heroCurrentIndex = 0;
  let heroHovered = false;
  let heroListenersBound = false;

  function getNoteContextualPopup(noteText, phase, lang) {
    const raw = String(noteText || '').toLowerCase();
    const isAr = lang === 'ar';

    // 1. Spices (توابل / بهارات)
    if (/spice|pepper|cinnamon|cardamom|saffron|ginger|clove|nutmeg|توابل|بهار|فلفل|قرفة|هيل|زعفران|زنجبيل|قرنفل|جوزة الطيب/.test(raw)) {
      if (phase === 'top') {
        return isAr ? 'افتتاحية تابلية متقدة بالحيوية والجاذبية 🌿' : 'Invigorating spicy opening bursting with allure';
      } else if (phase === 'middle') {
        return isAr ? 'قلب تابل دافئ ينبض بالحيوية والأناقة حتى 3 ساعات 🌿' : 'Warm captivating spicy heart lasting up to 3h';
      } else {
        return isAr ? 'قاعدة متبلة عميقة تمنح العطر ثباتاً وفخامة تدوم 🌿' : 'Rich spicy base lingering with elegance';
      }
    }

    // 2. Citrus & Fresh Fruits (حمضيات وفواكه منعشة)
    if (/citrus|bergamot|lemon|lime|mandarin|grapefruit|orange|apple|peach|pear|berry|berries|حمضيات|برغموت|ليمون|يوسفي|جريب فروت|برتقال|تفاح|خوخ|كمثرى|توت/.test(raw)) {
      if (phase === 'top') {
        return isAr ? 'نفحات افتتاحية حمضية فوارة توقظ الحواس في أول ربع ساعة 🍋' : 'Crisp citrus opening bursting with energy in first 15 mins';
      } else if (phase === 'middle') {
        return isAr ? 'قلب فاكهي حمضي منعش يمنح العطر إشراقة تدوم 🍋' : 'Radiant fresh heart that brightens the day';
      } else {
        return isAr ? 'قاعدة حمضية خشبية متوازنة ونقية 🍋' : 'Clean lingering citrus undertone';
      }
    }

    // 3. Floral (زهور وورود)
    if (/rose|jasmine|peony|flower|floral|blossom|neroli|lily|iris|violet|tuberose|gardenia|sakura|ورد|ياسمين|زهور|فاوانيا|نيرولي|زنبق|سوسن|بنفسج|مسك الروم|غاردينيا|ساكورا/.test(raw)) {
      if (phase === 'top') {
        return isAr ? 'افتتاحية زهرية ناعمة تأسر اللحظة الأولى بنقاء 🌸' : 'Delicate floral opening that captivates';
      } else if (phase === 'middle') {
        return isAr ? 'قلب العطر الزهري الآسر يفيض رقة وجاذبية حتى 3 ساعات 🌸' : 'Alluring floral heart lasting up to 3h';
      } else {
        return isAr ? 'قاعدة زهرية مخملية تترك أثراً ناعماً لا يُنسى 🌸' : 'Velvety floral base with unforgettable sillage';
      }
    }

    // 4. Woody (أخشاب)
    if (/wood|woody|cedar|sandalwood|vetiver|patchouli|guaiac|birch|cashmeran|cypress|خشب|أخشاب|أرز|صندل|باتشولي|فيتيفر|كشميران|سرو/.test(raw)) {
      if (phase === 'top') {
        return isAr ? 'انطلاقة خشبية راقية تفرض هيبة العطر من اللحظة الأولى 🪵' : 'Noble woody opening commanding presence';
      } else if (phase === 'middle') {
        return isAr ? 'قلب خشبي عميق متزن يعكس الثقة والأصالة 🪵' : 'Deep sophisticated woody heart';
      } else {
        return isAr ? 'قاعدة خشبية فاخرة تمنح العطر عمقاً وهيبة تدوم لأكثر من 10 ساعات 🪵' : 'Luxurious woody base lasting 10+ hours';
      }
    }

    // 5. Leather & Oud & Tobacco (جلود وعود وفخامة ملكية)
    if (/oud|leather|suede|tobacco|smoke|عود|جلود|جلد|سويد|تبغ|دخان/.test(raw)) {
      if (phase === 'top') {
        return isAr ? 'انطلاقة شرقية ملكية مهيبة بالعود والجلود 👑' : 'Majestic oriental opening with rich oud & leather';
      } else if (phase === 'middle') {
        return isAr ? 'قلب شرقي ملكي من العود والجلود المعتقة الفاخرة 👑' : 'Sumptuous royal heart of aged leather & oud';
      } else {
        return isAr ? 'قاعدة ملكية فاخرة تثبت بحضور لا يقاوم لأكثر من 10 ساعات 👑' : 'Royal base with unmatched longevity & presence';
      }
    }

    // 6. Amber, Vanilla & Gourmand (عنبر وفانيليا وسويت)
    if (/vanilla|amber|caramel|tonka|cocoa|chocolate|coffee|honey|praline|عنبر|فانيليا|كراميل|تونكا|كاكاو|شوكولاتة|قهوة|عسل/.test(raw)) {
      if (phase === 'top') {
        return isAr ? 'افتتاحية شهية ودافئة تجذب الحواس برقة ✨' : 'Warm sweet opening inviting the senses';
      } else if (phase === 'middle') {
        return isAr ? 'قلب عنبري دافئ مغرٍ بلمسات العنبر والفانيليا 3 ساعات ✨' : 'Seductive warm heart with amber & vanilla';
      } else {
        return isAr ? 'قاعدة عنبرية دافئة غنية تثبت لأكثر من 10 ساعات ✨' : 'Deep warm ambery base resting on skin for 10+ hours';
      }
    }

    // 7. Marine & Aquatic (بحري ومائي)
    if (/aqua|marine|sea|water|ocean|بحر|مائي|بحري|أمواج|نسيم/.test(raw)) {
      if (phase === 'top') {
        return isAr ? 'نفحات بحرية مائية منعشة كنسيم الشواطئ 🌊' : 'Crisp oceanic breeze like a refreshing coastline';
      } else if (phase === 'middle') {
        return isAr ? 'قلب مائي منعش يمنحك شعوراً بالحرية والانطلاق 🌊' : 'Invigorating aquatic heart full of freedom';
      } else {
        return isAr ? 'قاعدة بحرية نقية تدوم بانتعاش يدوم طويلاً 🌊' : 'Clean marine base lingering with purity';
      }
    }

    // 8. Musk & Powdery (مسك وبودري)
    if (/musk|powder|powdery|مسك|بودر|بودرة/.test(raw)) {
      if (phase === 'top') {
        return isAr ? 'افتتاحية مخملية هادئة من النقاء والمسك ☁️' : 'Soft pure musk opening';
      } else if (phase === 'middle') {
        return isAr ? 'قلب مسكي نقي يلامس الحواس بنعومة فائقة ☁️' : 'Pure velvety musk heart';
      } else {
        return isAr ? 'قاعدة مسكية نقية تثبت بنعومة فائقة لأكثر من 10 ساعات ☁️' : 'Clean musk base lasting softly for 10+ hours';
      }
    }

    // Fallbacks
    if (phase === 'top') {
      return isAr ? 'نفحات افتتاحية تأسر الحواس في أول ربع ساعة' : 'Crisp opening note in first 15 mins';
    } else if (phase === 'middle') {
      return isAr ? 'قلب العطر الآسر ينبض بروعة حتى 3 ساعات' : 'Alluring heart note lasting up to 3h';
    } else if (phase === 'base') {
      return isAr ? 'قاعدة دافئة غنية تثبت لأكثر من 10 ساعات' : 'Deep warm base resting on skin for 10+ hours';
    }
    return isAr ? 'نوتة عطرية مميزة لشخصية العطر' : 'Signature aromatic note';
  }

  // ── Editorial Color-Shifting Hero Showcase (الواجهة التفاعلية المميزة) ───────
  let heroSlideIndex = 0;
  let heroSlidesList = [];
  const heroPreloadedImgs = new Set();
  let heroSelectedSizeIdx = 0;
  let heroBgToggle = false;
  let heroCurrentProdId = null;
  let heroSlideThemes = [];

  const HERO_THEMES = {
    crimson: {
      bg: 'radial-gradient(ellipse 68% 72% at 50% 44%, #be1d2d 0%, #740a16 56%, #3f0309 100%)',
      outerGlow: 'rgba(176, 26, 42, 0.22)',
      shadow: 'rgba(82, 8, 18, 0.42)',
      spotGlow: 'rgba(255, 118, 128, 0.36)'
    },
    pearl: {
      bg: 'radial-gradient(ellipse 68% 72% at 50% 44%, #8d8a84 0%, #615e59 56%, #3d3b37 100%)',
      outerGlow: 'rgba(141, 138, 132, 0.24)',
      shadow: 'rgba(48, 46, 42, 0.42)',
      spotGlow: 'rgba(255, 250, 240, 0.40)'
    },
    obsidian: {
      bg: 'radial-gradient(ellipse 68% 72% at 50% 44%, #3c3e45 0%, #1b1c21 56%, #0c0d10 100%)',
      outerGlow: 'rgba(38, 40, 48, 0.20)',
      shadow: 'rgba(10, 11, 16, 0.48)',
      spotGlow: 'rgba(215, 222, 238, 0.22)'
    },
    amber: {
      bg: 'radial-gradient(ellipse 68% 72% at 50% 44%, #e5721c 0%, #9f4007 56%, #592002 100%)',
      outerGlow: 'rgba(255, 143, 58, 0.26)',
      shadow: 'rgba(110, 44, 6, 0.42)',
      spotGlow: 'rgba(255, 196, 128, 0.38)'
    },
    olive: {
      bg: 'radial-gradient(ellipse 68% 72% at 50% 44%, #5e724b 0%, #374629 56%, #1e2716 100%)',
      outerGlow: 'rgba(75, 90, 60, 0.24)',
      shadow: 'rgba(34, 44, 24, 0.42)',
      spotGlow: 'rgba(182, 209, 152, 0.30)'
    },
    sapphire: {
      bg: 'radial-gradient(ellipse 68% 72% at 50% 44%, #2c68a4 0%, #163d66 56%, #0a2038 100%)',
      outerGlow: 'rgba(44, 104, 164, 0.25)',
      shadow: 'rgba(10, 32, 56, 0.46)',
      spotGlow: 'rgba(130, 198, 255, 0.34)'
    },
    emerald: {
      bg: 'radial-gradient(ellipse 68% 72% at 50% 44%, #1f7a54 0%, #0f4730 56%, #062418 100%)',
      outerGlow: 'rgba(31, 122, 84, 0.25)',
      shadow: 'rgba(6, 36, 24, 0.46)',
      spotGlow: 'rgba(116, 232, 180, 0.34)'
    },
    rose: {
      bg: 'radial-gradient(ellipse 68% 72% at 50% 44%, #c64e78 0%, #7d2546 56%, #450f24 100%)',
      outerGlow: 'rgba(198, 78, 120, 0.24)',
      shadow: 'rgba(69, 15, 36, 0.45)',
      spotGlow: 'rgba(255, 168, 200, 0.36)'
    }
  };

  const HERO_THEME_ORDER = ['crimson', 'pearl', 'obsidian', 'amber', 'olive', 'sapphire', 'emerald', 'rose'];
  const heroBottleThemeCache = new Map();
  const heroBottleThemePending = new Set();

  function rgbToHsl(r, g, b) {
    r /= 255;
    g /= 255;
    b /= 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const l = (max + min) / 2;
    let h = 0;
    let s = 0;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h /= 6;
    }
    return { h: h * 360, s, l };
  }

  function buildHeroThemeFromHsl(h, s, l, isNeutral = false) {
    const H = ((Math.round(h) % 360) + 360) % 360;
    if (isNeutral) {
      if (l < 0.34) {
        const sat = Math.round(Math.min(10, s * 30));
        return {
          bg: `radial-gradient(ellipse 68% 72% at 50% 44%, hsl(${H}, ${sat}%, 24%) 0%, hsl(${H}, ${sat}%, 12%) 56%, hsl(${H}, ${sat}%, 6%) 100%)`,
          outerGlow: `hsla(${H}, ${sat}%, 28%, 0.22)`,
          shadow: 'rgba(8, 10, 14, 0.48)',
          spotGlow: `hsla(${H}, 18%, 78%, 0.24)`
        };
      }
      const sat = Math.round(Math.min(14, s * 35));
      return {
        bg: `radial-gradient(ellipse 68% 72% at 50% 44%, hsl(${H}, ${sat}%, 52%) 0%, hsl(${H}, ${sat}%, 36%) 56%, hsl(${H}, ${sat}%, 23%) 100%)`,
        outerGlow: `hsla(${H}, ${sat}%, 54%, 0.24)`,
        shadow: `hsla(${H}, ${sat}%, 16%, 0.40)`,
        spotGlow: 'rgba(255, 250, 240, 0.38)'
      };
    }

    const satCenter = Math.round(Math.max(36, Math.min(76, s * 100 * 0.92)));
    const satMid = Math.round(Math.max(32, Math.min(70, s * 100 * 0.88)));
    const satEdge = Math.round(Math.max(28, Math.min(64, s * 100 * 0.84)));

    const lCenter = Math.round(Math.max(33, Math.min(47, 26 + l * 32)));
    const lMid = Math.round(Math.max(19, Math.min(29, lCenter - 15)));
    const lEdge = Math.round(Math.max(9, Math.min(16, lMid - 11)));

    return {
      bg: `radial-gradient(ellipse 68% 72% at 50% 44%, hsl(${H}, ${satCenter}%, ${lCenter}%) 0%, hsl(${H}, ${satMid}%, ${lMid}%) 56%, hsl(${H}, ${satEdge}%, ${lEdge}%) 100%)`,
      outerGlow: `hsla(${H}, ${satCenter}%, ${Math.min(54, lCenter + 6)}%, 0.25)`,
      shadow: `hsla(${H}, ${satEdge}%, 9%, 0.48)`,
      spotGlow: `hsla(${H}, ${Math.min(86, satCenter + 12)}%, 72%, 0.36)`
    };
  }

  function analyzeBottlePixels(rgbaData, width, height) {
    if (!rgbaData || !width || !height) return null;
    const BINS = 24;
    const binWeights = new Float64Array(BINS);
    const binSatWeighted = new Float64Array(BINS);
    const binLumWeighted = new Float64Array(BINS);

    let totalValid = 0;
    let chromaticCount = 0;
    let neutralLumSum = 0;
    let neutralCount = 0;
    let neutralCos = 0;
    let neutralSin = 0;
    let neutralSatSum = 0;

    for (let y = 0; y < height; y++) {
      const ny = y / height;
      for (let x = 0; x < width; x++) {
        const nx = x / width;
        const idx = (y * width + x) * 4;
        const a = rgbaData[idx + 3];
        if (a < 140) continue;

        const r = rgbaData[idx];
        const g = rgbaData[idx + 1];
        const b = rgbaData[idx + 2];
        const { h, s, l } = rgbToHsl(r, g, b);

        // Ignore bright white studio backdrops and white bottle caps
        if ((r > 235 && g > 235 && b > 235) || (l > 0.92 && s < 0.14)) continue;

        totalValid++;
        const inBottleBody = nx >= 0.2 && nx <= 0.8 && ny >= 0.24 && ny <= 0.88;
        const bodyBoost = inBottleBody ? 1.45 : 1.0;

        if (s >= 0.15 && l >= 0.08 && l <= 0.89) {
          chromaticCount++;
          const w = (0.35 + s * 1.7) * (1 - Math.abs(l - 0.5) * 0.65) * bodyBoost;
          const bin = Math.floor((h % 360) / (360 / BINS));
          binWeights[bin] += w;
          binSatWeighted[bin] += s * w;
          binLumWeighted[bin] += l * w;
        } else {
          neutralCount += bodyBoost;
          neutralLumSum += l * bodyBoost;
          neutralSatSum += s * bodyBoost;
          const rad = (h * Math.PI) / 180;
          neutralCos += Math.cos(rad) * bodyBoost;
          neutralSin += Math.sin(rad) * bodyBoost;
        }
      }
    }

    if (totalValid < 6) return null;

    if (chromaticCount >= Math.max(8, totalValid * 0.14)) {
      let bestBin = 0;
      for (let i = 1; i < BINS; i++) {
        if (binWeights[i] > binWeights[bestBin]) bestBin = i;
      }

      let totalW = 0;
      let cosSum = 0;
      let sinSum = 0;
      let satSum = 0;
      let lumSum = 0;
      const binWidth = 360 / BINS;

      for (let offset = -1; offset <= 1; offset++) {
        const b = (bestBin + offset + BINS) % BINS;
        const w = binWeights[b];
        if (w <= 0) continue;
        const angle = ((b + 0.5) * binWidth * Math.PI) / 180;
        totalW += w;
        cosSum += Math.cos(angle) * w;
        sinSum += Math.sin(angle) * w;
        satSum += binSatWeighted[b];
        lumSum += binLumWeighted[b];
      }

      if (totalW > 0) {
        let domH = (Math.atan2(sinSum, cosSum) * 180) / Math.PI;
        if (domH < 0) domH += 360;
        return buildHeroThemeFromHsl(domH, satSum / totalW, lumSum / totalW, false);
      }
    }

    if (neutralCount > 0) {
      let avgH = (Math.atan2(neutralSin, neutralCos) * 180) / Math.PI;
      if (avgH < 0) avgH += 360;
      return buildHeroThemeFromHsl(avgH, neutralSatSum / neutralCount, neutralLumSum / neutralCount, true);
    }

    return null;
  }

  function applyCorsAttrIfStorage(imgEl, url) {
    if (!imgEl) return;
    if (String(url || '').startsWith(SUPABASE_URL)) {
      imgEl.crossOrigin = 'anonymous';
    } else {
      imgEl.removeAttribute('crossorigin');
    }
  }

  function storageCorsHtmlAttr(url) {
    return String(url || '').startsWith(SUPABASE_URL) ? ' crossorigin="anonymous"' : '';
  }

  function extractBottleThemeFromUrl(url, onResolved) {
    if (!url) return;
    // Skip cross-origin external image hosts that lack CORS headers; matchHeroThemeKey handles their stage tone immediately
    const isSameOrSupa = !/^https?:\/\//i.test(url) || String(url).startsWith(SUPABASE_URL) || String(url).startsWith(location.origin);
    if (!isSameOrSupa) return;
    if (heroBottleThemeCache.has(url)) {
      const cached = heroBottleThemeCache.get(url);
      if (cached && typeof onResolved === 'function') onResolved(cached);
      return;
    }
    if (heroBottleThemePending.has(url)) return;
    heroBottleThemePending.add(url);

    setTimeout(() => {
      const probeImg = new Image();
      applyCorsAttrIfStorage(probeImg, url);
      probeImg.onload = () => {
        heroBottleThemePending.delete(url);
        try {
          const size = 48;
          const canvas = document.createElement('canvas');
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            heroBottleThemeCache.set(url, null);
            return;
          }
          ctx.drawImage(probeImg, 0, 0, size, size);
          const imgData = ctx.getImageData(0, 0, size, size);
          const theme = analyzeBottlePixels(imgData.data, size, size);
          heroBottleThemeCache.set(url, theme);
          if (theme && typeof onResolved === 'function') onResolved(theme);
        } catch (_) {
          heroBottleThemeCache.set(url, null);
        }
      };
      probeImg.onerror = () => {
        heroBottleThemePending.delete(url);
        heroBottleThemeCache.set(url, null);
      };
      probeImg.src = url;
    }, 60);
  }

  function applyHeroStageTheme(stage, theme, animateCrossfade) {
    if (!stage || !theme) return;
    stage.style.setProperty('--hstage-shadow', theme.shadow);
    stage.style.setProperty('--hstage-spot-glow', theme.spotGlow);
    const homeSec = $('#home');
    if (homeSec) homeSec.style.setProperty('--hero-outer-glow', theme.outerGlow);

    const bgA = stage.querySelector('#hstageBgA');
    const bgB = stage.querySelector('#hstageBgB');
    if (!bgA || !bgB) return;

    if (stage.dataset.activeBg === theme.bg) return;
    stage.dataset.activeBg = theme.bg;

    if (animateCrossfade) {
      heroBgToggle = !heroBgToggle;
      const incoming = heroBgToggle ? bgB : bgA;
      const outgoing = heroBgToggle ? bgA : bgB;
      incoming.style.background = theme.bg;
      incoming.classList.add('is-active');
      outgoing.classList.remove('is-active');
    } else {
      heroBgToggle = false;
      bgA.style.background = theme.bg;
      bgA.classList.add('is-active');
      bgB.classList.remove('is-active');
    }
  }

  function matchHeroThemeKey(p, idx) {
    const titleRaw = [p?.name, p?.latin].filter(Boolean).join(' ').toLowerCase();
    if (/emerald|green|vert|أخضر|زمرد/.test(titleRaw)) return 'emerald';
    if (/pink|blush|peach|arrogate pink|بينك|وردي|زهري/.test(titleRaw)) return 'rose';
    if (/blue|colt|aqua|marine|ocean|sapphire|navy|azure|أزرق|بحر|بصمة/.test(titleRaw)) return 'sapphire';
    if (/silver|grey|gray|white|pearl|supremacy|nude|فضي|رمادي|أبيض|لؤلؤ/.test(titleRaw)) return 'pearl';
    if (/red|ruby|crimson|cherry|rouge|أحمر|ياقوت|كرز/.test(titleRaw)) return 'crimson';
    if (/black|dark|noir|tobacco|asrar|أسود|داكن|أسرار/.test(titleRaw)) return 'obsidian';
    if (/amber|gold|orange|honey|kalemat|caramel|عنبر|عسل|ذهب|كلمات/.test(titleRaw)) return 'amber';

    const raw = [
      p?.main_accord,
      p?.accords,
      p?.tag,
      p?.category
    ].filter(Boolean).join(' ').toLowerCase();

    if (/rose|ruby|crimson|cherry|saffron|red|rouge|bakarat|baccarat|ورد|زعفران|ياقوت|كرز|أحمر/.test(raw)) {
      return 'crimson';
    }
    if (/vanilla|musk|powder|white|pearl|silk|nude|coco|jasmine|فانيليا|مسك|بودر|أبيض|نود|لؤلؤ|ياسمين/.test(raw)) {
      return 'pearl';
    }
    if (/black|dark|noir|smoke|smoky|tobacco|leather|ink|asrar|supremacy|أسود|داكن|تبغ|جلد|دخان|أسرار/.test(raw)) {
      return 'obsidian';
    }
    if (/amber|citrus|orange|honey|gold|kalemat|caramel|spicy|warm|عنبر|عسل|ذهب|كلمات|كراميل|برتقال|حمضيات/.test(raw)) {
      return 'amber';
    }
    if (/green|vetiver|olive|herbal|aromatic|pine|cypress|matcha|أخضر|زيتون|أعشاب|سرو|فتيفر|أروماتك/.test(raw)) {
      return 'olive';
    }
    if (/aqua|aquatic|marine|blue|ocean|sea|breeze|fresh|bussma|بحر|مائي|أزرق|منعش|بصمة|نسيم/.test(raw)) {
      return 'sapphire';
    }
    return HERO_THEME_ORDER[idx % HERO_THEME_ORDER.length];
  }

  function resolveHeroSlideThemes(slides) {
    return slides.map((slide, idx) => matchHeroThemeKey(slide, idx));
  }

  function getHeroTagline(d, isAr) {
    const rawList = [d.top_notes, d.middle_notes, d.base_notes]
      .filter(Boolean)
      .join(',')
      .split(/[,،]/)
      .map(s => s.trim())
      .filter(Boolean);

    const uniqueNotes = [];
    rawList.forEach(n => {
      const translated = window.PerfumeI18n ? window.PerfumeI18n.translateNotes(n, currentLang) : n;
      const clean = String(translated || n).trim();
      if (clean && !uniqueNotes.includes(clean)) uniqueNotes.push(clean);
    });

    if (uniqueNotes.length >= 2) {
      const n1 = escapeHtml(uniqueNotes[0]);
      const n2 = escapeHtml(uniqueNotes[1]);
      return isAr
        ? `${n1} و${n2}،<br>حضور فاخر يبقى أثره`
        : `${n1} &amp; ${n2},<br>crafted to linger`;
    }
    return isAr
      ? 'عطر يلامس أعماقك،<br>ويترك أثراً لا يُنسى'
      : 'Confidence, wrapped<br>in timeless elegance';
  }

  function renderHeroNotesHtml(d, isAr) {
    const parseNotes = raw => String(raw || '')
      .split(/[,،]/)
      .map(s => s.trim())
      .filter(Boolean)
      .slice(0, 3)
      .map(n => {
        const trans = window.PerfumeI18n ? window.PerfumeI18n.translateNotes(n, currentLang) : n;
        return String(trans || n).trim();
      })
      .filter(Boolean);

    const tiers = [
      { label: isAr ? 'القمة' : 'Top', notes: parseNotes(d?.top_notes) },
      { label: isAr ? 'القلب' : 'Heart', notes: parseNotes(d?.middle_notes) },
      { label: isAr ? 'القاعدة' : 'Base', notes: parseNotes(d?.base_notes) }
    ].filter(t => t.notes.length > 0);

    if (!tiers.length) {
      const accordList = String(d?.accords || d?.main_accord || '')
        .split(/[,،]/)
        .map(s => s.trim())
        .filter(Boolean)
        .slice(0, 4);
      if (accordList.length) {
        tiers.push({
          label: isAr ? 'النوتات' : 'Notes',
          notes: accordList.map(n => {
            const trans = window.PerfumeI18n ? window.PerfumeI18n.translateNotes(n, currentLang) : n;
            return String(trans || n).trim();
          }).filter(Boolean)
        });
      }
    }

    if (!tiers.length) return '';

    // Tiers render as a glass pyramid: narrow top, wide base (widths in store-cool-theme.css)
    return tiers.map(t => `
      <div class="hstage-notes-row hstage-pyramid-tier">
        <span class="hstage-note-tier">${escapeHtml(t.label)}</span>
        <span class="hstage-note-list">${t.notes.map(n => escapeHtml(n)).join(' · ')}</span>
      </div>
    `).join('');
  }

  function detectBottleVolume(featured, d) {
    const hay = [featured?.name, featured?.latin, d?.desc].filter(Boolean).join(' ');
    const match = hay.match(/(?:^|[^\d])(\d{2,3})\s*(ml|مل)(?![a-zA-Z\u0600-\u06FF])/i);
    return match ? `${match[1]}ml` : '100ml';
  }

  function localizeSizeLabel(sizeText, lang = currentLang) {
    const raw = String(sizeText || '').trim();
    if (!raw) return '';
    let norm = raw.replace(/[٠-٩]/g, ch => String('٠١٢٣٤٥٦٧٨٩'.indexOf(ch)));
    if (lang === 'en') {
      const named = window.RoohUtils?.sizeNamesEn?.get(raw);
      if (named) return named;
      norm = norm
        .replace(/\s*(ملليتر|ملليلتر|مليلتر|مللي|ملي|مل)(?![a-zA-Z\u0600-\u06FF])/gi, 'ml')
        .replace(/\s*(جرام|غم|جم)(?![a-zA-Z\u0600-\u06FF])/gi, 'g')
        .replace(/\s*(أونصة|اونصة|أونص|اونص)(?![a-zA-Z\u0600-\u06FF])/gi, 'oz')
        .replace(/\s*(تولة|توله)(?![a-zA-Z\u0600-\u06FF])/gi, 'tola')
        .replace(/(\d+)\s+(ml|g|oz)\b/gi, '$1$2');
      return norm.trim();
    }
    norm = norm
      .replace(/(\d+)\s*(ml|ملليتر|ملليلتر|مليلتر|مللي|ملي|مل)(?![a-zA-Z\u0600-\u06FF])/gi, '$1 مل')
      .replace(/(\d+)\s*(g|جرام|غم|جم)(?![a-zA-Z\u0600-\u06FF])/gi, '$1 جم')
      .replace(/(\d+)\s*(oz|أونصة|اونصة|أونص|اونص)(?![a-zA-Z\u0600-\u06FF])/gi, '$1 أونصة')
      .replace(/\bml\b/gi, 'مل');
    return norm.trim();
  }

  function getHeroSelectedProducts(candidates) {
    if (window.RoohUtils && typeof window.RoohUtils.resolveHeroProducts === 'function') {
      return window.RoohUtils.resolveHeroProducts(candidates);
    }
    const available = Array.isArray(candidates) ? candidates.filter(p => p && p.in_stock !== false) : [];
    if (!available.length) return [];
    const selected = available.filter(p => Boolean(p.is_featured));
    return selected.length ? selected : [available[0]];
  }

  function getBestSellerProducts(candidates) {
    const list = [];
    const seen = new Set();
    const pushUnique = p => {
      if (!p) return;
      const key = String(p.id);
      if (seen.has(key)) return;
      seen.add(key);
      list.push(p);
    };

    candidates.filter(p =>
      Boolean(p.is_best_seller) ||
      /best|الأكثر|مبيع|بيست/i.test(String(p.tag || ''))
    ).forEach(pushUnique);
    if (!list.length) {
      candidates.filter(p => Boolean(p.is_featured)).forEach(pushUnique);
    }
    return list;
  }

  function goToHeroSlide(nextIdx, dir = 1) {
    const totalSlides = heroSlidesList.length;
    if (totalSlides <= 1) return;
    heroSlideIndex = ((nextIdx % totalSlides) + totalSlides) % totalSlides;
    renderHeroProduct(dir);
  }

  function updateHeroSizeAndPriceDisplay(featured, d, animatePop = false) {
    const hero = $('#heroProduct');
    if (!hero || !featured) return;

    const hasSizes = Array.isArray(d.sizes) && d.sizes.length > 0;
    const clampedIdx = hasSizes ? Math.max(0, Math.min(heroSelectedSizeIdx, d.sizes.length - 1)) : null;
    if (hasSizes) heroSelectedSizeIdx = clampedIdx;

    const pricing = computeProductPrice(featured, currentAnnouncements, clampedIdx);
    const priceNowEl = hero.querySelector('#hstagePriceNow');
    const priceOldRowEl = hero.querySelector('#hstagePriceOldRow');
    const priceOldEl = hero.querySelector('#hstagePriceOld');
    const discBadgeEl = hero.querySelector('#hstageDiscountBadge');
    const addBtn = hero.querySelector('#hstageAddBtn');

    if (priceNowEl) {
      priceNowEl.querySelector('.hstage-price-amount').textContent = moneyAmount(pricing.price);
      priceNowEl.querySelector('.hstage-price-currency').textContent = moneyCurrency();
      if (animatePop) {
        priceNowEl.classList.remove('is-pop');
        void priceNowEl.offsetWidth;
        priceNowEl.classList.add('is-pop');
      }
    }

    if (priceOldRowEl && priceOldEl && discBadgeEl) {
      if (pricing.hasDiscount && pricing.originalPrice > pricing.price) {
        priceOldEl.textContent = money(pricing.originalPrice);
        discBadgeEl.textContent = pricing.discountBadge || '';
        discBadgeEl.hidden = !pricing.discountBadge;
        priceOldRowEl.hidden = false;
      } else {
        priceOldRowEl.hidden = true;
      }
    }

    const couponChip = hero.querySelector('#hstageCouponChip');
    if (couponChip) couponChip.dataset.couponPrice = Number(pricing.price) || 0;

    if (addBtn) {
      addBtn.dataset.add = String(featured.id);
      addBtn.dataset.price = String(pricing.price);
      addBtn.dataset.size = pricing.selectedSize || '';
    }

    const sizeBtns = hero.querySelectorAll('[data-hstage-size-idx]');
    sizeBtns.forEach(btn => {
      const idx = parseInt(btn.dataset.hstageSizeIdx, 10);
      const active = idx === heroSelectedSizeIdx;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-checked', active ? 'true' : 'false');
    });
  }

  function ensureHeroStageShell(hero) {
    const existing = hero.querySelector('#heroEditorialStage');
    if (existing) return existing;

    heroBgToggle = false;
    hero.innerHTML = `
      <div class="hero-editorial-stage" id="heroEditorialStage" data-theme="crimson">
        <div class="hstage-bg-layer is-active" id="hstageBgA" aria-hidden="true"></div>
        <div class="hstage-bg-layer" id="hstageBgB" aria-hidden="true"></div>
        <div class="hstage-vignette" aria-hidden="true"></div>

        <div class="hstage-topbar">
          <div class="hstage-brand-cue">
            <span id="hstageEyebrowText">اختيارات رُوح</span>
            <span class="hstage-counter" id="hstageCounter"></span>
          </div>
          <select class="hstage-fragrance-picker" id="hstageFragrancePicker"></select>
        </div>

        <div class="hstage-grid">
          <div class="hstage-col-info">
            <div class="hstage-info-body" id="hstageInfoBody">
              <div class="hstage-arrows-row" id="hstageArrowsRow">
                <button type="button" class="hstage-arrow-btn" id="hstagePrevBtn" aria-label="السابق">
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>
                </button>
                <button type="button" class="hstage-arrow-btn" id="hstageNextBtn" aria-label="التالي">
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18l6-6-6-6"/></svg>
                </button>
              </div>
              <h1 class="hstage-title" id="hstageTitle"></h1>
              <p class="hstage-inspired" id="hstageInspired" hidden></p>
              <div class="hstage-notes" id="hstageNotes"></div>
              <div class="hstage-meta-top">
                <div class="hstage-price-block">
                  <span class="hstage-price-now" id="hstagePriceNow"><bdi class="hstage-price-amount" dir="ltr"></bdi> <span class="hstage-price-currency"></span></span>
                  <div class="hstage-price-old-row" id="hstagePriceOldRow" hidden>
                    <del class="hstage-price-old" id="hstagePriceOld"></del>
                    <span class="hstage-discount-badge" id="hstageDiscountBadge"></span>
                  </div>
                  <button type="button" class="coupon-chip coupon-chip-hero" id="hstageCouponChip" hidden></button>
                </div>

                <div class="hstage-size-block">
                  <span class="hstage-size-label" id="hstageSizeLabel">اختر الحجم:</span>
                  <div class="hstage-size-list" id="hstageSizeList" role="radiogroup"></div>
                </div>
              </div>
              <div class="hstage-cta-row">
                <button type="button" class="hstage-cta-primary" id="hstageAddBtn" data-add="" data-price="" data-size="">
                  <span class="hstage-cta-label" id="hstageAddLabel">أضف إلى السلة</span>
                  <span class="hstage-cta-chevron" aria-hidden="true">
                    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg>
                  </span>
                </button>
                <a href="#" class="hstage-cta-secondary" id="hstageExploreLink">
                  <span id="hstageExploreLabel">تفاصيل العطر</span>
                </a>
              </div>
            </div>

          </div>

          <div class="hstage-col-bottle">
            <div class="hstage-bottle-stage" id="hstageBottleStage">
              <div class="hstage-bottle-glow" id="hstageBottleGlow" aria-hidden="true"></div>
              <div class="hstage-bottle-wrap" id="hstageBottleWrap">
                <div class="hstage-bottle-shadow" aria-hidden="true"></div>
                <a href="#" class="hstage-bottle-link" id="hstageBottleLink">
                  <img class="hstage-bottle-img" id="hstageBottleImg" src="" alt="" loading="eager" fetchpriority="high" decoding="async">
                </a>
              </div>
            </div>
            <p class="hstage-tagline" id="hstageTagline"></p>
          </div>

        </div>
      </div>
    `;

    const stage = hero.querySelector('#heroEditorialStage');
    bindHeroStageEvents(hero, stage);
    return stage;
  }

  function bindHeroStageEvents(hero, stage) {
    if (!hero || !stage) return;

    stage.querySelector('#hstagePrevBtn')?.addEventListener('click', e => {
      e.preventDefault();
      e.stopPropagation();
      goToHeroSlide(heroSlideIndex - 1, -1);
    });

    stage.querySelector('#hstageNextBtn')?.addEventListener('click', e => {
      e.preventDefault();
      e.stopPropagation();
      goToHeroSlide(heroSlideIndex + 1, 1);
    });

    stage.querySelector('#hstageFragrancePicker').addEventListener('change', event => {
      const index = Number(event.target.value);
      if (index !== heroSlideIndex) goToHeroSlide(index, index > heroSlideIndex ? 1 : -1);
    });

    stage.querySelector('#hstageSizeList')?.addEventListener('click', e => {
      const sizeBtn = e.target.closest('[data-hstage-size-idx]');
      if (!sizeBtn) return;
      e.preventDefault();
      const idx = parseInt(sizeBtn.dataset.hstageSizeIdx, 10);
      const featured = heroSlidesList[heroSlideIndex];
      if (!featured || isNaN(idx)) return;
      heroSelectedSizeIdx = idx;
      updateHeroSizeAndPriceDisplay(featured, unpackProduct(featured), true);
    });

    stage.querySelector('#hstageAddBtn')?.addEventListener('click', e => {
      e.preventDefault();
      e.stopPropagation();
      const btn = e.currentTarget;
      const prodId = btn.dataset.add;
      if (!prodId) return;
      const customPrice = btn.dataset.price ? Number(btn.dataset.price) : null;
      const selectedSize = btn.dataset.size || null;
      addToCart(prodId, btn, customPrice, selectedSize);
    });

    const readingDirection = () => document.documentElement.dir === 'rtl' ? -1 : 1;
    stage.tabIndex = 0;
    stage.addEventListener('keydown', event => {
      if (event.target !== stage && !event.target.closest('.hstage-arrow-btn')) return;
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      const step = (event.key === 'ArrowRight' ? 1 : -1) * readingDirection();
      goToHeroSlide(heroSlideIndex + step, step);
    });

    let touchStart = null;
    const bottle = stage.querySelector('#hstageBottleStage');
    bottle.addEventListener('touchstart', event => {
      const touch = event.touches[0];
      touchStart = touch ? { x: touch.clientX, y: touch.clientY } : null;
    }, { passive: true });
    bottle.addEventListener('touchend', event => {
      const touch = event.changedTouches[0];
      if (!touch || !touchStart) return;
      const x = touch.clientX - touchStart.x;
      const y = touch.clientY - touchStart.y;
      touchStart = null;
      if (Math.abs(x) <= 45 || Math.abs(x) <= Math.abs(y) * 1.3) return;
      const step = (x < 0 ? 1 : -1) * readingDirection();
      goToHeroSlide(heroSlideIndex + step, step);
    }, { passive: true });
  }

  function renderHeroProduct(slideDir = 0) {
    if (storePage !== 'home') return;
    const hero = $('#heroProduct');
    if (!hero) return;
    const isAr = currentLang === 'ar';

    const candidates = products.filter(p =>
      p.name !== '__system_announcements__' &&
      p.name !== '__system_brands__' &&
      p.name !== '__system_orders_meta__' &&
      p.in_stock !== false
    );

    if (!candidates.length) {
      heroSlidesList = [];
      heroCurrentProdId = null;
      hero.innerHTML = `<div class="hero-product-empty"><p>${isAr ? 'المنتج المميز سيظهر هنا' : 'Featured fragrance will appear here'}</p></div>`;
      return;
    }

    heroSlidesList = getHeroSelectedProducts(candidates);
    heroSlideThemes = resolveHeroSlideThemes(heroSlidesList);
    const totalSlides = heroSlidesList.length;
    heroSlideIndex = ((heroSlideIndex % totalSlides) + totalSlides) % totalSlides;

    const featured = heroSlidesList[heroSlideIndex];
    const d = unpackProduct(featured);

    if (String(heroCurrentProdId) !== String(featured.id)) {
      heroSelectedSizeIdx = 0;
      heroCurrentProdId = String(featured.id);
    }

    const hadStage = Boolean(hero.querySelector('#heroEditorialStage'));
    const stage = ensureHeroStageShell(hero);

    const themeKey = heroSlideThemes[heroSlideIndex] || 'crimson';
    const fallbackTheme = HERO_THEMES[themeKey] || HERO_THEMES.crimson;
    const cachedBottleTheme = featured.image_url ? heroBottleThemeCache.get(featured.image_url) : null;
    const activeTheme = cachedBottleTheme || fallbackTheme;
    stage.dataset.theme = themeKey;
    applyHeroStageTheme(stage, activeTheme, hadStage && slideDir !== 0);

    if (featured.image_url && !heroBottleThemeCache.has(featured.image_url)) {
      extractBottleThemeFromUrl(featured.image_url, extractedTheme => {
        if (extractedTheme && String(heroCurrentProdId) === String(featured.id)) {
          applyHeroStageTheme(stage, extractedTheme, true);
        }
      });
    }

    const localized = window.PerfumeI18n ? window.PerfumeI18n.getLocalizedProduct(featured, currentLang) : null;
    const prodName = localized ? localized.name : (isAr ? featured.name : (featured.latin || featured.name));
    const safeName = escapeHtml(prodName || 'Rou7');
    const safeImg = escapeHtml(safeMediaUrl(featured.image_url, 'assets/branding/2.svg'));
    const prodHref = `${productHref(featured.id)}`;

    const eyebrow = stage.querySelector('#hstageEyebrowText');
    const counter = stage.querySelector('#hstageCounter');
    const picker = stage.querySelector('#hstageFragrancePicker');
    eyebrow.textContent = isAr ? 'اختيارات رُوح' : 'Rou7 Picks';
    counter.textContent = totalSlides > 1 ? formatDigits(heroSlideIndex + 1) + ' / ' + formatDigits(totalSlides) : '';
    picker.hidden = totalSlides <= 1;
    picker.setAttribute('aria-label', isAr ? 'اختر عطرًا من الواجهة' : 'Choose a featured fragrance');
    picker.replaceChildren(...heroSlidesList.map((item, index) => {
      const name = window.PerfumeI18n?.getLocalizedProduct(item, currentLang)?.name
        || (isAr ? item.name : (item.latin || item.name));
      return new Option(name, String(index), false, index === heroSlideIndex);
    }));

    // Arrows visibility & labels
    const arrowsRow = stage.querySelector('#hstageArrowsRow');
    const prevBtn = stage.querySelector('#hstagePrevBtn');
    const nextBtn = stage.querySelector('#hstageNextBtn');
    if (arrowsRow) arrowsRow.hidden = totalSlides <= 1;
    if (prevBtn) prevBtn.setAttribute('aria-label', isAr ? 'العطر السابق' : 'Previous Featured');
    if (nextBtn) nextBtn.setAttribute('aria-label', isAr ? 'العطر التالي' : 'Next Featured');

    // Left/Start Editorial Copy & CTAs
    const titleEl = stage.querySelector('#hstageTitle');
    const inspiredEl = stage.querySelector('#hstageInspired');
    const notesEl = stage.querySelector('#hstageNotes');
    const addLabelEl = stage.querySelector('#hstageAddLabel');
    const exploreLinkEl = stage.querySelector('#hstageExploreLink');
    const exploreLabelEl = stage.querySelector('#hstageExploreLabel');

    if (titleEl) {
      const cleanTitle = prodName ? prodName.split(/[-–—|]/)[0].trim() : 'Rou7';
      titleEl.textContent = cleanTitle;
    }
    if (inspiredEl) {
      if (d.inspired_by) {
        inspiredEl.innerHTML = `${isAr ? 'مستوحى من' : 'Inspired by'}: <strong>${escapeHtml(d.inspired_by)}</strong>`;
        inspiredEl.hidden = false;
      } else {
        inspiredEl.hidden = true;
      }
    }
    if (notesEl) {
      notesEl.setAttribute('aria-label', isAr ? 'نوتات العطر' : 'Fragrance notes');
      const notesHtml = renderHeroNotesHtml(d, isAr);
      notesEl.innerHTML = notesHtml;
      notesEl.hidden = !notesHtml;
    }
    if (addLabelEl) {
      addLabelEl.textContent = isAr ? 'أضف إلى السلة' : 'Add to Bag';
    }
    if (exploreLinkEl) {
      exploreLinkEl.href = prodHref;
    }
    if (exploreLabelEl) {
      exploreLabelEl.textContent = isAr ? 'تفاصيل العطر' : 'Explore';
    }

    // Center Bottle & Moody Tagline
    const bottleImgEl = stage.querySelector('#hstageBottleImg');
    const bottleLinkEl = stage.querySelector('#hstageBottleLink');
    const taglineEl = stage.querySelector('#hstageTagline');
    const infoBodyEl = stage.querySelector('#hstageInfoBody');

    if (bottleLinkEl) {
      bottleLinkEl.href = prodHref;
      bottleLinkEl.title = safeName;
    }
    if (bottleImgEl) {
      const safeBottleUrl = safeMediaUrl(featured.image_url, 'assets/branding/2.svg');
      applyCorsAttrIfStorage(bottleImgEl, safeBottleUrl);
      bottleImgEl.src = safeBottleUrl;
      bottleImgEl.alt = prodName || 'Rou7 Perfume';
    }
    if (taglineEl) {
      taglineEl.innerHTML = getHeroTagline(d, isAr);
    }

    // Re-trigger smooth entrance animations on slide switches
    if (hadStage && slideDir !== 0) {
      if (bottleImgEl) {
        bottleImgEl.classList.remove('is-enter-next', 'is-enter-prev');
        void bottleImgEl.offsetWidth;
        bottleImgEl.classList.add(slideDir < 0 ? 'is-enter-prev' : 'is-enter-next');
      }
      if (infoBodyEl) {
        infoBodyEl.classList.remove('is-enter');
        void infoBodyEl.offsetWidth;
        infoBodyEl.classList.add('is-enter');
      }
      if (taglineEl) {
        taglineEl.classList.remove('is-enter');
        void taglineEl.offsetWidth;
        taglineEl.classList.add('is-enter');
      }
    }

    // Column 3: Circular Sizes & Live Price
    const sizeLabelEl = stage.querySelector('#hstageSizeLabel');
    const sizeListEl = stage.querySelector('#hstageSizeList');
    if (sizeLabelEl) {
      sizeLabelEl.textContent = isAr ? 'اختر الحجم:' : 'Choose your size:';
    }
    if (sizeListEl) {
      sizeListEl.setAttribute('aria-label', isAr ? 'حجم العطر' : 'Fragrance size');
      if (Array.isArray(d.sizes) && d.sizes.length > 0) {
        sizeListEl.innerHTML = d.sizes.map((s, idx) => {
          const label = escapeHtml(localizeSizeLabel(String(s.size || '').trim() || '100ml', currentLang));
          const active = idx === heroSelectedSizeIdx;
          return `<button type="button" class="hstage-size-btn ${active ? 'is-active' : ''}" data-hstage-size-idx="${idx}" role="radio" aria-checked="${active ? 'true' : 'false'}">${label}</button>`;
        }).join('');
      } else {
        const vol = localizeSizeLabel(detectBottleVolume(featured, d), currentLang);
        sizeListEl.innerHTML = `
          <span class="hstage-size-btn is-active is-static">${escapeHtml(vol)}</span>
          <span class="hstage-size-btn is-static">EDP</span>
        `;
      }
    }
    updateHeroSizeAndPriceDisplay(featured, d, false);


  }

  function unpackProduct(p) {
    if (!p) return {};
    let meta = {};
    if (p.notes && typeof p.notes === 'string' && (p.notes.trim().startsWith('{') || p.notes.trim().startsWith('['))) {
      try { meta = JSON.parse(p.notes); } catch (_) {}
    }

    const isAr = currentLang === 'ar';
    let localizedDesc = '';
    let localizedTop = '';
    let localizedMid = '';
    let localizedBase = '';
    if (window.PerfumeI18n) {
      const loc = window.PerfumeI18n.getLocalizedProduct(p, currentLang);
      if (loc) {
        if (loc.desc) localizedDesc = loc.desc;
        if (loc.top_notes) localizedTop = loc.top_notes;
        if (loc.middle_notes) localizedMid = loc.middle_notes;
        if (loc.base_notes) localizedBase = loc.base_notes;
      }
    }
    if (!localizedDesc) {
      if (isAr) {
        localizedDesc = (meta.desc_ar && /[\u0600-\u06FF]/.test(meta.desc_ar)) ? meta.desc_ar : (window.PerfumeI18n ? window.PerfumeI18n.translateDesc(meta.desc || p.notes || '', 'ar', p.id, p.name) : (meta.desc || p.notes || ''));
      } else {
        localizedDesc = (meta.desc_en && /[a-zA-Z]/.test(meta.desc_en)) ? meta.desc_en : (window.PerfumeI18n ? window.PerfumeI18n.translateDesc(meta.desc || p.notes || '', 'en', p.id, p.latin || p.name) : (meta.desc || p.notes || ''));
      }
    }

    return {
      brand:        p.brand || meta.brand || 'رُوح',
      brand_ar:     meta.brand_ar || '',
      notes:        localizedDesc || (meta.desc !== undefined ? meta.desc : (p.notes || '')),
      desc:         localizedDesc || (meta.desc !== undefined ? meta.desc : (p.notes || '')),
      top_notes:    localizedTop || p.top_notes || meta.top_notes || '',
      middle_notes: localizedMid || p.middle_notes || meta.middle_notes || '',
      base_notes:   localizedBase || p.base_notes || meta.base_notes || '',
      inspired_by:  p.inspired_by || meta.inspired_by || '',
      longevity:    parseInt(p.longevity || meta.longevity) || 3,
      sillage:      parseInt(p.sillage || meta.sillage) || 2,
      accords:      p.accords || meta.accords || '',
      main_accord:  p.main_accord || meta.main_accord || '',
      seasons:      p.seasons || meta.seasons || '',
      sale_price:   p.sale_price !== undefined && p.sale_price !== null ? p.sale_price : (meta.sale_price !== undefined ? meta.sale_price : ''),
      discount_percent: p.discount_percent || meta.discount_percent || '',
      discount_badge:   p.discount_badge || meta.discount_badge || '',
      // A box's sealed count is checked by the database (its box size hides at zero), so pieces stay buyable.
      stock_quantity:   meta.product_type === 'box' ? '' : p.stock_quantity !== undefined && p.stock_quantity !== null ? p.stock_quantity : (meta.stock_quantity !== undefined && meta.stock_quantity !== null ? meta.stock_quantity : ''),
      preorder_days: Number.isInteger(Number(meta.preorder_days)) && Number(meta.preorder_days) >= 1 ? Number(meta.preorder_days) : 0,
      in_solar_system:  Boolean(p.in_solar_system !== undefined ? p.in_solar_system : meta.in_solar_system),
      // same hidden-size filter as utils.js unpackProduct, so size indexes match computeProductPrice
      ...boxInfo(meta, Array.isArray(p.sizes) && p.sizes.length ? p.sizes : (Array.isArray(meta.sizes) && meta.sizes.length ? meta.sizes : []), p)
    };
  }

  function computeProductPrice(p, campaignData = currentAnnouncements, sizeIndex = 0) {
    const activeCampaign = campaignData || currentAnnouncements;
    const spotlightTargetId = window.RoohUtils?.resolveSpotlightTargetId?.(products, activeCampaign) || '';
    return window.RoohUtils.computeProductPrice(p, activeCampaign, sizeIndex, currentLang, { spotlightTargetId });
  }

  function getAccordDotColor(name) {
    const n = String(name || '').toLowerCase().trim();
    if (n.includes('sweet') || n.includes('حلو') || n.includes('كراميل') || n.includes('فانيليا')) return '#d97706';
    if (n.includes('wood') || n.includes('خشب') || n.includes('صندل') || n.includes('عود')) return '#8b5a2b';
    if (n.includes('spic') || n.includes('توابل') || n.includes('حار') || n.includes('فلفل')) return '#ea580c';
    if (n.includes('fresh') || n.includes('منعش') || n.includes('حمض') || n.includes('جريب')) return '#0284c7';
    if (n.includes('amber') || n.includes('عنبر')) return '#b45309';
    if (n.includes('floral') || n.includes('زهر') || n.includes('ورد') || n.includes('ياسمين')) return '#ec4899';
    if (n.includes('aromatic') || n.includes('عطري') || n.includes('لافندر') || n.includes('سرو')) return '#10b981';
    if (n.includes('fruit') || n.includes('فاكه') || n.includes('توت')) return '#e11d48';
    if (n.includes('leather') || n.includes('جلد')) return '#451a03';
    return 'var(--pink)';
  }

  function renderNotePills(notes, defaultColor) {
    return notes.map(({ label }) => {
      const dotCol = getAccordDotColor(label) || defaultColor;
      return `<span class="note-pill"><span class="note-dot" style="background:${dotCol};" aria-hidden="true"></span><bdi>${escapeHtml(label)}</bdi></span>`;
    }).join('');
  }

  function renderPerfBars(level, max = 5) {
    let html = '<div class="perf-bar-group">';
    for (let i = 1; i <= max; i++) {
      html += `<span class="perf-bar-segment ${i <= level ? 'filled' : ''}"></span>`;
    }
    html += '</div>';
    return html;
  }

  function getLongevityLabel(lvl) {
    const isAr = currentLang === 'ar';
    const map = isAr
      ? { 1: 'أقل من ساعة', 2: '١-٣ ساعات', 3: '٤-٦ ساعات', 4: '٨-١٠ ساعات', 5: 'أكثر من ١٢ ساعة' }
      : { 1: '< 1 hr', 2: '1-3 hrs', 3: '4-6 hrs', 4: '8-10 hrs', 5: '12+ hrs' };
    return map[lvl] || (isAr ? '٤-٦ ساعات' : '4-6 hrs');
  }

  function getSillageLabel(lvl) {
    const isAr = currentLang === 'ar';
    const map = isAr
      ? { 1: 'ملاصق للبشرة', 2: 'هادئ وقريب', 3: 'معتدل وواضح', 4: 'قوي ومميز', 5: 'فوحان طاغٍ (وحش)' }
      : { 1: 'Intimate Skin Scent', 2: 'Soft & Close', 3: 'Moderate & Noticeable', 4: 'Strong & Distinct', 5: 'Beast Mode' };
    return map[lvl] || (isAr ? 'معتدل وواضح' : 'Moderate');
  }

  function renderAccordPills(accordsStr) {
    if (!accordsStr) return '';
    const localizedAccords = window.PerfumeI18n ? window.PerfumeI18n.translateNotes(accordsStr, currentLang) : accordsStr;
    return localizedAccords.split(/[,،]/).map(a => a.trim()).filter(Boolean).map(a => {
      const lower = a.toLowerCase();
      const isSeason = lower.includes('winter') || lower.includes('fall') || lower.includes('summer') || lower.includes('spring') || lower.includes('شتاء') || lower.includes('خريف') || lower.includes('صيف') || lower.includes('ربيع');
      const dotHtml = isSeason ? '' : `<span class="note-dot" style="background:${getAccordDotColor(a)};"></span>`;
      return `<span class="accord-pill">${dotHtml}${escapeHtml(a)}</span>`;
    }).join('');
  }

  function renderInspiredHtml(inspiredStr) {
    if (!inspiredStr) return '';
    return `<div class="inspired-card">
      <div class="inspired-icon">
        <svg viewBox="0 0 36 24" width="34" height="24" fill="none" stroke="currentColor" stroke-width="1.3">
          <rect x="2" y="7" width="9" height="13" rx="2"/>
          <rect x="4.5" y="4" width="4" height="3" rx="0.5"/>
          <path d="M14 13.5h5m-2-2.5 2.5 2.5-2.5 2.5" stroke-linecap="round" stroke-linejoin="round"/>
          <rect x="22" y="7" width="11" height="13" rx="2" stroke="var(--pink)"/>
          <rect x="25" y="4" width="5" height="3" rx="0.5" stroke="var(--pink)"/>
          <text x="27.5" y="16.5" font-size="6.5" font-family="'DM Sans',sans-serif" font-weight="700" fill="var(--pink)" stroke="none" text-anchor="middle">R</text>
        </svg>
      </div>
      <div class="inspired-text">
        <span class="inspired-label">${currentLang === 'ar' ? 'مستوحى من' : 'INSPIRED BY'}</span>
        <h4 class="inspired-name">${escapeHtml(inspiredStr)}</h4>
      </div>
    </div>`;
  }

  function renderScentPyramidHtml(product, meta) {
    const pyramid = window.Rou7ScentPyramid;
    const levels = pyramid.getLevels(product, meta, currentLang, window.PerfumeI18n?.translateNotes);
    if (!levels.some(notes => notes.length)) return '';
    const copy = currentLang === 'ar'
      ? [['قمة العطر', 'أول ١٥ دقيقة'], ['قلب العطر', '١٥ دقيقة إلى ٣ ساعات'], ['قاعدة العطر', '٣ ساعات وأكثر']]
      : [['Top', 'First 15 min'], ['Heart', '15 min to 3 h'], ['Base', '3 h and more']];
    const colors = ['#b16e23', '#a96072', '#855331'];

    return `<div class="scent-pyramid-card">
      <div class="sp-header">
        <h4>${currentLang === 'ar' ? 'الهرم العطري' : 'Scent pyramid'}</h4>
      </div>
      ${pyramid.renderArt(levels)}
      ${levels.map((notes, level) => notes.length ? `
        <div class="sp-level-row">
          <div class="sp-badge-col">
            <span class="scent-tier-icon" data-tier="${level}" aria-hidden="true"></span>
            <div class="sp-badge-meta">
              <strong>${copy[level][0]}</strong>
              <small><bdi>${copy[level][1]}</bdi></small>
            </div>
          </div>
          <div class="sp-pills-col">${renderNotePills(notes, colors[level])}</div>
        </div>
      ` : '').join('')}
    </div>`;
  }

  function renderPerformanceCardsHtml(d) {
    const longVal = d.longevity || 3;
    const silVal  = d.sillage || 2;
    return `<div class="perf-cards-row">
      <div class="perf-metric-box">
        <span class="perf-metric-tag">${currentLang === 'ar' ? 'الثبات · LONGEVITY' : 'LONGEVITY'}</span>
        <strong class="perf-metric-val">${getLongevityLabel(longVal)}</strong>
        ${renderPerfBars(longVal)}
      </div>
      <div class="perf-metric-box">
        <span class="perf-metric-tag">${currentLang === 'ar' ? 'الانتشار · SILLAGE' : 'SILLAGE'}</span>
        <strong class="perf-metric-val">${getSillageLabel(silVal)}</strong>
        ${renderPerfBars(silVal)}
      </div>
    </div>`;
  }

  // ── Advanced Arabic & Multilingual Search Normalizer ───────────────────────
  function normalizeSearchText(str) {
    if (!str) return '';
    return String(str)
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '') // remove latin diacritics/accents: è -> e
      .replace(/[أإآ]/g, 'ا')
      .replace(/ة/g, 'ه')
      .replace(/ى/g, 'ي')
      .replace(/[\u064B-\u065F]/g, '') // remove arabic tashkeel / harakat
      .replace(/[^a-z0-9\u0621-\u064A\s]/gi, ' ')
      .trim();
  }

  const SEARCH_STOPWORDS = new Set(['عطر', 'عطور', 'براند', 'ماركه', 'ماركة', 'عطرين', 'perfume', 'scent', 'brand', 'fragrance']);

  const BRAND_SEARCH_ALIASES = {
    'matiere premiere': 'ماتيير بريمير ماتير premiere matiere',
    'matière première': 'ماتيير بريمير ماتير premiere matiere',
    'ibraq': 'ابراق إبراق ibraq',
    'إبراق': 'ابراق إبراق ibraq',
    'afnan': 'افنان أفنان afnan',
    'أفنان': 'افنان أفنان afnan',
    'assaf': 'عساف assaf',
    'le bonheur': 'لابونير لو بونير le bonheur',
    'laverne': 'لافيرن laverne',
    'dkhoni': 'دخوني dkhoni',
    'nautica': 'نوتكا nautica',
    'arabian oud': 'العربية للعود arabian oud',
    'rou7': 'روح رُوح rou7 perfume',
    'رُوح': 'روح رُوح rou7 perfume'
  };

  const CATEGORY_SEARCH_ALIASES = {
    women: 'women نسائي حريمي بناتي بنات ستات for her',
    men: 'men رجالي شبابي رجال شباب for him',
    unisex: 'unisex للجميع مشترك للجنسين الكل unisex'
  };

  // Notes and accords in both languages, so "vanilla" and "فانيليا" both match whatever the site language
  const bilingualSearchCache = new WeakMap();
  function bilingualSearchText(product) {
    if (bilingualSearchCache.has(product)) return bilingualSearchCache.get(product);
    const i18n = window.PerfumeI18n;
    const text = i18n ? ['ar', 'en'].map(lang => {
      const loc = i18n.getLocalizedProduct(product, lang) || {};
      const accords = Array.isArray(loc.accords) ? loc.accords.join(' ') : (loc.accords || '');
      return `${loc.name || ''} ${loc.sub || ''} ${loc.top_notes || ''} ${loc.middle_notes || ''} ${loc.base_notes || ''} ${accords}`;
    }).join(' ') : '';
    // Accord families the notes point to (same keyword map the accord pills use), named in both languages
    const lowered = text.toLowerCase();
    const families = (window.RoohConstants?.MASTER_ACCORDS || [])
      .filter(a => a.keywords.some(k => lowered.includes(k.toLowerCase())))
      .map(a => `${a.key} ${a.nameEn} ${a.nameAr}`)
      .join(' ');
    const full = `${text} ${families}`;
    bilingualSearchCache.set(product, full);
    return full;
  }

  // Why a result matched, when it wasn't the name or brand: "Note: Iris", "Accord: Woody", "Inspired by: …".
  // Shown in the site language even when the query was typed in the other one.
  function searchMatchHint(product, queryText, isAr) {
    const qNorm = normalizeSearchText(queryText);
    const tokens = qNorm.split(/\s+/).filter(t => t && !SEARCH_STOPWORDS.has(t));
    if (!tokens.length) return null;
    const hit = str => { const n = normalizeSearchText(str); return n && tokens.some(t => n.includes(t)); };
    if (hit(`${product.name} ${product.latin || ''} ${product.brand || ''}`)) return null;

    const i18n = window.PerfumeI18n;
    if (i18n) {
      const ar = i18n.getLocalizedProduct(product, 'ar') || {};
      const en = i18n.getLocalizedProduct(product, 'en') || {};
      const split = s => String(s || '').split(/[,،·|/]+/).map(x => x.trim()).filter(Boolean);
      for (const key of ['top_notes', 'middle_notes', 'base_notes']) {
        const arList = split(ar[key]);
        const enList = split(en[key]);
        const own = isAr ? arList : enList;
        for (let i = 0; i < Math.max(arList.length, enList.length); i++) {
          if (hit(arList[i]) || hit(enList[i])) {
            const value = own.length === arList.length && own.length === enList.length ? own[i] : (hit(arList[i]) ? arList[i] : enList[i]);
            return { label: isAr ? 'نوتة' : 'Note', value: isAr ? value : value.charAt(0).toUpperCase() + value.slice(1) };
          }
        }
      }
    }
    const family = (window.RoohConstants?.MASTER_ACCORDS || [])
      .find(a => hit(`${a.key} ${a.nameEn} ${a.nameAr}`) && bilingualSearchText(product).includes(a.nameAr));
    if (family) return { label: isAr ? 'الطابع' : 'Accord', value: isAr ? family.nameAr : family.nameEn };
    const inspired = unpackProduct(product).inspired_by;
    if (hit(inspired)) return { label: isAr ? 'مستوحى من' : 'Inspired by', value: inspired };
    return null;
  }

  function productMatchesQuery(product, queryText) {
    if (!queryText) return true;
    const qNorm = normalizeSearchText(queryText);
    if (!qNorm) return true;

    const d = unpackProduct(product);
    const pCat = (product.category || 'unisex').toLowerCase();
    const normCat = (pCat === 'women' || pCat.includes('نسائ') || pCat.includes('her')) ? 'women'
      : (pCat === 'men' || pCat.includes('رجال') || pCat.includes('him')) ? 'men' : 'unisex';

    // Fast-path gender check: Unisex fragrances are included in women and men, but show alone when searching for unisex
    if (qNorm === 'نسائي' || qNorm === 'حريمي' || qNorm === 'بناتي' || qNorm === 'women' || qNorm === 'for her') {
      return normCat === 'women' || normCat === 'unisex';
    }
    if (qNorm === 'رجالي' || qNorm === 'شبابي' || qNorm === 'men' || qNorm === 'for him') {
      return normCat === 'men' || normCat === 'unisex';
    }
    if (qNorm === 'للجميع' || qNorm === 'مشترك' || qNorm === 'للجنسين' || qNorm === 'unisex') {
      return normCat === 'unisex';
    }

    const prodBrand = (d.brand || product.brand || 'رُوح');
    const bObj = findBrand(prodBrand);
    const bAr = bObj ? bObj.name_ar : '';
    const bEn = bObj ? bObj.name_en : '';
    const brandAlias = BRAND_SEARCH_ALIASES[prodBrand.toLowerCase()] || BRAND_SEARCH_ALIASES[prodBrand] || '';
    const catAlias = CATEGORY_SEARCH_ALIASES[normCat] || '';

    const haystack = normalizeSearchText(
      `${product.name} ${product.latin || ''} ${prodBrand} ${bAr} ${bEn} ${brandAlias} ${d.brand_ar || ''} ${catAlias} ${d.notes} ${d.top_notes} ${d.middle_notes} ${d.base_notes} ${d.inspired_by} ${d.accords} ${bilingualSearchText(product)}`
    );

    if (haystack.includes(qNorm)) return true;

    const rawTokens = qNorm.split(/\s+/).filter(Boolean);
    const tokens = rawTokens.filter(t => !SEARCH_STOPWORDS.has(t));
    const toCheck = tokens.length > 0 ? tokens : rawTokens;

    return toCheck.every(tok => haystack.includes(tok));
  }

  // ── Live Instant Search Dropdown Renderer ─────────────────────────────────
  function renderSearchDropdown(queryText) {
    const dropdown = $('#searchLiveDropdown');
    const header = $('#searchLiveHeader');
    const list = $('#searchLiveList');
    const footer = $('#searchLiveFooter');
    const clearBtn = $('#searchClearBtn');
    if (!dropdown) return;

    const trimmed = (queryText || '').trim();
    // Filters picked under the search input show their perfumes here too, even with no text typed.
    const filtersOn = Boolean(refine.family || refine.type || refine.size || refine.price);
    if (clearBtn) clearBtn.hidden = !trimmed;
    if (!trimmed && !filtersOn) {
      dropdown.hidden = true;
      return;
    }

    const matches = products.filter(p => {
      if (p.name.startsWith('__system_') || p.in_stock === false) return false;
      if (trimmed && !productMatchesQuery(p, trimmed)) return false;
      return matchesRefine(p, refine, computeProductPrice(p).price, null);
    });

    dropdown.hidden = false;

    const isAr = currentLang === 'ar';

    if (matches.length > 0) {
      if (header) {
        header.innerHTML = `
          <span>${trimmed ? (isAr ? 'عطور مطابقة لبحثك' : 'Matching Fragrances') : (isAr ? 'عطور مطابقة لاختيارك' : 'Fragrances for your picks')}</span>
          <span class="badge">${isAr ? fragranceCount(matches.length) : `${matches.length} results`}</span>
        `;
      }

      if (list) {
        list.innerHTML = matches.map(p => {
          const d = unpackProduct(p);
          const pName = isAr ? p.name : (p.latin || p.name);
          const pSub  = isAr ? (p.latin || '') : '';
          const rawBrand = d.brand || 'رُوح';
          const resolvedBrand = findBrand(rawBrand);
          const pBrand = isAr
            ? (resolvedBrand?.name_ar || BRAND_AR_FALLBACKS[brandKey(rawBrand)] || d.brand_ar || rawBrand)
            : (resolvedBrand?.name_en || rawBrand);
          const pImg = safeMediaUrl(p.image_url, 'assets/branding/2.svg');
          const pricing = computeProductPrice(p);
          const badgeLabel = pricing.discountBadge
            ? (isAr ? formatDigits(pricing.discountBadge).replace(/%/g, '٪') : pricing.discountBadge)
            : (isAr ? `-${arabicDigits(pricing.discountPercent)}٪` : `-${pricing.discountPercent}%`);

          const priceHtml = pricing.hasDiscount
            ? `
              <div class="live-price-group">
                <span class="search-item-price price-sale">${money(pricing.price)}</span>
                <del class="live-old-price">${money(pricing.originalPrice)}</del>
                <span class="live-discount-tag">${escapeHtml(badgeLabel)}</span>
              </div>
            `
            : `<span class="search-item-price">${money(pricing.price)}</span>`;
          const hint = searchMatchHint(p, trimmed, isAr);

          return `
            <div class="search-live-item" data-id="${escapeHtml(p.id)}" tabindex="0">
              <div class="search-item-thumb">
                <img src="${escapeHtml(pImg)}" alt="${escapeHtml(pName)}" loading="lazy">
              </div>
              <div class="search-item-info">
                <span class="search-item-brand">${escapeHtml(pBrand)}</span>
                <h4 class="search-item-name">${escapeHtml(pName)}</h4>
                ${pSub ? `<span class="search-item-latin">${escapeHtml(pSub)}</span>` : ''}
                ${hint ? `<span class="search-item-hint"><span>${escapeHtml(hint.label)}:</span> ${escapeHtml(hint.value)}</span>` : ''}
              </div>
              <div class="search-item-price-col">
                ${priceHtml}
                <button type="button" class="search-item-btn live-add-btn" data-add-id="${escapeHtml(p.id)}" aria-label="${isAr ? 'أضف إلى السلة' : 'Add to bag'}">
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
                </button>
              </div>
            </div>
          `;
        }).join('');

        list.querySelectorAll('.search-live-item').forEach(item => {
          item.addEventListener('click', e => {
            if (e.target.closest('.live-add-btn')) return;
            const id = item.dataset.id;
            window.location.href = `${productHref(id)}`;
          });
        });

        list.querySelectorAll('.live-add-btn').forEach(btn => {
          btn.addEventListener('click', e => {
            e.stopPropagation();
            const id = btn.dataset.addId;
            addToCart(id, btn);
          });
        });
      }

      if (footer) {
        footer.innerHTML = `
          <button type="button" class="search-footer-btn" id="searchShowInCollectionBtn">
            <span>${isAr ? `تصفح كل النتائج في المتجر (${arabicDigits(matches.length)})` : `View all results in store (${matches.length})`}</span>
            <span>←</span>
          </button>
        `;
        $('#searchShowInCollectionBtn')?.addEventListener('click', () => {
          dropdown.hidden = true;
          $('#searchBar')?.classList.remove('open');
          if (storePage !== 'home' && storePage !== 'shop') {
            query = trimmed;
            openShopWithFilters();
            return;
          }
          applySearchToGrid(trimmed);
          scrollToCollection();
        });
      }
    } else {
      if (header) {
        header.innerHTML = `<span>${isAr ? 'نتائج البحث' : 'Search Results'}</span><span class="badge">0</span>`;
      }
      if (list) {
        const topSugg = products.filter(p => p.name !== '__system_announcements__' && p.in_stock !== false).slice(0, 5);
        list.innerHTML = `
          <div class="search-empty-state">
            <span class="search-empty-icon">🔍</span>
            <h4 class="search-empty-title">${trimmed
              ? (isAr ? `لم نجد عطراً يطابق "${escapeHtml(trimmed)}"` : `No perfumes match "${escapeHtml(trimmed)}"`)
              : (isAr ? 'مفيش عطور بالاختيارات دي' : 'No perfumes match these picks')}</h4>
            <p class="search-empty-desc">${trimmed
              ? (isAr ? 'تأكد من كتابة الاسم بشكل صحيح، أو جرّب البحث باسم البراند أو مكونات العطر.' : 'Check the spelling, or try searching by brand or notes.')
              : (isAr ? 'غيّر العائلة أو الحجم أو السعر.' : 'Change the family, size or price.')}</p>
            <div class="search-suggestions-title">${isAr ? 'عطور مميزة قد تناسبك:' : 'Suggested perfumes:'}</div>
            <div class="search-suggestions-chips">
              ${topSugg.map(sp => `
                <button type="button" class="search-sugg-chip" data-search-term="${escapeHtml(sp.name)}">
                  ${escapeHtml(sp.name)}
                </button>
              `).join('')}
            </div>
          </div>
        `;

        list.querySelectorAll('.search-sugg-chip').forEach(chip => {
          chip.addEventListener('click', () => {
            const term = chip.dataset.searchTerm;
            const input = $('#searchInput');
            if (input) {
              input.value = term;
              input.dispatchEvent(new Event('input'));
              input.focus();
            }
          });
        });
      }

      if (footer) {
        footer.innerHTML = `
          <button type="button" class="search-footer-btn" id="searchResetViewBtn">
            <span>${isAr ? 'عرض كل العطور' : 'Browse All Fragrances'}</span>
            <span>←</span>
          </button>
        `;
        $('#searchResetViewBtn')?.addEventListener('click', () => {
          dropdown.hidden = true;
          $('#searchBar')?.classList.remove('open');
          const input = $('#searchInput');
          if (input) input.value = '';
          query = '';
          clearRefine();
          renderProducts();
          scrollToCollection();
        });
      }
    }
  }

  function initMoodPortal() {
    const track = $('#moodCardsTrack');
    const soundToggle = $('#moodSoundToggle');
    const soundText = $('#moodSoundText');
    const resetBtn = $('#moodResetBtn');
    const activeBanner = $('#moodActiveBanner');
    const mabTitle = $('#mabTitle');
    const mabDesc = $('#mabDesc');
    const mabIcon = $('#mabIcon');
    const mabClose = $('#mabCloseBtn');
    const portalSection = $('#moodPortalSection');

    if (!track) return;

    function applyMood(moodKey) {
      activeMood = moodKey;
      const isAr = currentLang === 'ar';

      track.querySelectorAll('.mood-card').forEach(card => {
        const isMatch = card.dataset.mood === moodKey;
        card.classList.toggle('active', isMatch);
        card.setAttribute('aria-selected', isMatch ? 'true' : 'false');
      });

      if (moodKey && MOOD_PROFILES[moodKey]) {
        const prof = MOOD_PROFILES[moodKey];
        if (activeBanner) activeBanner.style.display = 'flex';
        if (resetBtn) resetBtn.style.display = 'inline-flex';
        if (mabIcon) mabIcon.textContent = prof.icon;
        if (mabTitle) mabTitle.textContent = isAr ? `أجواء اللحظة: ${prof.ar}` : `Atmosphere: ${prof.en}`;
        if (mabDesc) mabDesc.textContent = isAr ? `نعرض لك العطور المختارة بعناية لترافق ${prof.ar}` : `Showcasing fragrances harmonized with ${prof.en}`;
        if (portalSection) portalSection.style.borderColor = prof.auraColor;

        if (isMoodAudioPlaying) {
          homeAudio.playMoodAmbient(moodKey);
        }
      } else {
        if (activeBanner) activeBanner.style.display = 'none';
        if (resetBtn) resetBtn.style.display = 'none';
        if (portalSection) portalSection.style.borderColor = '';
        if (isMoodAudioPlaying) {
          homeAudio.stopAmbient();
          isMoodAudioPlaying = false;
          if (soundToggle) soundToggle.classList.remove('playing');
        }
      }

      renderProducts();
    }

    track.addEventListener('click', e => {
      const card = e.target.closest('.mood-card');
      if (!card) return;
      const targetMood = card.dataset.mood;
      if (activeMood === targetMood) {
        applyMood(null);
      } else {
        applyMood(targetMood);
      }
    });

    track.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') {
        const card = e.target.closest('.mood-card');
        if (card) {
          e.preventDefault();
          const targetMood = card.dataset.mood;
          applyMood(activeMood === targetMood ? null : targetMood);
        }
      }
    });

    resetBtn?.addEventListener('click', () => applyMood(null));
    mabClose?.addEventListener('click', () => applyMood(null));

    soundToggle?.addEventListener('click', () => {
      isMoodAudioPlaying = !isMoodAudioPlaying;
      const isAr = currentLang === 'ar';
      if (isMoodAudioPlaying) {
        soundToggle.classList.add('playing');
        homeAudio.playMoodAmbient(activeMood || 'winter_cozy');
        if (soundText) soundText.textContent = isAr ? 'همس الطبيعة: شغال 🍃' : 'Nature: Playing 🍃';
      } else {
        soundToggle.classList.remove('playing');
        homeAudio.stopAmbient();
        if (soundText) soundText.textContent = isAr ? 'همس الطبيعة' : 'Nature Sounds';
      }
    });
  }

  function catalogBrands(catalog) {
    const brandMap = new Map();
    const byProduct = new Map();
    for (const product of catalog) {
      const data = window.RoohUtils?.unpackProduct(product) || unpackProduct(product);
      const raw = String(data.brand || '').trim() || 'رُوح';
      const brand = findBrand(raw);
      const key = String(brand?.name_en || brand?.name_ar || raw).trim() || raw;
      const normalizedKey = brandKey(key);
      if (!brandMap.has(normalizedKey)) {
        const arFallback = BRAND_AR_FALLBACKS[brandKey(raw)] || BRAND_AR_FALLBACKS[brandKey(brand?.name_en)] || '';
        brandMap.set(normalizedKey, {
          key,
          name_ar: String(brand?.name_ar || arFallback || data.brand_ar || raw).trim() || raw,
          name_en: String(brand?.name_en || raw).trim() || raw,
          logo: safeMediaUrl(brand?.logo_url, ''),
          aliases: new Set([key, brand?.id, brand?.name_ar, brand?.name_en].map(brandKey).filter(Boolean)),
          count: 0
        });
      }
      const group = brandMap.get(normalizedKey);
      group.aliases.add(brandKey(raw));
      if (data.brand_ar) group.aliases.add(brandKey(data.brand_ar));
      group.count += 1;
      byProduct.set(product, group);
    }
    return { brandMap, byProduct };
  }

  function renderBrandCards(groups) {
    const directory = storePage === 'brands';
    const list = $(directory ? '#brandDirectoryList' : '#brandStripList');
    const ordered = [...groups].sort((a, b) => a[`name_${currentLang}`].localeCompare(b[`name_${currentLang}`], currentLang));
    const markup = ordered.map(brand => {
      const name = escapeHtml(brand[`name_${currentLang}`]);
      const href = `/shop?brand=${encodeURIComponent(brand.key)}`;
      const logo = brand.logo ? `<img src="${escapeHtml(brand.logo)}" alt="${directory ? '' : name}" width="144" height="64" decoding="async">` : '';
      const label = directory || !brand.logo ? `<bdi>${name}</bdi>` : '';
      const count = directory ? `<small>${escapeHtml(fragranceCount(brand.count))}</small>` : '';
      return `<li><a class="store-brand-card" href="${escapeHtml(href)}" data-brand="${escapeHtml(brandKey(brand.key))}">
        <span class="store-brand-logo"${brand.logo ? '' : ' hidden'}>${logo}</span>
        ${label}${count}
      </a></li>`;
    }).join('');
    if (renderedBrandCards !== markup) {
      const focusedHref = list.contains(document.activeElement) ? document.activeElement.href : '';
      list.innerHTML = markup;
      renderedBrandCards = markup;
      if (focusedHref) [...list.querySelectorAll('a')].find(link => link.href === focusedHref)?.focus({ preventScroll: true });
    }
    if (directory) {
      const status = $('#brandDirectoryStatus');
      const message = ordered.length ? '' : I18N[currentLang][`brands_${catalogStatus}`];
      if (status.textContent !== message) status.textContent = message;
    }
  }

  function fragranceCount(count) {
    if (activeFilter === 'boxes') {
      if (currentLang !== 'ar') return `${count} ${count === 1 ? 'box' : 'boxes'}`;
      return count === 1 ? 'بوكس واحد' : count === 2 ? 'بوكسين' : `${arabicDigits(count)} بوكسات`;
    }
    if (currentLang !== 'ar') return `${count} ${count === 1 ? 'fragrance' : 'fragrances'}`;
    if (count === 1) return 'عطر واحد';
    if (count === 2) return 'عطرين';
    return `${arabicDigits(count)} ${count >= 3 && count <= 10 ? 'عطور' : 'عطر'}`;
  }

  function setActiveBrand(value) {
    if (activeBrand === value) return;
    activeBrand = value;
    if (storePage !== 'shop') return;
    const url = new URL(location.href);
    if (value === 'all') url.searchParams.delete('brand');
    else url.searchParams.set('brand', value);
    history.replaceState(history.state, '', url);
  }

  function renderProducts() {
    const catalog = products.filter(product => !product.name.startsWith('__system_') && product.in_stock !== false);
    renderRefineControls(catalog); // they live in the header search bar, on every page
    if (!['home', 'shop', 'brands'].includes(storePage)) return;
    const t = I18N[currentLang];
    const { brandMap, byProduct } = catalogBrands(catalog);
    const activeBrandsList = Array.from(brandMap.values());
    if (storePage !== 'shop') renderBrandCards(activeBrandsList);
    if (storePage === 'brands') return;

    const selection = activeBrand === 'all' ? '' : brandKey(activeBrand);
    const selectedBrand = selection && (brandMap.get(selection) || activeBrandsList.find(brand => brand.aliases.has(selection)));
    if (storePage === 'shop') {
      $('#shopIntroCopy').hidden = Boolean(selectedBrand);
      $('#shopBrandHeading').hidden = !selectedBrand;
      $('#shopBrandName').textContent = selectedBrand ? selectedBrand[`name_${currentLang}`] : '';
    }
    const activeCategory = gridRefine.cat ? categories.find(c => c.slug === gridRefine.cat) : null;
    const categoryIds = activeCategory ? categoryWithDescendants(categories, activeCategory.id) : null;
    if (storePage === 'shop') renderCategoryHeading(activeCategory, Boolean(selectedBrand));

    const brandSel = $('#collectionBrandFilter');
    if (brandSel) {
      brandSel.setAttribute('aria-label', currentLang === 'ar' ? 'تصفية حسب العلامة التجارية' : 'Filter by brand');
      let optHtml = `<option value="all">${currentLang === 'ar' ? 'كل العلامات التجارية' : 'All brands'}</option>`;
      activeBrandsList.forEach(b => {
        optHtml += `<option value="${escapeHtml(b.key)}">${escapeHtml(b[`name_${currentLang}`])}</option>`;
      });
      brandSel.innerHTML = optHtml;
      brandSel.value = selectedBrand ? selectedBrand.key : 'all';
    }

    // No gift box on sale yet: the Boxes filter stays out of the way.
    const boxFilter = $('.filter[data-filter="boxes"]');
    if (boxFilter) boxFilter.hidden = !catalog.some(product => unpackProduct(product).is_box) && activeFilter !== 'boxes';
    let visible = catalog.filter(product => {
      // Gift boxes live under their own filter; a search in "all" still finds them.
      if (!(query && activeFilter === 'all') && (activeFilter === 'boxes') !== unpackProduct(product).is_box) return false;
      const pCat = (product.category || 'unisex').toLowerCase();
      const normCat = (pCat === 'gifts' || pCat.includes('هد') || pCat.includes('gift') || pCat.includes('box') || pCat.includes('بوكس')) ? 'gifts'
        : (pCat === 'women' || pCat.includes('نسائ') || pCat.includes('her')) ? 'women'
        : (pCat === 'men' || pCat.includes('رجال') || pCat.includes('him')) ? 'men' : 'unisex';

      // Unisex fragrances also appear under the Women and Men filters.
      if (activeFilter === 'women') {
        if (normCat !== 'women' && normCat !== 'unisex') return false;
      } else if (activeFilter === 'men') {
        if (normCat !== 'men' && normCat !== 'unisex') return false;
      } else if (activeFilter === 'unisex') {
        if (normCat !== 'unisex') return false;
      } else if (activeFilter === 'decants') {
        if (!decantKind(unpackProduct(product).sizes)) return false;
      }

      if (selection && byProduct.get(product) !== selectedBrand) return false;
      if (!matchesRefine(product, gridRefine, computeProductPrice(product).price, categoryIds)) return false;

      // 3. Search Query (Normalized multilingual name, latin, brand, notes, accords, etc.)
      if (query) {
        if (!productMatchesQuery(product, query)) return false;
      }

      return true;
    });

    // Sorting & Mood Matching
    if (activeMood) {
      visible.sort((a, b) => {
        const scoreB = getProductMoodScore(b, activeMood);
        const scoreA = getProductMoodScore(a, activeMood);
        if (scoreB !== scoreA) return scoreB - scoreA;
        return (b.is_featured ? 1 : 0) - (a.is_featured ? 1 : 0);
      });
    } else {
      const sortMode = $('#collectionSort')?.value || 'featured';
      if (sortMode === 'newest') {
        visible.sort((a, b) => (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0));
      } else if (sortMode === 'bestsellers') {
        visible = getBestSellerProducts(visible);
      } else if (sortMode === 'price-asc' || sortMode === 'price-desc') {
        const prices = new Map(visible.map(product => [product, computeProductPrice(product).price]));
        const direction = sortMode === 'price-asc' ? 1 : -1;
        visible.sort((a, b) => direction * (prices.get(a) - prices.get(b)));
      } else if (sortMode === 'name') {
        visible.sort((a, b) => (a.name || '').localeCompare(b.name || '', currentLang === 'ar' ? 'ar' : 'en'));
      } else {
        visible.sort((a, b) => (b.is_featured ? 1 : 0) - (a.is_featured ? 1 : 0));
      }
    }

    $('#productGrid').innerHTML = products.length
      ? visible.map(product => {
          const localized = window.PerfumeI18n ? window.PerfumeI18n.getLocalizedProduct(product, currentLang) : null;
          const d = unpackProduct(product);
          const pricing = computeProductPrice(product);
          const prodName = localized ? localized.name : (currentLang === 'en' ? (product.latin || product.name) : product.name);
          const prodSub  = currentLang === 'en' ? '' : (localized ? localized.sub : (product.latin || ''));
          const prodDesc = (localized && localized.desc) ? localized.desc : (d.notes || '');
          const brand = byProduct.get(product);
          const prodBrandKey = brand.key;
          const prodBrandDisplay = brand[`name_${currentLang}`];
          const safeBadgeLogo = brand.logo;
          const brandLogoBadge = safeBadgeLogo
            ? `<img src="${escapeHtml(safeBadgeLogo)}" class="brand-badge-logo" alt="" loading="lazy" decoding="async">`
            : '';

          // Pre-order: bottles ran out but the perfume can still be ordered and ships when they arrive.
          const isPreorder = product.in_stock !== false && d.preorder_days > 0 && d.stock_quantity !== '' && d.stock_quantity !== undefined && parseInt(d.stock_quantity) <= 0;
          const isOutOfStock = !isPreorder && (product.in_stock === false || (d.stock_quantity !== '' && d.stock_quantity !== undefined && parseInt(d.stock_quantity) <= 0));

          const tagHtml = isPreorder
            ? `<span class="product-tag">${currentLang === 'ar' ? 'طلب مسبق' : 'Pre-order'}</span>`
            : isOutOfStock
            ? `<span class="product-tag out-of-stock" style="background:#ff4757; color:#fff;">${currentLang === 'ar' ? 'نفد من المخزون' : 'Out of Stock'}</span>`
            : (pricing.hasDiscount
                ? `<span class="product-tag tag-discount">${escapeHtml(currentLang === 'ar' ? formatDigits(pricing.discountBadge).replace(/%/g, '٪') : pricing.discountBadge)}</span>`
                : (product.tag ? `<span class="product-tag">${escapeHtml(product.tag)}</span>` : ''));

          const priceHtml = pricing.hasDiscount
            ? `<div class="product-price-wrap">
                <span class="product-price-val price-sale">${money(pricing.price)}</span>
                <del class="product-old-price">${money(pricing.originalPrice)}</del>
               </div>`
            : `<span class="product-price-val">${money(pricing.price)}</span>`;

          const quickAddBtnHtml = isOutOfStock
            ? `<button class="quick-add disabled" type="button" disabled style="opacity: 0.65; cursor: not-allowed; background: rgba(0,0,0,0.6);">${currentLang === 'ar' ? 'نفد من المخزون' : 'Out of Stock'} <span>✕</span></button>`
            // a box sells its whole box from the card; once sealed boxes run out, its pieces are on the product page
            : (d.is_box ? d.sizes[0]?.kind !== 'box' : d.sizes.length > 1)
              ? `<a class="quick-add" href="${productHref(product.id)}#pdpSizeSection">${d.is_box ? t.box_pieces_only : t.variant_choose_size}</a>`
              : `<button class="quick-add" data-add="${escapeHtml(product.id)}" type="button">${t.quick_add} <span>+</span></button>`;

          // Mood match indicator
          const moodScore = activeMood ? getProductMoodScore(product, activeMood) : 0;
          const moodProfile = activeMood ? MOOD_PROFILES[activeMood] : null;
          const moodMatchPillHtml = (moodProfile && moodScore > 0)
            ? `<div class="card-mood-match-pill"><span class="cmm-icon">${moodProfile.icon}</span> ${currentLang === 'ar' ? moodProfile.badgeAr : moodProfile.badgeEn}</div>`
            : '';

          const safeCardId = escapeHtml(product.id);
          const safeCardImg = safeMediaUrl(product.image_url, '');
          const safeCardAccent = escapeHtml(getAccordDotColor(d.main_accord || d.accords || 'default'));
          return `<article class="product-card" data-product-id="${safeCardId}" style="--card-accent: ${safeCardAccent}">
            <div class="product-image">
              <a href="${productHref(product)}" class="product-thumb-link" aria-label="${escapeHtml(prodName)}">
                ${safeCardImg ? `<img src="${escapeHtml(safeCardImg)}"${storageCorsHtmlAttr(safeCardImg)} alt="${escapeHtml(prodName)}" loading="lazy" decoding="async">` : ''}
              </a>
              ${tagHtml}
              ${quickAddBtnHtml}
            </div>
            <div class="product-info">
              <span class="card-brand-badge" data-brand-filter="${escapeHtml(prodBrandKey)}">${brandLogoBadge}<span>${escapeHtml(prodBrandDisplay)}</span></span>
              <div class="product-meta">
                <h3><a href="${productHref(product)}" class="prod-title-link">${escapeHtml(prodName)}</a> ${prodSub ? `<small style="font-size:12.5px;opacity:.7;display:block;">${escapeHtml(prodSub)}</small>` : ''}</h3>
                ${priceHtml}
              </div>
              ${isOutOfStock ? '' : `<button type="button" class="coupon-chip" data-coupon-price="${Number(pricing.price) || 0}" hidden></button>`}
              ${d.is_box ? `<span class="card-decant-pill card-box-pill">${t.box_pieces(formatDigits(d.box_items.length))}</span>` : decantKind(d.sizes) === 'only' ? `<span class="card-decant-pill">${t.decants_only}</span>` : ''}
              ${d.inspired_by ? `<div class="card-inspired-tag"><span class="ci-label">${currentLang === 'ar' ? 'مستوحى من' : 'Inspired by'}</span> <strong>${escapeHtml(d.inspired_by)}</strong></div>` : ''}
              ${moodMatchPillHtml}
              <div class="card-action-links">
                <a href="${productHref(product)}" class="btn-explore-notes">${currentLang === 'ar' ? 'تفاصيل وتحليل العطر' : 'Fragrance Profile & Notes'}</a>
                <button type="button" class="btn-card-quickview" data-quickview="${safeCardId}" title="${currentLang === 'ar' ? 'نظرة سريعة على النوتات' : 'Quick View'}">
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z"/><circle cx="12" cy="12" r="2.5"/></svg>
                </button>
              </div>
            </div>
          </article>`;
        }).join('') || `<div class="search-no-results-box" style="grid-column: 1 / -1; text-align: center; padding: 48px 20px;">
          <span style="font-size: 38px; display: block; margin-bottom: 12px; opacity: .8;">🔍</span>
          <h3 style="font-size: 18px; margin: 0 0 8px; color: var(--ink); font-weight: 500;">${currentLang === 'ar' ? 'لم نجد أي عطر يطابق بحثك' : 'No Fragrances Found'}</h3>
          <p style="font-size: 13px; color: var(--muted); margin: 0 0 20px;">${currentLang === 'ar' ? 'جرّب البحث بكلمة أخرى، أو باسم البراند، أو تصفح كل العطور.' : 'Try a different keyword or browse all fragrances.'}</p>
          <button type="button" class="button button-primary" id="btnResetSearchGrid" style="border-radius: 999px;">${currentLang === 'ar' ? 'عرض كل العطور' : 'View All Fragrances'}</button>
        </div>`
      : `<div class="catalog-empty"><h3>${currentLang === 'ar' ? 'قريباً، عطور رُوح هنا' : 'Rou7 Fragrances Coming Soon'}</h3></div>`;

    $('#resultCount').textContent = fragranceCount(visible.length);
    drawGridMore(visible.length);
    $('#collectionSort')?.setAttribute('aria-label', currentLang === 'ar' ? 'ترتيب العطور' : 'Sort fragrances');
    $('.collection-tools .filters')?.setAttribute('aria-label', currentLang === 'ar' ? 'تصنيف العطور' : 'Fragrance category');
  }

  // Homepage only: the grid shows two rows (three on phones) and a button opens the rest, so the page
  // stays short. The shop page always shows everything. Once opened it stays open on filter and sort.
  let gridExpanded = storePage !== 'home';
  function drawGridMore(total) {
    const grid = $('#productGrid');
    if (!grid) return;
    let more = $('#collectionMore');
    if (!more) {
      more = document.createElement('button');
      more.type = 'button';
      more.id = 'collectionMore';
      more.className = 'collection-more';
      more.addEventListener('click', () => { gridExpanded = true; drawGridMore(grid.querySelectorAll(':scope > .product-card').length); });
      grid.after(more);
    }
    const limit = window.matchMedia('(max-width: 900px)').matches ? 6 : 8;
    const collapsed = !gridExpanded && total > limit;
    grid.classList.toggle('is-collapsed', collapsed);
    more.hidden = !collapsed;
    more.textContent = currentLang === 'ar' ? 'اعرض كل العطور' : 'Show all fragrances';
  }

  // Collection sort listener
  const initialSort = storePage === 'shop' ? shopParams.get('sort') : null;
  if (initialSort === 'newest' || initialSort === 'bestsellers') $('#collectionSort').value = initialSort;
  $$('.filter').forEach(button => button.classList.toggle('active', button.dataset.filter === activeFilter));
  $('#collectionSort')?.addEventListener('change', () => {
    renderProducts();
  });

  // Collection Brand Filter listeners
  $('#collectionBrandFilter')?.addEventListener('change', e => {
    setActiveBrand(e.target.value);
    renderProducts();
  });

  // Card Brand Badge click listener (filter by clicked brand)
  $('#productGrid')?.addEventListener('click', e => {
    const brandBadge = e.target.closest('[data-brand-filter]');
    if (brandBadge) {
      setActiveBrand(brandBadge.dataset.brandFilter);
      renderProducts();
      scrollToCollection();
    }
  });

  // ── Product Details Modal Handler ─────────────────────────────────────────
  const detailModal = $('#productDetailsModal');
  const detailBody  = $('#productDetailBody');

  function openProductDetailModal(productId) {
    const product = products.find(p => String(p.id) === String(productId));
    if (!product || !detailModal || !detailBody) return;

    window.RoohAnalytics?.trackProductView?.(String(product.id), product.name, Number(product.price) || 0);

    const d = unpackProduct(product);
    const localized = window.PerfumeI18n?.getLocalizedProduct(product, currentLang);
    const prodName = currentLang === 'en' ? (product.latin || product.name) : product.name;
    const prodSub  = currentLang === 'en' ? '' : (product.latin || '');
    const t = I18N[currentLang];

    detailBody.innerHTML = `
      <div class="detail-header-section">
        <div class="detail-media">
          ${safeMediaUrl(product.image_url, '') ? `<img id="detailHeroImg" src="${escapeHtml(safeMediaUrl(product.image_url, ''))}" alt="${escapeHtml(prodName)}">` : '<span class="detail-placeholder">🧴</span>'}
          ${(() => {
            let metaImgs = [];
            if (product.notes && typeof product.notes === 'string' && (product.notes.trim().startsWith('{') || product.notes.trim().startsWith('['))) {
              try { metaImgs = JSON.parse(product.notes).images || []; } catch (_) {}
            }
            const allImgs = Array.isArray(product.images) && product.images.length
              ? product.images
              : (Array.isArray(metaImgs) && metaImgs.length ? metaImgs : (product.image_url ? [product.image_url] : []));
            if (allImgs.length <= 1) return '';
            const safeGalleryImgs = allImgs.map(img => safeMediaUrl(img, '')).filter(Boolean);
            return `
              <div class="detail-gallery-thumbs">
                ${safeGalleryImgs.map((safeThumbUrl, i) => `
                  <button type="button" class="detail-thumb-btn ${i === 0 ? 'active' : ''}" data-detail-thumb="${escapeHtml(safeThumbUrl)}">
                    <img src="${escapeHtml(safeThumbUrl)}" alt="" loading="lazy">
                  </button>
                `).join('')}
              </div>
            `;
          })()}
        </div>
        <div class="detail-title-col">
          <h2 id="detailProdName">${escapeHtml(prodName)}</h2>
          ${prodSub ? `<p class="detail-sub">${escapeHtml(prodSub)}</p>` : ''}
          <div class="detail-price-row">
            <span class="detail-price">${money(product.price)}</span>
            <button class="button button-primary detail-add-btn" data-add="${escapeHtml(product.id)}">${t.quick_add} <span>＋</span></button>
          </div>
        </div>
      </div>

      ${(() => {
        const descText = (localized && localized.desc) ? localized.desc : d.notes;
        return descText ? `<div class="detail-desc-box"><p>${escapeHtml(descText)}</p></div>` : '';
      })()}

      <div class="detail-sections-grid">
        ${renderScentPyramidHtml(product, localized?.raw_meta)}
        <div class="detail-side-perf">
          ${renderPerformanceCardsHtml(d)}
          ${d.accords ? `<div class="detail-accords-box"><div class="accords-list">${renderAccordPills(d.accords)}</div></div>` : ''}
          ${renderInspiredHtml(d.inspired_by)}
        </div>
      </div>
    `;

    detailModal.classList.add('open');
  }

  function closeProductDetailModal() {
    if (detailModal) detailModal.classList.remove('open');
  }

  $('#detailModalClose')?.addEventListener('click', closeProductDetailModal);
  detailModal?.addEventListener('click', e => {
    if (e.target === detailModal) {
      closeProductDetailModal();
      return;
    }
    const addBtn = e.target.closest('[data-add]');
    if (addBtn) {
      addToCart(addBtn.dataset.add, addBtn);
      return;
    }
    const thumbBtn = e.target.closest('.detail-thumb-btn[data-detail-thumb]');
    if (thumbBtn) {
      const nextSrc = safeMediaUrl(thumbBtn.getAttribute('data-detail-thumb'), '');
      const hero = document.getElementById('detailHeroImg');
      if (hero && nextSrc) hero.src = nextSrc;
      thumbBtn.parentElement?.querySelectorAll('.detail-thumb-btn').forEach(b => b.classList.remove('active'));
      thumbBtn.classList.add('active');
    }
  });

  let catalogReceived = false;
  let lastCatalogSignature = products.length ? JSON.stringify(products) : '';
  window.roohStore = {
    setProducts(rows) {
      if (!window.RoohPrivacy) return;
      const cleaned = window.RoohPrivacy.sanitizePublicCatalog(rows);
      catalogStatus = 'empty';
      const firstLoad = !catalogReceived;
      catalogReceived = true;
      const nextSig = JSON.stringify(cleaned);
      if (nextSig === lastCatalogSignature && products.length) {
        if (firstLoad) updateCart();
        return;
      }
      lastCatalogSignature = nextSig;
      products = cleaned;
      try { localStorage.setItem(catalogCacheKey, nextSig); } catch (_) {}
      renderProducts();
      renderHeroProduct();
      renderStorySpotlight();
      updateCart();
    }
  };

  // Render cached products immediately on initial execution
  if (products.length) {
    renderProducts();
    renderHeroProduct();
    renderStorySpotlight();
  }

  // ── Load sanitized public catalog via server RPC ───────────────────────────
  function loadProductsFromSupa() {
    const req = window.RoohPrivacy
      ? window.RoohPrivacy.fetchPublicCatalog(SUPABASE_URL, SUPABASE_ANON, { inStockOnly: true })
      : Promise.reject(new Error('Public catalog client unavailable'));
    return req
      .then(rows => {
        if (Array.isArray(rows)) {
          window.roohStore.setProducts(rows);
        }
      })
      .catch(err => {
        catalogStatus = 'unavailable';
        if (storePage === 'brands') renderProducts();
        console.error('ROOH: خطأ في تحميل المنتجات:', err);
      });
  }

  loadProductsFromSupa();

  window.RoohPrivacy?.watchPublicUpdates?.({
    catalog: loadProductsFromSupa,
    announcements: loadAnnouncements,
    brands: loadBrands,
  });

  function showToast(message) {
    const toast = $('#toast');
    toast.textContent = message;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 2300);
  }

  function saveCart() {
    try { localStorage.setItem('rooh-cart', JSON.stringify(cart)); } catch (_) {}
  }

  function triggerFlyToCart(originEl) {
    if (!originEl) return;
    const cartBtn = $('#cartToggle');
    if (!cartBtn) return;
    const originRect = originEl.getBoundingClientRect();
    const targetRect = cartBtn.getBoundingClientRect();

    const dot = document.createElement('div');
    dot.className = 'flying-cart-dot';
    dot.style.left = `${originRect.left + originRect.width / 2 - 7}px`;
    dot.style.top = `${originRect.top + originRect.height / 2 - 7}px`;
    document.body.appendChild(dot);

    void dot.offsetWidth; // Force reflow

    dot.style.transform = `translate(${targetRect.left - originRect.left}px, ${targetRect.top - originRect.top}px) scale(0.3)`;
    dot.style.opacity = '0';

    setTimeout(() => {
      dot.remove();
      cartBtn.classList.remove('cart-bounce');
      void cartBtn.offsetWidth;
      cartBtn.classList.add('cart-bounce');
    }, 650);
  }

  const GIFT_TIERS = window.RoohConstants?.GIFT_TIERS || window.RoohOrderSecurity?.DEFAULT_GIFT_TIERS || {};

  function resolveCartItemPricing(row) {
    if (!row) return { price: 0, originalPrice: 0, hasDiscount: false };
    if (row.is_custom_box) {
      const tierId = window.RoohOrderSecurity?.resolveGiftTierId(row, GIFT_TIERS) || Number(row.tier_id) || 2;
      const tier = GIFT_TIERS[tierId] || GIFT_TIERS[2];
      const price = Number(tier?.price || 0);
      return { price, originalPrice: price, hasDiscount: false };
    }
    const product = products.find(item => String(item.id) === String(row.id));
    if (!product) return { price: 0, originalPrice: 0, hasDiscount: false };

    const d = unpackProduct(product);
    let sizeIndex = null;
    if (Array.isArray(d.sizes) && d.sizes.length > 0) {
      if (row.selectedSize) {
        const foundIdx = d.sizes.findIndex(s => String(s.size || '').trim().toLowerCase() === String(row.selectedSize).trim().toLowerCase());
        sizeIndex = foundIdx !== -1 ? foundIdx : 0;
      } else {
        sizeIndex = 0;
      }
    }

    const spotlightTargetId = window.RoohUtils?.resolveSpotlightTargetId?.(products, currentAnnouncements) || '';
    const pricing = window.RoohUtils.computeProductPrice(product, currentAnnouncements, sizeIndex, currentLang, { spotlightTargetId });
    const originalPrice = pricing.originalPrice || product.price;

    return { price: pricing.price, originalPrice, hasDiscount: pricing.hasDiscount, selectedSize: pricing.selectedSize };
  }

  function updateCheckoutPage(count, total) {
    if (storePage !== 'checkout') return;
    const summary = $('#checkoutPageItems');
    const complete = $('#orderSuccess')?.hidden === false;
    const empty = count === 0 && !storeLayoutPreview && !complete;
    const pendingProducts = cart.some(row => !row.is_custom_box && !products.some(p => String(p.id) === String(row.id)));
    $('#checkoutPageEmpty').hidden = !empty;
    $('#checkoutFormView').hidden = empty || complete;
    $('#checkoutModal').hidden = empty;
    $('#checkoutStockNotice').textContent = !complete && checkoutStockMessage ? I18N[currentLang][checkoutStockMessage] : '';
    const showReview = !empty && !complete;
    summary.closest('[data-store-section]').hidden = !showReview;
    $('#checkoutActions').hidden = !showReview;
    checkoutSubtotal = total;
    // A cart change re-checks the coupon against the new subtotal.
    if (appliedCoupon && appliedCoupon.subtotal !== total && total > 0 && couponCheckFor !== total) void applyCoupon(appliedCoupon.code, { quiet: true });
    // The welcome popup saved its code: put it in the coupon field once, after every item has its price.
    if (!appliedCoupon && !welcomeCouponTried && total > 0 && !pendingProducts && couponCheckFor === null) {
      let welcome = null;
      try { welcome = localStorage.getItem('rou7-welcome-code'); } catch (_) {}
      if (welcome) {
        welcomeCouponTried = true;
        $('#checkoutCoupon').value = welcome;
        void applyCoupon(welcome);
      }
    }
    const discount = appliedCoupon && appliedCoupon.subtotal === total ? appliedCoupon.discount : 0;
    $('#checkoutDiscountRow').hidden = !discount;
    $('#checkoutDiscountCode').textContent = discount ? appliedCoupon.code : '';
    $('#checkoutDiscount').textContent = discount ? `− ${money(discount)}` : '';
    $('#checkoutPageSubtotal').textContent = pendingProducts ? '—' : money(total);
    const fee = checkoutFee();
    $('#checkoutBostaFee').textContent = fee === null ? '—' : money(fee);
    $('#checkoutBostaTotal').textContent = pendingProducts || fee === null ? '—' : money(total - discount + fee);
    syncCheckoutSubmit();
    const rows = cart.map(row => {
      const product = products.find(p => String(p.id) === String(row.id));
      const name = row.is_custom_box ? row.name : (currentLang === 'en' ? product?.latin || product?.name : product?.name);
      const line = document.createElement('li');
      const details = document.createElement('span');
      details.textContent = [name || I18N[currentLang].checkout_loading_item, localizeSizeLabel(row.selectedSize), '× ' + formatDigits(row.qty)].filter(Boolean).join(' · ');
      const price = document.createElement('strong');
      price.textContent = product || row.is_custom_box ? money(resolveCartItemPricing(row).price * row.qty) : '—';
      line.append(details, price);
      return line;
    });
    summary.replaceChildren(...rows);
  }

  async function applyCoupon(rawCode, { quiet = false } = {}) {
    const status = $('#checkoutCouponStatus');
    const code = String(rawCode || '').trim().toUpperCase();
    const subtotal = checkoutSubtotal;
    if (!code) {
      if (appliedCoupon && !quiet) status.textContent = I18N[currentLang].checkout_coupon_removed;
      appliedCoupon = null;
      updateCart();
      return;
    }
    couponCheckFor = subtotal;
    try {
      const result = await window.RoohOrderSecurity.callSupaRpc(SUPABASE_URL, SUPABASE_ANON, 'check_coupon', { p_code: code, p_subtotal: subtotal });
      if (result?.error) throw couponError(result.error);
      if (subtotal !== checkoutSubtotal) return;
      appliedCoupon = { code: result.code, discount: Number(result.discount) || 0, subtotal };
      if (!quiet) status.textContent = I18N[currentLang].checkout_coupon_applied;
    } catch (error) {
      if (subtotal !== checkoutSubtotal) return;
      appliedCoupon = null;
      status.textContent = I18N[currentLang][error?.code] || I18N[currentLang].COUPON_INVALID;
    } finally {
      if (couponCheckFor === subtotal) couponCheckFor = null;
    }
    updateCart();
  }

  $('#checkoutCouponApply')?.addEventListener('click', () => applyCoupon($('#checkoutCoupon').value));
  $('#checkoutCoupon')?.addEventListener('keydown', event => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    applyCoupon(event.currentTarget.value);
  });

  // The fee of the chosen governorate, from the delivery directory; null until one is chosen.
  function checkoutFee() {
    const option = $('#checkoutForm')?.elements.governorate?.selectedOptions[0];
    const fee = Number(option?.dataset.fee);
    return option?.value && option.dataset.fee !== '' && Number.isFinite(fee) ? fee : null;
  }

  async function requestCheckout(input, options = {}) {
    const headers = { 'Content-Type': 'application/json' };
    if (options && typeof options.accessToken === 'string' && options.accessToken.trim()) {
      headers.Authorization = `Bearer ${options.accessToken.trim()}`;
    }
    const response = await fetch('/api/bosta', {
      method: 'POST', headers, body: JSON.stringify(input),
    });
    const data = await response.json();
    if (!response.ok) throw Object.assign(new Error(data.code), data);
    return data;
  }

  function syncCheckoutSubmit() {
    checkoutLocationPickers.forEach(picker => picker.sync());
    const pending = cart.some(row => !row.is_custom_box && !products.some(product => String(product.id) === String(row.id)));
    const { governorate, district } = $('#checkoutForm').elements;
    $('#checkoutSubmit').disabled = checkoutSubmitting || Boolean(storeLayoutPreview) || pending || !governorate.value || district.disabled || !district.value;
  }

  function updateCart() {
    if (window.RoohOrderSecurity) {
      cart = window.RoohOrderSecurity.sanitizeCartArray(cart);
    }
    cart = cart.filter(row => {
      const qty = Number(row.qty);
      return Number.isInteger(qty) && qty >= 1 && qty <= 50;
    });
    if (catalogReceived && cart.length && window.RoohOrderSecurity) {
      const ids = new Set(cart.map(row => String(row.id)));
      const stock = products.filter(product => ids.has(String(product.id))).map(product => ({
        id: product.id,
        in_stock: product.in_stock,
        stock_quantity: unpackProduct(product).stock_quantity,
      }));
      const availableCart = window.RoohOrderSecurity.reconcileCartStock(cart, stock);
      if (availableCart.length !== cart.length || availableCart.some((row, index) => row !== cart[index])) {
        checkoutStockMessage = 'checkout_stock_adjusted';
        cart = availableCart;
      }
    }
    const count = cart.reduce((sum, row) => sum + row.qty, 0);
    $('#cartCount').textContent = formatDigits(count);
    $('#drawerCount').textContent = `(${formatDigits(count)})`;
    $('#cartEmpty').classList.toggle('show', count === 0);
    $('#cartSummary').classList.toggle('empty', count === 0);

    $('#cartItems').innerHTML = cart.map((row, idx) => {
      if (row.is_custom_box) {
        const prodName = row.name || (currentLang === 'ar' ? 'بوكس هدايا رُوح الملكي 🎁' : 'Rou7 Royal Gift Box 🎁');
        const boxItemsDesc = Array.isArray(row.box_items) ? row.box_items.join(' + ') : (row.box_items || '');
        const cardMsgDesc = row.card_message ? (currentLang === 'ar' ? `كارت إهداء: "${row.card_message}"` : `Card: "${row.card_message}"`) : '';
        const boxPricing = resolveCartItemPricing(row);
        return `<div class="cart-row cart-custom-box-card">
          <div class="cart-thumb"><span style="font-size:24px;">🎁</span></div>
          <div>
            <h3>${escapeHtml(prodName)}</h3>
            <p>${money(boxPricing.price)}</p>
            ${boxItemsDesc ? `<div class="cart-custom-box-notes"><strong>${currentLang === 'ar' ? 'العطور:' : 'Perfumes:'}</strong> ${escapeHtml(boxItemsDesc)}</div>` : ''}
            ${cardMsgDesc ? `<div class="cart-custom-box-card"><strong>💌</strong> ${escapeHtml(cardMsgDesc)}</div>` : ''}
            <div class="qty">
              <button data-cart-idx="${idx}" data-qty="${escapeHtml(row.id)}" data-step="-1" aria-label="تقليل">−</button>
              <span>${formatDigits(row.qty)}</span>
              <button data-cart-idx="${idx}" data-qty="${escapeHtml(row.id)}" data-step="1" aria-label="زيادة">+</button>
            </div>
          </div>
          <button class="remove-item" data-cart-rm="${idx}" data-remove="${escapeHtml(row.id)}" aria-label="حذف">×</button>
        </div>`;
      }

      const product = products.find(item => String(item.id) === String(row.id));
      if (!product) return '';
      const prodName = currentLang === 'en' ? (product.latin || product.name) : product.name;
      const itemPricing = resolveCartItemPricing(row);
      const unitPrice = itemPricing.price;
      const priceDisplay = itemPricing.hasDiscount && unitPrice < itemPricing.originalPrice
        ? `<span>${money(unitPrice)}</span> <del style="font-size:11px; opacity:0.6; margin-inline-start:4px;">${money(itemPricing.originalPrice)}</del>`
        : money(unitPrice);
      return `<div class="cart-row">
        <div class="cart-thumb">${safeMediaUrl(product.image_url, '') ? `<img src="${escapeHtml(safeMediaUrl(product.image_url, ''))}" alt="" loading="lazy">` : ''}</div>
        <div>
          <h3>${escapeHtml(prodName)}</h3>
          ${row.selectedSize ? `<div class="cart-item-size-wrap"><span class="cart-item-size-badge">${escapeHtml(localizeSizeLabel(row.selectedSize, currentLang))}</span></div>` : ''}
          <p>${priceDisplay}</p>
          <div class="qty">
            <button data-cart-idx="${idx}" data-qty="${product.id}" data-step="-1" aria-label="تقليل">−</button>
            <span>${formatDigits(row.qty)}</span>
            <button data-cart-idx="${idx}" data-qty="${product.id}" data-step="1" aria-label="زيادة">+</button>
          </div>
        </div>
        <button class="remove-item" data-cart-rm="${idx}" data-remove="${product.id}" aria-label="حذف ${escapeHtml(prodName)}">×</button>
      </div>`;
    }).join('');

    const total = cart.reduce((sum, row) => sum + resolveCartItemPricing(row).price * row.qty, 0);
    $('#cartTotal').textContent = money(total);
    $('#checkoutTotal').textContent = money(total);
    updateCheckoutPage(count, total);

    saveCart();
  }

  function addToCart(id, originBtn = null, customPrice = null, selectedSize = null) {
    const product = products.find(p => String(p.id) === String(id));
    if (!product) return;

    const d = unpackProduct(product);
    const isPreorder = product.in_stock !== false && d.preorder_days > 0;
    const isOutOfStock = !isPreorder && (product.in_stock === false || (d.stock_quantity !== '' && d.stock_quantity !== undefined && parseInt(d.stock_quantity) <= 0));
    if (isOutOfStock) {
      showToast(currentLang === 'ar' ? 'عفواً، هذا العطر غير متوفر في المخزون حالياً' : 'Sorry, this fragrance is currently out of stock');
      return;
    }

    const defaultSize = d.sizes[0]?.size || null;
    const chosenSize = selectedSize || defaultSize;
    const row = cart.find(item => String(item.id) === String(id) && (item.selectedSize || defaultSize) === chosenSize);
    const currentQtyInCart = cart
      .filter(item => String(item.id) === String(id))
      .reduce((sum, item) => sum + (Number(item.qty) || 0), 0);
    if (!isPreorder && d.stock_quantity !== '' && d.stock_quantity !== undefined) {
      const maxStock = parseInt(d.stock_quantity) || 0;
      if (currentQtyInCart + 1 > maxStock) {
        showToast(currentLang === 'ar' ? `عفواً، أقصى كمية متاحة في المخزون هي ${formatDigits(maxStock)} قطعة فقط` : `Sorry, only ${maxStock} items available in stock`);
        return;
      }
    }
    const maxPerItem = window.RoohOrderSecurity?.MAX_ITEM_QTY || 50;
    if ((row ? row.qty : 0) + 1 > maxPerItem) {
      showToast(I18N[currentLang].checkout_invalid_qty);
      return;
    }

    if (row) {
      row.qty++;
      if (chosenSize) row.selectedSize = chosenSize;
    } else {
      cart.push({
        id: String(id),
        qty: 1,
        ...(chosenSize ? { selectedSize: chosenSize } : {})
      });
    }
    updateCart();

    let sizeIndex = null;
    if (Array.isArray(d.sizes) && d.sizes.length > 0) {
      if (chosenSize) {
        const matchedIdx = d.sizes.findIndex(s => String(s.size || '').trim().toLowerCase() === String(chosenSize).trim().toLowerCase());
        sizeIndex = matchedIdx !== -1 ? matchedIdx : 0;
      } else {
        sizeIndex = 0;
      }
    }
    const addPricing = computeProductPrice(product, currentAnnouncements, sizeIndex);
    const addedUnitPrice = Number(addPricing?.price || customPrice || product.price || 0);
    const addedName = currentLang === 'en' ? (product.latin || product.name) : product.name;
    window.RoohAnalytics?.trackAddToCart?.(String(product.id), product.name, addedUnitPrice, 1);
    window.RoohMeta?.trackAddToCart?.({
      id: metaContentId(product, sizeIndex === null ? '' : d.sizes[sizeIndex]?.size),
      name: addedName,
      category: product.category || '',
      price: addedUnitPrice,
      qty: 1,
    });

    // Visual button feedback & fly-to-cart animation
    if (originBtn) {
      originBtn.classList.add('btn-added');
      const prevHtml = originBtn.innerHTML;
      originBtn.innerHTML = `<span>✓</span> <span>${I18N[currentLang].added_to_cart || 'تمت الإضافة'}</span>`;
      setTimeout(() => {
        originBtn.classList.remove('btn-added');
        originBtn.innerHTML = prevHtml;
      }, 1400);
      triggerFlyToCart(originBtn);
    }

    showToast(I18N[currentLang].toast_added);
  }

  $$('.filter').forEach(button => button.addEventListener('click', () => {
    $$('.filter').forEach(item => item.classList.remove('active'));
    button.classList.add('active');
    activeFilter = button.dataset.filter;
    renderProducts();
  }));

  $('#productGrid')?.addEventListener('click', event => {
    const qvBtn = event.target.closest('[data-quickview], [data-explore]');
    if (qvBtn) {
      event.preventDefault();
      event.stopPropagation();
      openProductDetailModal(qvBtn.dataset.quickview || qvBtn.dataset.explore);
      return;
    }
    const button = event.target.closest('[data-add]');
    if (button) {
      addToCart(button.dataset.add, button);
    }
  });

  // Hero section add-to-bag with button animation
  $('#heroProduct')?.addEventListener('click', event => {
    const button = event.target.closest('.btn-hero-quickadd');
    if (button && button.dataset.add) {
      event.preventDefault();
      event.stopPropagation();
      addToCart(button.dataset.add, button);
    }
  });

  // ── Scent Finder Interactive Quiz (Smart AI-powered Recommendation Engine) ──
  const quizModal = $('#scentQuizModal');
  const quizContainer = $('#quizContainer');
  let quizStep = 0;
  let quizAnswers = { category: '', mood: '', occasion: '', intensity: '', season: '' };

  // ── Mood-to-Accords & Notes Mapping (Intelligent keyword matching) ──
  const MOOD_KEYWORDS = {
    sweet:   { accords: ['sweet','gourmand','vanilla','caramel','chocolate','candy','sugar','honey','praline','toffee','tonka'], notes: ['vanilla','vanille','فانيليا','حلو','سكر','كراميل','عسل','شوكولاتة','توفي','تونكا','بنزوين','praline','caramel','sugar','honey','chocolate','toffee','candy','tonka','benzoin','dulce'] },
    woody:   { accords: ['woody','amber','oud','leather','earthy','smoky','tobacco','balsamic'], notes: ['oud','عود','wood','خشب','sandal','صندل','cedar','ارز','cashmere','كشمير','amber','عنبر','leather','جلد','vetiver','فتيفر','patchouli','باتشولي','agarwood','tobacco','تبغ','oakmoss','birch','guaiac'] },
    fresh:   { accords: ['fresh','citrus','aquatic','marine','green','aromatic','ozonic','fougere'], notes: ['bergamot','برغموت','lemon','ليمون','grapefruit','جريب','lime','aqua','بحر','marine','مائي','cucumber','نعناع','mint','lavender','خزامي','tea','شاي','clean','منعش','green','أخضر','basil','thyme'] },
    spicy:   { accords: ['spicy','oriental','arabian','oud','incense','bakhoor','musky','resinous','animalic'], notes: ['saffron','زعفران','cinnamon','قرفة','pepper','فلفل','clove','قرنفل','cardamom','هيل','ginger','زنجبيل','nutmeg','جوزة','incense','بخور','oud','عود','musk','مسك','frankincense','لبان','myrrh','مر','rose','ورد'] },
    floral:  { accords: ['floral','rose','jasmine','powdery','romantic','white floral','muguet'], notes: ['rose','ورد','jasmine','ياسمين','tuberose','فل','lily','زنبق','iris','سوسن','peony','gardenia','violet','بنفسج','magnolia','neroli','نيرولي','orange blossom','زهر البرتقال','ylang','freesia','orchid'] },
    musky:   { accords: ['musk','clean','skin','intimate','white musk','powdery'], notes: ['musk','مسك','white musk','مسك أبيض','powder','بودر','cashmere','كشمير','clean','نظيف','cotton','ambroxan','ambrette','cetalox'] }
  };

  // ── Occasion-to-Product Attribute Mapping ──
  const OCCASION_PROFILE = {
    daily:     { sillageMax: 3, longevityMin: 2, longevityMax: 4, seasonBoost: ['spring','summer','all'], moodBoost: ['fresh','floral','musky'] },
    evening:   { sillageMin: 3, longevityMin: 4, seasonBoost: ['fall','winter','all'], moodBoost: ['spicy','woody','sweet'] },
    winter:    { sillageMin: 3, longevityMin: 4, seasonBoost: ['fall','winter'], moodBoost: ['spicy','woody','sweet'] },
    summer:    { sillageMax: 3, longevityMin: 2, seasonBoost: ['spring','summer'], moodBoost: ['fresh','floral','musky'] },
    signature: { sillageMin: 2, longevityMin: 3, seasonBoost: ['all','spring','fall'], moodBoost: [] }
  };

  const quizQuestions = [
    {
      title_ar: '١. لمن تختار هذا العطر؟',
      title_en: '1. Who is this fragrance for?',
      desc_ar: 'حدد الفئة عشان نرشحلك الأنسب',
      desc_en: 'Select the category for the best match',
      key: 'category',
      options: [
        { val: 'men', icon: '👔', t_ar: 'عطر رجالي', t_en: 'For Men', s_ar: 'نفحات رجالية أنيقة وقوية', s_en: 'Bold & elegant masculine notes' },
        { val: 'women', icon: '👗', t_ar: 'عطر نسائي', t_en: 'For Women', s_ar: 'أنوثة ناعمة وجاذبية ساحرة', s_en: 'Soft & alluring feminine aura' },
        { val: 'unisex', icon: '✨', t_ar: 'للجنسين (Unisex)', t_en: 'Unisex Fragrance', s_ar: 'توازن فاخر يناسب كل الأذواق', s_en: 'Balanced luxury for everyone' },
        { val: 'gift', icon: '🎁', t_ar: 'هدية لشخص مميز', t_en: 'A Luxury Gift', s_ar: 'عطر يترك ذكرى لا تُنسى', s_en: 'A memorable fragrance gift' }
      ]
    },
    {
      title_ar: '٢. إيه الطابع العطري اللي بتحبه؟',
      title_en: '2. What scent family do you love?',
      desc_ar: 'اختار الإحساس الأقرب لروحك',
      desc_en: 'Pick the mood that resonates with you',
      key: 'mood',
      options: [
        { val: 'sweet', icon: '🍦', t_ar: 'حلو ودافي (فانيليا وكراميل)', t_en: 'Sweet & Gourmand', s_ar: 'فانيليا، توفي، تونكا، شوكولاتة', s_en: 'Vanilla, toffee, tonka, chocolate' },
        { val: 'woody', icon: '🪵', t_ar: 'خشبي وعنبري (فخم)', t_en: 'Woody & Amber', s_ar: 'عود، صندل، باتشولي، عنبر', s_en: 'Oud, sandalwood, patchouli, amber' },
        { val: 'fresh', icon: '🍋', t_ar: 'منعش وحمضي (سبور)', t_en: 'Fresh & Citrus', s_ar: 'برغموت، ليمون، نعناع، شاي أخضر', s_en: 'Bergamot, lemon, mint, green tea' },
        { val: 'spicy', icon: '🌙', t_ar: 'شرقي وتوابل (غامض)', t_en: 'Spicy & Oriental', s_ar: 'زعفران، قرفة، بخور، مسك', s_en: 'Saffron, cinnamon, incense, musk' },
        { val: 'floral', icon: '🌹', t_ar: 'وردي وزهري (رومانسي)', t_en: 'Floral & Rose', s_ar: 'ورد، ياسمين، زنبق، نيرولي', s_en: 'Rose, jasmine, lily, neroli' },
        { val: 'musky', icon: '🤍', t_ar: 'مسكي ونظيف (ناعم)', t_en: 'Musky & Clean', s_ar: 'مسك أبيض، بودرة، كشمير', s_en: 'White musk, powder, cashmere' }
      ]
    },
    {
      title_ar: '٣. إيه المناسبة اللي هتستخدمه فيها؟',
      title_en: '3. When will you wear it most?',
      desc_ar: 'ده بيأثر على الثبات والفوحان المثالي',
      desc_en: 'This affects ideal longevity & projection',
      key: 'occasion',
      options: [
        { val: 'daily', icon: '💼', t_ar: 'يومي (شغل / جامعة / خروج خفيف)', t_en: 'Daily & Casual', s_ar: 'فوحان هادي ومريح طول اليوم', s_en: 'Subtle projection & all-day comfort' },
        { val: 'evening', icon: '🕯️', t_ar: 'سهرات ومناسبات خاصة', t_en: 'Evenings & Events', s_ar: 'حضور طاغي وثبات خيالي', s_en: 'Heavy sillage & captivating presence' },
        { val: 'winter', icon: '🍂', t_ar: 'شتا وأجواء باردة', t_en: 'Fall & Winter', s_ar: 'دفء مغناطيسي يلفك بنعومة', s_en: 'Deep enveloping warmth' },
        { val: 'summer', icon: '☀️', t_ar: 'صيف وأجواء حارة', t_en: 'Summer & Heat', s_ar: 'انتعاش وخفة تقاوم الحرارة', s_en: 'Fresh lightness that beats the heat' },
        { val: 'signature', icon: '🔄', t_ar: 'عطر توقيع لكل الأوقات', t_en: 'Signature for All Times', s_ar: 'عطرك اللي الكل بيتذكرك بيه', s_en: 'Your trademark everywhere you go' }
      ]
    },
    {
      title_ar: '٤. بتحب الفوحان يبقى إزاي؟',
      title_en: '4. How strong should the sillage be?',
      desc_ar: 'قوة انتشار العطر حواليك',
      desc_en: 'How far should your scent project?',
      key: 'intensity',
      options: [
        { val: 'intimate', icon: '🤫', t_ar: 'قريب وهادي (Skin Scent)', t_en: 'Intimate & Close', s_ar: 'بيحسه اللي جنبك بس', s_en: 'Only those very close notice it' },
        { val: 'moderate', icon: '🌊', t_ar: 'متوسط ومتوازن', t_en: 'Moderate & Balanced', s_ar: 'فوحان محترم مش مبالغ فيه', s_en: 'Pleasant projection without overwhelming' },
        { val: 'strong', icon: '💥', t_ar: 'قوي ووحش (Beast Mode)', t_en: 'Strong & Powerful', s_ar: 'الكل هيحس بيك أول ما تدخل', s_en: 'Everyone notices when you enter' }
      ]
    },
    {
      title_ar: '٥. إيه الموسم اللي بتحب تلبسه فيه أكتر؟',
      title_en: '5. Your favorite wearing season?',
      desc_ar: 'عشان نختار التركيبة المناسبة للجو',
      desc_en: 'So we pick the right composition for the weather',
      key: 'season',
      options: [
        { val: 'summer', icon: '☀️', t_ar: 'الصيف (انتعاش وخفة)', t_en: 'Summer (Fresh & Light)', s_ar: 'تركيبات خفيفة تقاوم الحر', s_en: 'Light compositions that beat the heat' },
        { val: 'winter', icon: '❄️', t_ar: 'الشتا (دفء وثبات)', t_en: 'Winter (Warm & Lasting)', s_ar: 'تركيبات دافية بتثبت أكتر في البرد', s_en: 'Warm compositions that last longer in cold' },
        { val: 'spring', icon: '🌸', t_ar: 'الربيع والخريف (معتدل)', t_en: 'Spring & Fall (Moderate)', s_ar: 'تركيبات متوازنة لأجواء لطيفة', s_en: 'Balanced compositions for mild weather' },
        { val: 'all', icon: '🌍', t_ar: 'كل المواسم (All Season)', t_en: 'All Seasons', s_ar: 'عطر يمشي معاك في أي وقت', s_en: 'A fragrance for any time of year' }
      ]
    }
  ];

  // ── Intelligent Scoring Engine ──
  function computeQuizScore(product, answers) {
    const d = unpackProduct(product);
    let score = 0;
    let maxPossible = 0;
    const allText = `${product.category || ''} ${product.name || ''} ${product.latin || ''} ${d.notes || ''} ${d.top_notes || ''} ${d.middle_notes || ''} ${d.base_notes || ''} ${d.accords || ''} ${d.main_accord || ''} ${d.seasons || ''} ${d.inspired_by || ''}`.toLowerCase();

    // ── 1. Category Match (Weight: 15) ──
    maxPossible += 15;
    if (answers.category && answers.category !== 'gift') {
      if (product.category === answers.category) score += 15;
      else if (product.category === 'unisex') score += 10;
    } else if (answers.category === 'gift') {
      score += 12; // Gifts match all, slight penalty
    }

    // ── 2. Mood / Scent Family Match (Weight: 30) ──
    maxPossible += 30;
    if (answers.mood && MOOD_KEYWORDS[answers.mood]) {
      const moodData = MOOD_KEYWORDS[answers.mood];
      let moodScore = 0;

      // Check accords
      const accordsLower = (d.accords || '').toLowerCase() + ' ' + (d.main_accord || '').toLowerCase();
      moodData.accords.forEach(keyword => {
        if (accordsLower.includes(keyword)) moodScore += 4;
      });

      // Check notes (top, middle, base)
      moodData.notes.forEach(keyword => {
        if (allText.includes(keyword)) moodScore += 2;
      });

      // Check main_accord direct match
      if (d.main_accord && moodData.accords.some(a => d.main_accord.toLowerCase().includes(a))) {
        moodScore += 6;
      }

      score += Math.min(30, moodScore);
    }

    // ── 3. Occasion Match (Weight: 20) ──
    maxPossible += 20;
    if (answers.occasion && OCCASION_PROFILE[answers.occasion]) {
      const occ = OCCASION_PROFILE[answers.occasion];
      let occScore = 0;

      // Sillage match
      const sillage = d.sillage || 3;
      if (occ.sillageMin && sillage >= occ.sillageMin) occScore += 5;
      else if (occ.sillageMax && sillage <= occ.sillageMax) occScore += 5;
      else if (!occ.sillageMin && !occ.sillageMax) occScore += 3;

      // Longevity match
      const longevity = d.longevity || 3;
      if (occ.longevityMin && longevity >= occ.longevityMin) occScore += 5;
      if (occ.longevityMax && longevity <= occ.longevityMax) occScore += 3;
      else if (!occ.longevityMax) occScore += 2;

      // Mood synergy with occasion
      if (answers.mood && occ.moodBoost.includes(answers.mood)) occScore += 5;

      // Season synergy with occasion
      const prodSeasons = (d.seasons || '').toLowerCase();
      if (occ.seasonBoost.some(s => prodSeasons.includes(s) || s === 'all')) occScore += 5;

      score += Math.min(20, occScore);
    }

    // ── 4. Intensity / Sillage Preference (Weight: 15) ──
    maxPossible += 15;
    if (answers.intensity) {
      const sillage = d.sillage || 3;
      if (answers.intensity === 'intimate' && sillage <= 2) score += 15;
      else if (answers.intensity === 'intimate' && sillage === 3) score += 8;
      else if (answers.intensity === 'moderate' && sillage >= 2 && sillage <= 4) score += 15;
      else if (answers.intensity === 'moderate' && (sillage === 1 || sillage === 5)) score += 6;
      else if (answers.intensity === 'strong' && sillage >= 4) score += 15;
      else if (answers.intensity === 'strong' && sillage === 3) score += 8;
      else score += 3;
    }

    // ── 5. Season Match (Weight: 15) ──
    maxPossible += 15;
    if (answers.season) {
      const prodSeasons = (d.seasons || '').toLowerCase();
      if (answers.season === 'all') {
        if (prodSeasons.includes('all') || prodSeasons.includes('كل')) score += 15;
        else score += 8;
      } else {
        const seasonMap = { summer: ['summer','صيف','spring'], winter: ['winter','شتاء','شتا','fall','خريف'], spring: ['spring','ربيع','fall','خريف','all'] };
        const keywords = seasonMap[answers.season] || [answers.season];
        if (keywords.some(k => prodSeasons.includes(k))) score += 15;
        else if (prodSeasons.includes('all') || prodSeasons.includes('كل')) score += 10;
        else score += 2;
      }
    }

    // ── 6. Bonus: Featured / Best Seller (Weight: 5) ──
    maxPossible += 5;
    if (product.is_featured) score += 3;
    if (product.is_best_seller) score += 2;

    // Calculate real match percentage
    const matchPercent = maxPossible > 0 ? Math.round((score / maxPossible) * 100) : 50;
    return { score, maxPossible, matchPercent: Math.max(15, Math.min(99, matchPercent)) };
  }

  function openScentQuiz() {
    quizStep = 0;
    quizAnswers = { category: '', mood: '', occasion: '', intensity: '', season: '' };
    renderQuizStep();
    quizModal?.classList.add('open');
  }

  function closeScentQuiz() {
    quizModal?.classList.remove('open');
  }

  function renderQuizStep() {
    if (!quizContainer) return;
    const isAr = currentLang === 'ar';

    if (quizStep < quizQuestions.length) {
      const q = quizQuestions[quizStep];
      const totalSteps = quizQuestions.length;
      const dotsHtml = quizQuestions.map((_, i) => `<span class="quiz-dot ${i <= quizStep ? 'active' : ''}"></span>`).join('');
      const progressPct = Math.round(((quizStep + 1) / totalSteps) * 100);

      quizContainer.innerHTML = `
        <div class="quiz-header">
          <div class="quiz-progress-bar"><div class="quiz-progress-fill" style="width:${progressPct}%"></div></div>
          <div class="quiz-step-info">${isAr ? `سؤال ${arabicDigits(quizStep + 1)} من ${arabicDigits(totalSteps)}` : `Question ${quizStep + 1} of ${totalSteps}`}</div>
          <div class="quiz-step-dots">${dotsHtml}</div>
          <h3 class="quiz-question-title">${isAr ? q.title_ar : q.title_en}</h3>
          <p class="quiz-question-desc">${isAr ? q.desc_ar : q.desc_en}</p>
        </div>
        <div class="quiz-options-grid${q.options.length > 4 ? ' quiz-grid-compact' : ''}">
          ${q.options.map(opt => `
            <button type="button" class="quiz-opt-btn" data-quiz-val="${opt.val}" data-quiz-key="${q.key}">
              <span class="quiz-opt-icon">${opt.icon}</span>
              <div class="quiz-opt-text">
                <strong>${isAr ? opt.t_ar : opt.t_en}</strong>
                <small>${isAr ? opt.s_ar : opt.s_en}</small>
              </div>
            </button>
          `).join('')}
        </div>
        ${quizStep > 0 ? `<button type="button" class="btn-quiz-back" id="quizBackBtn">${isAr ? '← رجوع' : '← Back'}</button>` : ''}
      `;
    } else {
      // ── Intelligent Results Engine ──
      const available = products.filter(p =>
        p.name !== '__system_announcements__' &&
        p.name !== '__system_brands__' &&
        p.name !== '__system_orders_meta__' &&
        p.in_stock !== false
      );

      // Score every product
      const scored = available.map(p => ({ product: p, ...computeQuizScore(p, quizAnswers) }));
      scored.sort((a, b) => b.score - a.score || b.matchPercent - a.matchPercent);

      // Get top 3 unique results
      const topResults = scored.slice(0, 3);

      if (!topResults.length) {
        quizContainer.innerHTML = `<div class="quiz-result-card"><p>${isAr ? 'لم نجد عطور مطابقة. جرب إعادة الاستشارة.' : 'No matching fragrances found. Try retaking the quiz.'}</p><button type="button" class="btn-quiz-retry" id="quizRetryBtn"><span>${isAr ? 'إعادة الاستشارة ↺' : 'Retake Quiz ↺'}</span></button></div>`;
        return;
      }

      // Build results HTML
      const resultsHtml = topResults.map((item, rank) => {
        const p = item.product;
        const d = unpackProduct(p);
        const localized = window.PerfumeI18n ? window.PerfumeI18n.getLocalizedProduct(p, currentLang) : null;
        const prodName = localized ? localized.name : (isAr ? p.name : (p.latin || p.name));
        const pricing = computeProductPrice(p);
        const matchPct = item.matchPercent;

        // Build reasons
        const reasons = [];
        if (quizAnswers.mood) {
          const moodLabels = { sweet: isAr ? 'حلو ودافي' : 'Sweet', woody: isAr ? 'خشبي' : 'Woody', fresh: isAr ? 'منعش' : 'Fresh', spicy: isAr ? 'شرقي' : 'Oriental', floral: isAr ? 'زهري' : 'Floral', musky: isAr ? 'مسكي' : 'Musky' };
          if (moodLabels[quizAnswers.mood]) reasons.push(moodLabels[quizAnswers.mood]);
        }
        if (d.main_accord) reasons.push(d.main_accord);
        if (d.longevity >= 4) reasons.push(isAr ? 'ثبات عالي' : 'Long lasting');
        if (d.sillage >= 4) reasons.push(isAr ? 'فوحان قوي' : 'Strong sillage');

        const rankBadge = rank === 0 ? (isAr ? '🥇 الأفضل لك' : '🥇 Best Match') : rank === 1 ? (isAr ? '🥈 بديل ممتاز' : '🥈 Great Alternative') : (isAr ? '🥉 اختيار رائع' : '🥉 Excellent Choice');

        return `
          <div class="quiz-result-item${rank === 0 ? ' quiz-result-hero' : ''}">
            <div class="quiz-result-rank-badge">${rankBadge}</div>
            <div class="quiz-result-match-ring">
              <svg viewBox="0 0 36 36" class="quiz-match-svg">
                <path class="quiz-ring-bg" d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"/>
                <path class="quiz-ring-fill" stroke-dasharray="${matchPct}, 100" d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"/>
              </svg>
              <span class="quiz-match-num">${isAr ? `${arabicDigits(matchPct)}٪` : `${matchPct}%`}</span>
            </div>
            <div class="quiz-result-body">
              ${safeMediaUrl(p.image_url, '') ? `<a href="${productHref(p.id)}" class="quiz-result-img-wrap"><img src="${escapeHtml(safeMediaUrl(p.image_url, ''))}" alt="${escapeHtml(prodName)}" class="quiz-result-bottle"></a>` : ''}
              <h4 class="quiz-result-name"><a href="${productHref(p.id)}">${escapeHtml(prodName)}</a></h4>
              ${d.inspired_by ? `<span class="quiz-result-inspired">${isAr ? 'مستوحى من' : 'Inspired by'}: ${escapeHtml(d.inspired_by)}</span>` : ''}
              ${reasons.length ? `<div class="quiz-result-reasons">${reasons.slice(0, 3).map(r => `<span class="quiz-reason-chip">${escapeHtml(r)}</span>`).join('')}</div>` : ''}
              <div class="quiz-result-price">
                <span class="quiz-price-current">${money(pricing.price)}</span>
                ${pricing.hasDiscount ? `<del class="quiz-price-orig">${money(pricing.originalPrice)}</del><span class="quiz-price-save">${escapeHtml(pricing.discountBadge)}</span>` : ''}
              </div>
            </div>
            <div class="quiz-result-cta">
              <a href="${productHref(p.id)}" class="btn-quiz-explore">${isAr ? 'استكشف العطر' : 'Explore'}</a>
              <button type="button" class="btn-quiz-add" data-add="${escapeHtml(p.id)}">＋ ${isAr ? 'أضف إلى السلة' : 'Add to Bag'}</button>
            </div>
          </div>
        `;
      }).join('');

      quizContainer.innerHTML = `
        <div class="quiz-results-wrap">
          <div class="quiz-results-header">
            <h3 class="quiz-results-title">${isAr ? '✨ ترشيحات رُوح الذكية' : '✨ Smart Rou7 Recommendations'}</h3>
            <p class="quiz-results-subtitle">${isAr ? 'بناءً على إجاباتك، اخترنالك أفضل ٣ عطور مطابقة لذوقك وشخصيتك' : 'Based on your answers, here are the top 3 fragrances matched to your taste'}</p>
          </div>
          <div class="quiz-results-list">
            ${resultsHtml}
          </div>
          <div class="quiz-results-footer">
            <button type="button" class="btn-quiz-retry" id="quizRetryBtn">
              <span>${isAr ? '↺ إعادة الاستشارة' : '↺ Retake Quiz'}</span>
            </button>
          </div>
        </div>
      `;
    }
  }

  quizContainer?.addEventListener('click', e => {
    const optBtn = e.target.closest('.quiz-opt-btn');
    if (optBtn) {
      const key = optBtn.dataset.quizKey;
      const val = optBtn.dataset.quizVal;
      quizAnswers[key] = val;
      // Animate selection
      optBtn.classList.add('quiz-opt-selected');
      setTimeout(() => { quizStep++; renderQuizStep(); }, 250);
      return;
    }
    const backBtn = e.target.closest('#quizBackBtn');
    if (backBtn) {
      if (quizStep > 0) { quizStep--; renderQuizStep(); }
      return;
    }
    const retryBtn = e.target.closest('#quizRetryBtn');
    if (retryBtn) {
      openScentQuiz();
      return;
    }
    const addBtn = e.target.closest('[data-add]');
    if (addBtn) {
      addToCart(addBtn.dataset.add, addBtn);
    }
  });

  $('#openQuizBtn')?.addEventListener('click', openScentQuiz);
  $('#quizModalClose')?.addEventListener('click', closeScentQuiz);

  function canIncrementCartQty(row, step) {
    if (!row || step <= 0) return true;
    const maxPerItem = window.RoohOrderSecurity?.MAX_ITEM_QTY || 50;
    if (Number(row.qty) + step > maxPerItem) {
      showToast(I18N[currentLang].checkout_invalid_qty);
      return false;
    }
    const prod = products.find(p => String(p.id) === String(row.id));
    if (prod) {
      const d = unpackProduct(prod);
      if (d.stock_quantity !== '' && d.stock_quantity !== undefined && d.stock_quantity !== null) {
        const maxStock = parseInt(d.stock_quantity) || 0;
        if (row.qty + step > maxStock) {
          showToast(currentLang === 'ar' ? `عفواً، أقصى كمية متاحة في المخزون هي ${formatDigits(maxStock)} قطعة` : `Sorry, only ${maxStock} items available in stock`);
          return false;
        }
      }
    }
    return true;
  }

  $('#cartItems')?.addEventListener('click', event => {
    const idxBtn = event.target.closest('[data-cart-idx]');
    const rmIdxBtn = event.target.closest('[data-cart-rm]');
    const qty = event.target.closest('[data-qty]');
    const remove = event.target.closest('[data-remove]');

    if (idxBtn) {
      const idx = parseInt(idxBtn.dataset.cartIdx);
      const step = Number(idxBtn.dataset.step);
      const row = cart[idx];
      if (!row || !canIncrementCartQty(row, step)) return;
      row.qty += step;
      if (row.qty <= 0) cart.splice(idx, 1);
      updateCart();
      return;
    }

    if (rmIdxBtn) {
      const idx = parseInt(rmIdxBtn.dataset.cartRm);
      if (!isNaN(idx) && cart[idx]) {
        cart.splice(idx, 1);
        updateCart();
      }
      return;
    }

    if (qty) {
      const row = cart.find(item => item.id === qty.dataset.qty);
      if (!row) return;
      const step = Number(qty.dataset.step);
      if (!canIncrementCartQty(row, step)) return;
      row.qty += step;
      if (row.qty <= 0) cart = cart.filter(item => item !== row);
      updateCart();
    }
    if (remove) {
      cart = cart.filter(item => item.id !== remove.dataset.remove);
      updateCart();
    }
  });

  function drawer(open) {
    $('#cartDrawer').classList.toggle('open', open);
    $('#overlay').classList.toggle('open', open);
    document.body.classList.toggle('drawer-open', open);
  }

  $('#cartToggle')?.addEventListener('click', () => drawer(true));
  $('#cartClose')?.addEventListener('click', () => drawer(false));
  $('#overlay')?.addEventListener('click', () => drawer(false));
  $('#continueShopping')?.addEventListener('click', () => drawer(false));

  themeButton?.addEventListener('click', () => setTheme('light'));
  $('#mobileThemeToggle')?.addEventListener('click', () => {
    setTheme('light');
    window.RoohStoreNavigation?.closeMenu();
  });

  // Language switcher listeners
  function toggleLanguage() {
    setLanguage(currentLang === 'ar' ? 'en' : 'ar');
  }
  $('#langToggle')?.addEventListener('click', toggleLanguage);
  $('#mobileLangToggle')?.addEventListener('click', () => {
    toggleLanguage();
    window.RoohStoreNavigation?.closeMenu();
  });

  // ── Search Bar & Live Dropdown Event Handlers ─────────────────────────────
  function closeHeaderSearch(restoreFocus = false) {
    const bar = $('#searchBar');
    if (!bar?.classList.contains('open')) return;
    bar.classList.remove('open');
    $('#searchLiveDropdown').hidden = true;
    const toggle = $('#searchToggle');
    toggle.setAttribute('aria-expanded', 'false');
    if (restoreFocus) toggle.focus();
  }

  $('#searchToggle')?.addEventListener('click', () => {
    const sb = $('#searchBar');
    if (sb.classList.contains('open')) return closeHeaderSearch();
    sb.classList.add('open');
    $('#searchToggle').setAttribute('aria-expanded', 'true');
    const input = $('#searchInput');
    input.focus();
    renderSearchDropdown(input.value);
  });

  let metaSearchTimer = null;
  let lastMetaTrackedQuery = '';

  function resetMetaSearchState() {
    if (metaSearchTimer) {
      clearTimeout(metaSearchTimer);
      metaSearchTimer = null;
    }
    lastMetaTrackedQuery = '';
  }

  $('#searchClose')?.addEventListener('click', () => {
    resetMetaSearchState();
    closeHeaderSearch(true);
    const input = $('#searchInput');
    if (input) input.value = '';
    const clearBtn = $('#searchClearBtn');
    if (clearBtn) clearBtn.hidden = true;
    query = '';
    renderProducts();
  });

  function scheduleMetaSearch(rawQuery) {
    clearTimeout(metaSearchTimer);
    const cleaned = String(rawQuery || '').trim();
    if (cleaned.length < 2) return;
    metaSearchTimer = setTimeout(() => {
      metaSearchTimer = null;
      if (cleaned === lastMetaTrackedQuery) return;
      lastMetaTrackedQuery = cleaned;
      window.RoohMeta?.trackSearch?.(cleaned);
    }, 800);
  }

  function flushMetaSearch(rawQuery) {
    clearTimeout(metaSearchTimer);
    metaSearchTimer = null;
    const cleaned = String(rawQuery || '').trim();
    if (cleaned.length < 2 || cleaned === lastMetaTrackedQuery) return;
    lastMetaTrackedQuery = cleaned;
    window.RoohMeta?.trackSearch?.(cleaned);
  }

  $('#searchClearBtn')?.addEventListener('click', () => {
    resetMetaSearchState();
    const input = $('#searchInput');
    if (input) input.value = '';
    query = '';
    renderSearchDropdown('');
    renderProducts();
    input?.focus();
  });

  $('#searchInput')?.addEventListener('input', event => {
    const val = event.target.value.trim();
    // Typing only updates the suggestions; the collection changes on Enter or "view all".
    renderSearchDropdown(val);
    scheduleMetaSearch(val);
  });

  $('#searchInput')?.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      event.preventDefault();
      flushMetaSearch(event.target.value);
      const value = event.target.value.trim();
      if (storePage !== 'home' && storePage !== 'shop') {
        query = value;
        if (value || Object.values(refine).some(Boolean)) openShopWithFilters();
        return;
      }
      closeHeaderSearch();
      applySearchToGrid(value);
      scrollToCollection();
    } else if (event.key === 'Escape') {
      closeHeaderSearch(true);
    }
  });

  // Close search bar & live dropdown on click outside
  document.addEventListener('click', event => {
    const searchBar = $('#searchBar');
    const searchToggle = $('#searchToggle');
    if (searchBar?.classList.contains('open')) {
      if (!searchBar.contains(event.target) && !searchToggle?.contains(event.target)) {
        closeHeaderSearch();
      }
    }
  });

  // Reset search button listener in product grid
  $('#productGrid')?.addEventListener('click', e => {
    if (e.target.closest('#btnResetSearchGrid')) {
      resetMetaSearchState();
      const input = $('#searchInput');
      if (input) input.value = '';
      const clearBtn = $('#searchClearBtn');
      if (clearBtn) clearBtn.hidden = true;
      query = '';
      activeFilter = 'all';
      setActiveBrand('all');
      $$('.filter').forEach(b => b.classList.toggle('active', b.dataset.filter === 'all'));
      const brandSel = $('#collectionBrandFilter');
      if (brandSel) brandSel.value = 'all';
      renderProducts();
    }
  });

  $('#newsletterForm')?.addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const submit = form.querySelector('[type="submit"]');
    if (submit.disabled) return;
    const input = form.querySelector('#emailInput');
    const email = input.value.trim();
    submit.disabled = true;
    try {
      await supaFetch('newsletter', { method: 'POST', body: { email }, returnRepresentation: false });
    } catch (err) {
      if (!/23505|duplicate/i.test(err.message)) {
        showToast(I18N[currentLang].toast_newsletter_error);
        return;
      }
    } finally {
      submit.disabled = false;
    }
    if (input.value.trim() === email) form.reset();
    showToast(I18N[currentLang].toast_newsletter);
  });

  $('#checkoutButton')?.addEventListener('click', () => {
    if (!cart.length) return;
    if (storePage === 'checkout') {
      drawer(false);
      $('#checkoutTitle')?.scrollIntoView({ block: 'center' });
    } else {
      window.RoohMeta?.markCheckoutTransition?.({
        items: cart.map(row => ({ ...row, price: Number(resolveCartItemPricing(row).price || 0) })),
      });
      const checkout = storeLayout?.href('checkout') || '/checkout';
      location.assign(storeLayout?.previewHref(checkout, storeLayoutPreview) || checkout);
    }
  });

  $('#checkoutClose')?.addEventListener('click', () => $('#checkoutModal')?.classList.remove('open'));
  $('#checkoutModal')?.addEventListener('click', event => {
    if (event.target.id === 'checkoutModal') $('#checkoutModal')?.classList.remove('open');
  });

  if (storePage === 'checkout') {
    const form = $('#checkoutForm');
    const { governorate, district } = form.elements;
    if (!storeLayoutPreview) {
      fetch('/api/order-notifications', { signal: AbortSignal.timeout(5000) })
        .then(response => response.ok ? response.json() : null)
        .then(settings => { $('#checkoutWhatsAppConsent').hidden = settings?.whatsapp !== true; })
        .catch(() => {});
    }
    if (window.RoohLocationSearch) {
      for (const select of [governorate, district]) {
        checkoutLocationPickers.set(select, window.RoohLocationSearch.mount(select, () => ({
          search: I18N[currentLang].checkout_location_search,
          empty: I18N[currentLang].checkout_location_empty,
          toggle: I18N[currentLang].checkout_location_options,
        })));
      }
    }
    const status = $('#checkoutLocationStatus');
    const statusText = status.querySelector('[role="status"]');
    const retry = status.querySelector('button');
    let locationRequest = 0;

    function showLocationStatus(key, retryable = false) {
      status.hidden = !key;
      statusText.dataset.i18n = key;
      statusText.textContent = I18N[currentLang][key] || '';
      retry.hidden = !retryable;
    }

    async function loadLocations() {
      const cityId = governorate.value;
      const select = cityId ? district : governorate;
      const kind = cityId ? 'districts' : 'cities';
      const request = ++locationRequest;
      select.disabled = true;
      syncCheckoutSubmit();
      showLocationStatus('checkout_location_loading');
      try {
        const query = new URLSearchParams({ directory: kind });
        if (cityId) query.set('cityId', cityId);
        const response = await fetch('/api/bosta?' + query, { signal: AbortSignal.timeout(10000) });
        if (!response.ok) throw new Error('Delivery directory unavailable');
        const items = (await response.json())[kind];
        if (request !== locationRequest) return;
        if (!Array.isArray(items) || !items.length) throw new Error('No delivery areas returned');
        select.length = 1;
        for (const item of items) {
          const option = new Option(currentLang === 'ar' ? item.nameAr : item.name, item.id);
          option.dataset.locationName = item.name;
          option.dataset.locationNameAr = item.nameAr;
          if (kind === 'cities') option.dataset.fee = item.fee ?? '';
          select.add(option);
        }
        select.disabled = false;
        showLocationStatus('');
      } catch {
        if (request === locationRequest) showLocationStatus('checkout_location_error', true);
      } finally {
        if (request === locationRequest) syncCheckoutSubmit();
      }
    }

    governorate.addEventListener('change', () => {
      updateCart();
      district.length = 1;
      district.disabled = true;
      if (governorate.value) {
        loadLocations();
      } else {
        locationRequest++;
        showLocationStatus('');
        syncCheckoutSubmit();
      }
    });
    district.addEventListener('change', syncCheckoutSubmit);
    retry.addEventListener('click', loadLocations);
    loadLocations();
  }

  $('#checkoutForm')?.addEventListener('input', event => {
    if (event.target.getAttribute('aria-invalid') !== 'true') return;
    event.target.removeAttribute('aria-invalid');
    event.target.removeAttribute('aria-describedby');
    $('#checkoutFormFeedback').textContent = '';
  });

  $('#checkoutForm')?.addEventListener('submit', async event => {
    event.preventDefault();
    if (checkoutSubmitting || storeLayoutPreview || !cart.length || $('#checkoutSubmit').disabled) return;

    const form    = event.currentTarget;
    const { name, phone, governorate, district, address } = form.elements;
    const feedback = $('#checkoutFormFeedback');
    feedback.textContent = '';
    form.querySelectorAll('[aria-invalid="true"]').forEach(field => {
      field.removeAttribute('aria-invalid');
      field.removeAttribute('aria-describedby');
    });

    let validated;
    try {
      validated = window.RoohOrderSecurity
        ? window.RoohOrderSecurity.validateCheckoutInput({
          name: name.value,
          phone: phone.value,
          governorate: governorate.selectedOptions[0]?.dataset.locationNameAr || '',
          district: district.selectedOptions[0]?.dataset.locationNameAr || '',
          address: address.value,
          cart: cart.map(row => row.is_custom_box || row.selectedSize
            ? row
            : { ...row, selectedSize: resolveCartItemPricing(row).selectedSize }),
          giftTiers: GIFT_TIERS,
        })
        : null;
      if (!validated) throw new Error('Order security module missing');
    } catch (valErr) {
      const fieldErrors = {
        INVALID_NAME: ['name', 'checkout_invalid_name'],
        INVALID_PHONE: ['phone', 'checkout_invalid_phone'],
        INVALID_GOVERNORATE: ['governorate', 'checkout_invalid_governorate'],
        INVALID_DISTRICT: ['district', 'checkout_invalid_district'],
        INVALID_ADDRESS: ['address', 'checkout_invalid_address'],
      };
      const issue = fieldErrors[valErr?.code];
      if (issue) {
        const [fieldName, message] = issue;
        const originalField = form.elements.namedItem(fieldName);
        const field = checkoutLocationPickers.get(originalField)?.input || originalField;
        feedback.textContent = I18N[currentLang][message];
        field.setAttribute('aria-invalid', 'true');
        field.setAttribute('aria-describedby', feedback.id);
        field.focus();
      } else {
        feedback.textContent = I18N[currentLang][valErr?.code === 'INVALID_QUANTITY' ? 'checkout_invalid_qty' : 'checkout_rpc_error'];
      }
      return;
    }

    const submitBtn = $('#checkoutSubmit');
    const submitLabel = submitBtn.querySelector('[data-i18n="checkout_submit"]');
    checkoutSubmitting = true;
    submitBtn.disabled = true;
    submitLabel.textContent = I18N[currentLang].checkout_submitting;

    let serverOrder;
    let customerToken = null;
    try {
      let requestId;
      try { requestId = sessionStorage.getItem('rou7-checkout-request'); } catch (_) {}
      const retrying = Boolean(requestId);
      if (!requestId) {
        requestId = crypto.randomUUID();
        try { sessionStorage.setItem('rou7-checkout-request', requestId); } catch (_) {}
      }
      try {
        customerToken = (await window.RoohCustomerSession?.getValidAccessToken()) || null;
      } catch (_) {
        customerToken = null;
      }
      try {
        serverOrder = await requestCheckout({
          action: 'checkout-place', requestId, cityId: governorate.value, districtId: district.value,
          subtotal: checkoutSubtotal - (appliedCoupon?.subtotal === checkoutSubtotal ? appliedCoupon.discount : 0), fee: checkoutFee(),
          coupon: appliedCoupon?.code || null,
          name: validated.customer_name, phone: validated.phone, address: address.value, items: validated.items,
          whatsappOptIn: !$('#checkoutWhatsAppConsent').hidden && form.elements.whatsappOptIn.checked, language: currentLang,
        }, customerToken ? { accessToken: customerToken } : undefined);
      } catch (error) {
        if (error.code !== 'CHECKOUT_SHIPPING_DISABLED') throw error;
        if (retrying) {
          feedback.textContent = I18N[currentLang].checkout_bosta_pending;
          return;
        }
        try { sessionStorage.removeItem('rou7-checkout-request'); } catch (_) {}
        const orderParams = {
          p_customer_name: validated.customer_name,
          p_phone: validated.phone,
          p_address: validated.address,
          p_items: validated.items,
          ...(appliedCoupon ? { p_coupon: appliedCoupon.code } : {}),
        };
        try {
          serverOrder = await window.RoohOrderSecurity.callSupaRpc(
            SUPABASE_URL,
            SUPABASE_ANON,
            'create_public_order',
            orderParams,
            customerToken ? { accessToken: customerToken } : undefined
          );
        } catch (rpcErr) {
          if (customerToken && rpcErr?.status === 401) {
            serverOrder = await window.RoohOrderSecurity.callSupaRpc(
              SUPABASE_URL,
              SUPABASE_ANON,
              'create_public_order',
              orderParams
            );
          } else {
            throw rpcErr;
          }
        }
      }
      if (serverOrder?.error) throw couponError(serverOrder.error);
      if (!serverOrder?.order_number) throw new Error('Missing server order confirmation');
      try { sessionStorage.removeItem('rou7-checkout-request'); } catch (_) {}
    } catch (err) {
      if (String(err?.code || '').startsWith('COUPON_')) {
        appliedCoupon = null;
        $('#checkoutCouponStatus').textContent = I18N[currentLang][err.code] || I18N[currentLang].COUPON_INVALID;
        updateCart();
      } else if (err?.code === 'INSUFFICIENT_STOCK' || err?.code === 'INVALID_PRODUCT') {
        checkoutStockMessage = 'checkout_stock_error';
        $('#checkoutStockNotice').textContent = I18N[currentLang][checkoutStockMessage];
        await loadProductsFromSupa();
      } else if (err?.code === 'INVALID_QUANTITY') {
        feedback.textContent = I18N[currentLang].checkout_invalid_qty;
      } else if (err?.code === 'INVALID_PHONE') {
        feedback.textContent = I18N[currentLang].checkout_invalid_phone;
        phone.setAttribute('aria-invalid', 'true');
        phone.setAttribute('aria-describedby', feedback.id);
        phone.focus();
      } else if (err?.code === 'CHECKOUT_FEE_CHANGED') {
        const option = form.elements.governorate.selectedOptions[0];
        if (option && Number.isFinite(err.fee)) option.dataset.fee = err.fee;
        updateCart();
        feedback.textContent = I18N[currentLang].checkout_bosta_changed;
      } else if (err?.code === 'CHECKOUT_TOTAL_CHANGED') {
        feedback.textContent = I18N[currentLang].checkout_bosta_changed;
        await loadProductsFromSupa();
      } else {
        feedback.textContent = I18N[currentLang].checkout_rpc_error;
      }
      return;
    } finally {
      checkoutSubmitting = false;
      syncCheckoutSubmit();
      submitLabel.textContent = I18N[currentLang].checkout_submit;
    }

    // Refresh product catalog & stock from server (stock decrement happened atomically inside create_public_order)
    loadProductsFromSupa();
    if (customerToken) void window.RoohCustomerSession?.refreshAccountIndicator?.();

    const orderNumber = serverOrder.order_number;
    const orderItems = Array.isArray(serverOrder.items) ? serverOrder.items : [];
    window.RoohAnalytics?.trackOrderPlaced(Number(serverOrder.total || 0), orderItems);
    window.RoohMeta?.trackPurchase?.({
      orderNumber,
      total: Number(serverOrder.total || 0),
      items: orderItems.length ? orderItems : cart,
      customer: { phone: validated.phone, name: validated.customer_name },
    });

    try {
      // An order ends the welcome offer on this browser; its code is used up once the order went through.
      localStorage.setItem('rou7-ordered', '1');
      if (appliedCoupon?.code === 'WELCOME5') localStorage.removeItem('rou7-welcome-code');
    } catch (_) {}
    form.reset();
    appliedCoupon = null;
    $('#checkoutCouponStatus').textContent = '';
    checkoutStockMessage = '';
    $('#orderNumber').textContent = orderNumber;
    $('#orderTracking').textContent = serverOrder.trackingNumber || '';
    $('#orderTrackingLine').hidden = !serverOrder.trackingNumber;
    $('#orderPreorderLine').hidden = !serverOrder.preorder;
    $('#checkoutFormView').hidden = true;
    $('#orderSuccess').hidden = false;

    const waMessage = window.RoohOrderSecurity.buildWhatsAppConfirmation(orderNumber, currentLang);
    const waUrl = `${WHATSAPP_BASE_URL}&text=${encodeURIComponent(waMessage)}`;
    const waBtn = $('#whatsappOrderBtn');
    if (waBtn) waBtn.href = waUrl;

    cart = [];
    updateCart();
  });

  $('#finishOrder')?.addEventListener('click', () => {
    if (storePage === 'checkout') {
      location.assign(storeLayout?.href('shop') || '/shop');
      return;
    }
    $('#checkoutModal')?.classList.remove('open');
    $('#checkoutForm')?.reset();
    window.scrollTo({top:0, behavior:'smooth'});
  });

  const trackingDialog = $('#trackingModal');
  let trackingTrigger = null;
  let trackingRequest = 0;

  function closeTrackingDialog() {
    if (!trackingDialog?.classList.contains('open')) return;
    ++trackingRequest;
    trackingDialog.classList.remove('open');
    trackingTrigger?.focus();
    trackingTrigger = null;
  }

  function openTrackingDialog(trigger) {
    trackingTrigger = trigger;
    trackingDialog.classList.add('open');
    $('#trackingResult').textContent = '';
    requestAnimationFrame(() => {
      if (trackingDialog.classList.contains('open') && !trackingDialog.contains(document.activeElement)) {
        $('#trackingInput').focus({ preventScroll: true });
      }
    });
  }

  $('#trackingLink')?.addEventListener('click', event => {
    event.preventDefault();
    openTrackingDialog(event.currentTarget);
  });
  $$('[data-open-tracking]').forEach(link => link.addEventListener('click', event => {
    event.preventDefault();
    window.RoohStoreNavigation?.closeMenu();
    openTrackingDialog($('#menuToggle'));
  }));
  $('#trackingClose')?.addEventListener('click', closeTrackingDialog);
  trackingDialog?.addEventListener('click', event => {
    if (event.target === trackingDialog) closeTrackingDialog();
  });

  $('#trackingForm')?.addEventListener('submit', async event => {
    event.preventDefault();
    const request = ++trackingRequest;
    const rawOrder = $('#trackingInput')?.value || '';
    const rawLast4 = $('#trackingPhoneLast4')?.value || '';
    const result  = $('#trackingResult');

    let parsed;
    try {
      parsed = window.RoohOrderSecurity
        ? window.RoohOrderSecurity.validateTrackingInput({ orderNumber: rawOrder, phoneLast4: rawLast4 })
        : { orderNumber: rawOrder.trim().replace(/^#+/, '').toUpperCase(), phoneLast4: rawLast4.replace(/[^0-9]/g, '') };
    } catch (valErr) {
      result.textContent = valErr?.code === 'INVALID_PHONE_LAST4'
        ? I18N[currentLang].track_invalid_phone
        : I18N[currentLang].track_not_found;
      return;
    }

    result.textContent = I18N[currentLang].track_searching;

    if (!SUPABASE_URL.includes('YOUR_PROJECT_ID') && window.RoohOrderSecurity) {
      try {
        const order = await window.RoohOrderSecurity.callSupaRpc(
          SUPABASE_URL,
          SUPABASE_ANON,
          'track_public_order',
          {
            p_order_number: parsed.orderNumber,
            p_phone_last4: parsed.phoneLast4,
          }
        );
        if (request !== trackingRequest) return;
        if (order && order.found) {
          const statusMap = {
            pending:   currentLang === 'ar' ? 'قيد المراجعة — فريق رُوح هيتواصل معاك قريباً' : 'Under Review — Rou7 team will contact you shortly',
            confirmed: currentLang === 'ar' ? 'تم تأكيد الطلب ✓' : 'Order Confirmed ✓',
            processing: currentLang === 'ar' ? 'طلبك قيد التجهيز' : 'Your order is being prepared',
            shipped:   currentLang === 'ar' ? 'الطلب في الطريق إليك 🚚' : 'Order in transit 🚚',
            delivered: currentLang === 'ar' ? 'تم التسليم بنجاح ✓' : 'Delivered Successfully ✓',
            cancelled: currentLang === 'ar' ? 'تم إلغاء الطلب — تواصل معنا للمساعدة' : 'Order Cancelled — Contact support for assistance',
          };
          result.textContent = `${currentLang === 'ar' ? 'طلبك' : 'Your order'} ${order.order_number} — ${statusMap[order.status] ?? order.status}`;
          return;
        }
      } catch (err) {
        console.warn('ROOH: خطأ في تتبع الطلب:', err);
      }
    }

    if (request !== trackingRequest) return;
    result.textContent = I18N[currentLang].track_not_found;
  });

  if (storePage === 'checkout') {
    const checkout = $('#checkoutModal');
    checkout.removeAttribute('role');
    checkout.removeAttribute('aria-modal');
    checkout.removeAttribute('aria-labelledby');
    $('#checkoutDelivery').append(checkout);
    $('#checkoutActions').append($('#checkoutSubmit'));
    if (!storeLayoutPreview && cart.length) {
      const checkoutItems = cart.map(row => ({
        ...row,
        price: Number(resolveCartItemPricing(row).price || 0),
        meta_content_id: metaContentId(products.find(item => String(item.id) === String(row.id)), row.selectedSize),
      }));
      const cartValue = checkoutItems.reduce((sum, item) => sum + item.price * Math.max(1, Math.trunc(Number(item.qty) || 1)), 0);
      window.RoohAnalytics?.trackCheckoutVisit?.(cartValue, cart.length);
      window.RoohMeta?.trackCheckoutPageLoad?.({ value: Number(cartValue.toFixed(2)), items: checkoutItems });
    }
  }
  if (query && $('#searchInput')) $('#searchInput').value = query;
  if (storePage !== 'home' && $('#brandHeaderStage')) $('#brandHeaderStage').href = 'index.html';
  setLanguage(currentLang, false);
  if (location.hash === '#tracking') openTrackingDialog($('#trackingLink'));
  else if (location.hash === '#brands' && storePage === 'shop') $('#brands').scrollIntoView({ block: 'start' });

  // ── Robust Loader Dismissal & Keyboard Controls ─────────────────────────
  function dismissLoader() {
    const ldr = document.getElementById('loader') || $('#loader');
    if (ldr && !ldr.classList.contains('done')) {
      ldr.classList.add('done');
      setTimeout(() => { if (ldr) ldr.style.display = 'none'; }, 180);
    }
  }
  // Fire immediately if DOM already ready
  if (document.readyState === 'interactive' || document.readyState === 'complete') {
    dismissLoader();
  } else {
    document.addEventListener('DOMContentLoaded', dismissLoader);
  }
  window.addEventListener('load', dismissLoader);
  setTimeout(dismissLoader, 350); // Fast failsafe
  setTimeout(dismissLoader, 1200); // Ultimate failsafe — never get stuck

  // ── Header Line-Art Cinema (Person -> Spray -> Logo Rewrite) ────────────
  function initHeaderBrandCinema() {
    const stage = document.getElementById('brandHeaderStage');
    if (!stage) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce), (max-width: 760px)').matches) return;

    let endTimer = null;
    const play = () => {
      clearTimeout(endTimer);
      stage.classList.remove('is-playing');
      void stage.offsetWidth; // restart CSS keyframe timeline cleanly
      stage.classList.add('is-playing');
      endTimer = setTimeout(() => {
        stage.classList.remove('is-playing');
      }, 4600);
    };

    // Auto-play once right after the page loader settles
    setTimeout(play, 450);

    // Allow replaying anytime when the user clicks the logo
    stage.addEventListener('click', () => {
      play();
    });
  }
  initHeaderBrandCinema();

  document.addEventListener('keydown', event => {
    if (event.key === 'Tab' && trackingDialog?.classList.contains('open')) {
      const focusable = [...trackingDialog.querySelectorAll('button:not([disabled]), input:not([disabled])')];
      const first = focusable[0];
      const last = focusable.at(-1);
      if (!trackingDialog.contains(document.activeElement) || document.activeElement === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      }
      return;
    }
    if (event.key === 'Escape') {
      drawer(false);
      $('#checkoutModal')?.classList.remove('open');
      closeTrackingDialog();
      closeHeaderSearch();
        if (typeof closeProductDetailModal === 'function') closeProductDetailModal();
      if (typeof closeScentQuiz === 'function') closeScentQuiz();
    }
  });
})();
