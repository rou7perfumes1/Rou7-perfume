// Ad results for the admin "الإعلانات" page: Meta's own numbers per campaign (Marketing API Insights, read live
// with a token kept in Vercel env) joined with the store's real orders that came from each ad.
// Admin only: the caller's Supabase session must pass is_rooh_admin, and every store read uses that session (RLS).
//
// Store attribution: analytics.js tags a whole visit as source=meta_ad with the link's utm_campaign. Its
// order_placed event is matched to the order created within a few minutes with the same total, so cancelled
// orders drop out and the order's recorded cost (stock_movements) gives the real profit.
import { createHmac } from 'node:crypto';
import { createRequire } from 'node:module';
import constants from '../constants.js';
import { BEARER_TOKEN } from '../server/notification-config.mjs';

const require = createRequire(import.meta.url);
const { fallbackMovements } = require('../admin/reports.js');

const DEFAULT_ACCOUNT = '1512959780025195';
const DEFAULT_VERSION = 'v26.0';
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ACCOUNT = /^\d{5,25}$/;
const VERSION = /^v\d{2}\.\d$/;
const CLOSED = ['cancelled', 'returned'];
const MAX_DAYS = 400;
const MATCH_WINDOW_MS = 10 * 60 * 1000;
const INSIGHT_FIELDS = [
  'campaign_id', 'campaign_name', 'spend', 'impressions', 'reach', 'frequency', 'clicks',
  'inline_link_clicks', 'inline_link_click_ctr', 'cost_per_inline_link_click', 'cpm', 'actions', 'action_values',
].join(',');
// Meta reports a website purchase under several names; the first one present wins so nothing counts twice.
const PURCHASE_TYPES = ['omni_purchase', 'purchase', 'offsite_conversion.fb_pixel_purchase'];
const STAGE_TYPES = {
  add_to_cart: ['omni_add_to_cart', 'add_to_cart', 'offsite_conversion.fb_pixel_add_to_cart'],
  checkout: ['omni_initiated_checkout', 'initiate_checkout', 'offsite_conversion.fb_pixel_initiate_checkout'],
  landing_views: ['landing_page_view'],
};

class RequestError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

const num = value => { const n = Number(value); return Number.isFinite(n) ? n : 0; };
const round2 = n => Math.round(n * 100) / 100;
const ratio = (a, b) => (b > 0 ? a / b : null);
const text = value => (typeof value === 'string' ? value.trim() : '');

// Midnight of a calendar day in Cairo as a UTC instant (Egypt has summer time, so the offset is looked up).
export function cairoDayStart(day) {
  const guess = new Date(`${day}T00:00:00Z`);
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: 'Africa/Cairo', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).formatToParts(guess).map(p => [p.type, p.value]));
  const asCairo = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
  return new Date(guess.getTime() - (asCairo - guess.getTime()));
}

export function cairoDay(value) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(value));
}

