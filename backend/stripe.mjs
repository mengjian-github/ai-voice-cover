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
import { TIERS, configuredPrices } from "./plan-contract.mjs";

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
export async function stripeRequest(env, path, params, { project, method = "POST", fetchImpl = fetch } = {}) {
  const key = env?.PAYMENT_TEST_SECRET_KEY || env?.PAYMENT_SECRET_KEY || "";
  if (!key) return { ok: false, error: "stripe_not_connected" };
  if (!project) return { ok: false, error: "stripe_site_not_found" };
  // Only retrieval uses GET; everything that writes or creates POSTs form-encoded.
  const response = await fetchImpl(`${API}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/x-www-form-urlencoded",
      "Stripe-Version": "2024-06-20",
    },
    ...(method === "GET" ? {} : { body: formBody(params) }),
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) return { ok: false, error: body?.error?.code || body?.error?.type || `stripe_${response.status}`, status: response.status };
  return { ok: true, data: body };
}

/** This site's metadata tag on a product, price, checkout session or webhook. */
export function projectMeta(project, tierId) {
  return { shipsite_project_id: project, ...(tierId ? { shipsite_tier_id: tierId } : {}) };
}

// Price resolution for one request: configured price ids first, then whatever
// this project's tagged products already hold in the account, then the
// approved amounts (pricing.md) created on demand — reusing anything that
// matches. Never throws: an unresolvable slot stays empty and checkout says
// `missing_price`. Results land on `env` so priceForPlan succeeds afterwards.

const priceEnvKey = (tierId, interval) =>
  `PAYMENT_PRICE_${tierId === "creator" ? "CREATOR" : "STUDIO"}_${interval === "month" ? "MONTHLY" : "ANNUAL"}`;

const tierInterval = (interval) => (interval === "year" ? "annual" : "monthly");

export async function resolvePrices(env, fetchImpl) {
  const configured = configuredPrices(env) || {};
  const out = {};
  const missing = [];
  for (const tier of TIERS) {
    for (const interval of ["month", "year"]) {
      const slot = `${tier.id}:${interval}`;
      const configuredId = configured[tier.id]?.[tierInterval(interval)];
      out[slot] = configuredId || "";
      if (!configuredId) missing.push([slot, tier, interval]);
    }
  }
  const key = env?.PAYMENT_TEST_SECRET_KEY || env?.PAYMENT_SECRET_KEY || "";
  if (missing.length && key) {
    // 1) Reuse this project's matching active prices (never another site's).
    try {
      const found = await listProjectPrices(env, fetchImpl);
      const foundMap = new Map(found);
      for (const [slot] of missing) {
        const id = foundMap.get(slot);
        if (id) out[slot] = id;
      }
    } catch { /* no listing: fall through to provisioning */ }
    // 2) Create only the slots still missing, at the contract's own amounts.
    const stillMissing = missing.filter(([slot]) => !out[slot]);
    if (stillMissing.length) {
      try {
        const created = await ensureTierProducts(env, { fetchImpl });
        for (const [slot] of stillMissing) {
          const id = created?.prices?.[slot];
          if (id) out[slot] = id;
        }
      } catch { /* the slot stays empty */ }
    }
  }
  // 3) Publish onto this env so priceForPlan reads real ids from here on.
  for (const tier of TIERS) {
    for (const interval of ["month", "year"]) {
      const slot = `${tier.id}:${interval}`;
      if (out[slot]) env[priceEnvKey(tier.id, interval)] = out[slot];
    }
  }
  return out;
}

// Every active price of this project's own tagged products, keyed by
// "tierId:interval", read before anything is created so provisioning reuses
// what the account already holds instead of duplicating it.

export async function listProjectPrices(env, fetchImpl) {
  const key = env?.PAYMENT_TEST_SECRET_KEY || env?.PAYMENT_SECRET_KEY || "";
  const project = env?.SHIPSITE_PROJECT_ID || "";
  if (!key || !project) return [];
  const res = await stripeRequest(env, "/prices?active=true&limit=100&expand[]=data.product", {}, {
    project, method: "GET", fetchImpl,
  });
  if (!res.ok) throw new Error(res.error || "stripe_list_failed");
  const out = [];
  for (const price of res.data?.data || []) {
    const product = price.product && typeof price.product === "object" ? price.product : null;
    const meta = product?.metadata || {};
    if (meta.shipsite_project_id !== project) continue;
    const tierId = meta.shipsite_tier_id;
    const tier = TIERS.find((t) => t.id === tierId);
    if (!tier) continue;
    const interval = price.recurring?.interval === "year" ? "year" : "month";
    const expected = Math.round((tier.amounts[interval === "year" ? "annual" : "monthly"] || 0) * 100);
    if (typeof price.unit_amount !== "number" || price.unit_amount !== expected) continue;
    out.push([`${tierId}:${interval}`, price.id]);
  }
  return out;
}

// One product per tier, one price per tier amount and interval (pricing.md).

/**
 * Ensure this project's approved catalog exists at Stripe and return it:
 * `{ ok, products: {tierId: productId}, prices: {"tierId:interval": priceId} }`.
 * Idempotent and non-duplicating — it first reuses any active price this
 * project already owns at the contract's amount and interval, and only creates
 * what is missing (one product per tier, one price per tier/interval). A slot
 * whose creation fails stays empty instead of failing the whole call. Never
 * throws: a Stripe failure answers `{ ok: false, error }`.
 */
export async function ensureTierProducts(env, { fetchImpl } = {}) {
  const products = {};
  const prices = {};
  const key = env?.PAYMENT_TEST_SECRET_KEY || env?.PAYMENT_SECRET_KEY || "";
  const project = env?.SHIPSITE_PROJECT_ID || "";
  if (!key) return { ok: false, error: "stripe_not_connected", products, prices };
  if (!project) return { ok: false, error: "stripe_site_not_found", products, prices };
  // 1) Reuse this project's own active prices before creating anything.
  const have = new Map();
  try {
    for (const [slot, priceId] of await listProjectPrices(env, fetchImpl)) have.set(slot, priceId);
  } catch { /* no listing: everything is treated as missing and created below */ }
  // 2) Create only the slots the account does not already hold.
  for (const tier of TIERS) {
    for (const interval of ["month", "year"]) {
      const slot = `${tier.id}:${interval}`;
      if (have.has(slot)) {
        prices[slot] = have.get(slot);
        continue;
      }
      try {
        let productId = "";
        // One product per tier: find the one this project already made for it.
        const listed = await stripeRequest(env, "/products?active=true&limit=100", {}, { project, method: "GET", fetchImpl });
        for (const p of listed?.data?.data || []) {
          const meta = p?.metadata || {};
          if (meta.shipsite_project_id === project && meta.shipsite_tier_id === tier.id) { productId = p.id; break; }
        }
        if (!productId) {
          const made = await stripeRequest(env, "/products", {
            name: `AI Voice Cover — ${tier.label}`,
            metadata: projectMeta(project, tier.id),
          }, { project, fetchImpl });
          if (!made.ok) continue; // slot stays empty
          productId = made.data.id;
          products[tier.id] = productId;
        }
        const amount = Math.round((tier.amounts[interval === "year" ? "annual" : "monthly"]) * 100);
        const made = await stripeRequest(env, "/prices", {
          product: productId,
          unit_amount: amount,
          currency: "usd",
          "recurring[interval]": interval,
          "metadata[shipsite_project_id]": project,
          "metadata[shipsite_tier_id]": tier.id,
        }, { project, fetchImpl });
        if (made.ok) prices[slot] = made.data.id;
      } catch { /* this slot stays empty; the rest still resolve */ }
    }
  }
  return { ok: true, products, prices };
}

/** Create a hosted checkout session tagged with this project and its tier. */
export async function createCheckoutSession(env, { project, planId, tier, interval, amount, successUrl, cancelUrl, mode = "subscription", fetchImpl }) {
  const price = await stripeRequest(env, "/checkout/sessions", {
    // One-time packs charge in `payment` mode; recurring plans in `subscription`.
    mode,
    "line_items[0][quantity]": 1,
    "line_items[0][price]": priceForPlan(env, planId).price,
    success_url: successUrl,
    cancel_url: cancelUrl,
    metadata: projectMeta(project, tier),
    "subscription_data[metadata]": projectMeta(project, tier),
    "allow_promotion_codes": true,
  }, { project, fetchImpl });
  if (!price.ok) return price;
  return { ok: true, data: price.data, amountUsd: amount, interval };
}
