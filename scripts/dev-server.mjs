// Local dev server: serves the site against the LOCAL Supabase (npx supabase start).
// Rewrites the production Supabase URL/key in served files on the fly, so the repo files
// stay production-ready. /api/* is mocked: no real Bosta shipments, no real Meta events.
// Usage: node scripts/dev-server.mjs   →  http://localhost:5173
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const PORT = Number(process.env.PORT) || 5173;
const PROD_HOST = 'qnqawxaktgbxewhwiikr.supabase.co';
const PROD_ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFucWF3eGFrdGdieGV3aHdpaWtyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYyMzk3MjcsImV4cCI6MjExMTgxNTcyN30.50PDoVyLyAlaZLIS5jlsrRRpUzOWKosmqTUYrQckgKk';
// Supabase's public demo anon key, identical on every local stack.
const LOCAL_ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
  '.xml': 'application/xml', '.webmanifest': 'application/manifest+json',
};

export function toLocal(text) {
  // Storage image URLs in DB rows stay on production (read-only public images); only code paths are rewritten.
  return text
    .replaceAll(`wss://${PROD_HOST}`, 'ws://127.0.0.1:54321')
    .replaceAll(`https://${PROD_HOST}`, 'http://127.0.0.1:54321')
    .replaceAll(PROD_ANON, LOCAL_ANON)
    .replace(/connect-src 'self'/g, "connect-src 'self' http://127.0.0.1:54321 ws://127.0.0.1:54321")
    .replace(/img-src 'self'/g, "img-src 'self' http://127.0.0.1:54321")
    .replace(/media-src 'self'/g, "media-src 'self' http://127.0.0.1:54321");
}

