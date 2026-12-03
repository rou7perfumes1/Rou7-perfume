// ============================================
// ROOH Perfume — Supabase Client
// This file is kept for documentation purposes.
// Actual credentials are defined inline in app.js, admin.js, and product.js
// to avoid module loading order issues.
// ============================================

const SUPABASE_URL  = 'https://qnqawxaktgbxewhwiikr.supabase.co';
const SUPABASE_ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFucWF3eGFrdGdieGV3aHdpaWtyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYyMzk3MjcsImV4cCI6MjExMTgxNTcyN30.50PDoVyLyAlaZLIS5jlsrRRpUzOWKosmqTUYrQckgKk';

// ──────────────────────────────────────────────
// HTTP helper (no npm or bundler required)
// ──────────────────────────────────────────────
async function supaQuery(table, options = {}) {
  const {
    method  = 'GET',
    filters = '',
    body    = null,
    select  = '*',
  } = options;

  const url = `${SUPABASE_URL}/rest/v1/${table}?select=${select}${filters}`;
  const headers = {
    'apikey':        SUPABASE_ANON,
    'Authorization': `Bearer ${SUPABASE_ANON}`,
    'Content-Type':  'application/json',
    'Prefer':        method === 'POST' ? 'return=representation' : '',
  };

  const res = await fetch(url, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Supabase error (${res.status}): ${err}`);
  }

  if (res.status === 204 || method === 'DELETE') return null;
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

// ──────────────────────────────────────────────
// API Functions
// ──────────────────────────────────────────────

/** جلب كل المنتجات مرتبة من دالة الكتالوج العام الآمنة */
export async function fetchProducts() {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/get_public_catalog`, {
    method: 'POST',
    headers: {
      'apikey': SUPABASE_ANON,
      'Authorization': `Bearer ${SUPABASE_ANON}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ p_in_stock_only: true }),
  });
  if (!res.ok) throw new Error(`Supabase error (${res.status}): ${await res.text()}`);
  return res.json();
}

/** إنشاء طلب جديد عبر دالة الخادم (RPC) لحماية الأسعار والكميات والمخزون */
export async function createOrder({ name, phone, address, items }) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/create_public_order`, {
    method: 'POST',
    headers: {
      'apikey': SUPABASE_ANON,
      'Authorization': `Bearer ${SUPABASE_ANON}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      p_customer_name: name,
      p_phone: phone,
      p_address: address,
      p_items: items,
    }),
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

/** تتبع طلب برقمه مع آخر 4 أرقام من الهاتف عبر دالة الخادم (RPC) لمنع IDOR */
export async function trackOrder(orderNumber, phoneLast4) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/track_public_order`, {
    method: 'POST',
    headers: {
      'apikey': SUPABASE_ANON,
      'Authorization': `Bearer ${SUPABASE_ANON}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      p_order_number: orderNumber,
      p_phone_last4: phoneLast4,
    }),
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

/** الاشتراك في النشرة البريدية */
export async function subscribeNewsletter(email) {
  return supaQuery('newsletter', {
    method: 'POST',
    body: { email },
  });
}