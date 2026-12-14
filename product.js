/**
 * ROU7 PERFUME — Dedicated Product Page Controller (product.js)
 * High luxury fragrance profiling, scent pyramid, scent DNA, performance & cart
 */
(() => {
  'use strict';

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

  // ── Config ───────────────────────────────────────────────────
  const WHATSAPP_PHONE    = window.RoohConstants?.WHATSAPP_PHONE || '201000603308';
  const WHATSAPP_BASE_URL = window.RoohConstants?.WHATSAPP_BASE_URL || `https://api.whatsapp.com/send?phone=${WHATSAPP_PHONE}`;
  const SUPABASE_URL      = window.RoohConstants?.SUPABASE_URL || 'https://qnqawxaktgbxewhwiikr.supabase.co';
  const SUPABASE_ANON     = window.RoohConstants?.SUPABASE_ANON || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFucWF3eGFrdGdieGV3aHdpaWtyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYyMzk3MjcsImV4cCI6MjExMTgxNTcyN30.50PDoVyLyAlaZLIS5jlsrRRpUzOWKosmqTUYrQckgKk';

  const STORAGE_KEY = window.RoohConstants?.STORAGE_KEYS?.CART || 'rooh-cart';
  const THEME_KEY   = window.RoohConstants?.STORAGE_KEYS?.THEME || 'rooh-theme';
  const LANG_KEY    = window.RoohConstants?.STORAGE_KEYS?.LANG || 'rooh-lang';
  const CACHE_KEY   = window.RoohConstants?.STORAGE_KEYS?.CACHED_PRODUCTS || 'rooh-public-catalog';

  // ── i18n Dictionary ──────────────────────────────────────────
  const I18N = {
    ar: {
      site_title: 'رُوح | Rou7 Perfume — تفاصيل العطر',
      announcement: 'شحن لجميع المحافظات · دفع عند الاستلام · ضمان الثبات والفوحان',
      nav_home: 'الرئيسية',
      nav_collection: 'تسوق العطور',
      nav_story: 'حكايتنا',
      nav_contact: 'تواصل معنا',
      cat_default: 'عطر فاخر',
    cat_unisex: 'للجنسين',
    cat_women: 'نسائي',
    cat_men: 'رجالي',
    nav_policies: 'سياسات المتجر',
    preview_notice: 'معاينة خاصة. التغييرات لسه ما اتنشرتش.',
    preview_expired: 'المعاينة انتهت. افتح معاينة جديدة من المحرّر.',
    preview_back: 'الرجوع للمحرّر',
      stock_in: 'متوفر في المخزون ✓',
      stock_out: 'غير متوفر حالياً',
      inspired_by_label: 'INSPIRED BY',
      add_to_bag: 'أضف إلى السلة',
      wa_order_btn: 'طلب مباشر عبر WhatsApp',
      analysis_heading: 'البصمة العطرية <em>والهرم العطري</em>',
      analysis_subtext: 'اكتشف تدرّج العطر على بشرتك مع الوقت ونسب مكوناته ودرجات أدائه وثباته.',
      pyramid_title: 'الهرم العطري',
      pyramid_subtitle: 'اختار نوتة عشان تعرف عنها أكتر.',
      pyramid_empty: 'النوتات العطرية غير متاحة لهذا العطر.',
      top_title: 'قمة العطر',
      top_time: 'أول ١٥ دقيقة',
      heart_title: 'قلب العطر',
      heart_time: '١٥ دقيقة إلى ٣ ساعات',
      base_title: 'قاعدة العطر',
      base_time: 'بعد ٣ ساعات وأكثر',
      dna_title: 'Scent DNA',
      dna_subtitle: 'مركب من أبرز العناصر والأكوردات',
      dna_main_label: 'العنصر الأساسي',
      perf_title: 'Performance',
      perf_subtitle: 'تقييم الثبات والفوحان',
      longevity_tag: 'LONGEVITY · الثبات',
      sillage_tag: 'SILLAGE · الفوحان',
      related_heading: 'عطور أخرى <em>قد تلامس روحك</em>',
      reviews_heading: 'تقييمات <em>العملاء</em>',
      reviews_summary: (avg, count) => `${arabicDigits(avg)} من ٥ · ${arabicDigits(count)} تقييم`,
      reviews_verified: 'اشترى العطر',
      reviews_stars: n => `${arabicDigits(n)} من ٥`,
      view_fragrance: 'تفاصيل العطر',
      bag_title: 'حقيبة التسوق',
      bag_empty_title: 'حقيبتك فارغة الآن',
      bag_empty_text: 'استكشف مجموعتنا واختر عطرك المفضل.',
      bag_empty_btn: 'تصفح المجموعة',
      total_label: 'إجمالي العطور',
      checkout_btn: 'إتمام الطلب الآن',
      checkout_note: `${DELIVERY_TERMS.ar.fee} ${DELIVERY_TERMS.ar.payment}`,
      footer_tagline: 'عطر يلامس أعماقك.<br>رائحة تُشبهك، وذكرى تبقى.',
      footer_rights: '© ٢٠٢٦ رُوح | Rou7-perfume. جميع الحقوق محفوظة.',
      footer_made: 'صُنع بحب في مصر',
      toast_added: 'تمت إضافة العطر إلى الحقيبة',
      toast_qty_err: 'يرجى اختيار كمية صحيحة',
      currency: 'ج.م',
      purchase_size: 'الحجم',
      purchase_whatsapp: 'اطلب عبر واتساب',
      wa_inquiry_msg: 'مرحباً رُوح، أود الاستفسار عن عطوركم 🌸',
      wa_order_template: (name, qty, price) => `مرحباً رُوح، أود طلب عطر "${name}" عدد (${qty}) عبوة.\nالقيمة الإجمالية: ${price} ج.م.\nبرجاء تأكيد الطلب ومعلومات الشحن.`
    },
    en: {
      site_title: 'Rou7 Perfume — Fragrance Profile',
      announcement: 'Nationwide Delivery · Cash on Delivery · Guaranteed Longevity & Sillage',
      nav_home: 'Home',
      nav_collection: 'Shop Fragrances',
      nav_story: 'Our Story',
      nav_contact: 'Contact',
      cat_default: 'Luxury fragrance',
    cat_unisex: 'Unisex',
    cat_women: 'For her',
    cat_men: 'For him',
    nav_policies: 'Store policies',
    preview_notice: 'Private preview. Changes are still a draft.',
    preview_expired: 'This preview has expired. Open a new preview from the editor.',
    preview_back: 'Back to the editor',
      stock_in: 'In Stock ✓',
      stock_out: 'Out of Stock',
      inspired_by_label: 'INSPIRED BY',
      add_to_bag: 'Add to Bag',
      wa_order_btn: 'Direct Order via WhatsApp',
      purchase_size: 'Size',
      purchase_whatsapp: 'Order via WhatsApp',
      analysis_heading: 'Scent DNA <em>& Fragrance Pyramid</em>',
      analysis_subtext: 'Discover the evolution of the fragrance on your skin, key notes, and tested performance.',
      pyramid_title: 'Scent pyramid',
      pyramid_subtitle: 'Tap any note to learn how it smells.',
      pyramid_empty: 'Scent notes are unavailable for this fragrance.',
      top_title: 'Top',
      top_time: 'First 15 min',
      heart_title: 'Heart',
      heart_time: '15 min to 3 h',
      base_title: 'Base',
      base_time: '3 h and more',
      dna_title: 'Scent DNA',
      dna_subtitle: 'Built from its main accords.',
      dna_main_label: 'Main accord',
      perf_title: 'Performance',
      perf_subtitle: 'Tested and rated by our team.',
      longevity_tag: 'LONGEVITY',
      sillage_tag: 'SILLAGE',
      related_heading: 'Other Fragrances <em>You Might Love</em>',
      reviews_heading: 'Customer <em>Reviews</em>',
      reviews_summary: (avg, count) => `${avg} out of 5 · ${count} review${count === 1 ? '' : 's'}`,
      reviews_verified: 'Bought this perfume',
      reviews_stars: n => `${n} out of 5`,
      view_fragrance: 'View Fragrance',
      bag_title: 'Shopping Bag',
      bag_empty_title: 'Your bag is empty',
      bag_empty_text: 'Explore our collection and pick your signature scent.',
      bag_empty_btn: 'Browse Fragrances',
      total_label: 'Fragrances subtotal',
      checkout_btn: 'Proceed to Checkout',
      checkout_note: `${DELIVERY_TERMS.en.fee} ${DELIVERY_TERMS.en.payment}`,
      footer_tagline: 'In every note a story, in every trace a memory.<br>A scent crafted to resemble you.',
      footer_rights: '© 2026 Rou7-perfume. All rights reserved.',
      footer_made: 'Crafted with love in Egypt',
      toast_added: 'Added to your shopping bag',
      toast_qty_err: 'Please select a valid quantity',
      currency: 'EGP',
      wa_inquiry_msg: 'Hello Rou7-perfume, I would like to inquire about your fragrances 🌸',
      wa_order_template: (name, qty, price) => `Hello Rou7-perfume, I would like to order "${name}" (Quantity: ${qty}).\nTotal Price: ${price} EGP.\nPlease confirm order and shipping details.`
    }
  };

  // ── Accord Color Palette ─────────────────────────────────────
  const ACCORD_PALETTE = {
    sweet:    { color: '#EC407A', en: 'Sweet',    ar: 'حلو وسكري' },
    woody:    { color: '#8B5A2B', en: 'Woody',    ar: 'خشبي دافئ' },
    vanilla:  { color: '#D4A373', en: 'Vanilla',  ar: 'فانيليا ناعمة' },
    oriental: { color: '#8E24AA', en: 'Oriental', ar: 'شرقي فاخر' },
    amber:    { color: '#C58F28', en: 'Amber',    ar: 'عنبري دافئ' },
    spicy:    { color: '#E65100', en: 'Spicy',    ar: 'توابل دافئة' },
    fresh:    { color: '#00ACC1', en: 'Fresh',    ar: 'منعش ونقي' },
    floral:   { color: '#E91E63', en: 'Floral',   ar: 'زهري راقي' },
    powdery:  { color: '#78909C', en: 'Powdery',  ar: 'بودري مخملي' },
    aromatic: { color: '#43A047', en: 'Aromatic', ar: 'أروماتك' },
    citrus:   { color: '#FBC02D', en: 'Citrus',   ar: 'حمضيات منعشة' },
    leather:  { color: '#5D4037', en: 'Leather',  ar: 'جلود فاخرة' },
    musky:    { color: '#90A4AE', en: 'Musky',    ar: 'مسكي ناعم' },
    fruity:   { color: '#FB8C00', en: 'Fruity',   ar: 'فاكهي جذاب' },
    smoky:    { color: '#546E7A', en: 'Smoky',    ar: 'دخاني وبخور' },
    aquatic:  { color: '#0288D1', en: 'Aquatic',  ar: 'مائي صيفي' }
  };

  const DEFAULT_COLORS = ['#8B5A2B', '#E65100', '#43A047', '#00ACC1', '#D4A373', '#EC407A', '#8E24AA'];

  function resolveAccordStyle(name) {
    const raw = String(name || '').toLowerCase().trim();
    for (const key of Object.keys(ACCORD_PALETTE)) {
      if (raw.includes(key) || (ACCORD_PALETTE[key].ar && raw.includes(ACCORD_PALETTE[key].ar))) {
        return ACCORD_PALETTE[key];
      }
    }
    // Fallback based on string hash
    let hash = 0;
    for (let i = 0; i < raw.length; i++) hash = (hash << 5) - hash + raw.charCodeAt(i);
    const color = DEFAULT_COLORS[Math.abs(hash) % DEFAULT_COLORS.length];
    return { color, en: name, ar: name };
  }

  // ── State ────────────────────────────────────────────────────
  const productLayout = window.Rou7StoreLayout;
  const productLayoutPreview = productLayout?.preview();
  let currentLang = productLayoutPreview?.lang || localStorage.getItem(LANG_KEY) || 'ar';
  let allProducts = [];
  // Clean product address, e.g. "/perfume/spanish-tobacco".
  function productPathFor(p) {
    return window.RoohUtils?.productPath ? window.RoohUtils.productPath(p, allProducts) : `/perfume/${encodeURIComponent(String(p?.id ?? ''))}`;
  }
  let currentProduct = null;
  let cart = [];
  let currentQty = 1;
  let campaignSettings = null;
  let brands = [];
  try {
    const cachedB = localStorage.getItem('rooh-cached-brands');
    if (cachedB) {
      const parsed = JSON.parse(cachedB);
      if (Array.isArray(parsed) && parsed.length) brands = parsed;
    }
  } catch (_) {}

  function findBrand(val) {
    if (!val) return null;
    const s = String(val).toLowerCase().trim();
    return brands.find(b =>
      (b.id && b.id.toLowerCase() === s) ||
      (b.name_en && b.name_en.toLowerCase().trim() === s) ||
      (b.name_ar && b.name_ar.toLowerCase().trim() === s) ||
      (b.name_ar && s.includes(b.name_ar.toLowerCase().trim())) ||
      (b.name_en && s.includes(b.name_en.toLowerCase().trim()))
    );
  }

  // Early loader dismissal failsafe
  setTimeout(() => {
    const ldr = document.getElementById('loader');
    if (ldr && !ldr.classList.contains('done')) ldr.classList.add('done');
  }, 400);

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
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

  function safeCssColor(color, fallback = '#c89a64') {
    if (typeof color !== 'string') return fallback;
    const trimmed = color.trim();
    if (/^(?:#[0-9a-fA-F]{3,8}|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)|hsla?\(\s*\d{1,3}\s*,\s*\d{1,3}%\s*,\s*\d{1,3}%(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)|[a-zA-Z]{3,20})$/.test(trimmed)) {
      return trimmed;
    }
    return fallback;
  }

  function arabicDigits(num) {
    return String(num).replace(/[0-9]/g, d => '٠١٢٣٤٥٦٧٨٩'[d]);
  }

  function money(num) {
    const val = Number(num || 0).toLocaleString(currentLang === 'ar' ? 'ar-EG' : 'en-US');
    return currentLang === 'ar' ? `${val} ج.م` : `${val} EGP`;
  }

  function showToast(text) {
    const toast = $('#toast');
    if (!toast) return;
    toast.textContent = text;
    toast.classList.add('show');
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => toast.classList.remove('show'), 3000);
  }

  // ── Unpack Product Meta (Supabase columns + JSON fallback) ───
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
      desc:         localizedDesc || (meta.desc !== undefined ? meta.desc : (p.notes || '')),
      notes:        localizedDesc || (meta.desc !== undefined ? meta.desc : (p.notes || '')),
      top_notes:    localizedTop || p.top_notes || meta.top_notes || '',
      middle_notes: localizedMid || p.middle_notes || meta.middle_notes || '',
      base_notes:   localizedBase || p.base_notes || meta.base_notes || '',
      inspired_by:  p.inspired_by || meta.inspired_by || '',
      longevity:    parseInt(p.longevity || meta.longevity) || 4,
      sillage:      parseInt(p.sillage || meta.sillage) || 3,
      accords:      p.accords || meta.accords || '',
      main_accord:  p.main_accord || meta.main_accord || '',
      seasons:      p.seasons || meta.seasons || '',
      sale_price:   p.sale_price !== undefined && p.sale_price !== null ? p.sale_price : (meta.sale_price !== undefined ? meta.sale_price : ''),
      discount_percent: p.discount_percent || meta.discount_percent || '',
      discount_badge:   p.discount_badge || meta.discount_badge || '',
      brand:        p.brand || meta.brand || '',
      free_shipping: meta.free_shipping === true,
      preorder_days: Number.isInteger(Number(meta.preorder_days)) && Number(meta.preorder_days) >= 1 ? Number(meta.preorder_days) : 0,
      stock_quantity: meta.product_type === 'box' ? '' : p.stock_quantity !== undefined && p.stock_quantity !== null ? p.stock_quantity : (meta.stock_quantity !== undefined && meta.stock_quantity !== null ? meta.stock_quantity : ''),
      images:       Array.isArray(p.images) && p.images.length ? p.images : (Array.isArray(meta.images) && meta.images.length ? meta.images : (p.image_url ? [p.image_url] : [])),
      // same hidden-size filter as utils.js unpackProduct, so size indexes match computeProductPrice
      ...boxInfo(meta, Array.isArray(p.sizes) && p.sizes.length ? p.sizes : (Array.isArray(meta.sizes) && meta.sizes.length ? meta.sizes : []), p)
    };
  }

  // ── Pricing & Discount Engine (Supports Multi-Sizes) ────────
  let currentSelectedSizeIndex = 0;

  function computeProductPrice(p, campaignData = campaignSettings, sizeIndex = currentSelectedSizeIndex) {
    const activeCampaign = campaignData || campaignSettings;
    const catalogList = allProducts.length ? allProducts : (currentProduct ? [currentProduct] : []);
    const spotlightTargetId = window.RoohUtils?.resolveSpotlightTargetId?.(catalogList, activeCampaign) || '';
    return window.RoohUtils.computeProductPrice(p, activeCampaign, sizeIndex, currentLang, { spotlightTargetId });
  }

  // ── Master Accords & Seasons Catalog ────────────────────────
  const MASTER_ACCORDS = [
    { key: 'sweet',        nameEn: 'Sweet',        nameAr: 'حلو وسكري',     color: '#EC407A', keywords: ['sweet', 'حلو', 'سكر', 'كراميل', 'caramel', 'tonka', 'honey', 'عسل'], baseWeight: 90 },
    { key: 'woody',        nameEn: 'Woody',        nameAr: 'خشبي دافئ',     color: '#8B5A2B', keywords: ['wood', 'خشب', 'صندل', 'أرز', 'عود', 'cedar', 'sandalwood', 'guaiac', 'oud'], baseWeight: 84 },
    { key: 'vanilla',      nameEn: 'Vanilla',      nameAr: 'فانيليا ناعمة', color: '#D4A373', keywords: ['vanilla', 'فانيليا', 'بوربون'], baseWeight: 86 },
    { key: 'oriental',     nameEn: 'Oriental',     nameAr: 'شرقي فاخر',     color: '#8E24AA', keywords: ['oriental', 'شرق', 'بخور', 'incense'], baseWeight: 82 },
    { key: 'amber',        nameEn: 'Amber',        nameAr: 'عنبري دافئ',    color: '#C58F28', keywords: ['amber', 'عنبر'], baseWeight: 80 },
    { key: 'spicy',        nameEn: 'Spicy',        nameAr: 'توابل دافئة',   color: '#E65100', keywords: ['spic', 'توابل', 'حار', 'زعفران', 'فلفل', 'هيل', 'saffron', 'pepper', 'cardamom', 'cinnamon'], baseWeight: 78 },
    { key: 'warm-spicy',   nameEn: 'Warm Spicy',   nameAr: 'توابل دافئة',   color: '#E65100', keywords: ['warm spicy', 'قرفة', 'cinnamon', 'nutmeg', 'جوزة الطيب'], baseWeight: 80 },
    { key: 'fresh-spicy',  nameEn: 'Fresh Spicy',  nameAr: 'توابل منعشة',   color: '#FF7043', keywords: ['fresh spicy', 'زنجبيل', 'ginger', 'pink pepper'], baseWeight: 74 },
    { key: 'fresh',        nameEn: 'Fresh',        nameAr: 'منعش ونقي',     color: '#00ACC1', keywords: ['fresh', 'منعش', 'نقي', 'انتعاش'], baseWeight: 75 },
    { key: 'floral',       nameEn: 'Floral',       nameAr: 'زهري راقي',     color: '#E91E63', keywords: ['floral', 'زهر', 'ورد', 'ياسمين', 'rose', 'jasmine', 'blossom', 'neroli'], baseWeight: 76 },
    { key: 'white-floral', nameEn: 'White Floral', nameAr: 'زهور بيضاء',   color: '#F06292', keywords: ['white floral', 'فل', 'tuberose', 'gardenia', 'تيوب روز'], baseWeight: 77 },
    { key: 'powdery',      nameEn: 'Powdery',      nameAr: 'بودري مخملي',   color: '#78909C', keywords: ['powder', 'بودر', 'كشميران', 'cashmeran', 'مسك', 'musk', 'iris'], baseWeight: 70 },
    { key: 'aromatic',     nameEn: 'Aromatic',     nameAr: 'أروماتك',       color: '#43A047', keywords: ['aromatic', 'أروماتك', 'خزامى', 'لافندر', 'lavender', 'cypress'], baseWeight: 68 },
    { key: 'citrus',       nameEn: 'Citrus',       nameAr: 'حمضيات منعشة', color: '#FBC02D', keywords: ['citrus', 'حمض', 'برغموت', 'ليمون', 'bergamot', 'grapefruit'], baseWeight: 72 },
    { key: 'leather',      nameEn: 'Leather',      nameAr: 'جلود فاخرة',   color: '#5D4037', keywords: ['leather', 'جلود', 'جلد'], baseWeight: 66 },
    { key: 'musky',        nameEn: 'Musky',        nameAr: 'مسكي ناعم',     color: '#90A4AE', keywords: ['musk', 'مسك', 'مسكي'], baseWeight: 65 },
    { key: 'fruity',       nameEn: 'Fruity',       nameAr: 'فاكهي جذاب',    color: '#FB8C00', keywords: ['fruit', 'فاكه', 'توت', 'تفاح', 'apple', 'peach', 'berry'], baseWeight: 64 },
    { key: 'smoky',        nameEn: 'Smoky',        nameAr: 'دخاني وبخور',   color: '#546E7A', keywords: ['smok', 'دخان', 'بخور', 'قطران'], baseWeight: 62 },
    { key: 'aquatic',      nameEn: 'Aquatic',      nameAr: 'مائي صيفي',     color: '#0288D1', keywords: ['aquat', 'مائي', 'بحر', 'ocean', 'marine'], baseWeight: 60 },
    { key: 'oud',          nameEn: 'Oud',          nameAr: 'عودي فاخر',     color: '#4A2C11', keywords: ['oud', 'عود', 'أغار'], baseWeight: 85 },
    { key: 'tobacco',      nameEn: 'Tobacco',      nameAr: 'تبغ دافئ',     color: '#795548', keywords: ['tobacco', 'تبغ'], baseWeight: 78 },
    { key: 'earthy',       nameEn: 'Earthy',       nameAr: 'ترابي وباتشولي',color: '#6D4C41', keywords: ['earthy', 'تراب', 'باتشولي', 'patchouli'], baseWeight: 70 },
    { key: 'balsamic',     nameEn: 'Balsamic',     nameAr: 'بلسمي وراتنج',  color: '#8D6E63', keywords: ['balsamic', 'بلسم', 'راتنج', 'مر', 'benzoin'], baseWeight: 72 },
    { key: 'caramel',      nameEn: 'Caramel',      nameAr: 'كراميل وعسل',   color: '#FFA726', keywords: ['caramel', 'كراميل', 'عسل', 'honey', 'gourmand'], baseWeight: 80 }
  ];

  const MASTER_SEASONS = [
    { key: 'winter', icon: '❄️', ar: 'شتاء',  en: 'Winter' },
    { key: 'fall',   icon: '🍂', ar: 'خريف',  en: 'Fall' },
    { key: 'spring', icon: '🌸', ar: 'ربيع',  en: 'Spring' },
    { key: 'summer', icon: '☀️', ar: 'صيف',   en: 'Summer' },
    { key: 'night',  icon: '🌙', ar: 'ليلي',  en: 'Night' },
    { key: 'day',    icon: '☀️', ar: 'نهاري', en: 'Day' }
  ];

  function findMasterAccord(nameOrKey) {
    if (!nameOrKey) return null;
    const raw = String(nameOrKey).toLowerCase().trim();
    for (const acc of MASTER_ACCORDS) {
      if (acc.key === raw || acc.nameEn.toLowerCase() === raw || acc.nameAr === raw ||
          raw.includes(acc.key) || raw.includes(acc.nameEn.toLowerCase()) || raw.includes(acc.nameAr)) {
        return acc;
      }
    }
    return null;
  }

  function parseSeasons(seasonsStr, accordsStr = '') {
    const raw = String(seasonsStr || '').toLowerCase().trim();
    const found = [];

    if (raw) {
      for (const s of MASTER_SEASONS) {
        if (raw.includes(s.key) || raw.includes(s.ar) || raw.includes(s.en.toLowerCase())) {
          if (!found.some(item => item.key === s.key)) {
            found.push(s);
          }
        }
      }
    }

    if (found.length) return found;

    // Intelligent fallback only if accords explicitly hint at seasons
    const accLow = String(accordsStr || '').toLowerCase();
    if (accLow.includes('fresh') || accLow.includes('citrus') || accLow.includes('aquatic') || accLow.includes('منعش') || accLow.includes('صيفي')) {
      return [
        MASTER_SEASONS.find(s => s.key === 'summer'),
        MASTER_SEASONS.find(s => s.key === 'spring')
      ].filter(Boolean);
    }

    if (accLow.includes('oud') || accLow.includes('leather') || accLow.includes('tobacco') || accLow.includes('spicy') || accLow.includes('دافئ')) {
      return [
        MASTER_SEASONS.find(s => s.key === 'winter'),
        MASTER_SEASONS.find(s => s.key === 'night')
      ].filter(Boolean);
    }

    return [];
  }

  // ── Intelligent Fragrance Accords Extractor ──────────────────
  function extractAccords(d, p) {
    const list = [];
    const usedKeys = new Set();

    // 1. If admin set an explicit main_accord, place it first in the list
    if (d.main_accord) {
      const mainAcc = findMasterAccord(d.main_accord);
      if (mainAcc) {
        list.push({ ...mainAcc, score: 96 });
        usedKeys.add(mainAcc.key);
      } else {
        const customStyle = resolveAccordStyle(d.main_accord);
        list.push({
          key: d.main_accord.toLowerCase().replace(/\s+/g, '-'),
          nameEn: d.main_accord,
          nameAr: d.main_accord,
          color: customStyle.color,
          score: 96
        });
        usedKeys.add(d.main_accord.toLowerCase());
      }
    }

    // 2. If admin selected accords, append them in order
    if (d.accords) {
      const parts = String(d.accords).split(/[,،;|\n]+/).map(s => s.trim()).filter(Boolean);
      const scores = [86, 74, 60, 46, 34, 25];
      let scoreIdx = list.length;
      for (const part of parts) {
        const found = findMasterAccord(part);
        if (found) {
          if (!usedKeys.has(found.key)) {
            list.push({ ...found, score: scores[scoreIdx] || 40 });
            usedKeys.add(found.key);
            scoreIdx++;
          }
        } else {
          const lower = part.toLowerCase();
          if (!usedKeys.has(lower)) {
            const style = resolveAccordStyle(part);
            list.push({
              key: lower,
              nameEn: part,
              nameAr: part,
              color: style.color,
              score: scores[scoreIdx] || 40
            });
            usedKeys.add(lower);
            scoreIdx++;
          }
        }
      }
    }

    // CRITICAL: If the admin specified accords or main_accord, return ONLY what the admin specified!
    if (list.length > 0) {
      return list;
    }

    // 3. Fallback ONLY if the perfume has NO accords and NO main_accord at all:
    const textToScan = `${d.desc || ''} ${d.top_notes || ''} ${d.middle_notes || ''} ${d.base_notes || ''} ${d.inspired_by || ''}`.toLowerCase();
    const matched = [];
    for (const acc of MASTER_ACCORDS) {
      if (usedKeys.has(acc.key)) continue;
      let score = 0;
      for (const kw of acc.keywords) {
        if (textToScan.includes(kw)) score += 20;
      }
      if (score > 0) {
        matched.push({ ...acc, score: Math.min(85, acc.baseWeight + score) });
      }
    }
    matched.sort((a, b) => b.score - a.score);
    for (const m of matched) {
      list.push(m);
      usedKeys.add(m.key);
      if (list.length >= 4) break;
    }

    if (list.length > 0) return list;

    // Minimal fallback
    return [
      MASTER_ACCORDS.find(a => a.key === 'woody') || MASTER_ACCORDS[0],
      MASTER_ACCORDS.find(a => a.key === 'amber') || MASTER_ACCORDS[1]
    ];
  }

  // ── Multi-Size & Pricing UI Updaters ─────────────────────────
  function syncMetaActiveProduct(p, price) {
    if (!p) return;
    const activeName = currentLang === 'en' ? (p.latin || p.name) : p.name;
    window.RoohMeta?.setActiveProduct?.({
      id: String(p.id),
      name: activeName,
      category: p.category || '',
      price: Number(price || 0),
    });
  }

  function toAbsoluteStoreUrl(rawPath, fallbackPath = 'assets/branding/og-cover.jpg') {
    const cleaned = safeMediaUrl(rawPath, '') || fallbackPath;
    try {
      return new URL(cleaned, 'https://rou7-perfumes.vercel.app/').href;
    } catch (_) {
      return 'https://rou7-perfumes.vercel.app/assets/branding/og-cover.jpg';
    }
  }

  function updateProductSeo(p, priceVal) {
    if (!p) return;
    const d = unpackProduct(p);
    const t = I18N[currentLang];
    const localized = window.PerfumeI18n?.getLocalizedProduct(p, currentLang);
    const prodName = currentLang === 'en' ? (p.latin || p.name) : p.name;
    const canonicalUrl = `https://rou7-perfumes.vercel.app${p.id != null ? productPathFor(p) : '/product.html'}`;
    const imageUrl = toAbsoluteStoreUrl(p.image_url);
    const description = String(localized?.desc || d.desc || d.notes || '').replace(/\s+/g, ' ').trim()
      || (currentLang === 'ar' ? `${prodName} من متجر رُوح للعطور الأصلية.` : `${prodName} from Rou7 Perfume.`);
    const bObj = findBrand(d.brand || p.brand);
    const brandName = bObj
      ? (currentLang === 'en' ? (bObj.name_en || bObj.name_ar) : (bObj.name_ar || bObj.name_en))
      : (d.brand || p.brand || 'رُوح');
    const isPreorder = p.in_stock !== false && d.preorder_days > 0 && (d.stock_quantity !== '' && d.stock_quantity !== undefined && parseInt(d.stock_quantity, 10) <= 0);
    const isOutOfStock = !isPreorder && ((p.in_stock === false) || (d.stock_quantity !== '' && d.stock_quantity !== undefined && parseInt(d.stock_quantity, 10) <= 0));
    const fullTitle = `${prodName} — ${t.site_title}`;

    const canonicalEl = $('#canonicalLink') || document.querySelector('link[rel="canonical"]');
    if (canonicalEl) canonicalEl.href = canonicalUrl;
    const descEl = document.querySelector('meta[name="description"]');
    if (descEl) descEl.content = description;

    for (const [attr, key, val] of [
      ['property', 'og:title', fullTitle],
      ['property', 'og:description', description],
      ['property', 'og:image', imageUrl],
      ['property', 'og:url', canonicalUrl],
      ['name', 'twitter:title', fullTitle],
      ['name', 'twitter:description', description],
      ['name', 'twitter:image', imageUrl],
    ]) {
      const el = document.querySelector(`meta[${attr}="${key}"]`);
      if (el) el.content = val;
    }

    const ldEl = $('#productJsonLd');
    if (ldEl) {
      ldEl.textContent = JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'Product',
        name: prodName,
        image: [imageUrl],
        description,
        brand: { '@type': 'Brand', name: String(brandName || 'رُوح').trim() },
        offers: {
          '@type': 'Offer',
          priceCurrency: 'EGP',
          price: String(Number(priceVal || 0)),
          availability: isPreorder ? 'https://schema.org/PreOrder' : isOutOfStock ? 'https://schema.org/OutOfStock' : 'https://schema.org/InStock',
          url: canonicalUrl,
        },
      });
    }
  }

  function updatePdpPricing() {
    if (!currentProduct) return;
    const pricing = computeProductPrice(currentProduct, campaignSettings, currentSelectedSizeIndex);
    syncMetaActiveProduct(currentProduct, pricing.price);
    updateProductSeo(currentProduct, pricing.price);
    const prodPriceTag = $('#prodPriceTag');
    const prodOldPrice = $('#prodOldPrice');
    const prodDiscountPill = $('#prodDiscountPill');
    const smPrice = $('#smPrice');

    if (prodPriceTag) prodPriceTag.textContent = money(pricing.price);
    const couponChip = $('#prodCouponChip');
    if (couponChip) couponChip.dataset.couponPrice = Number(pricing.price) || 0;

    if (pricing.hasDiscount) {
      if (prodOldPrice) {
        prodOldPrice.textContent = money(pricing.originalPrice);
        prodOldPrice.style.display = 'inline-block';
      }
      if (prodDiscountPill) {
        const localizedBadge = currentLang === 'ar'
          ? arabicDigits(String(pricing.discountBadge)).replace(/%/g, '٪')
          : pricing.discountBadge;
        prodDiscountPill.textContent = currentLang === 'ar' ? `وفر ${money(pricing.savedAmount)} (${localizedBadge})` : `Save ${money(pricing.savedAmount)} (${localizedBadge})`;
        prodDiscountPill.style.display = 'inline-flex';
      }
    } else {
      if (prodOldPrice) prodOldPrice.style.display = 'none';
      if (prodDiscountPill) prodDiscountPill.style.display = 'none';
    }

    if (smPrice) {
      smPrice.innerHTML = pricing.hasDiscount
        ? `<span class="sm-sale">${money(pricing.price)}</span> <del class="sm-old">${money(pricing.originalPrice)}</del>`
        : money(pricing.price);
    }

    updateWaOrderLink();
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

  // A gift box: what is inside it, and the pieces that can be bought alone right now (from an opened box).
  function renderPdpBoxItems(product, d) {
    let box = $('#pdpBoxItems');
    if (!d.is_box || !d.box_items.length) {
      if (box) box.hidden = true;
      return;
    }
    if (!box) {
      box = document.createElement('section');
      box.id = 'pdpBoxItems';
      box.className = 'pdp-box-items';
      $('#pdpSizeSection').after(box);
    }
    const ar = currentLang === 'ar';
    box.hidden = false;
    box.innerHTML = `<h3 class="pdp-size-label">${ar ? 'جوه البوكس' : 'Inside the box'}</h3>
      ${d.sizes[0]?.kind === 'box' ? '' : `<p class="pdp-box-note">${ar ? 'البوكسات المقفولة خلصت، بس تقدر تشتري القطع لوحدها.' : 'Sealed boxes are sold out, but you can buy the pieces alone.'}</p>`}
      <ul>${d.box_items.map(item => `<li>
        <span class="pdp-box-name">${escapeHtml(localizeSizeLabel(item.size, currentLang))}</span>
        ${item.index >= 0
          ? `<span class="pdp-box-price">${escapeHtml(money(computeProductPrice(product, campaignSettings, item.index).price))}</span>
             <button type="button" class="pdp-box-buy" data-piece-idx="${item.index}">${ar ? 'اشتريها لوحدها' : 'Buy alone'}</button>`
          : `<span class="pdp-box-off">${ar ? 'مش متاحة لوحدها' : 'Not sold alone'}</span>`}
      </li>`).join('')}</ul>`;
  }

  function renderPdpSizeSelector(product, d) {
    const sizeSection = $('#pdpSizeSection');
    const sizeOptions = $('#pdpSizeOptions');
    if (!sizeSection || !sizeOptions) return;
    const decantNote = $('#pdpDecantNote');
    if (decantNote) {
      decantNote.hidden = decantKind(d.sizes) !== 'only';
      decantNote.textContent = currentLang === 'ar' ? 'تقسيمات فقط' : 'Decants only';
    }

    renderPdpBoxItems(product, d);
    if (d.is_box) {
      // A box has one size, the whole box (first while it can be bought); its pieces are listed below.
      sizeSection.hidden = true;
      sizeOptions.innerHTML = '';
      currentSelectedSizeIndex = 0;
      return;
    }

    if (Array.isArray(d.sizes) && d.sizes.length > 0) {
      sizeSection.hidden = false;
      if (typeof currentSelectedSizeIndex !== 'number' || currentSelectedSizeIndex >= d.sizes.length) {
        currentSelectedSizeIndex = 0;
      }
      sizeOptions.innerHTML = d.sizes.map((s, idx) => {
        const isAct = idx === currentSelectedSizeIndex;
        const price = d.sizes.length > 1 ? money(computeProductPrice(product, campaignSettings, idx).price) : '';
        return `<button type="button" class="pdp-size-btn ${price ? 'pdp-size-btn-priced' : ''} ${isAct ? 'active' : ''}" data-size-idx="${idx}" role="radio" aria-checked="${isAct}">
          <span>${escapeHtml(localizeSizeLabel(s.size, currentLang))}</span>
          ${price ? `<small>${escapeHtml(price)}</small>` : ''}
        </button>`;
      }).join('');
    } else {
      sizeSection.hidden = true;
      sizeOptions.innerHTML = '';
      currentSelectedSizeIndex = 0;
    }
  }

  // ── Render Product Page ──────────────────────────────────────
  function renderProductState(state) {
    const container = $('[data-product-state]');
    container.dataset.productState = state;
    $('#stickyMobileBar')?.syncVisibility?.();
    if (state === 'ready') return;
    const messages = {
      loading: [['جاري تحميل العطر…', ''], ['Loading fragrance…', '']],
      missing: [['العطر غير موجود', 'ممكن يكون الرابط اتغيّر أو العطر اتشال من المتجر.'], ['Fragrance not found', 'The link may have changed or the fragrance may have been removed.']],
      error: [['تعذر تحميل بيانات العطر', 'حدّث الصفحة أو ارجع لتصفّح العطور.'], ['Could not load the fragrance', 'Reload the page or return to the shop.']],
    };
    const [title, detail] = messages[state][currentLang === 'ar' ? 0 : 1];
    $('#pdpMessageTitle').textContent = title;
    $('#pdpMessageDetail').textContent = detail;
    $('#bcProductName').textContent = title;
    if (state !== 'loading') document.title = `${title} — ${I18N[currentLang].site_title}`;
  }

  let lastTrackedViewContentId = '';

  // Approved reviews of the open perfume; the section stays hidden (data-empty) while there are none.
  let reviewsCache = { id: null, data: null };
  async function renderReviews(productId) {
    const section = document.querySelector('[data-store-section="product-reviews"]');
    if (!section || !productId) return;
    if (reviewsCache.id !== productId) {
      reviewsCache = { id: productId, data: null };
      section.setAttribute('data-empty', '');
      try {
        const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/get_product_reviews`, {
          method: 'POST',
          headers: { apikey: SUPABASE_ANON, Authorization: `Bearer ${SUPABASE_ANON}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ p_product_id: productId }),
        });
        const data = res.ok ? await res.json() : null;
        if (reviewsCache.id !== productId) return;
        reviewsCache.data = data;
      } catch (_) { return; }
    }
    const data = reviewsCache.data;
    const reviews = Array.isArray(data?.reviews) ? data.reviews : [];
    if (!Number(data?.count) || !reviews.length) { section.setAttribute('data-empty', ''); return; }
    const t = I18N[currentLang];
    $('#reviewsSummary').textContent = t.reviews_summary(Number(data.average), Number(data.count));
    $('#reviewsList').replaceChildren(...reviews.map(r => {
      const rating = Math.min(5, Math.max(1, Number(r.rating) || 0));
      const li = document.createElement('li');
      li.className = 'review-card';
      const stars = document.createElement('span');
      stars.className = 'review-stars';
      stars.textContent = '★'.repeat(rating) + '☆'.repeat(5 - rating);
      stars.setAttribute('role', 'img');
      stars.setAttribute('aria-label', t.reviews_stars(rating));
      const who = document.createElement('p');
      who.className = 'review-author';
      who.textContent = String(r.author_name || '');
      if (r.verified) {
        const badge = document.createElement('small');
        badge.textContent = t.reviews_verified;
        who.append(' ', badge);
      }
      li.append(stars, who);
      if (r.body) {
        const body = document.createElement('p');
        body.className = 'review-body';
        body.textContent = String(r.body);
        li.append(body);
      }
      const media = window.RoohReviewMedia?.thumbs(r.media, String(r.body || ''));
      if (media) li.append(media);
      return li;
    }));
    section.removeAttribute('data-empty');
  }

  function renderProductDetails(p) {
    if (!p) return;
    currentProduct = p;
    renderReviews(p.id);
    const d = unpackProduct(p);
    const t = I18N[currentLang];
    const prodName = currentLang === 'en' ? (p.latin || p.name) : p.name;
    const prodSub  = currentLang === 'en' ? '' : (p.latin || '');

    const activePricing = computeProductPrice(p, campaignSettings, currentSelectedSizeIndex);
    syncMetaActiveProduct(p, activePricing.price);

    if (lastTrackedViewContentId !== String(p.id)) {
      lastTrackedViewContentId = String(p.id);
      const defaultPricing = currentSelectedSizeIndex === 0 ? activePricing : computeProductPrice(p, campaignSettings, 0);
      window.RoohAnalytics?.trackProductView?.(String(p.id), p.name, defaultPricing.price);
      window.RoohMeta?.trackViewContent?.({
        id: metaContentId(p, d.sizes[0]?.size),
        name: prodName,
        category: p.category || '',
        price: defaultPricing.price,
      });
    }

    // Title & Meta
    document.title = `${prodName} — ${t.site_title}`;
    $('#bcProductName').textContent = prodName;

    // Visual Stage
    const heroImg = $('#prodHeroImage');
    heroImg.src = safeMediaUrl(p.image_url, 'assets/branding/2.svg');
    heroImg.alt = prodName;

    // Multi-Image Gallery Strip
    const galleryStrip = $('#prodGalleryStrip');
    const imagesList = Array.isArray(d.images) && d.images.length
      ? d.images
      : (Array.isArray(p.images) && p.images.length
        ? p.images
        : (p.image_url ? [p.image_url] : []));

    if (galleryStrip) {
      if (imagesList.length > 1) {
        galleryStrip.hidden = false;
        galleryStrip.innerHTML = imagesList.map((imgSrc, idx) => `
          <button type="button" class="pdp-gallery-thumb ${idx === 0 ? 'active' : ''}" data-src="${escapeHtml(imgSrc)}" aria-label="صورة ${idx + 1}">
            <img src="${escapeHtml(safeMediaUrl(imgSrc, 'assets/branding/2.svg'))}" alt="${escapeHtml(prodName)} - ${idx + 1}" loading="lazy">
          </button>
        `).join('');

        galleryStrip.querySelectorAll('.pdp-gallery-thumb').forEach(btn => {
          btn.addEventListener('click', () => {
            galleryStrip.querySelectorAll('.pdp-gallery-thumb').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            const targetSrc = btn.getAttribute('data-src');
            if (targetSrc && heroImg.src !== targetSrc) {
              heroImg.style.opacity = '0';
              setTimeout(() => {
                const safeTargetSrc = safeMediaUrl(targetSrc, ''); if (safeTargetSrc) heroImg.src = safeTargetSrc;
                heroImg.style.opacity = '1';
              }, 120);
            }
          });
        });
      } else {
        galleryStrip.hidden = true;
        galleryStrip.innerHTML = '';
      }
    }

    const badgeTag = $('#prodBadgeTag');
    if (p.tag) {
      badgeTag.textContent = p.tag;
      badgeTag.hidden = false;
    } else {
      badgeTag.hidden = true;
    }

    // Floating notes around bottle
    renderFloatingNotes(d);

    // Info Column
    const category = String(p.category || 'unisex').trim().toLowerCase();
    const categoryLabel = { unisex: t.cat_unisex, women: t.cat_women, men: t.cat_men }[category] || p.category;
    $('#prodCategoryPill').textContent = [t.cat_default, categoryLabel].filter(Boolean).join(' · ');
    const brandPill = $('#prodBrandPill');
    if (brandPill) {
      const bObj = findBrand(d.brand || p.brand);
      const bDisplay = bObj ? (currentLang === 'en' ? (bObj.name_en || bObj.name_ar) : (bObj.name_ar || bObj.name_en)) : (d.brand || p.brand);
      if (bDisplay && bDisplay.trim()) {
        const logoHtml = bObj && bObj.logo_url
          ? `<img src="${escapeHtml(safeMediaUrl(bObj.logo_url, 'assets/branding/2.svg'))}" alt="" class="brand-pill-logo" style="width:16px;height:16px;object-fit:contain;vertical-align:middle;margin-inline-end:5px;border-radius:2px;">`
          : '';
        brandPill.innerHTML = `${logoHtml}<span>${escapeHtml(bDisplay.trim())}</span>`;
        brandPill.hidden = false;
      } else {
        brandPill.hidden = true;
      }
    }
    const pricing = computeProductPrice(p, campaignSettings, currentSelectedSizeIndex);
    $('#prodMainTitle').textContent = prodName;
    $('#prodLatinTitle').textContent = prodSub;

    // Multi-Size Selector
    renderPdpSizeSelector(p, d);
    updatePdpPricing();

    const isPreorder = p.in_stock !== false && d.preorder_days > 0 && (d.stock_quantity !== '' && d.stock_quantity !== undefined && parseInt(d.stock_quantity) <= 0);
    const isOutOfStock = !isPreorder && ((p.in_stock === false) || (d.stock_quantity !== '' && d.stock_quantity !== undefined && parseInt(d.stock_quantity) <= 0));
    const freeShip = $('#prodFreeShip');
    if (freeShip) {
      freeShip.hidden = !d.free_shipping;
      freeShip.querySelector('[data-free-ship-text]').textContent = currentLang === 'ar' ? 'شحن مجاني لكل المحافظات' : 'Free shipping across Egypt';
    }
    const stockBadge = $('#prodStockBadge');
    if (stockBadge) {
      if (isPreorder) {
        stockBadge.textContent = currentLang === 'ar' ? `طلب مسبق · يوصل خلال ${arabicDigits(d.preorder_days)} يوم` : `Pre-order · arrives in ${d.preorder_days} days`;
        stockBadge.style.color = '#ffa502';
        stockBadge.style.background = 'rgba(255, 165, 2, 0.15)';
      } else if (isOutOfStock) {
        stockBadge.textContent = t.stock_out;
        stockBadge.style.color = '#ff4757';
        stockBadge.style.background = 'rgba(255, 71, 87, 0.15)';
      } else {
        const stockNum = parseInt(d.stock_quantity);
        if (!isNaN(stockNum) && stockNum <= 5 && stockNum > 0) {
          stockBadge.textContent = currentLang === 'ar' ? `متبقي في المخزون ${arabicDigits(stockNum)} قطع فقط! ⏳` : `Only ${stockNum} left in stock! ⏳`;
          stockBadge.style.color = '#ffa502';
          stockBadge.style.background = 'rgba(255, 165, 2, 0.15)';
        } else {
          stockBadge.textContent = t.stock_in;
          stockBadge.style.color = '';
          stockBadge.style.background = '';
        }
      }
    }

    const pdpAddBagBtn = $('#pdpAddBagBtn');
    const smAddBtn = $('#smAddBtn');
    const directOrder = $('#pdpWaBtn');
    // Sealed boxes sold out: only the pieces below can be bought.
    const boxGone = !isOutOfStock && d.is_box && d.sizes[0]?.kind !== 'box';
    const outLabel = boxGone ? (currentLang === 'ar' ? 'البوكس كامل خلص' : 'Whole box sold out') : (currentLang === 'ar' ? 'نفد من المخزون' : 'Out of Stock');
    if (directOrder) directOrder.hidden = isOutOfStock || boxGone;
    if (isOutOfStock || boxGone) {
      if (pdpAddBagBtn) {
        pdpAddBagBtn.disabled = true;
        pdpAddBagBtn.style.opacity = '0.65';
        pdpAddBagBtn.style.cursor = 'not-allowed';
        pdpAddBagBtn.innerHTML = `<span>${outLabel}</span> <span>✕</span>`;
      }
      if (smAddBtn) {
        smAddBtn.disabled = true;
        smAddBtn.style.opacity = '0.65';
        smAddBtn.style.cursor = 'not-allowed';
        smAddBtn.innerHTML = `<span>${outLabel}</span> <span>✕</span>`;
      }
    } else {
      if (pdpAddBagBtn) {
        pdpAddBagBtn.disabled = false;
        pdpAddBagBtn.style.opacity = '';
        pdpAddBagBtn.style.cursor = '';
        pdpAddBagBtn.innerHTML = `<span data-i18n="add_to_bag">${t.add_to_bag}</span> <span>+</span>`;
      }
      if (smAddBtn) {
        smAddBtn.disabled = false;
        smAddBtn.style.opacity = '';
        smAddBtn.style.cursor = '';
        smAddBtn.innerHTML = `<span data-i18n="add_to_bag">${t.add_to_bag}</span> <span>+</span>`;
      }
    }

    // Inspired By Card
    const inspiredCard = $('#pdpInspiredCard');
    const inspiredName = $('#pdpInspiredName');
    if (d.inspired_by && d.inspired_by.trim()) {
      inspiredName.textContent = d.inspired_by.trim();
      inspiredCard.hidden = false;
    } else {
      inspiredCard.hidden = true;
    }

    // Poetic Description
    const localized = window.PerfumeI18n ? window.PerfumeI18n.getLocalizedProduct(p, currentLang) : null;
    const defaultDesc = currentLang === 'ar'
      ? 'عطر فاخر صُنع بعناية ليعكس حضورك المتميز ويترك أثراً لا يُنسى في كل لحظة.'
      : 'An exquisite fragrance meticulously blended to reflect your unique presence and leave an indelible impression.';
    $('#prodDescriptionText').textContent = (localized && localized.desc) ? localized.desc : (d.desc || defaultDesc);

    // Quick Accords in Hero
    renderHeroAccords(d, p);

    // Update sticky mobile bar metadata
    const smThumb = $('#smThumb');
    const smTitle = $('#smTitle');
    const smPrice = $('#smPrice');
    if (smThumb) smThumb.src = safeMediaUrl(p.image_url, 'assets/branding/2.svg');
    if (smTitle) smTitle.textContent = prodName;
    if (smPrice) {
      smPrice.innerHTML = pricing.hasDiscount
        ? `<span class="sm-sale">${money(pricing.price)}</span> <del class="sm-old">${money(pricing.originalPrice)}</del>`
        : money(pricing.price);
    }

    // Scent Pyramid Card
    renderScentPyramid(p, localized?.raw_meta);

    // Scent DNA Card
    renderScentDNA(d, p);

    // Performance Card
    renderPerformance(d, p);

    // WhatsApp Direct Order button link
    updateWaOrderLink();

    // Related Fragrances
    renderRelatedFragrances();
    productLayout?.apply(campaignSettings, currentLang, productLayoutPreview);
  }

  // ── Floating Notes ───────────────────────────────────────────
  function renderFloatingNotes(d) {
    const container = $('#prodFloatingNotes');
    if (!container) return;

    const rawStr = `${d.top_notes}, ${d.middle_notes}`;
    const localizedStr = window.PerfumeI18n ? window.PerfumeI18n.translateNotes(rawStr, currentLang) : rawStr;
    const rawNotes = localizedStr.split(/[,،;|\n]+/).map(s => s.trim()).filter(Boolean);
    const notesToShow = rawNotes.slice(0, 4);

    if (!notesToShow.length) {
      container.innerHTML = '';
      return;
    }

    container.innerHTML = notesToShow.map((note, idx) => {
      const style = resolveAccordStyle(note);
      return `
        <div class="p-float-badge" style="animation-delay: ${(idx * 1.1).toFixed(1)}s">
          <span class="dot" style="background:${style.color}; box-shadow: 0 0 8px ${style.color}"></span>
          <span>${escapeHtml(note)}</span>
        </div>
      `;
    }).join('');
  }

  // ── Hero Quick Accords ───────────────────────────────────────
  function renderHeroAccords(d, p) {
    const container = $('#prodQuickAccords');
    if (!container) return;

    const rich = extractAccords(d, p).slice(0, 4);
    container.innerHTML = rich.map(acc => {
      const label = currentLang === 'ar' ? acc.nameAr : acc.nameEn;
      return `
        <span class="accord-pill">
          <span class="accord-pill-dot" style="background:${escapeHtml(safeCssColor(acc.color))}"></span>
          <span>${escapeHtml(label)}</span>
        </span>
      `;
    }).join('');
  }

  // ── Scent Pyramid ────────────────────────────────────────────
  function renderScentPyramid(product, meta) {
    const t = I18N[currentLang];
    const pyramid = window.Rou7ScentPyramid;
    const levels = pyramid.getLevels(product, meta, currentLang, window.PerfumeI18n?.translateNotes);
    const art = $('#pyramidArt');
    const inspector = $('#pyramidInspector');
    art.innerHTML = pyramid.renderArt(levels);
    inspector.hidden = true;
    inspector.replaceChildren();
    $('#pyramidEmpty').hidden = levels.some(notes => notes.length);

    // Update level meta names & times
    const topName = $('#topLevelName');
    const topTime = $('#topLevelTime');
    const heartName = $('#heartLevelName');
    const heartTime = $('#heartLevelTime');
    const baseName = $('#baseLevelName');
    const baseTime = $('#baseLevelTime');

    if (topName) topName.textContent = t.top_title;
    if (topTime) topTime.innerHTML = `<bdi>${t.top_time}</bdi>`;
    if (heartName) heartName.textContent = t.heart_title;
    if (heartTime) heartTime.innerHTML = `<bdi>${t.heart_time}</bdi>`;
    if (baseName) baseName.textContent = t.base_title;
    if (baseTime) baseTime.innerHTML = `<bdi>${t.base_time}</bdi>`;

    function populateLevel(containerId, rowId, level) {
      const container = $(`#${containerId}`);
      const row = $(`#${rowId}`);
      if (!container) return;

      const items = levels[level];
      if (row) row.hidden = !items.length;

      container.innerHTML = items.map(({ label }, index) => {
        const st = resolveAccordStyle(label);
        return `
          <button type="button" class="note-pill" data-note="${escapeHtml(label)}" data-note-level="${level}"
            data-note-index="${index}" aria-pressed="false">
            <span class="note-pill-dot" style="background:${st.color}" aria-hidden="true"></span>
            <bdi>${escapeHtml(label)}</bdi>
          </button>
        `;
      }).join('');
    }

    populateLevel('topPillsContainer', 'topLevelRow', 0);
    populateLevel('heartPillsContainer', 'heartLevelRow', 1);
    populateLevel('basePillsContainer', 'baseLevelRow', 2);

    const buttons = $$('#pyramidLevelsContainer .note-pill');
    buttons.forEach(btn => {
      btn.addEventListener('click', () => {
        buttons.forEach(button => {
          button.classList.toggle('active', button === btn);
          button.setAttribute('aria-pressed', String(button === btn));
        });
        art.innerHTML = pyramid.renderArt(levels, Number(btn.dataset.noteLevel), Number(btn.dataset.noteIndex));

        const noteName = btn.dataset.note;
        if (inspector) {
          const st = resolveAccordStyle(noteName);
          const descriptions = {
            bergamot: { ar: 'انتعاش حمضي إيطالي منعش يوقظ الحواس بنقاء ووضوح في الدقائق الأولى.', en: 'Vibrant Italian citrus opening with crisp and sparkling clarity.' },
            apple: { ar: 'نفحة فاكهية مقرمشة ولطيفة تعطي لمسة شبابية بهيجة للعطر.', en: 'Crisp fruity nuance providing an energetic and modern touch.' },
            saffron: { ar: 'ذهب التوابل الأحمر، يمنح العطر غموضاً شرقياً فخماً وأثراً دافئاً.', en: 'The red gold of perfumery, adding opulent spicy mystery.' },
            vanilla: { ar: 'فانيليا بوربون ناعمة كريمية تمنح العطر دفئاً ساحراً يدوم لساعات طويلة.', en: 'Velvety bourbon vanilla imparting deep sensuous warmth.' },
            amber: { ar: 'عنبر دافئ ذهبي بلسمي يعزز ثبات العطر ويترك بصمة مغناطيسية على البشرة.', en: 'Warm golden amber anchoring the scent with a magnetic trail.' },
            cashmeran: { ar: 'خشب الكشمير الأرستقراطي، ملمس كالمخمل يجمع بين الدفء الحريري والمسك.', en: 'Velvety aristocratic wood combining silky musky depth.' },
            'orange blossom': { ar: 'زهر البرتقال المتوسطي، قلب زهري نقي مفعم بالرقة والأناقة.', en: 'Mediterranean orange blossom radiating delicate floral poise.' },
            coconut: { ar: 'لمسة استوائية كريمية ناعمة تضفي راحة وجاذبية ناعمة.', en: 'Creamy tropical sweetness providing a luscious comforting veil.' },
            'guaiac wood': { ar: 'خشب الغاياك الدخاني النادر، عمق خشبي مهيب لا يُنسى.', en: 'Smoky sacred guaiac wood imparting profound timbered depth.' }
          };

          const lower = (noteName || '').toLowerCase();
          let desc = currentLang === 'ar' ? 'نوتة عطرية أصيلة تمنح التركيبة توازناً استثنائياً وفوحاناً راقياً.' : 'A natural aromatic nuance enhancing the formula poise and projection.';
          for (const [k, v] of Object.entries(descriptions)) {
            if (lower.includes(k) || (st.ar && st.ar.toLowerCase().includes(k))) {
              desc = currentLang === 'ar' ? v.ar : v.en;
              break;
            }
          }

          inspector.hidden = false;
          inspector.innerHTML = `
            <div class="pni-icon" style="background:${st.color}22; color:${st.color};">•</div>
            <div class="pni-copy">
              <strong><bdi>${escapeHtml(noteName)}</bdi></strong>
              <p>${desc}</p>
            </div>
          `;
        }
      });
    });
  }

  // ── Scent DNA Donut Chart & Progress Bars ─────────────────────
  function renderScentDNA(d, p) {
    const donutSvg = $('#dnaDonutSvg');
    const barsContainer = $('#dnaBarsContainer');
    const mainLabel = $('#dnaMainAccordLabel');
    const t = I18N[currentLang];

    const accords = extractAccords(d, p);

    // Main accord in center
    const primary = accords[0];
    if (mainLabel && primary) {
      mainLabel.textContent = currentLang === 'ar' ? primary.nameAr : primary.nameEn;
    }

    // Percentages distribution based on matched scores
    const totalScore = accords.reduce((sum, a) => sum + a.score, 0);

    // SVG Donut Render
    // Circumference = 2 * PI * 54 ≈ 339.29
    const r = 54;
    const c = 2 * Math.PI * r;
    let accumulatedOffset = 0;

    const circles = accords.map(acc => {
      const share = acc.score / totalScore;
      const strokeLength = share * c;
      const strokeGap = c - strokeLength;

      const circleSvg = `
        <circle cx="80" cy="80" r="${r}" fill="none"
          stroke="${escapeHtml(safeCssColor(acc.color))}"
          stroke-width="17"
          stroke-dasharray="${strokeLength.toFixed(2)} ${strokeGap.toFixed(2)}"
          stroke-dashoffset="${(-accumulatedOffset).toFixed(2)}"
          stroke-linecap="butt"
          style="transition: stroke-dasharray 1s ease" />
      `;
      accumulatedOffset += strokeLength;
      return circleSvg;
    }).join('');

    if (donutSvg) {
      donutSvg.innerHTML = circles;
    }

    // Accords Progress Bars Render (Clean luxury descending bars based on admin selected accords)
    if (barsContainer) {
      const count = accords.length;
      barsContainer.innerHTML = accords.map((acc, i) => {
        const label = currentLang === 'ar' ? acc.nameAr : acc.nameEn;
        const width = count <= 1 ? 92 : Math.round(92 - (i / Math.max(1, count - 1)) * 52);
        return `
          <div class="dna-bar-row">
            <span class="dna-bar-name" title="${escapeHtml(label)}">${escapeHtml(label)}</span>
            <div class="dna-bar-track">
              <div class="dna-bar-fill" style="width: ${width}%; background: ${escapeHtml(safeCssColor(acc.color))}"></div>
            </div>
          </div>
        `;
      }).join('');
    }
  }

  // ── Performance Metrics ──────────────────────────────────────
  function renderPerformance(d, p) {
    const longVal = $('#ppmLongVal');
    const longBars = $('#ppmLongBars');
    const silVal = $('#ppmSilVal');
    const silBars = $('#ppmSilBars');
    const footerAccords = $('#perfAccordsFooter');

    const longRating = Math.min(5, Math.max(1, parseInt(d.longevity) || 4));
    const silRating  = Math.min(5, Math.max(1, parseInt(d.sillage) || 3));

    // Longevity text
    if (longVal) {
      if (longRating >= 5) longVal.textContent = currentLang === 'ar' ? '١٠-١٢ ساعة+' : '10-12hrs+';
      else if (longRating === 4) longVal.textContent = currentLang === 'ar' ? '٨-١٠ ساعات' : '8-10hrs';
      else if (longRating === 3) longVal.textContent = currentLang === 'ar' ? '٦-٨ ساعات' : '6-8hrs';
      else longVal.textContent = currentLang === 'ar' ? '٤-٦ ساعات' : '4-6hrs';
    }

    // Longevity 5-segment indicator
    if (longBars) {
      longBars.innerHTML = Array.from({ length: 5 }, (_, i) => `
        <span class="ppm-segment ${i < longRating ? 'filled' : ''}"></span>
      `).join('');
    }

    // Sillage text
    if (silVal) {
      if (silRating >= 4) silVal.textContent = currentLang === 'ar' ? '٢-٣ ساعات (قوي)' : '2-3hrs (Strong)';
      else if (silRating === 3) silVal.textContent = currentLang === 'ar' ? '١-٢ ساعة (ملحوظ)' : '1-2hrs';
      else silVal.textContent = currentLang === 'ar' ? 'هادئ وقريب' : 'Intimate';
    }

    // Sillage 5-segment indicator
    if (silBars) {
      silBars.innerHTML = Array.from({ length: 5 }, (_, i) => `
        <span class="ppm-segment ${i < silRating ? 'filled' : ''}"></span>
      `).join('');
    }

    // Footer Chips: Accords + Seasons
    if (footerAccords) {
      const rich = extractAccords(d, p);
      const seasons = parseSeasons(d.seasons, d.accords);

      const accordChips = rich.slice(0, 4).map(a => {
        const label = currentLang === 'ar' ? a.nameAr : a.nameEn;
        return `
          <span class="accord-pill">
            <span class="accord-pill-dot" style="background:${escapeHtml(safeCssColor(a.color))}"></span>
            <span>${escapeHtml(label)}</span>
          </span>
        `;
      });

      const seasonChips = seasons.map(s => {
        const label = currentLang === 'ar' ? s.ar : s.en;
        return `
          <span class="accord-pill season-pill" style="opacity: .92">
            <span class="season-pill-icon">${s.icon}</span>
            <span>${escapeHtml(label)}</span>
          </span>
        `;
      });

      footerAccords.innerHTML = [...accordChips, ...seasonChips].join('');
    }
  }

  // ── Luxury Bottle SVG / Photo Render Helper ──────────────────
  function renderBottleMedia(imgUrl, altName) {
    const safeUrl = safeMediaUrl(imgUrl, '');
    if (safeUrl) {
      return `<img src="${escapeHtml(safeUrl)}" class="related-img-photo" alt="${escapeHtml(altName)}" loading="lazy">`;
    }
    // High luxury bespoke bottle silhouette when no photo is uploaded
    return `
      <div class="rel-bottle-svg-wrap">
        <svg viewBox="0 0 160 220" class="rel-bottle-svg" aria-label="${escapeHtml(altName)}">
          <defs>
            <linearGradient id="relBottleGrad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stop-color="#2c3e55" stop-opacity="0.95"/>
              <stop offset="50%" stop-color="#192940" stop-opacity="0.98"/>
              <stop offset="100%" stop-color="#101a28" stop-opacity="1"/>
            </linearGradient>
            <linearGradient id="relGoldGrad" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stop-color="#c59b27"/>
              <stop offset="50%" stop-color="#faecc5"/>
              <stop offset="100%" stop-color="#a87a1c"/>
            </linearGradient>
          </defs>
          <circle cx="80" cy="18" r="9" fill="url(#relGoldGrad)"/>
          <rect x="63" y="18" width="34" height="25" rx="5" fill="url(#relGoldGrad)" stroke="#dfb954" stroke-width="0.8"/>
          <rect x="71" y="43" width="18" height="11" fill="url(#relGoldGrad)"/>
          <rect x="36" y="54" width="88" height="144" rx="18" fill="url(#relBottleGrad)" stroke="rgba(245, 165, 173, 0.4)" stroke-width="1.2"/>
          <rect x="42" y="60" width="76" height="132" rx="12" fill="none" stroke="rgba(255, 255, 255, 0.08)" stroke-width="1"/>
          <path d="M46 66 L46 182" stroke="rgba(255,255,255,0.22)" stroke-width="2.5" stroke-linecap="round"/>
          <rect x="47" y="98" width="66" height="58" rx="6" fill="rgba(255, 255, 255, 0.04)" stroke="url(#relGoldGrad)" stroke-width="0.8"/>
          <text x="80" y="122" font-family="'DM Sans',sans-serif" font-size="9" font-weight="700" fill="#faecc5" text-anchor="middle" letter-spacing="2">ROU7</text>
          <text x="80" y="137" font-family="'IBM Plex Sans Arabic',sans-serif" font-size="8" fill="#f5a5ad" text-anchor="middle">رُوح</text>
          <circle cx="80" cy="146" r="1.5" fill="#c59b27"/>
        </svg>
      </div>
    `;
  }

  // ── Related Fragrances ───────────────────────────────────────
  function renderRelatedFragrances() {
    const grid = $('#relatedGrid');
    if (!grid) return;

    const currentId = currentProduct ? String(currentProduct.id) : '';
    const related = allProducts.filter(p => String(p.id) !== currentId && p.in_stock !== false).slice(0, 4);

    if (!related.length) {
      grid.innerHTML = `<p class="no-results" style="grid-column:1/-1; text-align:center;">${currentLang === 'ar' ? 'مجموعة رُوح الحصرية ستكتمل قريباً' : 'Rou7 collection coming soon'}</p>`;
      return;
    }

    grid.innerHTML = related.map(p => {
      const name = currentLang === 'en' ? (p.latin || p.name) : p.name;
      const sub  = currentLang === 'en' ? '' : (p.latin || '');
      const relPricing = computeProductPrice(p, campaignSettings, 0);
      const relPriceHtml = relPricing.hasDiscount
        ? `<div class="live-price-group"><span class="rel-price" style="color:var(--pink);">${money(relPricing.price)}</span> <del class="live-old-price">${money(relPricing.originalPrice)}</del></div>`
        : `<span class="rel-price">${money(relPricing.price)}</span>`;
      return `
        <article class="related-card">
          <div class="related-img-wrap">
            ${renderBottleMedia(p.image_url, name)}
          </div>
          <div class="related-body">
            <h4>${escapeHtml(name)}</h4>
            ${sub ? `<span class="rel-sub">${escapeHtml(sub)}</span>` : ''}
            ${relPriceHtml}
            <a href="${escapeHtml(productPathFor(p))}" class="btn-view-prod">
              <span>${I18N[currentLang].view_fragrance}</span>
              <span>←</span>
            </a>
          </div>
        </article>
      `;
    }).join('');
  }

  // ── WhatsApp Order Link ──────────────────────────────────────
  function updateWaOrderLink() {
    const waBtn = $('#pdpWaBtn');
    if (!waBtn || !currentProduct) return;
    const pricing = computeProductPrice(currentProduct, campaignSettings, currentSelectedSizeIndex);
    const prodName = currentLang === 'en' ? (currentProduct.latin || currentProduct.name) : currentProduct.name;
    const totalPrice = (pricing.price * currentQty);
    const localizedSize = pricing.selectedSize ? localizeSizeLabel(pricing.selectedSize, currentLang) : '';
    const sizeNote = localizedSize ? (currentLang === 'ar' ? ` (حجم: ${localizedSize})` : ` (Size: ${localizedSize})`) : '';
    const text = currentLang === 'ar'
      ? `مرحباً رُوح، أود طلب عطر "${prodName}"${sizeNote} عدد (${arabicDigits(currentQty)}) عبوة.\nإجمالي العطور: ${money(totalPrice)}\n${DELIVERY_TERMS.ar.fee}`
      : `Hello Rou7, I would like to order "${prodName}"${sizeNote} quantity (${currentQty}).\nFragrances subtotal: ${money(totalPrice)}\n${DELIVERY_TERMS.en.fee}`;
    waBtn.href = `${WHATSAPP_BASE_URL}&text=${encodeURIComponent(text)}`;
  }

  // ── Cart Drawer Management ───────────────────────────────────
  function readCart() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
      cart = window.RoohOrderSecurity ? window.RoohOrderSecurity.sanitizeCartArray(raw) : (Array.isArray(raw) ? raw : []);
    } catch (_) {
      cart = [];
    }
  }

  function saveCart() {
    if (window.RoohOrderSecurity) {
      cart = window.RoohOrderSecurity.sanitizeCartArray(cart);
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cart));
    updateCartUI();
  }

  function resolvePdpCartPrice(item) {
    if (!item) return 0;
    if (item.is_custom_box) {
      const tiers = window.RoohConstants?.GIFT_TIERS || window.RoohOrderSecurity?.DEFAULT_GIFT_TIERS || {};
      const tid = window.RoohOrderSecurity?.resolveGiftTierId(item, tiers) || Number(item.tier_id) || 2;
      return Number(tiers[tid]?.price || 2800);
    }
    const prod = allProducts.find(p => String(p.id) === String(item.id))
      || (currentProduct && String(currentProduct.id) === String(item.id) ? currentProduct : null);
    if (!prod) return Number(item.price || 0);
    const d = unpackProduct(prod);
    let sizeIdx = 0;
    if (item.selectedSize && Array.isArray(d.sizes) && d.sizes.length) {
      const matched = d.sizes.findIndex(s => String(s.size || '').trim().toLowerCase() === String(item.selectedSize).trim().toLowerCase());
      if (matched !== -1) sizeIdx = matched;
    }
    return Number(computeProductPrice(prod, campaignSettings, sizeIdx).price || 0);
  }

  function addToCart(p, qty = 1) {
    if (!p) return;
    const maxPerItem = window.RoohOrderSecurity?.MAX_ITEM_QTY || 50;
    const normalizedQty = Number(qty);
    if (!Number.isInteger(normalizedQty) || normalizedQty < 1 || normalizedQty > maxPerItem) {
      showToast(I18N[currentLang].toast_qty_err);
      return;
    }
    const d = unpackProduct(p);
    const isPreorder = p.in_stock !== false && d.preorder_days > 0 && (d.stock_quantity !== '' && d.stock_quantity !== undefined && parseInt(d.stock_quantity) <= 0);
    const isOutOfStock = !isPreorder && ((p.in_stock === false) || (d.stock_quantity !== '' && d.stock_quantity !== undefined && parseInt(d.stock_quantity) <= 0));
    if (isOutOfStock) {
      showToast(currentLang === 'ar' ? 'عفواً، هذا العطر غير متوفر في المخزون حالياً' : 'Sorry, this fragrance is currently out of stock');
      return;
    }

    readCart();
    const pricing = computeProductPrice(p, campaignSettings, currentSelectedSizeIndex);
    const chosenSize = pricing.selectedSize || null;
    const existing = cart.find(item => String(item.id) === String(p.id) && (item.selectedSize || null) === chosenSize);
    const currentQtyInCart = existing ? existing.qty : 0;
    if (currentQtyInCart + normalizedQty > maxPerItem) {
      showToast(I18N[currentLang].toast_qty_err);
      return;
    }
    if (!(p.in_stock !== false && d.preorder_days > 0) && d.stock_quantity !== '' && d.stock_quantity !== undefined && d.stock_quantity !== null) {
      const maxStock = parseInt(d.stock_quantity) || 0;
      if (currentQtyInCart + normalizedQty > maxStock) {
        showToast(currentLang === 'ar' ? `عفواً، أقصى كمية متاحة في المخزون هي ${arabicDigits(maxStock)} قطعة فقط` : `Sorry, only ${maxStock} items available in stock`);
        return;
      }
    }

    if (existing) {
      existing.qty += normalizedQty;
      existing.selectedSize = chosenSize;
    } else {
      cart.push({
        id: String(p.id),
        name: p.name,
        latin: p.latin || '',
        image_url: p.image_url || '',
        qty: normalizedQty,
        selectedSize: chosenSize
      });
    }
    saveCart();
    openCartDrawer(true);
    showToast(I18N[currentLang].toast_added);

    // Track add to cart event
    window.RoohAnalytics?.trackAddToCart?.(String(p.id), p.name, pricing.price, normalizedQty);
    const metaName = currentLang === 'en' ? (p.latin || p.name) : p.name;
    window.RoohMeta?.trackAddToCart?.({
      id: metaContentId(p, chosenSize),
      name: metaName,
      category: p.category || '',
      price: pricing.price,
      qty: normalizedQty,
    });
  }

  function updateCartUI() {
    readCart();
    const totalCount = cart.reduce((sum, item) => sum + item.qty, 0);
    const totalPrice = cart.reduce((sum, item) => sum + item.qty * resolvePdpCartPrice(item), 0);

    const cartCount = $('#cartCount');
    const drawerCount = $('#cartDrawerCount');
    const cartItems = $('#cartItems');
    const cartEmpty = $('#cartEmpty');
    const cartSummary = $('#cartSummary');
    const cartTotal = $('#cartTotal');

    if (cartCount) cartCount.textContent = currentLang === 'ar' ? arabicDigits(totalCount) : totalCount;
    if (drawerCount) drawerCount.textContent = `(${currentLang === 'ar' ? arabicDigits(totalCount) : totalCount})`;

    if (!cart.length) {
      if (cartEmpty) cartEmpty.classList.add('show');
      if (cartSummary) cartSummary.style.display = 'none';
      if (cartItems) cartItems.innerHTML = '';
      return;
    }

    if (cartEmpty) cartEmpty.classList.remove('show');
    // Block, not flex: total, button and note stack like the home page cart
    if (cartSummary) cartSummary.style.display = 'block';
    if (cartTotal) cartTotal.textContent = money(totalPrice);

    if (cartItems) {
      cartItems.innerHTML = cart.map((item, idx) => {
        const title = currentLang === 'en' ? (item.latin || item.name) : item.name;
        return `
          <div class="cart-row">
            <div class="cart-thumb">${safeMediaUrl(item.image_url, '') ? `<img src="${escapeHtml(safeMediaUrl(item.image_url, ''))}" alt="" loading="lazy">` : ''}</div>
            <div>
              <h3>${escapeHtml(title)}</h3>
              ${item.selectedSize ? `<div class="cart-item-size-wrap"><span class="cart-item-size-badge">${escapeHtml(localizeSizeLabel(item.selectedSize, currentLang))}</span></div>` : ''}
              <p>${money(resolvePdpCartPrice(item))}</p>
              <div class="qty">
                <button type="button" data-cart-idx="${idx}" data-qty-change="${escapeHtml(item.id)}" data-step="-1" aria-label="تقليل">−</button>
                <span>${currentLang === 'ar' ? arabicDigits(item.qty) : item.qty}</span>
                <button type="button" data-cart-idx="${idx}" data-qty-change="${escapeHtml(item.id)}" data-step="1" aria-label="زيادة">+</button>
              </div>
            </div>
            <button type="button" class="remove-item" data-cart-rm="${idx}" data-remove="${escapeHtml(item.id)}" aria-label="حذف ${escapeHtml(title)}">×</button>
          </div>
        `;
      }).join('');
    }
  }

  function openCartDrawer(isOpen) {
    const drawer = $('#cartDrawer');
    const overlay = $('#overlay');
    if (drawer) drawer.classList.toggle('open', isOpen);
    if (overlay) overlay.classList.toggle('open', isOpen);
    document.body.style.overflow = isOpen ? 'hidden' : '';
  }

  // ── Language & Theme Setup ───────────────────────────────────
  function setLanguage(lang) {
    currentLang = lang;
    if (!productLayoutPreview) localStorage.setItem(LANG_KEY, lang);
    document.documentElement.lang = lang;
    document.documentElement.dir  = lang === 'ar' ? 'rtl' : 'ltr';
    window.RoohStoreNavigation?.setLanguage(lang);

    const langText = $('#langText');
    if (langText) langText.textContent = lang === 'ar' ? 'EN' : 'عربي';

    const t = I18N[lang];
    $$('[data-i18n]').forEach(el => {
      const key = el.dataset.i18n;
      if (key === 'announcement' && campaignSettings && campaignSettings.top_bar && campaignSettings.top_bar_active !== false) {
        el.textContent = campaignSettings.top_bar;
        return;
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

    // Re-render product details with new language
    if (currentProduct) {
      renderProductDetails(currentProduct);
    }
    if (!currentProduct) {
      productLayout?.apply(campaignSettings, currentLang, productLayoutPreview);
      renderProductState($('[data-product-state]').dataset.productState);
    }
    updateCartUI();
  }

  function setTheme() {
    document.body.classList.add('light');
    try { localStorage.setItem(THEME_KEY, 'light'); } catch (_) {}
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = '#DCE1DE';
    $$('.brand-logo').forEach(img => {
      img.src = 'assets/branding/logo.webp';
    });
  }

  // ── Init & Event Listeners ───────────────────────────────────
  async function init() {
    // 1. Language & Theme
    setLanguage(currentLang);
    setTheme();

    // 1.1 Load top announcement bar settings
    function applyAnnouncements(data) {
      if (!data) return;
      campaignSettings = data;
      const topBar = document.querySelector('.announcement');
      if (topBar) {
        if (data.top_bar_active === false || !String(data.top_bar || '').trim()) {
          topBar.style.display = 'none';
        } else {
          topBar.style.display = '';
          const textEl = topBar.querySelector('[data-i18n="announcement"]');
          if (textEl && data.top_bar) {
            textEl.textContent = data.top_bar;
          }
        }
      }
      if (currentProduct) renderProductDetails(currentProduct);
    }
    try {
      const stored = localStorage.getItem('rooh-announcements') || localStorage.getItem('rooh-campaign-settings');
      if (stored) applyAnnouncements(JSON.parse(stored));
    } catch (_) {}
    async function loadAnnouncements() {
      const data = await window.RoohPrivacy?.fetchPublicConfig(SUPABASE_URL, SUPABASE_ANON, '__system_announcements__');
      if (data && typeof data === 'object' && JSON.stringify(data) !== JSON.stringify(campaignSettings)) {
        try { localStorage.setItem('rooh-announcements', JSON.stringify(data)); } catch (_) {}
        applyAnnouncements(data);
      }
    }

    async function loadBrands() {
      const data = await window.RoohPrivacy?.fetchPublicConfig(SUPABASE_URL, SUPABASE_ANON, '__system_brands__');
      if (Array.isArray(data) && JSON.stringify(data) !== JSON.stringify(brands)) {
        brands = data;
        try { localStorage.setItem('rooh-cached-brands', JSON.stringify(data)); } catch (_) {}
        if (currentProduct) renderProductDetails(currentProduct);
      }
    }

    const announcementsReady = loadAnnouncements().catch(() => {});
    loadBrands().catch(() => {});

    // /perfume/<slug> (or <id>), or an old product.html link with ?id=<id>.
    const targetKey = window.RoohUtils?.productSlugFromPath?.(window.location.pathname)
      || new URLSearchParams(window.location.search).get('id');
    // Show the perfume's clean address, keeping any other query (utm, fbclid...) and the hash.
    function showCleanAddress(product) {
      try {
        const url = new URL(window.location.href);
        const path = productPathFor(product);
        if (url.pathname === path && !url.searchParams.has('id')) return;
        url.pathname = path;
        url.searchParams.delete('id');
        history.replaceState(history.state, '', url);
      } catch (_) { /* the address stays as it is */ }
    }
    async function loadProductCatalog() {
      if (!targetKey) {
        renderProductState('missing');
        return;
      }
      try {
        allProducts = await window.RoohPrivacy.fetchPublicCatalog(SUPABASE_URL, SUPABASE_ANON, { inStockOnly: false });
        try {
          localStorage.setItem(CACHE_KEY, JSON.stringify(allProducts.filter(p => p.in_stock !== false)));
        } catch (_) {}
        const match = window.RoohUtils?.findProductBySlug
          ? window.RoohUtils.findProductBySlug(allProducts, targetKey)
          : allProducts.find(p => String(p.id) === targetKey);
        if (match) {
          showCleanAddress(match);
          let announcementsWaitTimer;
          await Promise.race([
            announcementsReady,
            new Promise(resolve => { announcementsWaitTimer = setTimeout(resolve, 1200); }),
          ]);
          clearTimeout(announcementsWaitTimer);
          if (JSON.stringify(match) !== JSON.stringify(currentProduct)) {
            const chosenSize = currentProduct && unpackProduct(currentProduct).sizes[currentSelectedSizeIndex]?.size;
            currentSelectedSizeIndex = Math.max(0, unpackProduct(match).sizes.findIndex(size => size.size === chosenSize));
            renderProductDetails(match);
          }
          renderProductState('ready');
        } else {
          currentProduct = null;
          renderProductState('missing');
        }
        updateCartUI();
      } catch (err) {
        console.warn('Could not load the product catalog:', err);
        if (!currentProduct) renderProductState('error');
      }
    }
    await loadProductCatalog();
    window.RoohPrivacy?.watchPublicUpdates?.({ catalog: loadProductCatalog, announcements: loadAnnouncements, brands: loadBrands });

    // 5. Quantity selector
    $('#qtyMinus')?.addEventListener('click', () => {
      if (currentQty > 1) {
        currentQty--;
        $('#qtyDisplay').textContent = currentLang === 'ar' ? arabicDigits(currentQty) : currentQty;
        updateWaOrderLink();
      }
    });

    $('#qtyPlus')?.addEventListener('click', () => {
      const maxPerItem = window.RoohOrderSecurity?.MAX_ITEM_QTY || 50;
      if (currentQty >= maxPerItem) {
        showToast(I18N[currentLang].toast_qty_err);
        return;
      }
      if (currentProduct) {
        const d = unpackProduct(currentProduct);
        if (d.stock_quantity !== '' && d.stock_quantity !== undefined && d.stock_quantity !== null) {
          const maxStock = parseInt(d.stock_quantity) || 0;
          if (currentQty >= maxStock) {
            showToast(currentLang === 'ar' ? `أقصى كمية متاحة في المخزون هي ${arabicDigits(maxStock)} قطعة` : `Maximum available quantity is ${maxStock}`);
            return;
          }
        }
      }
      currentQty++;
      $('#qtyDisplay').textContent = currentLang === 'ar' ? arabicDigits(currentQty) : currentQty;
      updateWaOrderLink();
    });

    // 5.1 Multi-Size Options click
    safeOn('#pdpSizeOptions', 'click', e => {
      const btn = e.target.closest('.pdp-size-btn');
      if (!btn || !currentProduct) return;
      const idx = parseInt(btn.dataset.sizeIdx);
      if (isNaN(idx)) return;
      currentSelectedSizeIndex = idx;
      $$('.pdp-size-btn', $('#pdpSizeOptions')).forEach((b, i) => {
        const isAct = i === idx;
        b.classList.toggle('active', isAct);
        b.setAttribute('aria-checked', isAct);
      });
      updatePdpPricing();
    });

    // 5.2 A box piece bought alone: added as its own size, then the page goes back to the whole box.
    document.addEventListener('click', e => {
      const btn = e.target.closest('[data-piece-idx]');
      if (!btn || !currentProduct) return;
      const keep = currentSelectedSizeIndex;
      currentSelectedSizeIndex = Number(btn.dataset.pieceIdx);
      addToCart(currentProduct, 1);
      currentSelectedSizeIndex = keep;
    });

    // 6. Add to Bag button
    $('#pdpAddBagBtn')?.addEventListener('click', () => {
      if (currentProduct) {
        addToCart(currentProduct, currentQty);
      }
    });

    // 7. Cart Drawer Toggles
    $('#cartToggle')?.addEventListener('click', () => openCartDrawer(true));
    $('#cartClose')?.addEventListener('click', () => openCartDrawer(false));
    $('#overlay')?.addEventListener('click', () => openCartDrawer(false));

    function canStepCartItem(item, step) {
      if (!item || step <= 0) return true;
      const maxPerItem = window.RoohOrderSecurity?.MAX_ITEM_QTY || 50;
      if (Number(item.qty) + step > maxPerItem) {
        showToast(I18N[currentLang].toast_qty_err);
        return false;
      }
      const prod = allProducts.find(p => String(p.id) === String(item.id));
      if (prod) {
        const d = unpackProduct(prod);
        if (d.stock_quantity !== '' && d.stock_quantity !== undefined && d.stock_quantity !== null) {
          const maxStock = parseInt(d.stock_quantity) || 0;
          if (item.qty + step > maxStock) {
            showToast(currentLang === 'ar' ? `عفواً، أقصى كمية متاحة في المخزون هي ${arabicDigits(maxStock)} قطعة` : `Sorry, only ${maxStock} items available in stock`);
            return false;
          }
        }
      }
      return true;
    }

    // Cart Items Event Delegation (+, -, remove)
    $('#cartItems')?.addEventListener('click', e => {
      const idxBtn = e.target.closest('[data-cart-idx]');
      const rmIdxBtn = e.target.closest('[data-cart-rm]');
      const stepBtn = e.target.closest('[data-qty-change]');
      const rmBtn   = e.target.closest('[data-remove]');

      if (idxBtn) {
        const idx = parseInt(idxBtn.dataset.cartIdx);
        const step = parseInt(idxBtn.dataset.step) || 0;
        const item = cart[idx];
        if (item && canStepCartItem(item, step)) {
          item.qty += step;
          if (item.qty <= 0) cart.splice(idx, 1);
          saveCart();
        }
        return;
      }

      if (rmIdxBtn) {
        const idx = parseInt(rmIdxBtn.dataset.cartRm);
        if (!isNaN(idx) && cart[idx]) {
          cart.splice(idx, 1);
          saveCart();
        }
        return;
      }

      if (stepBtn) {
        const id = stepBtn.dataset.qtyChange;
        const step = parseInt(stepBtn.dataset.step) || 0;
        const item = cart.find(i => String(i.id) === String(id));
        if (item && canStepCartItem(item, step)) {
          item.qty += step;
          if (item.qty <= 0) cart = cart.filter(i => String(i.id) !== String(id));
          saveCart();
        }
      }

      if (rmBtn) {
        const id = rmBtn.dataset.remove;
        cart = cart.filter(i => String(i.id) !== String(id));
        saveCart();
      }
    });

    // Continue to the storefront delivery page.
    $('#checkoutBtn')?.addEventListener('click', () => {
      if (cart.length) {
        window.RoohMeta?.markCheckoutTransition?.({
          items: cart.map(item => ({ ...item, price: resolvePdpCartPrice(item) })),
        });
      }
      const checkout = productLayout?.href('checkout') || '/checkout';
      location.assign(productLayout?.previewHref(checkout, productLayoutPreview) || checkout);
    });

    $('#productHeaderSearch')?.addEventListener('submit', () => {
      const q = $('#productHeaderSearch')?.elements?.q?.value?.trim?.() || '';
      if (q.length >= 2) window.RoohMeta?.trackSearch?.(q);
    }, true);

    // 8. Theme & Lang toggles
    $('#langToggle')?.addEventListener('click', () => {
      setLanguage(currentLang === 'ar' ? 'en' : 'ar');
    });
    $('#mobileLangToggle')?.addEventListener('click', () => {
      setLanguage(currentLang === 'ar' ? 'en' : 'ar');
      window.RoohStoreNavigation?.closeMenu();
    });

    $('#themeToggle')?.addEventListener('click', () => {
      const isLight = document.body.classList.contains('light');
      setTheme(!isLight);
    });

    // 9. Floating WhatsApp tooltip & link
    const waFloat = $('#whatsappFloat');
    if (waFloat) {
      waFloat.href = `${WHATSAPP_BASE_URL}&text=${encodeURIComponent(I18N[currentLang].wa_inquiry_msg)}`;
    }

    // 10. Hide Loader
    const loader = $('#loader');
    if (loader) {
      setTimeout(() => loader.classList.add('done'), 200);
    }

    // 11. Sticky Mobile Buy Bar
    initStickyMobileBar();

    // 12. Interactive 3D Bottle Parallax
    initBottleParallax();
  }

  function initStickyMobileBar() {
    const stickyBar = $('#stickyMobileBar');
    const mainBuyBtn = $('#pdpAddBagBtn');
    if (!stickyBar || !mainBuyBtn) return;

    // Show the bar whenever the main add-to-cart button is off screen (above or below),
    // so shoppers on mobile always have a buy button in reach.
    // Measured on scroll and resize (not IntersectionObserver, which some embedded browsers never fire).
    const footer = document.querySelector('footer');
    const onScreen = el => {
      if (!el) return false;
      const rect = el.getBoundingClientRect();
      return rect.bottom > 0 && rect.top < window.innerHeight;
    };
    const sync = () => {
      const ready = currentProduct && $('[data-product-state]')?.dataset.productState === 'ready';
      const show = Boolean(ready && !onScreen(mainBuyBtn) && !onScreen(footer));
      stickyBar.classList.toggle('show', show);
      document.documentElement.classList.toggle('has-sticky-buy', show);
    };
    let queued = false;
    const queue = () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; sync(); });
      setTimeout(() => { if (queued) { queued = false; sync(); } }, 120);
    };
    window.addEventListener('scroll', queue, { passive: true });
    window.addEventListener('resize', queue, { passive: true });
    window.addEventListener('load', queue);
    stickyBar.syncVisibility = sync;

    $('#smAddBtn')?.addEventListener('click', () => {
      if (currentProduct) {
        addToCart(currentProduct, currentQty || 1);
      }
    });
  }

  function initBottleParallax() {
    const stage = document.querySelector('.prod-visual-stage');
    const frame = $('#prodBottleFrame');
    if (!stage || !frame) return;

    stage.addEventListener('mousemove', e => {
      const rect = stage.getBoundingClientRect();
      const x = (e.clientX - rect.left) / rect.width - 0.5;
      const y = (e.clientY - rect.top) / rect.height - 0.5;
      frame.style.transform = `perspective(1000px) rotateY(${x * 12}deg) rotateX(${-y * 12}deg) scale(1.02)`;
    });

    stage.addEventListener('mouseleave', () => {
      frame.style.transform = 'perspective(1000px) rotateY(0deg) rotateX(0deg) scale(1)';
    });
  }

  document.addEventListener('DOMContentLoaded', init);
})();
