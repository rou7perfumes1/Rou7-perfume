// ============================================================================
// ROU7 PERFUME — Order Security, Validation & RPC Helpers (order-security.js)
// Closes IDOR, price/quantity tampering, predictable order IDs, and client stock writes.
// ============================================================================
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root && typeof root === 'object') {
    root.RoohOrderSecurity = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const MAX_ITEM_QTY = 50;
  const MAX_CART_LINES = 25;
  const DEFAULT_GIFT_TIERS = {
    2: { id: 2, price: 2800, max: 2 },
    3: { id: 3, price: 3900, max: 3 },
    4: { id: 4, price: 4900, max: 4 },
  };

  function createValidationError(code, message) {
    const err = new Error(message || code);
    err.code = code;
    return err;
  }

  /**
   * Validates that an order line quantity is a positive integer within safe bounds (1..50).
   */
  function isValidQuantity(qty, max = MAX_ITEM_QTY) {
    if (typeof qty === 'boolean' || qty === null || qty === undefined || qty === '') return false;
    const num = Number(qty);
    return Number.isInteger(num) && num >= 1 && num <= max;
  }

  /**
   * Strips tampered/invalid items and ignores untrusted customPrice overrides in localStorage carts.
   */
  function sanitizeCartArray(rawCart, maxQty = MAX_ITEM_QTY) {
    if (!Array.isArray(rawCart)) return [];
    const cleaned = [];
    for (const row of rawCart) {
      if (!row || typeof row !== 'object') continue;
      if (!isValidQuantity(row.qty, maxQty)) continue;
      const qty = Number(row.qty);
      if (row.is_custom_box) {
        const tierId = Number(row.tier_id || (Array.isArray(row.perfume_ids) ? row.perfume_ids.length : 0));
        cleaned.push({
          id: String(row.id || `custom_box_${cleaned.length + 1}`),
          is_custom_box: true,
          tier_id: [2, 3, 4].includes(tierId) ? tierId : null,
          name: typeof row.name === 'string' ? row.name : '',
          latin: typeof row.latin === 'string' ? row.latin : '',
          qty,
          perfume_ids: Array.isArray(row.perfume_ids) ? row.perfume_ids.map(String).filter(Boolean).slice(0, 6) : [],
          box_items: Array.isArray(row.box_items) ? row.box_items.map(String).slice(0, 6) : [],
          card_message: typeof row.card_message === 'string' ? row.card_message.slice(0, 300) : '',
        });
      } else {
        const id = String(row.id || '').trim();
        if (!id) continue;
        cleaned.push({
          id,
          name: typeof row.name === 'string' ? row.name : undefined,
          latin: typeof row.latin === 'string' ? row.latin : undefined,
          image_url: typeof row.image_url === 'string' ? row.image_url : undefined,
          qty,
          selectedSize: row.selectedSize ? String(row.selectedSize).trim().slice(0, 80) : null,
        });
      }
      if (cleaned.length >= MAX_CART_LINES) break;
    }
    return cleaned;
  }

  /**
   * Resolves a custom gift box tier from cart row metadata without trusting client price.
   */
  function resolveGiftTierId(row, giftTiers = DEFAULT_GIFT_TIERS) {
    const explicit = Number(row?.tier_id);
    if (giftTiers[explicit]) return explicit;
    if (Array.isArray(row?.perfume_ids) && giftTiers[row.perfume_ids.length]) {
      return row.perfume_ids.length;
    }
    const text = `${row?.name || ''} ${row?.latin || ''}`;
    if (/4|أربع|اربعة|Masterpiece/i.test(text) && giftTiers[4]) return 4;
    if (/3|ثلاث|Trio/i.test(text) && giftTiers[3]) return 3;
    if (/2|ثنائي|عطرين|Duo/i.test(text) && giftTiers[2]) return 2;
    return null;
  }

  /**
   * Builds server-safe RPC order payload containing IDs, sizes, and validated integer quantities only.
   * Deliberately omits price, customPrice, total, and status so prices are always computed server-side.
   */
  function buildServerOrderItems(cartRows, giftTiers = DEFAULT_GIFT_TIERS) {
    if (!Array.isArray(cartRows) || cartRows.length === 0) {
      throw createValidationError('EMPTY_CART', 'Shopping bag is empty');
    }
    if (cartRows.length > MAX_CART_LINES) {
      throw createValidationError('TOO_MANY_ITEMS', 'Too many items in one order');
    }

    return cartRows.map(row => {
      if (!row || typeof row !== 'object') {
        throw createValidationError('INVALID_ITEM', 'Invalid cart entry');
      }
      if (!isValidQuantity(row.qty)) {
        throw createValidationError('INVALID_QUANTITY', 'Quantity must be an integer between 1 and 50');
      }
      const qty = Number(row.qty);

      if (row.is_custom_box) {
        const tierId = resolveGiftTierId(row, giftTiers);
        if (!tierId) {
          throw createValidationError('INVALID_GIFT_TIER', 'Invalid gift box tier');
        }
        const perfumeIds = Array.isArray(row.perfume_ids)
          ? row.perfume_ids.map(id => String(id).trim()).filter(Boolean)
          : [];
        const expectedCount = giftTiers[tierId]?.max || tierId;
        if (perfumeIds.length !== expectedCount) {
          throw createValidationError('INVALID_GIFT_PERFUMES', `Gift box requires ${expectedCount} selected perfumes`);
        }
        return {
          is_custom_box: true,
          tier_id: tierId,
          qty,
          perfume_ids: perfumeIds,
          card_message: typeof row.card_message === 'string' ? row.card_message.trim().slice(0, 300) : '',
        };
      }

      const productId = String(row.id || '').trim();
      if (!productId) {
        throw createValidationError('INVALID_PRODUCT', 'Missing product ID');
      }
      return {
        is_custom_box: false,
        product_id: productId,
        qty,
        selected_size: row.selectedSize ? String(row.selectedSize).trim().slice(0, 80) : null,
      };
    });
  }

  function normalizeDigits(value) {
    const localizedDigits = '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹';
    return String(value ?? '').replace(/[٠-٩۰-۹]/g, digit => String(localizedDigits.indexOf(digit) % 10));
  }

  function reconcileCartStock(cart, catalog) {
    const availability = new Map(catalog.map(product => {
      const stock = String(product.stock_quantity ?? '').trim();
      const quantity = /^-?\d+$/.test(stock) ? Math.max(0, Number(stock)) : Infinity;
      return [String(product.id), product.in_stock === false ? 0 : quantity];
    }));
    return cart.flatMap(row => {
      if (row.is_custom_box) return [row];
      const id = String(row.id);
      const available = availability.get(id) ?? 0;
      const quantity = Math.min(row.qty, available);
      if (quantity <= 0) return [];
      availability.set(id, available - quantity);
      return [quantity === row.qty ? row : { ...row, qty: quantity }];
    });
  }

  /** Normalizes phone digits and validates delivery details before calling the server. */
  function validateCheckoutInput({ name, phone, governorate, district, address, cart, giftTiers = DEFAULT_GIFT_TIERS }) {
    const cleanName = String(name || '').trim();
    const cleanPhone = normalizeDigits(phone).trim();
    const cleanAddress = String(address || '').trim();
    const phoneDigits = cleanPhone.replace(/[^0-9]/g, '');

    if (cleanName.length < 2 || cleanName.length > 120) {
      throw createValidationError('INVALID_NAME', 'Please enter a valid customer name');
    }
    if (phoneDigits.length < 7 || phoneDigits.length > 20) {
      throw createValidationError('INVALID_PHONE', 'Please enter a valid phone number');
    }
    if (cleanAddress.length < 4 || cleanAddress.length > 400) {
      throw createValidationError('INVALID_ADDRESS', 'Please enter a valid delivery address');
    }
    let deliveryAddress = cleanAddress;
    if (governorate !== undefined || district !== undefined) {
      const cityName = String(governorate || '').trim();
      const districtName = String(district || '').trim();
      if (!cityName) throw createValidationError('INVALID_GOVERNORATE');
      if (!districtName) throw createValidationError('INVALID_DISTRICT');
      deliveryAddress = [cityName, districtName, cleanAddress].join('، ');
      if (cleanAddress.length < 6 || deliveryAddress.length > 400) {
        throw createValidationError('INVALID_ADDRESS');
      }
    }

    const items = buildServerOrderItems(cart, giftTiers);
    return {
      customer_name: cleanName,
      phone: cleanPhone,
      address: deliveryAddress,
      items,
    };
  }

  /**
   * Validates order number + 4-digit phone verification for IDOR-resistant public order tracking.
   */
  function validateTrackingInput({ orderNumber, phoneLast4 }) {
    const cleanOrder = normalizeDigits(orderNumber).trim().replace(/^#+/, '').toUpperCase();
    const cleanLast4 = normalizeDigits(phoneLast4).trim();
    if (!/^RO-[A-Z0-9]{4,16}$/.test(cleanOrder)) {
      throw createValidationError('INVALID_ORDER_NUMBER', 'Invalid order number format');
    }
    if (!/^[0-9]{4}$/.test(cleanLast4)) {
      throw createValidationError('INVALID_PHONE_LAST4', 'Enter the last 4 digits of your order phone number');
    }
    return { orderNumber: cleanOrder, phoneLast4: cleanLast4 };
  }

  function buildWhatsAppConfirmation(orderNumber, language) {
    return language === 'en'
      ? `Hello Rou7, I would like to confirm order #${orderNumber}.`
      : `مرحباً رُوح، أود تأكيد طلبي رقم #${orderNumber}.`;
  }

  /**
   * Invokes a PostgreSQL SECURITY DEFINER RPC endpoint over Supabase REST.
   */
  async function callSupaRpc(supabaseUrl, supabaseAnon, fnName, params = {}, options = {}) {
    const safeOptions = options && typeof options === 'object' ? options : {};
    const fetchImpl = safeOptions.fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    if (!fetchImpl) throw createValidationError('FETCH_UNAVAILABLE', 'Fetch API unavailable');
    const url = `${String(supabaseUrl || '').replace(/\/+$/, '')}/rest/v1/rpc/${encodeURIComponent(fnName)}`;
    const timeoutMs = Number(safeOptions.timeoutMs) || 12000;
    const accessToken = typeof safeOptions.accessToken === 'string' ? safeOptions.accessToken.trim() : '';
    const bearerToken = accessToken || supabaseAnon;
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

    try {
      const res = await fetchImpl(url, {
        method: 'POST',
        signal: controller ? controller.signal : undefined,
        headers: {
          'apikey': supabaseAnon,
          'Authorization': `Bearer ${bearerToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(params || {}),
      });
      if (timer) clearTimeout(timer);
      const rawText = await res.text();
      let data = null;
      try { data = rawText ? JSON.parse(rawText) : null; } catch (_) {}

      if (!res.ok) {
        const msg = (data && (data.message || data.hint || data.details)) || rawText || `RPC error (${res.status})`;
        let code = 'RPC_ERROR';
        if (/INSUFFICIENT_STOCK|NOT_IN_STOCK/i.test(msg)) code = 'INSUFFICIENT_STOCK';
        else if (/INVALID_QUANTITY/i.test(msg)) code = 'INVALID_QUANTITY';
        else if (/\bINVALID_PRODUCT\b/i.test(msg)) code = 'INVALID_PRODUCT';
        else if (/INVALID_SIZE/i.test(msg)) code = 'INVALID_SIZE';
        else if (/INVALID_GIFT/i.test(msg)) code = 'INVALID_GIFT';
        else if (/\bCOUPON_[A-Z_]+\b/.test(msg)) code = msg.match(/\bCOUPON_[A-Z_]+\b/)[0];
        else if (res.status === 429) code = 'RATE_LIMITED';
        const rpcErr = createValidationError(code, msg);
        rpcErr.status = res.status;
        throw rpcErr;
      }
      return data;
    } catch (err) {
      if (timer) clearTimeout(timer);
      if (err && err.name === 'AbortError') {
        throw createValidationError('TIMEOUT', 'Request timed out');
      }
      throw err;
    }
  }

  return {
    MAX_ITEM_QTY,
    MAX_CART_LINES,
    DEFAULT_GIFT_TIERS,
    isValidQuantity,
    sanitizeCartArray,
    resolveGiftTierId,
    buildServerOrderItems,
    normalizeDigits,
    reconcileCartStock,
    validateCheckoutInput,
    validateTrackingInput,
    buildWhatsAppConfirmation,
    callSupaRpc,
  };
});
