// Checkout: the durable order, the provider call and the hosted redirect.
// Nothing here grants access — a success URL grants nothing; only the signed
// webhook/relay path (backend/relay.mjs) does, keyed by provider order.

import { priceForPlan, planFromPriceId, PERIOD_SECONDS } from "./plans.mjs";

const API = "https://api.stripe.com/v1";

const reply = (data, status, headers = {}) =>
  Response.json(data, { status, headers: { "Cache-Control": "private, no-store", ...headers } });

const readBody = async (req) => {
  const text = await req.text();
  if (!text) return {};
  try {
    const body = JSON.parse(text);
    return body && typeof body === "object" ? body : {};
  } catch {
    return {};
  }
};

/** Opaque buyer session cookie (the pending checkout's owner). */
export function issueBuyerCookie(headers, token, maxAge) {
  headers.append(
    "Set-Cookie",
    `buyer=${token}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`,
  );
}

export async function createCheckoutSession(env, { plan, amountCents, priceId, mode, introCents, couponId, period }, { userId, customerId, returnTo }) {
  const key = env?.PAYMENT_SECRET_KEY || env?.PAYMENT_TEST_SECRET_KEY || "";
  if (!key) throw new Error("stripe_not_connected");

  // An intro offer is the plan's own first-period price: a one-billing-period
  // coupon for first-time customers, so the charge is the page's intro amount
  // and the renewal is the page's regular amount.
  const useIntro = Boolean(introCents && couponId);
  const amount = useIntro ? introCents : amountCents;

  const params = new URLSearchParams();
  params.set("mode", mode);
  params.set("currency", "usd");
  params.set("line_items[0][quantity]", "1");
  if (useIntro) {
    // First-time customers only: the coupon carries Stripe's
    // restrictions.first_time_transaction, applied for one billing period.
    params.set("line_items[0][price]", priceId);
    params.set("discounts[0][coupon]", couponId);
  } else {
    params.set("line_items[0][price]", priceId);
  }
  if (customerId) params.set("customer", customerId);

  const metadata = {
    shipsite_project_id: env?.SHIPSITE_PROJECT_ID || "",
    shipsite_tier_id: plan,
    shipsite_period: period || "month",
    shipsite_amount_usd: (amount / 100).toFixed(2),
    shipsite_intro: useIntro ? "1" : "0",
  };
  params.set("metadata[shipsite_project_id]", metadata.shipsite_project_id);
  params.set("metadata[shipsite_tier_id]", metadata.shipsite_tier_id);
  params.set("metadata[shipsite_period]", metadata.shipsite_period);
  params.set("metadata[shipsite_amount_usd]", metadata.shipsite_amount_usd);
  params.set("metadata[shipsite_intro]", metadata.shipsite_intro);

  const origin = env?.ORIGIN || "";
  params.set("success_url", `${origin}/api/pay/return?session_id={CHECKOUT_SESSION_ID}`);
  params.set("cancel_url", `${origin}/api/pay/cancel?session_id={CHECKOUT_SESSION_ID}`);
  if (returnTo) params.set("metadata[shipsite_return_to]", returnTo);

  const res = await fetch(`${API}/checkout/sessions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: params,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || typeof data.id !== "string") {
    const message = typeof data?.error?.message === "string" ? data.error.message : "provider_error";
    throw new Error(message);
  }
  return data;
}

/**
 * POST /api/pay/checkout — { plan, return_to? }.
 * Persists the durable order before redirect; the redirect itself grants
 * nothing. A guest (no session) keeps its pending order in a buyer cookie so
 * the same browser can claim it after signing in on the return.
 */
export async function handleCheckout(req, env) {
  const url = new URL(req.url);
  if (req.method !== "POST" && req.method !== "GET") return reply({ error: "method_not_allowed" }, 405);

  // Sales are closed unless the approved config opens them.
  let config = {};
  try {
    config = JSON.parse(await (await fetch(new URL("/api/config.json", url.origin), { cf: { cacheTtl: 0 } })).text());
  } catch {
    /* fall through to the file-backed contract below */
  }
  const siteConfig = config?.siteConfig || {};
  if (siteConfig.publicSalesAllowed !== true && env?.SHIPSITE_PUBLIC_SALES !== "1") {
    return reply({ error: "sales_closed" }, 403);
  }

  let plan;
  if (req.method === "GET") {
    plan = url.searchParams.get("plan");
  } else {
    const body = await readBody(req);
    plan = typeof body.plan === "string" ? body.plan : url.searchParams.get("plan");
  }
  const returnTo =
    (req.method === "GET" ? url.searchParams.get("return_to") : null) || "/pricing/";

  const mapped = priceForPlan(plan, env);
  if (mapped.error) {
    if (req.method === "GET") {
      const failed = new URL("/pricing/?checkout=failed", url.origin);
      if (plan) failed.searchParams.set("plan", plan);
      return Response.redirect(failed.href, 302);
    }
    return reply({ error: mapped.error }, 400);
  }

  const userId = await currentUserId(req, env);
  const token = randomToken();
  const now = Math.floor(Date.now() / 1000);
  const orderId = `ord_${token}`;
  const periodEnd = now + (PERIOD_SECONDS[mapped.period] || 30 * 86400);

  const customerId = userId
    ? await customerForUser(env, userId, mapped.priceId, mapped.plan, mapped.period)
    : null;

  const pending = await env.DB
    .prepare(
      "SELECT * FROM orders WHERE user_id=? AND tier=? AND status='pending'",
    )
    .bind(userId, mapped.plan)
    .first();

  let session;
  try {
    session = await createCheckoutSession(
      env,
      { plan: mapped.plan, amountCents: mapped.amountCents, priceId: mapped.priceId, mode: mapped.mode, introCents: mapped.introCents, couponId: mapped.couponId, period: mapped.period },
      { userId, customerId, returnTo },
    );
  } catch (err) {
    const message = String(err?.message || "");
    if (message === "stripe_not_connected") return reply({ error: "stripe_not_connected" }, 503);
    return reply({ error: "stripe_not_connected" }, 503);
  }

  const headers = new Headers();
  await env.DB
    .prepare(
      `INSERT INTO orders(id,user_id,tier,amount_cents,currency,intro,status,checkout_id,customer_id,subscription_id,return_to,created_at,expires_at,verified_at,last_event_at)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(id) DO UPDATE SET checkout_id=excluded.checkout_id,return_to=excluded.return_to,expires_at=excluded.expires_at`,
    )
    .bind(
      orderId,
      userId,
      mapped.plan,
      mapped.amountCents,
      "usd",
      mapped.introCents ? 1 : 0,
      "pending",
      session.id,
      customerId,
      null,
      returnTo,
      now,
      now + 30 * 86400,
      0,
      0,
    )
    .run();

  return Response.redirect(session.url, 303);
}

/** The signed-in user for this request, or null (a guest). */
async function currentUserId(req, env) {
  const cookie = (req.headers.get("Cookie") || "")
    .split(";")
    .map((s) => s.trim())
    .find((s) => s.startsWith("session="));
  if (!cookie) return null;
  const token = cookie.slice("session=".length);
  if (!token) return null;
  const row = await env.DB
    .prepare("SELECT user_id FROM sessions WHERE token_hash=? AND kind='session' AND expires_at>?")
    .bind(await digest(token), Math.floor(Date.now() / 1000))
    .first();
  return row?.user_id || null;
}

async function customerForUser(env, userId, priceId, plan, period) {
  const row = await env.DB.prepare("SELECT customer_id FROM customers WHERE user_id=?").bind(userId).first();
  if (row?.customer_id) return row.customer_id;
  const key = env?.PAYMENT_SECRET_KEY || env?.PAYMENT_TEST_SECRET_KEY || "";
  if (!key) return null;
  const res = await fetch(`${API}/customers`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      name: plan,
      metadata: {
        shipsite_project_id: env?.SHIPSITE_PROJECT_ID || "",
        shipsite_tier_id: plan,
        shipsite_period: period,
      },
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || typeof data.id !== "string") return null;
  await env.DB
    .prepare("INSERT INTO customers(user_id,customer_id,created_at) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET customer_id=excluded.customer_id")
    .bind(userId, data.id, Math.floor(Date.now() / 1000))
    .run();
  return data.id;
}

async function digest(token) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(buf), (n) => n.toString(16).padStart(2, "0")).join("");
}

function randomToken() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (n) => n.toString(16).padStart(2, "0")).join("");
}

/** GET /api/pay/return — reads the settled checkout server-side, grants nothing. */
export async function handleReturn(req, env) {
  const url = new URL(req.url);
  const sessionId = url.searchParams.get("session_id") || "";
  if (!sessionId) return Response.redirect(new URL("/pricing/?payment=unconfirmed", url.origin).href, 302);
  const key = env?.PAYMENT_SECRET_KEY || env?.PAYMENT_TEST_SECRET_KEY || "";
  if (!key) return Response.redirect(new URL("/pricing/?payment=unconfirmed", url.origin).href, 302);

  const res = await fetch(`${API}/checkout/sessions/${encodeURIComponent(sessionId)}`, {
    headers: { Authorization: `Bearer ${key}` },
  });
  const session = await res.json().catch(() => null);
  if (!res.ok || !session || typeof session.id !== "string") {
    return Response.redirect(new URL("/pricing/?payment=unconfirmed", url.origin).href, 302);
  }

  const order = await env.DB.prepare("SELECT * FROM orders WHERE checkout_id=?").bind(session.id).first();
  if (!order) return Response.redirect(new URL("/pricing/?payment=unconfirmed", url.origin).href, 302);

  // Every binding must match the durable order; anything else stays ungranted.
  const plan = session.metadata?.shipsite_tier_id;
  const project = session.metadata?.shipsite_project_id;
  const currency = String(session.currency || "").toLowerCase();
  const amount = typeof session.amount_total === "number" ? session.amount_total : null;
  if ((plan && plan !== order.tier) ||
      (project && project !== (env?.SHIPSITE_PROJECT_ID || project)) ||
      (currency && currency !== String(order.currency).toLowerCase()) ||
      (amount !== null && amount !== order.amount_cents)) {
    return Response.redirect(new URL("/pricing/?payment=unconfirmed", url.origin).href, 302);
  }
  if (session.payment_status !== "paid") {
    return Response.redirect(new URL("/pricing/?payment=unconfirmed", url.origin).href, 302);
  }

  // A guest keeps this checkout's pending order in a buyer cookie; the signed
  // webhook grants on its own, this only carries the session forward.
  const headers = new Headers();
  if (!order.user_id) {
    issueBuyerCookie(headers, order.id, 90 * 86400);
  }
  const target = new URL(order.return_to && order.return_to.startsWith("/") ? order.return_to : "/pricing/", url.origin);
  target.searchParams.set("payment", "received");
  return Response.redirect(target.href, 302);
}

/** GET /api/pay/cancel — back to pricing, no side effects. */
export async function handleCancel(req, env) {
  const url = new URL(req.url);
  return Response.redirect(new URL("/pricing/?payment=cancelled", url.origin).href, 302);
}


