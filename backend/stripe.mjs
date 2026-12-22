// The payment provider client: one product per tier, one price per tier and
// amount/interval (pricing.md), every product and price tagged with this
// site's project attribution, and checkout sessions carrying the same tags so
// a webhook or an order read can always be matched back to this project
// (never `stripe_site_not_found`).
//
// Never called without the owner's test-mode key: creating products, prices or
// webhooks without it is impossible, and registering a webhook while sales are
// closed is forbidden. The offline harness injects a mock provider in place of
// fetch and asserts this client's exact mapping.

const API = "https://api.stripe.com/v1";

/** Form encoding for Stripe's flat keys: {a: {b: 1}} -> a[b]=1. */
export function formBody(params) {
  const out = [];
  const push = (key, value) => {
    if (value === undefined || value === null) return;
    if (typeof value === "object" && !Array.isArray(value)) {
      for (const [k, v] of Object.entries(value)) push(key ? `${key}[${k}]` : k, v);
    } else if (Array.isArray(value)) value.forEach((v, i) => push(`${key}[${i}]`, v));
    else out.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
  };
  push("", params);
  return out.join("&");
}

/**
 * Call Stripe. `project` (this site's SHIPSITE_PROJECT_ID) tags every product,
 * price, checkout session and webhook it touches; never a literal and never an
 * empty fallback.
 */
export async function stripeRequest(env, path, params, { project, fetchImpl = fetch, method = "POST" } = {}) {
  const key = env?.PAYMENT_TEST_SECRET_KEY || env?.PAYMENT_SECRET_KEY || "";
  if (!key) return { ok: false, error: "stripe_not_connected" };
  if (!project) return { ok: false, error: "stripe_site_not_found" };
  const url = method === "GET" && params && Object.keys(params).length
    ? `${API}${path}?${formBody(params)}`
    : `${API}${path}`;
  const response = await fetchImpl(url, {
    method,
    headers: {
      Authorization: `Bearer ${key}`,
      ...(method === "POST" ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
      "Stripe-Version": "2024-06-20",
    },
    ...(method === "POST" ? { body: formBody(params) } : {}),
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) return { ok: false, error: body?.error?.code || body?.error?.type || `stripe_${response.status}`, status: response.status };
  return { ok: true, data: body };
}

/** This site's metadata tag on a product, price, checkout session or webhook. */
export function projectMeta(project, tierId) {
  return { shipsite_project_id: project, ...(tierId ? { shipsite_tier_id: tierId } : {}) };
}

/** Make sure one tier's product and its prices exist, tagged for this site. */
export async function ensureTierProducts(env, { project, fetchImpl } = {}) {
  const products = {};
  const prices = {};
  for (const tier of TIERS_LIST()) {
    const created = await stripeRequest(env, "/products", {
      name: `AI Voice Cover — ${tier.label}`,
      metadata: projectMeta(project, tier.id),
    }, { project, fetchImpl });
    if (!created.ok) return { ok: false, error: created.error };
    products[tier.id] = created.data.id;
    prices[tier.id] = {};
    for (const [interval, amount] of Object.entries(tier.amounts)) {
      const unit = Math.round(amount * 100);
      const price = await stripeRequest(env, "/prices", {
        product: created.data.id,
        unit_amount: unit,
        currency: "usd",
        recurring: { interval: interval === "annual" ? "year" : "month" },
        metadata: projectMeta(project, tier.id),
      }, { project, fetchImpl });
      if (!price.ok) return { ok: false, error: price.error };
      prices[tier.id][interval] = price.data.id;
    }
  }
  return { ok: true, products, prices };
}

/** The tier list, imported lazily so this module stays dependency-free. */
async function TIERS_LIST() {
  const { TIERS } = await import("./plan-contract.mjs");
  return TIERS;
}

import { priceForPlan } from "./plan-contract.mjs";

/**
 * The page's intro (first-period) price, the platform's own way: a one-time
 * coupon worth (amount − intro) applied at checkout through a promotion code
 * restricted to a customer's first transaction, so a buyer who cancels cannot
 * reclaim it. Created lazily and looked up by its metadata, so repeats are
 * idempotent. Only a monthly plan with an intro gets it.
 */
export async function firstTimeIntroDiscount(env, { project, planId, amount, intro, fetchImpl } = {}) {
  if (!(intro > 0 && intro < amount)) return { ok: true, params: {}, intro: false };
  const off = Math.round((amount - intro) * 100);
  const lookup = await stripeRequest(env, "/coupons", {
    limit: 50,
    "metadata[shipsite_intro_plan]": planId,
    "metadata[shipsite_project_id]": project,
  }, { project, fetchImpl, method: "GET" });
  let code = lookup.ok ? (lookup.data?.data ?? []).find((c) => c.amount_off === off && c.currency === "usd") : null;
  if (!code) {
    const coupon = await stripeRequest(env, "/coupons", {
      amount_off: off,
      currency: "usd",
      duration: "once",
      name: "First-month intro",
      metadata: {
        ...projectMeta(project, planId.split("-")[0]),
        shipsite_intro_plan: planId,
      },
    }, { project, fetchImpl });
    if (!coupon.ok) return coupon;
    const promo = await stripeRequest(env, "/promotion_codes", {
      coupon: coupon.data.id,
      restrictions: { first_time_transaction: true },
      metadata: projectMeta(project, planId),
    }, { project, fetchImpl });
    if (!promo.ok) return promo;
    code = promo.data;
  }
  return { ok: true, params: { "discounts[0][promotion_code]": code.id }, intro: true };
}

/** Create a hosted checkout session tagged with this project, its tier and its order. */
export async function createCheckoutSession(env, { project, planId, tier, interval, amount, intro, successUrl, cancelUrl, orderId, mode = "subscription", fetchImpl }) {
  const priced = priceForPlan(env, planId);
  if (!priced.price) return { ok: false, error: priced.code };
  const introDiscount = await firstTimeIntroDiscount(env, { project, planId, amount, intro, fetchImpl });
  if (!introDiscount.ok) return introDiscount;
  const meta = { ...projectMeta(project, tier), ...(orderId ? { shipsite_order_id: orderId } : {}) };
  const params = {
    // One-time packs charge in `payment` mode; recurring plans in `subscription`.
    mode,
    "line_items[0][quantity]": 1,
    "line_items[0][price]": priced.price,
    success_url: successUrl,
    cancel_url: cancelUrl,
    metadata: meta,
    "payment_intent_data[metadata]": meta,
    "subscription_data[metadata]": meta,
    ...(orderId ? { client_reference_id: orderId } : {}),
    ...introDiscount.params,
  };
  // The buyer may still use an owner coupon of their own when no intro applies.
  if (!introDiscount.intro) params["allow_promotion_codes"] = true;
  const session = await stripeRequest(env, "/checkout/sessions", params, { project, fetchImpl });
  if (!session.ok) return session;
  return { ok: true, data: session.data, amountUsd: introDiscount.intro ? intro : amount, interval, intro: introDiscount.intro };
}
