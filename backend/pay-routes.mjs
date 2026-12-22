// The buyer-facing pay routes: status, hosted checkout, the return leg and the
// signed-in entitlement. The contract (backend/plan-contract.mjs) is the only
// source of plan ids and amounts; the browser's query supplies the plan id and
// nothing else. A tier without its Stripe price stays closed (missing_price):
// checkout charges exactly what the page states, intro offer included, and
// never grants from a redirect — the order is verified server-side with the
// provider before the entitlement is written.
import { PLAN_IDS, priceForPlan, salesState, introCouponFor } from "./plan-contract.mjs";
import { createCheckoutSession, stripeRequest } from "./stripe.mjs";

const reply = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
const fail = (status, error) => reply({ error }, status);
const go = (location) => new Response(null, { status: 302, headers: { Location: location, "Cache-Control": "no-store" } });
const hex = (bytes) => Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2, "0")).join("");
const digest = async (text) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
const id = () => hex(crypto.getRandomValues(new Uint8Array(10)));
const readCookie = (req, name) =>
  (req.headers.get("Cookie") || "").split(";").map((x) => x.trim()).find((x) => x.startsWith(`__Host-${name}=`))?.slice(name.length + 8);

export const LIMITS = {
  creator: { uses: 30, enhanced_exports: 30, local_slots: 10 },
  "creator-year": { uses: 30, enhanced_exports: 30, local_slots: 10 },
  studio: { uses: 120, enhanced_exports: 120, local_slots: 40 },
  "studio-year": { uses: 120, enhanced_exports: 120, local_slots: 40 },
};

async function currentUser(db, req) {
  const token = readCookie(req, "session");
  if (!token) return null;
  return db
    .prepare(
      "SELECT u.id AS user_id FROM users u JOIN sessions s ON s.user_id=u.id WHERE s.token_hash=? AND s.kind='session' AND s.expires_at>?",
    )
    .bind(await digest(token), Math.floor(Date.now() / 1000))
    .first();
}

export async function handleStatus(req, env) {
  const s = salesState(env);
  const project = env.SHIPSITE_PROJECT_ID;
  const prices = Object.keys(PLAN_IDS).map((planId) => priceForPlan(env, planId));
  const products = prices.filter((p) => p.ok).map((p) => p.priceId);
  return reply({
    keysBound: s.keysBound,
    mode: s.mode,
    provider: s.provider,
    project,
    products,
    ready: s.keysBound && products.length === Object.keys(PLAN_IDS).length,
  });
}

export async function handleCheckout(req, env) {
  const db = env.DB;
  const s = salesState(env);
  if (!s.keysBound) return fail(503, "stripe_not_connected");
  const planId = new URL(req.url).searchParams.get("plan") || "";
  const plan = priceForPlan(env, planId);
  if (!plan.ok) return fail(plan.error === "unknown_plan" ? 404 : 503, plan.error);
  const user = await currentUser(db, req);
  if (!user) {
    const here = encodeURIComponent(new URL(req.url).pathname + new URL(req.url).search);
    return go(`/api/auth/google/start?returnTo=${here}`);
  }
  const now = Math.floor(Date.now() / 1000);
  const couponId = introCouponFor(env, planId);
  // The order records the first charge: the intro first-period price when the
  // first-time coupon applies, the page's amount otherwise.
  const firstChargeCents = couponId ? Math.round(plan.intro * 100) : Math.round(plan.amount * 100);
  const orderId = `ord_${id()}`;
  await db
    .prepare(
      "INSERT INTO orders(id,user_id,tier,amount_cents,currency,intro,status,return_to,created_at,expires_at,event_ids,last_event_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
    )
    .bind(orderId, user.user_id, planId, firstChargeCents, "usd", couponId ? 1 : 0, "pending", "/pricing/", now, now + 3600, "[]", 0)
    .run();
  const site = env.NEXT_PUBLIC_SITE_URL || new URL(req.url).origin;
  const result = await createCheckoutSession(env, {
    project: env.SHIPSITE_PROJECT_ID,
    priceId: plan.priceId,
    couponId,
    planId,
    orderId,
    userId: user.user_id,
    mode: "subscription",
    successUrl: `${site}/api/pay/return?order=${orderId}&session_id={CHECKOUT_SESSION_ID}`,
    cancelUrl: `${site}/pricing/?payment=cancelled`,
  });
  if (!result.ok) return fail(503, result.error);
  await db.prepare("UPDATE orders SET checkout_id=? WHERE id=?").bind(result.id, orderId).run();
  return go(result.url);
}