// /api/bosta runs the real handler: database calls go to the local Supabase, Bosta itself is faked here.
// Every shipment "created" locally is only printed to this console; nothing reaches Bosta.
// Local stand-in for Bosta's governorate list, with a made-up price per governorate.
const FAKE_CITIES = [
  ['Cairo', 'القاهرة', 85], ['Giza', 'الجيزة', 85], ['Alexandria', 'الإسكندرية', 95], ['Qalyubia', 'القليوبية', 90],
  ['Sharqia', 'الشرقية', 95], ['Dakahlia', 'الدقهلية', 95], ['Gharbia', 'الغربية', 95], ['Monufia', 'المنوفية', 95],
  ['Beheira', 'البحيرة', 95], ['Kafr El Sheikh', 'كفر الشيخ', 100], ['Damietta', 'دمياط', 100], ['Port Said', 'بورسعيد', 100],
  ['Ismailia', 'الإسماعيلية', 100], ['Suez', 'السويس', 100], ['Fayoum', 'الفيوم', 105], ['Beni Suef', 'بني سويف', 105],
  ['Minya', 'المنيا', 110], ['Asyut', 'أسيوط', 115], ['Sohag', 'سوهاج', 115], ['Qena', 'قنا', 120], ['Luxor', 'الأقصر', 120],
  ['Aswan', 'أسوان', 125], ['Red Sea', 'البحر الأحمر', 130], ['Matrouh', 'مطروح', 130], ['New Valley', 'الوادي الجديد', 140],
  ['North Sinai', 'شمال سيناء', 140], ['South Sinai', 'جنوب سيناء', 135],
];
const FAKE_BOSTA = {
  '/cities': { success: true, data: { list: FAKE_CITIES.map(([name, nameAr], i) => (
    { _id: i < 2 ? ['localCairo', 'localGiza'][i] : 'local' + name.replace(/ /g, ''), name, nameAr, dropOffAvailability: true })) } },
  '/districts': { success: true, data: [
    { districtId: 'localNasrCity', districtName: 'Nasr City', districtOtherName: 'مدينة نصر', dropOffAvailability: true },
    { districtId: 'localMaadi', districtName: 'Maadi', districtOtherName: 'المعادي', dropOffAvailability: true },
  ] },
  '/pickup-locations': { success: true, data: [{ _id: 'localPickup', isDefault: true, address: { city: { name: 'Cairo' } } }] },
};
let fakeDeliveries = 0;
async function localFetch(url, options = {}) {
  const target = new URL(url);
  if (target.hostname === PROD_HOST) {
    const headers = Object.fromEntries(Object.entries(options.headers || {}).map(([k, v]) => [k, toLocal(String(v))]));
    return fetch(`http://127.0.0.1:54321${target.pathname}${target.search}`, { ...options, headers });
  }
  if (target.hostname === 'identity-service.sideup.co') {
    return new Response(JSON.stringify({ token_type: 'Bearer', expires_in: 1296000, access_token: 'local-pricing-token' }), { headers: { 'Content-Type': 'application/json' } });
  }
  if (target.hostname === 'pricing-service.sideup.co') {
    const cod = Number(target.searchParams.get('cod')) || 0;
    const fee = base => ({ to_zone_id: Number(target.searchParams.get('to_zone')), summary: { basic_price: base, extra_weight_fees: 0, COD_fees: cod ? 10 : 0 }, total_due: base + (cod ? 10 : 0) });
    return new Response(JSON.stringify({ data: [
      { id: 28, name: 'Aramex', delivery_time: '2-3 days', blocked: false, prices: [fee(70)] },
      { id: 31, name: 'J&T', delivery_time: '3-4 days', blocked: false, prices: [fee(55)] },
      { id: 35, name: 'FedEx', delivery_time: '1-2 days', blocked: true, prices: [fee(90)] },
    ] }), { headers: { 'Content-Type': 'application/json' } });
  }
  if (target.hostname.endsWith('sideup.co')) return fakeSideup(target, options);
  if (target.hostname !== 'app.bosta.co') throw new Error(`dev server blocks ${target.hostname}`);
  const path = target.pathname.replace('/api/v2', '');
  let data = FAKE_BOSTA[path.endsWith('/districts') ? '/districts' : path];
  if (path === '/pricing/shipment/calculator') {
    const city = FAKE_CITIES.find(([name]) => name === target.searchParams.get('dropOffCity'));
    data = { success: true, data: { priceAfterVat: city ? city[2] : 85 } };
  }
  if (path === '/deliveries' && options.method === 'POST') {
    fakeDeliveries += 1;
    console.log('[fake bosta] shipment payload:', options.body);
    data = { success: true, data: { _id: `localDelivery${fakeDeliveries}`, trackingNumber: String(90000000 + fakeDeliveries) } };
  }
  return new Response(JSON.stringify(data || { success: false }), { status: data ? 200 : 404, headers: { 'Content-Type': 'application/json' } });
}
// Local stand-in for SideUp's Merchant API: shipments are only printed to this console.
let fakeSideupOrders = 0;
const sideupStatus = new Map();
function fakeSideup(target, options) {
  const path = target.pathname.replace(/^\/api\/merchants/, '');
  const json = data => new Response(JSON.stringify(data), { status: data ? 200 : 404, headers: { 'Content-Type': 'application/json' } });
  if (path === '/login') return json({ status: 200, data: { access_token: 'local-sideup-token', expires_in: 3600 } });
  if (path === '/city') return json({ status: 200, data: FAKE_CITIES.map(([name, name_ar], i) => ({ id: i + 1, name, name_ar })) });
  if (/^\/city\/\d+\/areas$/.test(path)) return json({ status: 200, data: [{ id: 298, name: 'Nasr City', name_ar: 'مدينة نصر' }, { id: 299, name: 'Maadi', name_ar: 'المعادي' }] });
  if (/^\/area\/\d+$/.test(path)) return json({ status: 200, data: { id: Number(path.split('/')[2]), zone_id: path.endsWith('/95') ? 1 : 2 } });
  if (path === '/myaddressess') return json({ status: 200, data: [{ id: 55, area_id: 95, is_default: true }] });
  if (path === '/order/store' && options.method === 'POST') {
    fakeSideupOrders += 1;
    console.log('[fake sideup] shipment payload:', options.body);
    const code = JSON.parse(options.body).shipment_code;
    sideupStatus.set(code, 'to_be_delivered');
    return json({ status: 200, data: { id: 70000 + fakeSideupOrders, shipment_code: code, tracking_code: String(5500000000 + fakeSideupOrders), shipment_status: 'to_be_assigned' } });
  }
  if (path === '/order') {
    const code = target.searchParams.get('keyword');
    return json({ status: 200, data: { items: sideupStatus.has(code) ? [{ shipment_code: code, shipment_status: sideupStatus.get(code) }] : [] } });
  }
  if (/^\/orders\/\d+\/cancelNormalOrder$/.test(path)) return json({ status: 200, data: {} });
  if (/^\/orders\/\d+\/printSingleBillIframe$/.test(path)) {
    return new Response('<!DOCTYPE html><html><body style="font:16px sans-serif"><h1>SideUp AWB (local fake)</h1></body></html>', { headers: { 'Content-Type': 'text/html' } });
  }
  return json(null);
}
let sideupHandler;
async function localSideup(req, res) {
  sideupHandler ||= (await import('../api/sideup.mjs')).createSideupHandler({ fetchImpl: localFetch, env: { SIDEUP_EMAIL: 'local@rou7.test', SIDEUP_PASSWORD: 'local-fake', SIDEUP_CLIENT_ID: '1', SIDEUP_CLIENT_SECRET: 'local-fake' } });
  let body = '';
  for await (const chunk of req) body += chunk;
  req.body = body || undefined;
  return sideupHandler(req, res);
}
let bostaHandler;
async function localBosta(req, res) {
  bostaHandler ||= (await import('../api/bosta.mjs')).createBostaHandler({ fetchImpl: localFetch, env: { BOSTA_API_KEY: 'local-fake-bosta-key' } });
  let body = '';
  for await (const chunk of req) body += chunk;
  req.body = body || undefined;
  // Vercel adds the client IP; the checkout rate limit needs it.
  req.headers['x-forwarded-for'] ||= req.socket.remoteAddress || '127.0.0.1';
  return bostaHandler(req, res);
}

