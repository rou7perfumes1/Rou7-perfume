import constants from '../constants.js';

/**
 * Reads the store's public data through Supabase RPCs with the anon key (what any shopper can read).
 */
export function createPublicCatalogClient({ fetchImpl = globalThis.fetch, timeoutMs = 4000 } = {}) {
  const supabaseUrl = String(constants.SUPABASE_URL).replace(/\/+$/, '');
  const supabaseAnon = String(constants.SUPABASE_ANON);

  async function callRpc(name, body) {
    const response = await fetchImpl(`${supabaseUrl}/rest/v1/rpc/${name}`, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        apikey: supabaseAnon,
        Authorization: `Bearer ${supabaseAnon}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    if (!response?.ok) {
      await response?.body?.cancel?.().catch(() => {});
      throw new Error(`RPC ${name} failed (${response?.status || 0})`);
    }
    return response.json();
  }

  // Every perfume on sale or shown out of stock; the hidden __system_ rows are left out.
  async function fetchCatalog() {
    const rows = await callRpc('get_public_catalog', { p_in_stock_only: false });
    if (!Array.isArray(rows)) throw new Error('Invalid catalog payload');
    return rows.filter(row => row && typeof row === 'object' && row.id != null && !String(row.name ?? '').startsWith('__system_'));
  }

  // A public config value such as __system_announcements__, or null.
  async function fetchConfig(name) {
    try {
      const payload = await callRpc('get_public_config', { p_name: name });
      const data = payload && typeof payload === 'object' && Object.hasOwn(payload, 'found') ? (payload.found ? payload.data : null) : payload;
      return data && typeof data === 'object' ? data : null;
    } catch {
      return null;
    }
  }

  return { callRpc, fetchCatalog, fetchConfig };
}
