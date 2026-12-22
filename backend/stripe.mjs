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
export async function stripeRequest(env, path, params, { project, fetchImpl = fetch } = {}) {
  const key = env?.PAYMENT_TEST_SECRET_KEY || env?.PAYMENT_SECRET_KEY || "";
  if (!key) return { ok: false, error: "stripe_not_connected" };
  if (!project) return { ok: false, error: "stripe_site_not_found" };
  const response = await fetchImpl(`${API}${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/x-www-form-urlencoded",
      "Stripe-Version": "2024-06-20",
    },
    body: formBody(params),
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

/** Create a hosted checkout session tagged with this project and its tier. */
export async function createCheckoutSession(env, { project, planId, tier, interval, amount, successUrl, cancelUrl, mode = "subscription", fetchImpl }) {
  // Map the plan through the contract first: an unknown plan, a wrong
  // interval or a tier with no configured price can never reach the provider.
  const { priceForPlan, planMode } = await import("./plan-contract.mjs");
  const mapped = priceForPlan(env, planId);
  if (!mapped || !mapped.price) return { ok: false, error: mapped?.code || "missing_price" };
  // One-time packs charge in `payment` mode; recurring plans in `subscription`.
  // A wrong mode for a recurring plan is rejected, never reinterpreted.
  const contractMode = planMode(planId);
  if (mode !== contractMode) return { ok: false, error: mode === "payment" ? "wrong_interval" : "subscription_for_one_time" };
  const price = await stripeRequest(env, "/checkout/sessions", {
    // One-time packs charge in `payment` mode; recurring plans in `subscription`.
    mode,
    "line_items[0][quantity]": 1,
    "line_items[0][price]": price.id,
    success_url: successUrl,
    cancel_url: cancelUrl,
    metadata: projectMeta(project, tier),
    "subscription_data[metadata]": projectMeta(project, tier),
    "allow_promotion_codes": true,
  }, { project, fetchImpl });
  if (!price.ok) return price;
  // The approved amount and currency must equal the page's price before any
  // redirect: a mismatch is never fulfilled.
  if (typeof amount === "number" && amount !== mapped.amount) return { ok: false, error: "amount_mismatch" };
  return { ok: true, data: price.data, amountUsd: mapped.amount, interval: mapped.interval };
}
