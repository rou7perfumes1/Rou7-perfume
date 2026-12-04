(() => {
  'use strict';

  const copy = {
    ar: {
      heading: 'شحن بوسطة', open: 'تجهيز شحنة', send: 'إرسال الشحنة إلى بوسطة', loading: 'جاري الاتصال ببوسطة…',
      city: 'المحافظة في بوسطة', district: 'المنطقة', select: 'اختار', package: 'حجم الطرد',
      small: 'صغير', medium: 'متوسط', large: 'كبير', payment: 'حالة الدفع', cod: 'دفع عند الاستلام', prepaid: 'مدفوع بالكامل',
      shipping: 'الشحن المتفق عليه (ج.م)', collection: 'مبلغ التحصيل عند التسليم', tracking: 'رقم التتبع',
      track: 'تتبع على موقع بوسطة', egp: 'ج.م', confirmed: 'أكّد الطلب أولًا عشان تجهز الشحنة.',
      connected: 'تم الاتصال بحساب بوسطة والتحقق من وجود موقع استلام.',
      autoOn: 'الشحن التلقائي شغال من صفحة العميل.',
      autoOff: 'الشحن التلقائي متوقف.',
      autoPending: 'الطلب اتسجّل بتسعيرة بوسطة ولسه محتاج تجهيز الشحنة.',
      enableAuto: 'فعّل الشحن التلقائي',
      disableAuto: 'أوقف الشحن التلقائي',
      CHECKOUT_SHIPPING_UNAVAILABLE: 'تعذّر تحديث إعداد الشحن التلقائي.',
      review: 'راجع الشحنة في حساب بوسطة بمرجع الطلب قبل إعادة الإرسال.',
      BOSTA_NOT_CONFIGURED: 'الربط محتاج تفعيل مفتاح بوسطة على الخادم.',
      BOSTA_KEY_REJECTED: 'بوسطة رفضت المفتاح. راجع إن المفتاح شغال وصلاحيته قراءة وكتابة.',
      BOSTA_PICKUP_REQUIRED: 'راجع إعدادات موقع استلام الشحنات في حساب بوسطة.',
      BOSTA_REJECTED: 'بوسطة رفضت الشحنة ولم تحدد الحقل في ردّها.',
      BOSTA_PACKAGE_REJECTED: 'بوسطة رفضت بيانات الطرد. راجع الحجم المحدد.',
      BOSTA_COD_REJECTED: 'بوسطة رفضت مبلغ التحصيل. راجع حالة الدفع ومبلغ التحصيل.',
      quote: 'احسب تكلفة بوسطة',
      quotedFee: 'تقدير رسوم بوسطة شامل الضريبة',
      BOSTA_QUOTE_UNAVAILABLE: 'تعذّر جلب تقدير رسوم الشحن من بوسطة.',
      rejectionCode: 'كود بوسطة',
      INVALID_ORDER: 'راجع الاسم ورقم الموبايل المصري والعنوان ومحتويات الطلب.',
      INVALID_COD: 'راجع مبلغ التحصيل. الحد الأقصى عند بوسطة ٣٠٬٠٠٠ ج.م.',
      INVALID_DESTINATION: 'المنطقة غير متاحة للتوصيل. اختار منطقة من القائمة.',
      ORDER_CHANGED: 'حالة الطلب اتغيّرت. حدّث الطلبات وافتح الفاتورة من جديد.',
      SHIPPING_STORE_UNAVAILABLE: 'تعذّر تسجيل الشحنة في قاعدة الطلبات.',
      ADMIN_REQUIRED: 'سجّل دخول لوحة الأدمن بالتحقق بخطوتين.',
      fallback: 'تعذّر تنفيذ الطلب. جرّب تحديث الصفحة.',
    },
    en: {
      heading: 'Bosta shipping', open: 'Prepare shipment', send: 'Send shipment to Bosta', loading: 'Connecting to Bosta…',
      city: 'Bosta governorate', district: 'District', select: 'Choose', package: 'Parcel size',
      small: 'Small', medium: 'Medium', large: 'Large', payment: 'Payment status', cod: 'Cash on delivery', prepaid: 'Paid in full',
      shipping: 'Agreed shipping fee (EGP)', collection: 'Amount to collect on delivery', tracking: 'Tracking number',
      track: 'Track on Bosta', egp: 'EGP', confirmed: 'Confirm the order to prepare its shipment.',
      connected: 'Bosta is connected and a pickup location is available.',
      autoOn: 'Automatic Bosta shipping is enabled at checkout.',
      autoOff: 'Automatic Bosta shipping is disabled.',
      autoPending: 'This order has a Bosta quote and still needs its shipment prepared.',
      enableAuto: 'Enable automatic shipping',
      disableAuto: 'Disable automatic shipping',
      CHECKOUT_SHIPPING_UNAVAILABLE: 'Could not update automatic shipping.',
      review: 'Check the shipment in Bosta by the order reference before resending.',
      BOSTA_NOT_CONFIGURED: 'A Bosta API key needs to be configured on the server.',
      BOSTA_KEY_REJECTED: 'Bosta rejected the key. Check that it is active and has read/write access.',
      BOSTA_PICKUP_REQUIRED: 'Check the pickup location in your Bosta account.',
      BOSTA_REJECTED: 'Bosta rejected the shipment without identifying the field.',
      BOSTA_PACKAGE_REJECTED: 'Bosta rejected the parcel details. Check the selected size.',
      BOSTA_COD_REJECTED: 'Bosta rejected the collection amount. Check the payment status and amount.',
      quote: 'Get Bosta estimate',
      quotedFee: 'Estimated Bosta fee including VAT',
      BOSTA_QUOTE_UNAVAILABLE: 'Could not get a shipping estimate from Bosta.',
      rejectionCode: 'Bosta code',
      INVALID_ORDER: 'Check the customer name, Egyptian mobile number, address and order items.',
      INVALID_COD: 'Check the collection amount. Bosta’s maximum is EGP 30,000.',
      INVALID_DESTINATION: 'Bosta cannot deliver to this district. Choose a supported district.',
      ORDER_CHANGED: 'The order has changed. Refresh orders and reopen the invoice.',
      SHIPPING_STORE_UNAVAILABLE: 'The shipment could not be saved to the order database.',
      ADMIN_REQUIRED: 'Sign into the admin dashboard with two-step verification.',
      fallback: 'The request could not be completed. Refresh the page and try again.',
    },
  };

  function createPanel({ panel, getAdminHeaders, onUpdate, connectionButton, autoButton, connectionFeedback, getLanguage }) {
    let revision = 0;

    async function request(fields) {
      const headers = await getAdminHeaders();
      const response = await fetch('/api/bosta', {
        method: 'POST', cache: 'no-store',
        headers: { Authorization: headers.Authorization, 'Content-Type': 'application/json' },
        body: JSON.stringify(fields),
      });
      const result = await response.json();
      if (!response.ok) {
        const error = new Error(result.code);
        error.code = result.code;
        error.providerCode = result.providerCode;
        error.shipment = result.shipment;
        throw error;
      }
      return result;
    }

    connectionButton?.addEventListener('click', async () => {
      const t = copy[getLanguage()] || copy.ar;
      connectionButton.disabled = true;
      connectionFeedback.hidden = false;
      connectionFeedback.classList.remove('error');
      connectionFeedback.textContent = t.loading;
      try {
        await request({ action: 'connection' });
        connectionFeedback.textContent = t.connected;
      } catch (error) {
        connectionFeedback.classList.add('error');
        connectionFeedback.textContent = t[error.code] || t.fallback;
      } finally {
        connectionButton.disabled = false;
      }
    });

    let autoEnabled;
    autoButton?.addEventListener('click', async () => {
      const t = copy[getLanguage()] || copy.ar;
      autoButton.disabled = true;
      connectionFeedback.hidden = false;
      connectionFeedback.classList.remove('error');
      connectionFeedback.textContent = t.loading;
      try {
        const setting = typeof autoEnabled === 'boolean' ? { enabled: !autoEnabled } : {};
        const result = await request({ action: 'checkout-settings', ...setting });
        autoEnabled = result.enabled;
        autoButton.textContent = autoEnabled ? t.disableAuto : t.enableAuto;
        connectionFeedback.textContent = autoEnabled ? t.autoOn : t.autoOff;
      } catch (error) {
        connectionFeedback.classList.add('error');
        connectionFeedback.textContent = t[error.code] || t.fallback;
      } finally {
        autoButton.disabled = false;
      }
    });

    return function show(order, lang) {
      if (!panel) return;
      const current = ++revision;
      const t = copy[lang] || copy.ar;
      const numberFormat = new Intl.NumberFormat(lang === 'en' ? 'en-EG' : 'ar-EG', { maximumFractionDigits: 2 });
      const placeholder = `<option value="">${t.select}</option>`;
      panel.innerHTML = `<h3>${t.heading}</h3><div data-bosta-content></div><p role="status" data-bosta-feedback hidden></p>`;
      const content = panel.querySelector('[data-bosta-content]');
      const feedback = panel.querySelector('[data-bosta-feedback]');
      const message = text => { feedback.hidden = !text; feedback.textContent = text; };

      function showShipment({ state, trackingNumber, reference }) {
        const detail = document.createElement('p');
        const number = document.createElement('bdi');
        number.textContent = trackingNumber || reference;
        detail.append(trackingNumber ? t.tracking + ' ' : '', number);
        const link = document.createElement('a');
        link.href = 'https://bosta.co/ar-eg/tracking-shipments';
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.textContent = t.track;
        content.replaceChildren(detail);
        if (trackingNumber) content.append(link);
        message(state === 'created' ? '' : t.review);
      }

      if (order.bosta_state) {
        showShipment({ state: order.bosta_state, trackingNumber: order.bosta_tracking_number, reference: order.order_number });
        return;
      }
      if (order.status !== 'confirmed') {
        message(t.confirmed);
        return;
      }

      const open = document.createElement('button');
      open.type = 'button';
      open.className = 'button button-outline';
      open.textContent = t.open;
      content.replaceChildren(open);
      if (order.bosta_checkout_fee != null) message(t.autoPending);
      open.addEventListener('click', async () => {
        open.disabled = true;
        message(t.loading);
        try {
          const { cities } = await request({ action: 'cities' });
          if (current !== revision) return;
          message('');
          renderForm(cities);
        } catch (error) {
          if (current === revision) message(t[error.code] || t.fallback);
          open.disabled = false;
        }
      });

      function renderForm(cities) {
        content.innerHTML = `<form class="bosta-order-form">
          <label>${t.city}<select name="cityId" required>${placeholder}</select></label>
          <label>${t.district}<select name="districtId" required disabled>${placeholder}</select></label>
          <label>${t.package}<select name="packageType" required>${placeholder}<option value="SMALL">${t.small}</option><option value="MEDIUM">${t.medium}</option><option value="LARGE">${t.large}</option></select></label>
          <label>${t.payment}<select name="payment" required>${placeholder}<option value="cod">${t.cod}</option><option value="prepaid">${t.prepaid}</option></select></label>
          <label data-bosta-fee hidden>${t.shipping}<input name="shipping" type="number" min="0" max="30000" step="0.01" disabled></label>
          <output></output>
          <button class="button button-outline" type="button" data-bosta-quote>${t.quote}</button>
          <button class="button button-primary" type="submit">${t.send}</button>
          <p role="status" data-bosta-quote-result hidden></p>
        </form>`;
        const form = content.querySelector('form');
        const city = form.elements.cityId;
        const district = form.elements.districtId;
        const payment = form.elements.payment;
        const shipping = form.elements.shipping;
        if (order.bosta_checkout_fee != null) shipping.value = String(order.bosta_checkout_fee);
        const send = form.querySelector('[type="submit"]');
        const quote = form.querySelector('[data-bosta-quote]');
        const quoteResult = form.querySelector('[data-bosta-quote-result]');
        function showQuote(text) {
          quoteResult.textContent = text;
          quoteResult.hidden = !text;
        }
        const fill = (select, items) => {
          select.innerHTML = placeholder;
          for (const item of items) select.add(new Option(lang === 'en' ? item.name : item.nameAr, item.id));
        };
        fill(city, cities);
        let districtRequest = 0;
        let sending = false;
        const [savedCity, savedDistrict] = String(order.address || '').split('، ', 2);
        const findLocation = (locations, name) => {
          const matches = locations.filter(location => location.nameAr === name || location.name === name);
          return matches.length === 1 ? matches[0].id : '';
        };
        async function loadDistricts(selectedDistrict = '') {
          const requestVersion = ++districtRequest;
          district.disabled = true;
          district.innerHTML = placeholder;
          if (!city.value) {
            message('');
            return;
          }
          message(t.loading);
          try {
            const { districts } = await request({ action: 'districts', cityId: city.value });
            if (revision !== current || requestVersion !== districtRequest) return;
            fill(district, districts);
            district.disabled = false;
            district.value = findLocation(districts, selectedDistrict);
            message('');
          } catch (error) {
            if (revision === current && requestVersion === districtRequest) message(t[error.code] || t.fallback);
          }
        }
        city.addEventListener('change', () => loadDistricts());
        if (savedDistrict) {
          city.value = findLocation(cities, savedCity);
          if (city.value) loadDistricts(savedDistrict);
        }

        function updateCollection() {
          const cash = payment.value === 'cod';
          form.querySelector('[data-bosta-fee]').hidden = !cash;
          shipping.disabled = !cash;
          shipping.required = cash;
          const amount = cash && shipping.value !== '' ? Number(order.total) + Number(shipping.value) : (payment.value === 'prepaid' ? 0 : null);
          form.querySelector('output').textContent = amount == null ? '' : `${t.collection} ${numberFormat.format(amount)} ${t.egp}`;
        }
        payment.addEventListener('change', updateCollection);
        shipping.addEventListener('input', updateCollection);
        if (order.bosta_checkout_fee != null) {
          payment.value = 'cod';
          updateCollection();
        }
        form.addEventListener('change', () => showQuote(''));
        shipping.addEventListener('input', () => showQuote(''));
        quote.addEventListener('click', async () => {
          if (sending || district.disabled || !form.reportValidity()) return;
          const fields = Object.fromEntries(new FormData(form));
          quote.disabled = true;
          showQuote(t.loading);
          try {
            const { fee } = await request({ ...fields, action: 'quote', orderId: order.id });
            const latest = new FormData(form);
            if (revision === current && Object.entries(fields).every(([field, value]) => latest.get(field) === value)) {
              showQuote(`${t.quotedFee} ${numberFormat.format(fee)} ${t.egp}`);
            }
          } catch (error) {
            if (revision === current && !quoteResult.hidden) showQuote(t[error.code] || t.fallback);
          } finally {
            quote.disabled = false;
          }
        });
        form.addEventListener('submit', async event => {
          event.preventDefault();
          if (sending || district.disabled || !form.reportValidity()) return;
          sending = true;
          send.disabled = true;
          message(t.loading);
          try {
            const fields = Object.fromEntries(new FormData(form));
            const { shipment } = await request({ ...fields, action: 'create', orderId: order.id });
            if (revision === current) showShipment(shipment);
            onUpdate();
          } catch (error) {
            if (error.code === 'SHIPMENT_REVIEW' || error.code === 'ORDER_CHANGED') {
              if (revision === current) showShipment(error.shipment || { state: 'needs_review', reference: order.order_number });
              onUpdate();
              return;
            }
            if (revision === current) {
              const detail = t[error.code] || t.fallback;
              message(error.providerCode ? `${detail} (${t.rejectionCode} ${numberFormat.format(error.providerCode)})` : detail);
            }
            send.disabled = false;
            sending = false;
          }
        });
      }
    };
  }

  window.Rou7BostaAdmin = { createPanel };
})();
