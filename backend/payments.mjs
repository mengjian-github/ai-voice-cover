// The site's own Stripe subscription payments (.shipsite/plan/backend-contract.md).
// Dormant by design: the site launches free first, so with no payment key bound every
// route keeps its not-connected answer and no page shows a checkout control. The flow
// turns on by itself once the owner's keys and this site's own price ids are bound.
// Preview charges with the test key, production with the live key — chosen by the
// environment it runs in, never by which key happens to be present. Test-mode revenue
// records carry props.test=true so Studio keeps them out of real revenue.

const TIERS = {
  creator: { amount: 899, period: 'month', intro: 199, limits: { usage_per_month: 30, enhanced_exports_per_month: 30, saved_projects: 10 } },
  'creator-year': { amount: 8990, period: 'year', limits: { usage_per_month: 30, enhanced_exports_per_month: 30, saved_projects: 10 } },
  studio: { amount: 2499, period: 'month', limits: { usage_per_month: 120, enhanced_exports_per_month: 120, saved_projects: 40, exports_per_batch: 8 } },
  'studio-year': { amount: 24990, period: 'year', limits: { usage_per_month: 120, enhanced_exports_per_month: 120, saved_projects: 40, exports_per_batch: 8 } },
};
const PRICE_VARS = { creator: 'PAYMENT_PRICE_CREATOR', 'creator-year': 'PAYMENT_PRICE_CREATOR_YEAR', studio: 'PAYMENT_PRICE_STUDIO', 'studio-year': 'PAYMENT_PRICE_STUDIO_YEAR' };
const FREE = { tier: 'free', limits: { enhanced_exports_per_month: 0, metered_units_per_month: 0, saved_projects: 0 }, basic_export_unlimited: true };
// The contract's plan shape: metered units are the pricing contract's monthly uses.
const planLimits = (tier) => {
  const l = TIERS[tier]?.limits;
  if (!l) return FREE.limits;
  return { enhanced_exports_per_month: l.enhanced_exports_per_month, metered_units_per_month: l.usage_per_month, saved_projects: l.saved_projects, ...(l.exports_per_batch ? { exports_per_batch: l.exports_per_batch } : {}) };
};
const ENTITLED = new Set(['active', 'trialing', 'canceling', 'canceled']);
const enc = new TextEncoder();
const now = () => Math.floor(Date.now() / 1000);
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const shaHex = async (s) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
const digest = async (s) => b64url(await crypto.subtle.digest('SHA-256', enc.encode(s)));
const randomId = (prefix) => prefix + hex(crypto.getRandomValues(new Uint8Array(8)));
const hmacHex = async (secret, msg) => {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(msg)));
};
const safeEqual = (a, b) => {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
};

const isProd = (env) => env.SHIPSITE_ENVIRONMENT === 'production';
const secretKey = (env) => (isProd(env) ? env.PAYMENT_SECRET_KEY : env.PAYMENT_TEST_SECRET_KEY) || '';
const hookSecret = (env) => (isProd(env) ? env.PAYMENT_WEBHOOK_SECRET : env.PAYMENT_TEST_WEBHOOK_SECRET) || '';
const keyMode = (key) => (/^(sk|rk)_live_/.test(key || '') ? 'live' : 'test');
const priceId = (env, tier) => env[PRICE_VARS[tier]] || '';
const catalog = (env) => Object.keys(TIERS).filter((t) => priceId(env, t));
const testFlag = (env) => (keyMode(secretKey(env)) === 'test' ? { test: true } : {});

const cookie = (req, name) => (req.headers.get('Cookie') || '').split(';').map((x) => x.trim())
  .find((x) => x.startsWith(`__Host-${name}=`))?.slice(name.length + 8);
