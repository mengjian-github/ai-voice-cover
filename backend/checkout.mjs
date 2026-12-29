// The site's checkout, order record and grant path. One order row is written
// before the buyer is redirected to Stripe; the same verified webhook (or a
// server-side readback of that exact session through the signed return route)
// may grant it, once, with the same idempotency. A redirect never grants.
//
// Pricing comes from backend/plan-contract.mjs (the owner's frozen contract):
// it names the tier ids and the approved amounts. $1.99 / $19.99 are intro
// first-month prices: applied as a first-time-customer coupon for one billing
// period, never as the plan's own price.

import { PLAN_IDS, PLAN_IDS_LIST, priceForPlan, configuredPrices } from './plan-contract.mjs';
import { projectMeta, stripeRequest, ensureTierProducts } from './stripe.mjs';

const reply = (value, status = 200) =>
  Response.json(value, { status, headers: { 'Cache-Control': 'private, no-store' } });
const go = (location) => new Response(null, { status: 303, headers: { Location: location, 'Cache-Control': 'private, no-store' } });
const digest = async (s) => {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(h)).map((b) => b.toString(16).padStart(2, '0')).join('');
};
const random = () => crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '');

// ---- session / buyer -------------------------------------------------------

/** base64url SHA-256 (the alternate digest form stored in sessions.token_hash). */
const b64urlDigest = async (s) => {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  let bin = '';
  for (const b of h) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const readCookies = (req, names) => {
  const out = {};
  for (const part of (req.headers.get('Cookie') || '').split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const name = part.slice(0, i).trim();
    if (names.includes(name)) out[name] = part.slice(i + 1).trim();
  }
  return out;
};
const brokerExpiresAt = (s) => {
  if (s == null) return 0;
  let ms = typeof s === 'number' ? s : Date.parse(String(s));
  if (!Number.isFinite(ms)) return 0;
  if (typeof s === 'number' && ms < 1e12) ms *= 1000; // epoch seconds -> ms
  return Math.round(ms / 1000);
};

/**
 * The signed-in user, or null. Reads the `session` cookie written by the Google
 * flow AND the `shipsite_session` cookie written by the broker sign-in kit, so
 * checkout sees the same session /api/auth/me sees. Only tokens present (and
 * unexpired) in `sessions` or `shipsite_sessions` are accepted.
 */
export async function sessionUser(env, req) {
  if (!env?.DB) return null;
  const cookies = readCookies(req, ['__Host-session', 'session', 'shipsite_session']);
  const tokens = [cookies['__Host-session'], cookies.session, cookies.shipsite_session].filter(Boolean);
  if (!tokens.length) return null;
  const now = Math.floor(Date.now() / 1000);
  for (const token of tokens) {
    const hex = await digest(token);
    const b64 = await b64urlDigest(token);
    // 1. Direct Google-flow sessions (sessions table, either digest form as stored).
    try {
      const row = await env.DB.prepare(
        `SELECT u.id, u.email FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.token_hash IN (?,?) AND s.kind = 'session' AND s.expires_at > ?`,
      ).bind(hex, b64, now).first();
      if (row) return { id: row.id, email: row.email };
    } catch { /* fall through to broker sessions */ }
    // 2. Broker-kit sessions (shipsite_sessions).
    try {
      // SELECT * so the row reads whatever email column this DB actually has
      // (user_email per migration 0004, or email on tables an earlier kit
      // version created; CREATE TABLE IF NOT EXISTS never widened those).
      const s = await env.DB.prepare(
        'SELECT * FROM shipsite_sessions WHERE token_hash IN (?,?) LIMIT 1',
      ).bind(hex, b64).first();
      if (!s) continue;
      if (brokerExpiresAt(s.expires_at) <= now) continue;
      // Resolve a stable users.id for the broker identity so orders.user_id and
      // plans.user_id (both REFERENCES users(id)) stay valid.
      const email = s.user_email || s.email || `${s.user_sub}@users.shipsite.local`;
      const found = await env.DB.prepare(
        'SELECT id,email FROM users WHERE google_sub=? OR email=? LIMIT 1',
      ).bind(s.user_sub, email).first();
      if (found) return { id: found.id, email: found.email, sub: s.user_sub };
      const id = `usr_${(await digest(s.user_sub)).slice(0, 24)}`;
      await env.DB.prepare(
        'INSERT INTO users (id,google_sub,email,created_at) VALUES (?,?,?,?)',
      ).bind(id, s.user_sub, email, Math.floor(Date.now() / 1000)).run();
      return { id, email, sub: s.user_sub };
    } catch { return null; }
  }
  return null;
}

// ---- sales state -----------------------------------------------------------

export function saleOpen(env) {
  const key = env?.PAYMENT_TEST_SECRET_KEY || env?.PAYMENT_SECRET_KEY || '';
  return Boolean(Object.keys(PLAN_IDS).length > 0 && env?.SHIPSITE_PUBLIC_SALES === 'true' && key && env?.PAYMENT_PROVIDER);
}
export function salesState(env) {
  const key = env?.PAYMENT_TEST_SECRET_KEY || env?.PAYMENT_SECRET_KEY || '';
  const provider = env?.PAYMENT_PROVIDER || '';
  const mode = key.startsWith('rk_live_') || key.startsWith('sk_live_') ? 'live' : 'test';
  const prices = configuredPrices(env);
  const products = Object.entries(prices).flatMap(([tier, by]) =>
    Object.entries(by).filter(([, id]) => id).map(([interval, id]) => `${tier}-${interval === 'annual' ? 'annual' : 'monthly'}:${id}`),
  );
  return {
    keysBound: Boolean(key && provider),
    ready: Boolean(key && provider && env?.SHIPSITE_PUBLIC_SALES === 'true'),
    mode,
    provider: provider || null,
    project: env?.SHIPSITE_PROJECT_ID ?? null,
    products,
  };
}

// ---- events ----------------------------------------------------------------

/** The build's version id, in the same shape the events route accepts (owner-accounts.md). */
const VERSION_ID = /^ver_[a-zA-Z0-9_.-]{1,124}$/;

/**
 * One server-written event row. A version never comes from the request: whatever the caller (or a
 * browser claim that reached it) put in props.site_version_id is dropped, and the Worker's own
 * validated env.SHIPSITE_EVENT_VERSION is the only source. The plan records it on
 * server-created checkout_started rows; when the Worker has no such var the field is omitted.
 */
export async function recordEvent(env, name, path, props, sid) {
  if (!env?.DB) return;
  const fields = { ...(props && typeof props === 'object' ? props : {}) };
  delete fields.site_version_id;
  const version = env.SHIPSITE_EVENT_VERSION;
  if (name === 'checkout_started' && typeof version === 'string' && VERSION_ID.test(version)) fields.site_version_id = version;
  const stored = Object.keys(fields).length ? JSON.stringify(fields) : null;
  try {
    await env.DB.prepare(
      'INSERT INTO shipsite_events(id,name,path,props,occurred_at,sid) VALUES(?,?,?,?,?,?)',
    ).bind(random(), name, path ?? null, stored, new Date().toISOString(), sid ?? null).run();
  } catch { /* analytics never blocks payment */ }
}

// ---- orders ----------------------------------------------------------------

/** The `orders.tier` value for a plan id (schema CHECK: creator|creator-year|studio|studio-year). */
const tierColumn = (planId) => {
  const p = PLAN_IDS[planId];
  return p.interval === 'year' ? `${p.tier}-year` : p.tier;
};
const periodSeconds = (planId) => (PLAN_IDS[planId].interval === 'year' ? 365 * 86400 : 30 * 86400);

async function saveOrder(env, order) {
  // One pending order per user+tier (orders_pending): retire a stale one so a
  // repeat press can start a fresh checkout instead of failing the insert.
  if (order.userId) {
    await env.DB.prepare(
      `UPDATE orders SET status='abandoned' WHERE user_id=? AND tier=? AND status='pending'`,
    ).bind(order.userId, order.tier).run();
  }
  await env.DB.prepare(
    `INSERT INTO orders(id,user_id,tier,amount_cents,currency,intro,status,checkout_id,customer_id,subscription_id,return_to,created_at,event_ids)
     VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  ).bind(
    order.id, order.userId ?? null, order.tier, order.amountCents, order.currency,
    order.intro ? 1 : 0, 'pending', order.checkoutId ?? null, null, null,
    order.returnTo, Math.floor(Date.now() / 1000), '[]',
  ).run();
}

// ---- Stripe session --------------------------------------------------------

/** The intro first-month discount for a plan, as a first-time-customer coupon (created once, reused). */
async function introCoupon(env, planId, fetchImpl) {
  const plan = PLAN_IDS[planId];
  const tier = TIERS_BY_ID()[plan.tier];
  const intro = tier?.intro?.[plan.interval === 'year' ? 'annual' : 'monthly'];
  if (!intro) return null;
  const amountOff = Math.round((plan.amount - intro) * 100);
  if (amountOff <= 0) return null;
  const project = env?.SHIPSITE_PROJECT_ID ?? '';
  const couponId = `intro-${plan.tier}-${String(project).replace(/[^a-z0-9]/gi, '').slice(0, 14)}`.toLowerCase();
  const found = await stripeRequest(env, `/coupons/${couponId}`, {}, { project, fetchImpl, method: 'GET' });
  if (!found.ok && found.error !== 'resource_missing') return null;
  if (!found.ok) {
    const made = await stripeRequest(env, '/coupons', {
      id: couponId,
      amount_off: amountOff,
      currency: 'usd',
      duration: 'once',
      name: `${tier.label} — first month intro`,
      metadata: projectMeta(project, plan.tier),
    }, { project, fetchImpl });
    if (!made.ok) return null;
  }
  // The intro price is for a customer's first purchase only: a buyer who
  // cancels cannot come back for the $1.99 first month again. Stripe enforces
  // that on a promotion code, not on the coupon, so checkout applies the code
  // and falls back to the coupon only if the code could not be created.
  const code = `INTRO${plan.tier.toUpperCase()}`;
  const promo = await stripeRequest(env, `/promotion_codes?code=${encodeURIComponent(code)}`, {}, { project, fetchImpl, method: 'GET' });
  if (promo.ok && promo.data.data?.length) return { coupon: couponId, promotionCode: promo.data.data[0].id };
  const madeCode = await stripeRequest(env, '/promotion_codes', {
    coupon: couponId,
    code,
    active: 'true',
    restrictions: { first_time_transaction: 'true' },
    metadata: projectMeta(project, plan.tier),
  }, { project, fetchImpl });
  return madeCode.ok ? { coupon: couponId, promotionCode: madeCode.data.id } : { coupon: couponId };
}

const TIERS_BY_ID = () => ({
  creator: { label: 'Creator', intro: { monthly: 1.99 } },
  // The page states no Studio intro price, so Studio sells at $24.99 from month one.
  studio: { label: 'Studio' },
});

async function stripeCheckout(env, { planId, amount, origin, cancelUrl, fetchImpl }) {
  let price = priceForPlan(env, planId);
  if (price.code === 'missing_price') {
    // The owner's test-mode key is bound but no price id is configured yet:
    // make this site's own product and prices (tagged with the project id).
    const made = await ensureTierProducts(env, { project: env?.SHIPSITE_PROJECT_ID, fetchImpl });
    if (!made.ok) return { ok: false, error: made.error };
    price = priceForPlan(env, planId);
  }
  if (price.code) return { ok: false, error: price.code };
  const project = env?.SHIPSITE_PROJECT_ID;
  const orderId = 'ord_' + random();
  const meta = { ...projectMeta(project, planId), shipsite_order_id: orderId };
  const params = {
    mode: 'subscription',
    'line_items[0][quantity]': 1,
    'line_items[0][price]': price.price,
    success_url: `${origin}/api/pay/return?order=${orderId}&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: cancelUrl,
    client_reference_id: orderId,
    metadata: meta,
    'subscription_data[metadata]': meta,
  };
  const coupon = await introCoupon(env, planId, fetchImpl);
  if (coupon?.promotionCode) {
    // The promotion code carries the first-time-transaction restriction; the
    // bare coupon alone would apply to anyone, so the code is preferred.
    params['discounts[0][promotion_code]'] = coupon.promotionCode;
  } else if (coupon?.coupon) {
    params['discounts[0][coupon]'] = coupon.coupon;
  }
  const made = await stripeRequest(env, '/checkout/sessions', params, { project, fetchImpl });
  if (!made.ok) return { ok: false, error: made.error };
  return { ok: true, data: made.data, orderId };
}

// ---- grant -----------------------------------------------------------------

/**
 * Grant `order` once. Returns true only when this call flipped the row from
 * pending to paid (webhook retries and the return readback both come here).
 */
async function grantOrder(env, order, extra) {
  if (!env?.DB || !order?.userId) return false;
  const now = Math.floor(Date.now() / 1000);
  const flipped = await env.DB.prepare(
    `UPDATE orders SET status='paid', verified_at=?, customer_id=COALESCE(?,customer_id),
       subscription_id=COALESCE(?,subscription_id), payment_intent=COALESCE(?,payment_intent)
     WHERE id=? AND status='pending'`,
  ).bind(now, extra.customerId ?? null, extra.subscriptionId ?? null, extra.paymentIntent ?? null, order.id).run();
  if (!flipped.meta?.changes) return false;
  const periodEnd = extra.periodEnd ?? now + periodSeconds(order.planId);
  const periodStart = extra.periodStart ?? now;
  await env.DB.prepare(
    `INSERT INTO plans(user_id,order_id,customer_id,subscription_id,tier,status,period_start,period_end,cancel_at_period_end,last_event_at,verified_at)
     VALUES(?,?,?,?,?,?,?,?,0,?,?)
     ON CONFLICT(user_id) DO UPDATE SET order_id=excluded.order_id, customer_id=excluded.customer_id,
       subscription_id=excluded.subscription_id, tier=excluded.tier, status=excluded.status,
       period_start=excluded.period_start, period_end=excluded.period_end,
       last_event_at=excluded.last_event_at, verified_at=excluded.verified_at`,
  ).bind(order.userId, order.id, extra.customerId ?? '', extra.subscriptionId ?? '', tierColumn(order.planId), 'active', periodStart, periodEnd, now, now).run();
  await recordEvent(env, 'purchase', '/pricing/', { tier: tierColumn(order.planId), amount_usd: order.amountCents / 100, provider: 'stripe', order_id: order.id }, order.userId);
  return true;
}

// ---- routes ----------------------------------------------------------------

/**
 * Whether the request came from a real browser navigation (a link the visitor
 * clicked) rather than a page's own fetch/XHR. A browser navigation carries
 * `Accept: text/html` and/or the `Sec-Fetch-Mode: navigate` header; an XHR or
 * `fetch()` from the page does not.
 */
function isBrowserNavigation(req) {
  const accept = req.headers.get('accept') || '';
  const mode = req.headers.get('sec-fetch-mode') || '';
  return accept.includes('text/html') || mode === 'navigate';
}

/**
 * A refusal answered to a visitor's click: a 303 to a page of the site that
 * says, in plain words, what happened and links back — never raw JSON. The
 * plan stays in the query so the page can name it, safely encoded.
 */
function checkoutRefusalRedirect(url, reason) {
  const target = new URL('/pricing/', url.origin);
  target.searchParams.set('checkout', reason);
  const plan = url.searchParams.get('plan');
  if (plan) target.searchParams.set('plan', plan);
  return go(target.pathname + target.search);
}

/** GET /api/pay/checkout?plan=<id>&product=<id> — a hosted Stripe checkout, or an explicit refusal. */
export async function handleCheckout(req, env, ctx) {
  const url = new URL(req.url);
  const planId = url.searchParams.get('plan');
  const product = url.searchParams.get('product');
  if (req.method !== 'GET') return reply({ error: 'method_not_allowed' }, 405);
  // A visitor opening this address by clicking must get a page, not raw JSON.
  // The page's own fetch calls keep the JSON answer they expect.
  if (!saleOpen(env)) {
    if (isBrowserNavigation(req)) return checkoutRefusalRedirect(url, 'unavailable');
    return reply({ error: 'sales_closed' }, 403);
  }
  const plan = PLAN_IDS[planId];
  if (!plan) {
    if (isBrowserNavigation(req)) return checkoutRefusalRedirect(url, 'unavailable');
    return reply({ error: 'unknown_plan' }, 400);
  }
  // The `product` check, when a product param is present, accepts the matching
  // tier id (canonical or legacy alias both resolve to the same tier).
  if (product && product !== planId && product !== plan.tier && product !== tierColumn(planId) && !PLAN_IDS[product]) {
    if (isBrowserNavigation(req)) return checkoutRefusalRedirect(url, 'unavailable');
    return reply({ error: 'unknown_plan' }, 400);
  }
  const user = await sessionUser(env, req);
  // A signed-out buyer goes straight to the hosted checkout as a guest: the
  // order is written without a user, and on return the buyer signs in and the
  // paid session is claimed for that account (checkout=claim). Signing in
  // first sent the browser to accounts.google.com and lost the purchase flow.
  const origin = env?.NEXT_PUBLIC_SITE_URL || url.origin;
  const made = await stripeCheckout(env, {
    planId,
    amount: plan.amount,
    origin,
    cancelUrl: `${origin}/pricing/?checkout=cancelled`,
    fetchImpl: (...a) => (env?.__payment_fetch ? env.__payment_fetch(...a) : fetch(...a)),
  });
  if (!made.ok) {
    // A non-redirecting refusal (unknown plan, unconfigured price, provider
    // error) still must give a browser navigation a page, not raw JSON.
    if (isBrowserNavigation(req)) return checkoutRefusalRedirect(url, 'unavailable');
    return reply({ error: made.error || 'stripe_error' }, made.error === 'missing_price' || made.error === 'unknown_plan' ? 400 : 503);
  }
  const planAmountCents = Math.round(plan.amount * 100);
  const intro = Boolean(made.data?.total_details?.amount_discount);
  await saveOrder(env, {
    id: made.orderId, userId: user?.id ?? null, tier: tierColumn(planId),
    // The order holds what this first charge actually takes (intro coupon included),
    // so both the readback and the webhook verify against the same number.
    amountCents: planAmountCents - (made.data?.total_details?.amount_discount ?? 0), currency: 'usd', intro,
    checkoutId: made.data.id, returnTo: '/account/',
  });
  await recordEvent(env, 'checkout_started', '/pricing/', { tier: tierColumn(planId), plan_id: planId, order_id: made.orderId, provider: 'stripe', order_id_digest: await digest(made.orderId) }, user?.id ?? null);
  return go(made.data.url);
}

/** GET /api/pay/return?order=<id>&session_id=... — server-side readback of the original session. Never grants from the redirect itself. */
export async function handleReturn(req, env, ctx) {
  const url = new URL(req.url);
  const orderId = url.searchParams.get('order');
  const sessionId = url.searchParams.get('session_id');
  if (!orderId || !sessionId) return reply({ error: 'bad_request' }, 400);
  if (!env?.DB) return reply({ error: 'not_available' }, 503);
  const order = await env.DB.prepare('SELECT * FROM orders WHERE id=?').bind(orderId).first();
  if (!order || order.checkout_id !== sessionId) return reply({ error: 'order_mismatch' }, 403);
  const user = await sessionUser(env, req);
  if (!user) {
    // A guest order's paid session is claimed for an account on return: sign
    // in, come back to /pricing/ with checkout=claim, and the page re-runs
    // this readback signed in. A /api/ path cannot carry the return, so the
    // claim parameters ride on the pricing page's own query.
    if (isBrowserNavigation(req)) {
      const back = encodeURIComponent(`/pricing/?checkout=claim&order=${encodeURIComponent(orderId)}&session_id=${encodeURIComponent(sessionId)}`);
      return go(`/api/auth/google/start?returnTo=${back}&return_to=${back}`);
    }
    return reply({ error: 'sign_in_required' }, 401);
  }
  if (order.user_id && user.id !== order.user_id) return reply({ error: 'order_mismatch' }, 403);
  if (!order.user_id) {
    // Bind this guest order to the account that came back for it, once.
    const bound = await env.DB.prepare('UPDATE orders SET user_id=? WHERE id=? AND user_id IS NULL').bind(user.id, order.id).run();
    if (bound.meta?.changes) order.user_id = user.id;
    else if (!bound.meta?.changes && order.user_id !== user.id) return reply({ error: 'order_mismatch' }, 403);
  }
  const project = env?.SHIPSITE_PROJECT_ID;
  const got = await stripeRequest(env, `/checkout/sessions/${sessionId}?expand[]=subscription`, {}, { project, fetchImpl: (...a) => (env?.__payment_fetch ? env.__payment_fetch(...a) : fetch(...a)), method: 'GET' });
  if (!got.ok) return reply({ error: got.error }, 503);
  const s = got.data;
  const meta = s?.metadata ?? {};
  if (meta.shipsite_project_id !== project || meta.shipsite_order_id !== order.id || s?.client_reference_id !== order.id) {
    return reply({ error: 'project_mismatch' }, 403);
  }
  if (s?.payment_status !== 'paid' || s?.amount_total !== order.amount_cents || s?.currency !== order.currency) {
    return reply({ error: 'payment_not_settled' }, 402);
  }
  await grantOrder(env, order, {
    subscriptionId: typeof s.subscription === 'object' ? s.subscription?.id : s.subscription,
    customerId: s.customer,
    paymentIntent: s.payment_intent,
  });
  return go('/account/?checkout=success');
}

/** GET /api/pay/plan — the signed-in buyer's current entitlement. A visitor
 * without a session cookie gets only the free plan and the public limits; no
 * buyer identity, grant or private offer ever reaches an unverified call. */
export async function handlePlan(req, env, ctx) {
  const user = await sessionUser(env, req);
  if (!user || !env?.DB) {
    return reply({ plan: { tier: 'free', status: 'active' }, limits: { uses_per_month: 30, exports_per_month: 1, project_slots: 10, batch_exports: 1 } });
  }
  const row = await env.DB.prepare(
    `SELECT tier, status, period_end, cancel_at_period_end FROM plans
     WHERE user_id=? AND status='active' AND period_end > ? ORDER BY period_end DESC LIMIT 1`,
  ).bind(user.id, Math.floor(Date.now() / 1000)).first();
  return reply(row ? { plan: { tier: row.tier, status: row.status, renews_at: row.period_end, cancel_at_period_end: Boolean(row.cancel_at_period_end) } } : { plan: null });
}

/**
 * POST /api/pay/restore — a guest buyer's second device: they sign in, and the
 * account's verified email is matched server-side against the provider's
 * customers. Only a subscription tagged with this project, whose price maps
 * exactly to one contract plan (id, interval and amount), is granted — through
 * the same idempotent grantOrder path the webhook uses. A return URL, a
 * success page or a claimed tier never grants; nothing unverifiable is granted.
 */
export async function handleRestore(req, env, ctx) {
  if (req.method !== 'POST') return reply({ error: 'method_not_allowed' }, 405);
  if (!env?.DB) return reply({ error: 'not_available' }, 503);
  const project = env?.SHIPSITE_PROJECT_ID;
  const key = env?.PAYMENT_TEST_SECRET_KEY || env?.PAYMENT_SECRET_KEY || '';
  if (!key || !env?.PAYMENT_PROVIDER || !project) return reply({ error: 'stripe_not_connected' }, 503);
  const user = await sessionUser(env, req);
  if (!user) return reply({ error: 'sign_in_required' }, 401);
  const fetchImpl = (...a) => (env?.__payment_fetch ? env.__payment_fetch(...a) : fetch(...a));
  const found = await stripeRequest(env, `/customers?email=${encodeURIComponent(user.email)}&limit=10`, {}, { project, fetchImpl, method: 'GET' });
  if (!found.ok) return reply({ error: found.error }, 503);
  const prices = configuredPrices(env);
  let match = null;
  for (const customer of found.data?.data ?? []) {
    const subs = await stripeRequest(env, `/subscriptions?customer=${encodeURIComponent(customer.id)}&limit=20`, {}, { project, fetchImpl, method: 'GET' });
    if (!subs.ok) return reply({ error: subs.error }, 503);
    for (const sub of subs.data?.data ?? []) {
      const meta = sub?.metadata ?? {};
      if (meta.shipsite_project_id !== project) continue;
      if (!['active', 'trialing', 'past_due'].includes(sub.status)) continue;
      const priceId = sub.items?.data?.[0]?.price?.id;
      const planId = PLAN_IDS_LIST.find((id) => {
        const p = PLAN_IDS[id];
        return p && prices[p.tier]?.[p.interval === 'year' ? 'annual' : 'monthly'] === priceId;
      });
      // No contract price matches this subscription's price id, or its charged
      // amount disagrees with the contract: leave it ungranted.
      if (!planId) continue;
      const charged = sub.items?.data?.[0]?.price?.unit_amount;
      if (charged != null && charged !== Math.round(PLAN_IDS[planId].amount * 100)) continue;
      match = { sub, planId };
      break;
    }
    if (match) break;
  }
  if (!match) return reply({ error: 'no_purchase_found' }, 404);
  const { sub, planId } = match;
  const existing = await env.DB.prepare(
    'SELECT * FROM orders WHERE subscription_id=? AND user_id=? ORDER BY created_at DESC LIMIT 1',
  ).bind(sub.id, user.id).first();
  if (existing?.status === 'paid') return reply({ ok: true, tier: existing.tier, restored: false });
  const amountCents = sub.items?.data?.[0]?.price?.unit_amount ?? Math.round(PLAN_IDS[planId].amount * 100);
  const orderId = existing?.id ?? 'ord_' + random();
  if (!existing) {
    await saveOrder(env, {
      id: orderId, userId: user.id, tier: tierColumn(planId), amountCents,
      currency: sub.currency || 'usd', intro: false, checkoutId: null, returnTo: '/account/',
    });
    await env.DB.prepare('UPDATE orders SET subscription_id=?, customer_id=? WHERE id=?').bind(
      sub.id, typeof sub.customer === 'object' ? sub.customer?.id : (sub.customer ?? null), orderId,
    ).run();
  }
  const granted = await grantOrder(env, { id: orderId, userId: user.id, planId, amountCents }, {
    subscriptionId: sub.id,
    customerId: typeof sub.customer === 'object' ? sub.customer?.id : sub.customer,
    periodStart: sub.current_period_start ?? undefined,
    periodEnd: sub.current_period_end ?? undefined,
  });
  return reply({ ok: true, tier: tierColumn(planId), restored: granted });
}
