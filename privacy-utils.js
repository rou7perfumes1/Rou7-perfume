// ============================================================================
// ROU7 PERFUME — Storefront Data Privacy & Public Catalog Helpers
// Strips wholesale cost_price, supplier_source, and internal system metadata
// before data ever reaches storefront DOM state or localStorage caches.
// ============================================================================
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root && typeof root === 'object') {
    root.RoohPrivacy = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const ALLOWED_PUBLIC_CONFIGS = new Set(['__system_announcements__', '__system_brands__']);
  const INTERNAL_SYSTEM_NAMES = new Set(['__system_announcements__', '__system_brands__', '__system_orders_meta__']);

  /**
   * Strips wholesale cost and supplier fields from both top-level product properties
   * and packed JSON metadata inside product.notes.
   */
  function stripSensitiveProductFields(product) {
    if (!product || typeof product !== 'object') return product;
    const clean = { ...product };
    delete clean.cost_price;
    delete clean.supplier_source;
    delete clean.supplier;

    if (typeof clean.notes === 'string') {
      const trimmed = clean.notes.trim();
      if (trimmed.startsWith('{')) {
        try {
          const parsed = JSON.parse(trimmed);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            delete parsed.cost_price;
            delete parsed.supplier_source;
            delete parsed.supplier;
            clean.notes = JSON.stringify(parsed);
          }
        } catch (_) {}
      }
    }
    return clean;
  }

  /**
   * Filters out internal __system_* rows and scrubs sensitive fields from catalog lists.
   */
  function sanitizePublicCatalog(rows) {
    if (!Array.isArray(rows)) return [];
    return rows
      .filter(p => p && typeof p === 'object' && !INTERNAL_SYSTEM_NAMES.has(String(p.name || '')) && !String(p.name || '').startsWith('__system_'))
      .map(stripSensitiveProductFields);
  }

  /**
   * Fetches public catalog via server RPC get_public_catalog (or scrubs fallback during rollout).
   */
  async function fetchPublicCatalog(supabaseUrl, supabaseAnon, options = {}) {
    const fetchImpl = options.fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    if (!fetchImpl) throw new Error('Fetch API unavailable');
    const base = String(supabaseUrl || '').replace(/\/+$/, '');
    const inStockOnly = options.inStockOnly !== false;
    const headers = {
      'apikey': supabaseAnon,
      'Authorization': `Bearer ${supabaseAnon}`,
      'Content-Type': 'application/json',
    };

    const rpcRes = await fetchImpl(`${base}/rest/v1/rpc/get_public_catalog`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ p_in_stock_only: inStockOnly }),
    });

    if (rpcRes.ok) {
      const data = await rpcRes.json();
      return sanitizePublicCatalog(Array.isArray(data) ? data : []);
    }

    // Staggered deployment fallback before Migration 003 is executed
    if (rpcRes.status === 404) {
      const filter = inStockOnly ? '&in_stock=eq.true&order=sort_order.asc,created_at.desc' : '&order=sort_order.asc,created_at.desc';
      const fallbackRes = await fetchImpl(`${base}/rest/v1/products?select=*${filter}`, { headers });
      if (!fallbackRes.ok) throw new Error(`HTTP ${fallbackRes.status}`);
      const rows = await fallbackRes.json();
      return sanitizePublicCatalog(rows);
    }

    throw new Error(`Catalog fetch error (${rpcRes.status})`);
  }

  /**
   * Fetches allowlisted public storefront config (__system_announcements__ or __system_brands__).
   * Explicitly refuses internal records such as __system_orders_meta__.
   */
  async function fetchPublicConfig(supabaseUrl, supabaseAnon, configName, options = {}) {
    if (!ALLOWED_PUBLIC_CONFIGS.has(String(configName || ''))) {
      throw new Error(`Forbidden public config key: ${configName}`);
    }
    const fetchImpl = options.fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    if (!fetchImpl) throw new Error('Fetch API unavailable');
    const base = String(supabaseUrl || '').replace(/\/+$/, '');
    const headers = {
      'apikey': supabaseAnon,
      'Authorization': `Bearer ${supabaseAnon}`,
      'Content-Type': 'application/json',
    };

    const rpcRes = await fetchImpl(`${base}/rest/v1/rpc/get_public_config`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ p_name: String(configName) }),
    });

    if (rpcRes.ok) {
      const payload = await rpcRes.json();
      if (payload && payload.found) return payload.data ?? null;
      return null;
    }

    if (rpcRes.status === 404) {
      const fallbackRes = await fetchImpl(
        `${base}/rest/v1/products?select=notes&name=eq.${encodeURIComponent(configName)}&limit=1`,
        { headers }
      );
      if (!fallbackRes.ok) throw new Error(`HTTP ${fallbackRes.status}`);
      const rows = await fallbackRes.json();
      if (Array.isArray(rows) && rows[0]?.notes) {
        try { return JSON.parse(rows[0].notes); } catch (_) {}
      }
      return null;
    }

    throw new Error(`Config fetch error (${rpcRes.status})`);
  }

  return {
    ALLOWED_PUBLIC_CONFIGS,
    INTERNAL_SYSTEM_NAMES,
    stripSensitiveProductFields,
    sanitizePublicCatalog,
    fetchPublicCatalog,
    fetchPublicConfig,
  };
});