async function identify(req, env) {
  if (!env.DB) return null;
  for (const [name, kind] of [['session', 'session'], ['buyer', 'buyer']]) {
    const token = cookie(req, name);
    if (!token) continue;
    const row = await env.DB.prepare('SELECT user_id FROM sessions WHERE token_hash=? AND kind=? AND expires_at>?')
      .bind(await digest(token), kind, now()).first();
    if (row?.user_id) return row.user_id;
  }
  return null;
}
const secureCookie = (name, value, age) => `__Host-${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;
const safePath = (target, origin) => {
  try {
    const u = new URL(target || '/pricing/', origin);
    if (u.origin !== origin || !u.pathname.startsWith('/') || u.pathname.startsWith('//') || u.pathname.startsWith('/api/')) return '/pricing/';
    return u.pathname + u.search;
  } catch { return '/pricing/'; }
};

async function stripe(env, path, params, method = 'POST', idempotencyKey = '') {
  const res = await fetch('https://api.stripe.com/v1/' + path, {
    method, redirect: 'manual',
    headers: { Authorization: `Bearer ${secretKey(env)}`, ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}), ...(params ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) },
    ...(params ? { body: new URLSearchParams(params) } : {}),
  });
  if (res.status >= 300 && res.status < 400) throw new Error('stripe_redirect_rejected');
  if (!res.ok) throw new Error('stripe_error_' + res.status);
  return res.json();
}

// Deterministic event ids make revenue records idempotent across webhook retries.
const eventId = async (eid, name) => 'evt_' + (await shaHex(eid + ':' + name)).slice(0, 16);
const propsJson = (env, tier, amountUsd, orderId) => JSON.stringify({ tier, amount_usd: amountUsd, currency: 'usd', order_id: orderId, ...testFlag(env) });
// A revenue row is written only when this exact event won the order gate below.
const eventStmt = (env, id, name, props, occurred, oid, created, eid) => env.DB.prepare(
  `INSERT OR IGNORE INTO shipsite_events(id,name,path,props,occurred_at,sid)
   SELECT ?,?,'/pricing/',?,?,NULL FROM orders o
   WHERE o.id=? AND o.last_event_at=? AND EXISTS(SELECT 1 FROM json_each(o.event_ids) WHERE value=?)`
).bind(id, name, props, occurred, oid, created, eid);
// The dedupe + stale gate: append the event id only if unseen and not older than the last applied event.
const gateStmt = (env, oid, eid, created, sets, binds) => env.DB.prepare(
  `UPDATE orders SET event_ids=json_insert(event_ids,'$[#]',?), last_event_at=?${sets ? ', ' + sets : ''}
   WHERE id=? AND NOT EXISTS(SELECT 1 FROM json_each(event_ids) WHERE value=?) AND last_event_at<=?`
).bind(eid, created, ...binds, oid, eid, created);
const planGrant = (env, oid, created, eid, cust, sub, status, ps, pe, canceling) => env.DB.prepare(
  `INSERT INTO plans(user_id,order_id,customer_id,subscription_id,tier,status,period_start,period_end,cancel_at_period_end,last_event_at,verified_at)
   SELECT o.user_id,o.id,?,?,o.tier,?,?,?,?,?,? FROM orders o
   WHERE o.id=? AND o.status='paid' AND o.last_event_at=? AND EXISTS(SELECT 1 FROM json_each(o.event_ids) WHERE value=?)
   ON CONFLICT(user_id) DO UPDATE SET order_id=excluded.order_id,customer_id=excluded.customer_id,subscription_id=excluded.subscription_id,
     tier=excluded.tier,status=excluded.status,period_start=excluded.period_start,period_end=excluded.period_end,
     cancel_at_period_end=excluded.cancel_at_period_end,last_event_at=excluded.last_event_at,verified_at=excluded.verified_at
   WHERE excluded.last_event_at>plans.last_event_at`
).bind(cust, sub, status, ps, pe, canceling, created, created, oid, created, eid);
// State changes (renewal, cancellation, refund) apply only while this event holds the gate.
const planState = (env, oid, created, eid, sets, binds) => env.DB.prepare(
  `UPDATE plans SET ${sets}, last_event_at=?
   WHERE order_id=? AND last_event_at<=? AND EXISTS(
     SELECT 1 FROM orders o WHERE o.id=plans.order_id AND o.last_event_at=? AND EXISTS(SELECT 1 FROM json_each(o.event_ids) WHERE value=?))`
).bind(...binds, created, oid, created, created, eid);

export async function pay(req, env) {
  const url = new URL(req.url), path = url.pathname, q = url.searchParams;
  const headers = new Headers({ 'Cache-Control': 'private, no-store' });
  const json = (data, status = 200) => Response.json(data, { status, headers });
  const go = (location, status = 302) => { headers.set('Location', location); return new Response(null, { status, headers }); };
  const html = (req.headers.get('Accept') || '').includes('text/html');
  const key = secretKey(env), bound = Boolean(key && env.DB);
  const notConnected = () => (html ? go('/pricing/') : json({ error: 'stripe_not_connected' }, 503));

  if (path === '/api/pay/status') {
    return json({ keysBound: bound, mode: keyMode(key), project: env.SHIPSITE_PROJECT_ID || null, products: bound ? catalog(env) : [] });
  }

  if (path === '/api/pay/plan') {
    const user = await identify(req, env);
    if (!user) return json(FREE);
    const plan = await env.DB.prepare('SELECT * FROM plans WHERE user_id=?').bind(user).first();
    if (plan && ENTITLED.has(plan.status) && plan.period_end > now() && plan.status !== 'refunded') {
      return json({ tier: plan.tier, limits: planLimits(plan.tier), basic_export_unlimited: true, period_end: plan.period_end, cancel_at_period_end: Boolean(plan.cancel_at_period_end) });
    }
    return json(FREE);
  }

  if (path === '/api/pay/checkout') {
    if (!bound) return notConnected();
    if (!['GET', 'POST'].includes(req.method)) return html ? go('/pricing/') : json({ error: 'method_not_allowed' }, 405);
    let body = {};
    if (req.method === 'POST') { try { body = await req.json(); } catch { body = {}; } }
    const wantsJson = req.method === 'POST' && !html;
    const tier = String(body.tier || q.get('tier') || q.get('plan') || '');
    if (!TIERS[tier] || !priceId(env, tier)) return wantsJson ? json({ error: 'invalid_tier' }, 400) : go('/pricing/');
    const user = await identify(req, env);
    if (!user) {
      // Anonymous checkout continues through Google sign-in and returns to the same decision.
      const googleReady = Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
      if (googleReady) return go('/api/auth/google/start?returnTo=' + encodeURIComponent('/pricing/?checkout=' + tier));
      return html ? go('/pricing/?payment=sign_in_required') : json({ error: 'google_auth_not_configured' }, 409);
    }
    const returnTo = safePath(body.return_to || q.get('return_to'), url.origin);
    const coupon = env.PAYMENT_INTRO_COUPON || '';
    const paidBefore = await env.DB.prepare('SELECT 1 AS x FROM orders WHERE user_id=? AND verified_at IS NOT NULL LIMIT 1').bind(user).first();
    const intro = tier === 'creator' && Boolean(coupon) && !paidBefore;
    const amount = intro ? TIERS.creator.intro : TIERS[tier].amount;
    const t = now();
    let order = await env.DB.prepare("SELECT * FROM orders WHERE user_id=? AND tier=? AND status='pending' AND expires_at>?").bind(user, tier, t).first();
    if (!order) {
      const id = randomId('ord_');
      await env.DB.prepare("INSERT OR IGNORE INTO orders(id,user_id,tier,amount_cents,currency,status,intro,return_to,created_at,expires_at) VALUES(?,?,?,?,?,'pending',?,?,?,?)")
        .bind(id, user, tier, amount, 'usd', intro ? 1 : 0, returnTo, t, t + 86400).run();
      order = await env.DB.prepare('SELECT * FROM orders WHERE id=?').bind(id).first();
    }
    const userRow = await env.DB.prepare('SELECT email FROM users WHERE id=?').bind(user).first();
    const params = {
      mode: 'subscription',
      'line_items[0][price]': priceId(env, tier),
      'line_items[0][quantity]': '1',
      client_reference_id: order.id,
      success_url: url.origin + '/api/pay/return?session_id={CHECKOUT_SESSION_ID}',
      cancel_url: url.origin + '/pricing/?checkout=canceled&plan=' + encodeURIComponent(tier),
      'metadata[order_id]': order.id,
      'metadata[shipsite_project_id]': env.SHIPSITE_PROJECT_ID || '',
      'metadata[shipsite_tier_id]': tier,
      'subscription_data[metadata][order_id]': order.id,
      'subscription_data[metadata][shipsite_tier_id]': tier,
      'subscription_data[metadata][shipsite_project_id]': env.SHIPSITE_PROJECT_ID || '',
      expires_at: String(t + 3600),
    };
    if (userRow?.email) params.customer_email = userRow.email;
    if (intro) params['discounts[0][coupon]'] = coupon;
    let session;
    try { session = await stripe(env, 'checkout/sessions', params, 'POST', order.id); }
    catch { return json({ error: 'payment_provider_error' }, 502); }
    await env.DB.prepare('UPDATE orders SET checkout_id=?, customer_id=?, amount_cents=?, intro=?, return_to=?, expires_at=? WHERE id=?')
      .bind(session.id, session.customer || null, amount, intro ? 1 : 0, returnTo, t + 86400, order.id).run();
    return wantsJson ? json({ url: session.url, order_id: order.id, amount_usd: amount / 100, intro }) : go(session.url);
  }

  if (path === '/api/pay/return') {
    // A return URL never grants access; only the verified webhook does.
    const sid = q.get('session_id') || q.get('checkout_id');
    const order = sid ? await env.DB.prepare('SELECT * FROM orders WHERE checkout_id=?').bind(sid).first() : null;
    const user = await identify(req, env);
    if (order && order.status === 'paid' && user && user === order.user_id) {
      const token = b64url(crypto.getRandomValues(new Uint8Array(32)));
      await env.DB.prepare("INSERT INTO sessions(token_hash,user_id,kind,expires_at) VALUES(?,?, 'buyer', ?)")
        .bind(await digest(token), user, now() + 30 * 86400).run();
      headers.append('Set-Cookie', secureCookie('buyer', token, 30 * 86400));
      const back = new URL(safePath(order.return_to, url.origin), url.origin);
      back.searchParams.set('payment', 'confirmed');
      return go(back.pathname + back.search);
    }
    return go('/pricing/?payment=unconfirmed');
  }

  if (path === '/api/pay/portal') {
    if (!bound) return notConnected();
    const user = await identify(req, env);
    if (!user) return html ? go('/pricing/') : json({ error: 'sign_in_required' }, 401);
    const plan = await env.DB.prepare('SELECT customer_id FROM plans WHERE user_id=?').bind(user).first();
    if (!plan?.customer_id) return json({ error: 'no_subscription' }, 409);
    let session;
    try { session = await stripe(env, 'billing_portal/sessions', { customer: plan.customer_id, return_url: url.origin + '/pricing/' }); }
    catch { return json({ error: 'payment_provider_error' }, 502); }
    return html ? go(session.url) : json({ url: session.url });
  }

  if (path === '/api/pay/webhook') {
    if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
    const raw = await req.text();
    const secret = hookSecret(env);
    const sig = req.headers.get('Stripe-Signature') || '';
    const parts = Object.fromEntries(sig.split(',').map((p) => p.split('=').map((s) => s.trim())).filter((p) => p.length === 2).map(([k, v]) => [k, v]));
    const t = Number(parts.t);
    const valid = secret && Number.isFinite(t) && Math.abs(now() - t) <= 300 && parts.v1
      && safeEqual(await hmacHex(secret, `${t}.${raw}`), parts.v1);
    if (!valid) return json({ error: 'invalid_signature' }, 400); // before any readiness check or DB write
    let event;
    try { event = JSON.parse(raw); } catch { return json({ error: 'invalid_payload' }, 400); }
    if (Boolean(event.livemode) !== (keyMode(key) === 'live')) return json({ error: 'livemode_mismatch' }, 400);
    try { return await applyEvent(env, event, json); }
    catch { return json({ error: 'payment_provider_error' }, 502); }
  }

  return json({ error: 'not_found' }, 404);
}

async function applyEvent(env, event, json) {
  const db = env.DB, obj = event.data?.object || {}, created = Number(event.created) || now(), eid = String(event.id || '');
  const type = event.type;
  const received = (extra = {}) => json({ ok: true, received: true, ...extra });

  if (type === 'checkout.session.completed') {
    const oid = obj.metadata?.order_id;
    const order = oid ? await db.prepare('SELECT * FROM orders WHERE id=?').bind(oid).first() : null;
    if (!order) return received({ ignored: 'unknown_order' });
    if (obj.mode !== 'subscription' || obj.payment_status !== 'paid' || obj.currency !== 'usd'
      || obj.amount_total !== order.amount_cents || !obj.subscription
      || (order.customer_id && obj.customer && obj.customer !== order.customer_id)) {
      return json({ error: 'verification_failed' }, 400);
    }
    let sub;
    try { sub = await stripe(env, 'subscriptions/' + obj.subscription, null, 'GET'); }
    catch { return json({ error: 'payment_provider_error' }, 502); }
    const active = sub.status === 'active' || sub.status === 'trialing';
    const ps = sub.current_period_start || created, pe = sub.current_period_end || created;
    const status = active ? 'active' : (sub.status === 'past_due' || sub.status === 'unpaid' ? 'past_due' : 'incomplete');
    const amountUsd = order.amount_cents / 100;
    const results = await db.batch([
      gateStmt(env, order.id, eid, created, "status='paid', verified_at=?, customer_id=?, subscription_id=?", [created, obj.customer || order.customer_id, obj.subscription]),
      planGrant(env, order.id, created, eid, obj.customer || order.customer_id, obj.subscription, status, ps, pe, 0),
      eventStmt(env, await eventId(eid, 'purchase'), 'purchase', propsJson(env, order.tier, amountUsd, order.id), created, order.id, created, eid),
      eventStmt(env, await eventId(eid, 'checkout_completed'), 'checkout_completed', propsJson(env, order.tier, amountUsd, order.id), created, order.id, created, eid),
    ]);
    return received({ duplicate: results[0].meta.changes === 0 });
  }

  if (type === 'invoice.paid' || type === 'invoice.payment_succeeded') {
    if (obj.billing_reason === 'subscription_create') return received({ ignored: 'handled_by_checkout' });
    const subId = obj.subscription;
    const plan = subId ? await db.prepare('SELECT * FROM plans WHERE subscription_id=?').bind(subId).first() : null;
    if (!plan) return received({ ignored: 'unknown_subscription' });
    const expected = TIERS[plan.tier]?.amount;
    if (obj.currency !== 'usd' || obj.amount_paid !== expected) return json({ error: 'verification_failed' }, 400);
    const pe = obj.lines?.data?.[0]?.period?.end || plan.period_end;
    const ps = obj.lines?.data?.[0]?.period?.start || plan.period_start;
    const results = await db.batch([
      gateStmt(env, plan.order_id, eid, created, '', []),
      planState(env, plan.order_id, created, eid, "status='active', period_start=?, period_end=?", [ps, pe]),
      eventStmt(env, await eventId(eid, 'purchase'), 'purchase', propsJson(env, plan.tier, obj.amount_paid / 100, plan.order_id), created, plan.order_id, created, eid),
    ]);
    return received({ duplicate: results[0].meta.changes === 0 });
  }

  if (type === 'customer.subscription.updated' || type === 'customer.subscription.deleted') {
    const plan = await db.prepare('SELECT * FROM plans WHERE subscription_id=?').bind(obj.id).first();
    if (!plan) return received({ ignored: 'unknown_subscription' });
    const deleted = type === 'customer.subscription.deleted';
    const pe = obj.current_period_end || plan.period_end;
    let status;
    if (deleted) status = 'canceled';
    else if (obj.status === 'active' || obj.status === 'trialing') status = obj.cancel_at_period_end ? 'canceling' : 'active';
    else if (obj.status === 'past_due' || obj.status === 'unpaid') status = 'past_due';
    else status = 'canceled';
    const results = await db.batch([
      gateStmt(env, plan.order_id, eid, created, '', []),
      planState(env, plan.order_id, created, eid, 'status=?, period_end=?, cancel_at_period_end=?', [status, pe, obj.cancel_at_period_end || deleted ? 1 : 0]),
    ]);
    return received({ duplicate: results[0].meta.changes === 0 });
  }

  if (type === 'charge.refunded') {
    const subId = obj.subscription;
    const plan = subId ? await db.prepare('SELECT * FROM plans WHERE subscription_id=?').bind(subId).first() : null;
    const order = plan ? await db.prepare('SELECT * FROM orders WHERE id=?').bind(plan.order_id).first() : null;
    if (!order) return received({ ignored: 'unknown_order' });
    const amountUsd = (obj.amount_refunded || order.amount_cents) / 100;
    const results = await db.batch([
      gateStmt(env, order.id, eid, created, "status='refunded'", []),
      planState(env, order.id, created, eid, "status='refunded', period_end=?", [created]),
      eventStmt(env, await eventId(eid, 'refund'), 'refund', propsJson(env, order.tier, amountUsd, order.id), created, order.id, created, eid),
    ]);
    return received({ duplicate: results[0].meta.changes === 0 });
  }

  return received({ ignored: type });
}