const nextDay = day => { const d = new Date(`${day}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };

// Lowercase latin words only, so "Lador Bakhur - Sales - Reel" and "lador_bakhur" compare equal.
const words = value => String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// The Meta campaign a utm_campaign value belongs to: its id (links tagged {{campaign.id}}) or its name's words.
export function matchCampaign(utmCampaign, campaigns) {
  const raw = text(utmCampaign);
  if (!raw) return null;
  const byId = campaigns.find(c => c.id === raw);
  if (byId) return byId.id;
  const key = words(raw);
  if (!key) return null;
  const hits = campaigns.filter(c => ` ${words(c.name)} `.includes(` ${key} `));
  return hits.length === 1 ? hits[0].id : null;
}

function firstAction(list, types) {
  const rows = Array.isArray(list) ? list : [];
  for (const type of types) {
    const row = rows.find(a => a?.action_type === type);
    if (row) return num(row.value);
  }
  return 0;
}

// One Insights row reduced to the numbers the page shows.
export function parseInsight(row) {
  return {
    id: String(row.campaign_id || ''),
    name: text(row.campaign_name) || String(row.campaign_id || ''),
    spend: num(row.spend),
    impressions: num(row.impressions),
    reach: num(row.reach),
    frequency: num(row.frequency),
    clicks: num(row.clicks),
    linkClicks: num(row.inline_link_clicks),
    landingViews: firstAction(row.actions, STAGE_TYPES.landing_views),
    metaAddToCart: firstAction(row.actions, STAGE_TYPES.add_to_cart),
    metaCheckouts: firstAction(row.actions, STAGE_TYPES.checkout),
    metaPurchases: firstAction(row.actions, PURCHASE_TYPES),
    metaValue: firstAction(row.action_values, PURCHASE_TYPES),
  };
}

// Pairs each ad visit's order_placed event with the real order: same total, created within ten minutes, nearest first.
export function matchOrders(events, orders) {
  const free = orders.slice();
  const out = [];
  for (const e of events) {
    const at = new Date(e.timestamp).getTime();
    let best = -1, gap = Infinity;
    free.forEach((o, i) => {
      const d = Math.abs(new Date(o.created_at).getTime() - at);
      if (d <= MATCH_WINDOW_MS && Math.abs(num(o.total) - num(e.order_value)) < 0.01 && d < gap) { best = i; gap = d; }
    });
    if (best >= 0) out.push({ event: e, order: free.splice(best, 1)[0] });
  }
  return out;
}

const emptyStore = () => ({ visits: 0, addToCart: 0, checkouts: 0, orders: 0, unmatched: 0, cancelled: 0, revenue: 0, cost: 0, noCost: 0 });

// The whole report. insights: parsed campaign rows; status: campaign id -> {status, dailyBudget};
// events: meta_ad traffic events; orders + movements + products: the store side for cost.
export function buildAdsReport({ insights, status = {}, daily = [], events = [], orders = [], movements = [], products = [], from, to }) {
  const campaigns = insights.map(c => ({ ...(status[c.id] || {}), ...c, store: emptyStore() }));
  for (const [id, s] of Object.entries(status)) {
    if (!campaigns.some(c => c.id === id) && s.status === 'ACTIVE') {
      campaigns.push({ ...parseInsight({ campaign_id: id, campaign_name: s.name }), ...s, store: emptyStore() });
    }
  }
  const unknown = { ...parseInsight({}), id: 'other', name: 'روابط إعلانات مش متوصّلة بحملة', store: emptyStore() };
  const bucket = utm => campaigns.find(c => c.id === matchCampaign(utm, campaigns)) || unknown;

  const sessions = new Map();
  for (const e of events) {
    const s = sessions.get(e.session_id) || { campaign: null, cart: false, checkout: false };
    if (!s.campaign && e.campaign) s.campaign = e.campaign;
    if (e.event_type === 'add_to_cart') s.cart = true;
    if (e.event_type === 'checkout_visit') s.checkout = true;
    sessions.set(e.session_id, s);
  }
  for (const s of sessions.values()) {
    const b = bucket(s.campaign).store;
    b.visits += 1;
    if (s.cart) b.addToCart += 1;
    if (s.checkout) b.checkouts += 1;
  }

  const placed = events.filter(e => e.event_type === 'order_placed');
  const pairs = matchOrders(placed, orders);
  const costs = new Map();
  const allMoves = [...movements, ...fallbackMovements(pairs.map(p => p.order), products, movements)];
  for (const m of allMoves) costs.set(m.order_id, (costs.get(m.order_id) || 0) + num(m.cost));
  const dayRows = new Map();
  for (const day of daily) dayRows.set(day.day, { day: day.day, spend: day.spend, revenue: 0, orders: 0 });
  const adOrders = [];
  for (const { event, order } of pairs) {
    const camp = bucket(event.campaign || sessions.get(event.session_id)?.campaign);
    const b = camp.store;
    if (CLOSED.includes(order.status)) { b.cancelled += 1; continue; }
    const revenue = num(order.total);
    const hasCost = costs.has(order.id);
    b.orders += 1;
    b.revenue += revenue;
    if (hasCost) b.cost += costs.get(order.id); else b.noCost += 1;
    const key = cairoDay(order.created_at);
    const d = dayRows.get(key) || { day: key, spend: 0, revenue: 0, orders: 0 };
    d.revenue += revenue; d.orders += 1;
    dayRows.set(key, d);
    adOrders.push({ id: order.id, order_number: order.order_number, created_at: order.created_at, status: order.status, total: revenue,
      cost: hasCost ? round2(costs.get(order.id)) : null, campaign: camp.name,
      items: (Array.isArray(order.items) ? order.items : []).map(it => `${it.name || it.latin || 'عطر'}${it.selectedSize ? ` ${it.selectedSize}` : ''} ×${num(it.qty) || 1}`).join('، ') });
  }
  const matchedEvents = new Set(pairs.map(p => p.event));
  for (const e of placed) if (!matchedEvents.has(e)) bucket(e.campaign).store.unmatched += 1;

  const withMetrics = c => {
    const s = c.store;
    const profit = s.revenue - s.cost;
    const net = profit - c.spend;
    return {
      ...c,
      store: { ...s, revenue: round2(s.revenue), cost: round2(s.cost) },
      ctr: ratio(c.linkClicks * 100, c.impressions),
      cpc: ratio(c.spend, c.linkClicks),
      cpm: ratio(c.spend * 1000, c.impressions),
      metaRoas: ratio(c.metaValue, c.spend),
      metaCpa: ratio(c.spend, c.metaPurchases),
      roas: ratio(s.revenue, c.spend),
      cpa: ratio(c.spend, s.orders),
      grossProfit: round2(profit),
      netProfit: round2(net),
      roi: c.spend > 0 ? (net / c.spend) * 100 : null,
      // The most an order can cost in ads before it loses money, from this campaign's own orders.
      breakevenCpa: s.orders && !s.noCost ? round2(profit / s.orders) : null,
      conversion: ratio(s.orders * 100, s.visits),
    };
  };

  const sum = (list, name) => {
    const row = { ...parseInsight({}), id: 'total', name, store: emptyStore() };
    for (const c of list) {
      for (const k of ['spend', 'impressions', 'reach', 'clicks', 'linkClicks', 'landingViews', 'metaAddToCart', 'metaCheckouts', 'metaPurchases', 'metaValue']) row[k] += c[k];
      for (const k of Object.keys(row.store)) row.store[k] += c.store[k];
    }
    row.reach = null; // reach is people, so campaigns' reach can't be added up
    return withMetrics(row);
  };
  const rows = [...campaigns, ...(unknown.store.visits || unknown.store.orders || unknown.store.unmatched ? [unknown] : [])];
  const isActive = c => c.status === 'ACTIVE';
  const days = [];
  for (let day = from; day <= to; day = nextDay(day)) {
    const d = dayRows.get(day) || { day, spend: 0, revenue: 0, orders: 0 };
    days.push({ ...d, spend: round2(d.spend), revenue: round2(d.revenue) });
  }
  return {
    from, to,
    campaigns: rows.map(c => ({ ...withMetrics(c), active: isActive(c) })).sort((a, b) => b.spend - a.spend || b.store.orders - a.store.orders),
    total: sum(rows, 'الإجمالي'),
    activeTotal: sum(rows.filter(isActive), 'إجمالي الشغالة'),
    pausedTotal: sum(rows.filter(c => !isActive(c)), 'إجمالي المتوقفة'),
    days,
    orders: adOrders.sort((a, b) => b.created_at.localeCompare(a.created_at)),
  };
}

export function createMetaAdsHandler({ fetchImpl = globalThis.fetch, env = process.env, now = () => new Date() } = {}) {
  async function request(url, headers, body) {
    const response = await fetchImpl(url, {
      method: body === undefined ? 'GET' : 'POST', headers, redirect: 'error', signal: AbortSignal.timeout(15000),
      ...(body === undefined ? {} : { body }),
    });
    const data = await response.json().catch(() => null);
    return { ok: response.ok, status: response.status, data };
  }

  function database(authorization, path) {
    return request(`${constants.SUPABASE_URL}/rest/v1/${path}`, { apikey: constants.SUPABASE_ANON, Authorization: authorization });
  }

  // PostgREST returns at most 1000 rows per request.
  async function all(authorization, path) {
    const out = [];
    for (let offset = 0; ; offset += 1000) {
      const page = await database(authorization, `${path}&limit=1000&offset=${offset}`);
      if (!page.ok || !Array.isArray(page.data)) throw new RequestError(503, 'STORE_UNAVAILABLE');
      out.push(...page.data);
      if (page.data.length < 1000) return out;
    }
  }

  function metaConfig() {
    const token = text(env.META_ADS_TOKEN);
    if (!token) throw new RequestError(503, 'META_NOT_CONFIGURED');
    const account = text(env.META_AD_ACCOUNT_ID).replace(/^act_/, '') || DEFAULT_ACCOUNT;
    const version = text(env.META_GRAPH_VERSION) || DEFAULT_VERSION;
    if (!ACCOUNT.test(account) || !VERSION.test(version)) throw new RequestError(503, 'META_NOT_CONFIGURED');
    const secret = text(env.META_APP_SECRET);
    return { token, account, version, proof: secret ? createHmac('sha256', secret).update(token).digest('hex') : '' };
  }

  // Follows Meta's paging; the token goes in a header so it never sits in a URL or a log line.
  async function graph(meta, path, params) {
    const url = new URL(`https://graph.facebook.com/${meta.version}/${path}`);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    if (meta.proof) url.searchParams.set('appsecret_proof', meta.proof);
    const out = [];
    for (let page = 0, next = url.toString(); next && page < 20; page += 1) {
      const result = await request(next, { Authorization: `Bearer ${meta.token}` });
      if (!result.ok) {
        const error = result.data?.error || {};
        if (error.code === 190 || result.status === 401) throw new RequestError(503, 'META_TOKEN_INVALID');
        if (error.code === 10 || error.code === 200 || (error.code >= 270 && error.code <= 299)) throw new RequestError(503, 'META_PERMISSION');
        if ([4, 17, 32, 613, 80000, 80004].includes(error.code)) throw new RequestError(429, 'META_RATE_LIMIT');
        throw new RequestError(502, 'META_UNAVAILABLE');
      }
      out.push(...(Array.isArray(result.data?.data) ? result.data.data : []));
      const nextUrl = result.data?.paging?.next;
      next = typeof nextUrl === 'string' && nextUrl.startsWith('https://graph.facebook.com/') ? nextUrl : null;
    }
    return out;
  }

  function output(res, status, data) {
    res.statusCode = status;
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(data));
  }

  return async function handle(req, res) {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return output(res, 405, { code: 'METHOD_NOT_ALLOWED' });
    }
    const authorization = req.headers?.authorization;
    if (typeof authorization !== 'string' || !BEARER_TOKEN.test(authorization)) return output(res, 401, { code: 'SIGN_IN_REQUIRED' });
    let input;
    try {
      input = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    } catch {
      return output(res, 400, { code: 'INVALID_REQUEST' });
    }
    try {
      const access = await request(`${constants.SUPABASE_URL}/rest/v1/rpc/is_rooh_admin`,
        { apikey: constants.SUPABASE_ANON, Authorization: authorization, 'Content-Type': 'application/json' }, '{}');
      const allowed = access.ok && access.data === true;
      if (!allowed) throw new RequestError(403, 'ADMIN_REQUIRED');

      const today = cairoDay(now());
      const to = DATE.test(text(input?.to)) && input.to <= today ? input.to : today;
      const from = DATE.test(text(input?.from)) && input.from <= to ? input.from : to;
      if ((new Date(to) - new Date(from)) / 86400000 > MAX_DAYS) throw new RequestError(400, 'RANGE_TOO_LONG');

      const meta = metaConfig();
      const timeRange = JSON.stringify({ since: from, until: to });
      const start = cairoDayStart(from);
      const end = cairoDayStart(nextDay(to));
      const range = `timestamp=gte.${encodeURIComponent(start.toISOString())}&timestamp=lt.${encodeURIComponent(end.toISOString())}`;
      // Orders a little past the range still match an order_placed event from its last minutes.
      const orderRange = `created_at=gte.${encodeURIComponent(new Date(start - MATCH_WINDOW_MS).toISOString())}&created_at=lt.${encodeURIComponent(new Date(end.getTime() + MATCH_WINDOW_MS).toISOString())}`;

      const [insightRows, dailyRows, campaignRows, events] = await Promise.all([
        graph(meta, `act_${meta.account}/insights`, { level: 'campaign', time_range: timeRange, fields: INSIGHT_FIELDS, limit: '200' }),
        graph(meta, `act_${meta.account}/insights`, { level: 'account', time_range: timeRange, time_increment: '1', fields: 'spend', limit: '400' }),
        graph(meta, `act_${meta.account}/campaigns`, { fields: 'id,name,effective_status,daily_budget,lifetime_budget', limit: '200' }),
        all(authorization, `traffic_events?select=event_type,session_id,timestamp,campaign,order_value&source=eq.meta_ad&event_type=in.(page_view,product_view,add_to_cart,checkout_visit,order_placed)&${range}&order=timestamp.asc,id.asc`),
      ]);
      const hasOrders = events.some(e => e.event_type === 'order_placed');
      const orders = hasOrders ? await all(authorization, `orders?select=id,order_number,created_at,status,total,items&${orderRange}&order=created_at.asc`) : [];
      const placed = events.filter(e => e.event_type === 'order_placed');
      const candidates = matchOrders(placed, orders).map(p => p.order);
      const movements = [];
      for (let i = 0; i < candidates.length; i += 100) {
        movements.push(...await all(authorization, `stock_movements?select=order_id,cost&order_id=in.(${candidates.slice(i, i + 100).map(o => o.id).join(',')})`));
      }
      const products = candidates.length ? await all(authorization, 'products?select=id,notes&name=not.like.__system_*') : [];

      const status = {};
      for (const c of campaignRows) {
        status[String(c.id)] = {
          name: text(c.name), status: text(c.effective_status),
          dailyBudget: c.daily_budget ? num(c.daily_budget) / 100 : null, // Meta gives budgets in the currency's cents
        };
      }
      const report = buildAdsReport({
        insights: insightRows.map(parseInsight),
        status,
        daily: dailyRows.map(r => ({ day: r.date_start, spend: num(r.spend) })),
        events, orders: candidates, movements, products, from, to,
      });
      return output(res, 200, { ...report, account: meta.account, updatedAt: now().toISOString() });
    } catch (error) {
      return output(res, error instanceof RequestError ? error.status : 502, { code: error instanceof RequestError ? error.code : 'META_UNAVAILABLE' });
    }
  };
}

export default createMetaAdsHandler();
