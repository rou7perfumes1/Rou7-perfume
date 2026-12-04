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
  const PUBLIC_UPDATE_KEY = 'rooh-public-update';

  function publishCatalogChanges(rows, storage) {
    const scopes = new Set();
    for (const row of rows) {
      if (row?.name === '__system_announcements__') scopes.add('announcements');
      else if (row?.name === '__system_brands__') scopes.add('brands');
      else if (row?.name && !row.name.startsWith('__system_')) scopes.add('catalog');
    }
    if (!scopes.size) return;
    try {
      (storage ?? globalThis.localStorage)?.setItem(PUBLIC_UPDATE_KEY, JSON.stringify({ scopes: [...scopes], stamp: Date.now() }));
    } catch (_) { /* Restored storefront tabs still refresh from the server. */ }
  }

  function watchPublicUpdates(loaders, win = window) {
    const pending = new Set();
    let running = false;
    let lastForegroundRefresh = Date.now();

    async function refresh(scopes) {
      for (const scope of scopes) if (Object.hasOwn(loaders, scope)) pending.add(scope);
      if (running) return;
      running = true;
      try {
        while (pending.size) {
          const batch = [...pending];
          pending.clear();
          await Promise.allSettled(batch.map(scope => Promise.resolve().then(loaders[scope])));
        }
      } finally {
        running = false;
      }
    }

    function refreshOnReturn() {
      if (win.document.visibilityState !== 'visible' || Date.now() - lastForegroundRefresh < 1000) return;
      lastForegroundRefresh = Date.now();
      refresh(Object.keys(loaders));
    }

    win.addEventListener('storage', event => {
      if (event.key !== PUBLIC_UPDATE_KEY || !event.newValue) return;
      try {
        const update = JSON.parse(event.newValue);
        if (Array.isArray(update?.scopes)) refresh(update.scopes);
      } catch (_) { /* Ignore malformed browser state. */ }
    });
    win.addEventListener('focus', refreshOnReturn);
    win.document.addEventListener('visibilitychange', refreshOnReturn);
    win.addEventListener('pageshow', event => {
      if (event.persisted) refreshOnReturn();
    });
  }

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
   * Fetches the projected catalog from the public RPC.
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
      cache: 'no-store',
      headers,
      body: JSON.stringify({ p_in_stock_only: inStockOnly }),
    });

    if (rpcRes.ok) {
      const data = await rpcRes.json();
      return sanitizePublicCatalog(Array.isArray(data) ? data : []);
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
      cache: 'no-store',
      headers,
      body: JSON.stringify({ p_name: String(configName) }),
    });

    if (rpcRes.ok) {
      const payload = await rpcRes.json();
      if (payload && payload.found) return payload.data ?? null;
      return null;
    }

    throw new Error(`Config fetch error (${rpcRes.status})`);
  }

  return {
    ALLOWED_PUBLIC_CONFIGS,
    INTERNAL_SYSTEM_NAMES,
    publishCatalogChanges,
    watchPublicUpdates,
    stripSensitiveProductFields,
    sanitizePublicCatalog,
    fetchPublicCatalog,
    fetchPublicConfig,
  };
});