export async function handleReturn(req, env) {
  const db = env.DB;
  const s = salesState(env);
  const q = new URL(req.url).searchParams;
  const orderId = q.get("order") || "";
  const sessionId = q.get("session_id") || "";
  if (!s.keysBound || !orderId || !/^ord_[0-9a-f]{20}$/.test(orderId)) return go("/pricing/?payment=unconfirmed");
  const order = await db.prepare("SELECT * FROM orders WHERE id=?").bind(orderId).first();
  const user = await currentUser(db, req);
  // Only the order's own buyer, verified server-side against the provider,
  // can confirm; a redirect alone never grants.
  if (!order || !user || order.user_id !== user.user_id) return go("/pricing/?payment=unconfirmed");
  if (order.verified_at) return go("/pricing/?payment=confirmed");
  if (!sessionId) return go("/pricing/?payment=unconfirmed");
  const session = await stripeRequest(env, `/checkout/sessions/${encodeURIComponent(sessionId)}`, null, {
    project: env.SHIPSITE_PROJECT_ID,
    method: "GET",
  });
  if (!session.ok) return go("/pricing/?payment=unconfirmed");
  const data = session.data;
  const meta = data?.metadata || {};
  const firstCharge = order.intro ? Math.round((PLAN_IDS[order.tier]?.intro ?? 0) * 100) : Math.round((PLAN_IDS[order.tier]?.amount ?? 0) * 100);
  const paid =
    meta.shipsite_project_id === env.SHIPSITE_PROJECT_ID &&
    meta.shipsite_order_id === orderId &&
    meta.shipsite_plan_id === order.tier &&
    data?.payment_status === "paid" &&
    data?.amount_total === firstCharge &&
    data?.currency === order.currency;
  if (!paid) return go("/pricing/?payment=unconfirmed");
  const now = Math.floor(Date.now() / 1000);
  const tier = PLAN_IDS[order.tier] || {};
  const periodEnd = now + (order.tier.endsWith("-year") ? 365 : 30) * 86400;
  await db
    .prepare(
      `INSERT INTO plans(user_id,order_id,customer_id,subscription_id,tier,status,period_start,period_end,cancel_at_period_end,last_event_at,verified_at)
       VALUES(?,?,?,?,?,'active',?,?,0,?,?)
       ON CONFLICT(user_id) DO UPDATE SET order_id=excluded.order_id,customer_id=excluded.customer_id,subscription_id=excluded.subscription_id,tier=excluded.tier,status='active',period_start=excluded.period_start,period_end=excluded.period_end,last_event_at=excluded.last_event_at,verified_at=excluded.verified_at`,
    )
    .bind(user.user_id, order.id, data.customer, data.subscription, order.tier, now, periodEnd, now, now)
    .run();
  await db
    .prepare("UPDATE orders SET status='verified',verified_at=?,checkout_id=?,customer_id=?,subscription_id=? WHERE id=? AND status='pending'")
    .bind(now, sessionId, data.customer, data.subscription, order.id)
    .run();
  return go("/pricing/?payment=confirmed");
}

export async function handlePlan(req, env) {
  const db = env.DB;
  const user = await currentUser(db, req);
  const row = user
    ? await db
        .prepare("SELECT tier,status,period_end FROM plans WHERE user_id=? AND status='active' AND period_end>?")
        .bind(user.user_id, Math.floor(Date.now() / 1000))
        .first()
    : null;
  if (!row) return reply({ tier: "free", limits: { enhanced_exports: 0 } });
  return reply({ tier: row.tier, limits: LIMITS[row.tier] || { enhanced_exports: 0 } });
}