function mockApi(req, res) {
  // shortcut: every API answers "disabled"; Phase 3 replaces this with payload-recording mocks.
  res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify({ enabled: false, configured: false, devMock: true, path: req.url }));
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/api/bosta') return localBosta(req, res);
  if (url.pathname === '/api/sideup') return localSideup(req, res);
  // Env-only settings handler: email sign-in on, so the local test customer (supabase/seed-customer.sql) can sign in.
  if (url.pathname === '/api/customer-accounts') {
    const { createCustomerAccountsHandler } = await import('../api/customer-accounts.mjs');
    return createCustomerAccountsHandler({ env: { CUSTOMER_ACCOUNTS_ENABLED: 'true', CUSTOMER_EMAIL_AUTH_ENABLED: 'true', CUSTOMER_GOOGLE_AUTH_ENABLED: 'false' } })(req, res);
  }
  // Link import runs for real: the admin check goes to the local Supabase, the page itself is fetched from the web.
  if (url.pathname === '/api/link-import') {
    const { createLinkImportHandler } = await import('../api/link-import.mjs');
    const fetchImpl = (target, options = {}) => (new URL(target).hostname === PROD_HOST ? localFetch(target, options) : fetch(target, options));
    return createLinkImportHandler({ fetchImpl })(req, res);
  }
  if (url.pathname.startsWith('/api/')) return mockApi(req, res);
  let path = decodeURIComponent(url.pathname);
  // The clean store addresses that vercel.json rewrites (the product page finds its perfume from the address itself).
  if (/^\/perfume\/[^/]+\/?$/.test(path)) path = '/product.html';
  if (/^\/(shop|brands|about|policies|checkout)\/?$/.test(path)) path = '/index.html';
  if (path === '/admin') path = '/admin/';
  if (path.endsWith('/')) path += 'index.html';
  if (!extname(path)) path += '.html';
  const file = normalize(join(ROOT, path));
  if (!file.startsWith(ROOT) || /[\\/](\.git|\.env|node_modules|supabase)([\\/]|$)/.test(file.slice(ROOT.length))) {
    res.writeHead(403).end();
    return;
  }
  try {
    const type = TYPES[extname(file)] || 'application/octet-stream';
    let body = await readFile(file);
    if (/^(text|application\/(json|xml))/.test(type) || type.startsWith('text/javascript')) body = toLocal(body.toString('utf8'));
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
    res.end(body);
  } catch {
    res.writeHead(404).end('Not found');
  }
});

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  server.listen(PORT, () => console.log(`Rou7 dev (local DB) on http://localhost:${PORT}`));
}
