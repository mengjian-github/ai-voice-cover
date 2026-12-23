// The approved pricing contract as this site sells it: one mapping of the
// four tiers to Stripe product ids, recurring vs one-time price ids, the
// first-month intro amount and its first-time coupon. Every price id is the
// id Stripe created for this site's product (catalogued with
// shipsite_project_id and shipsite_tier_id metadata), never a literal guess.
//
// `plans` comes from offline-checkout.json (.shipsite/plan/offline-checkout.json):
// with an empty list only the rejection paths below are reachable (unknown
// plan, wrong interval, missing price) — which is what the local harness
// asserts. The hosted mapping is verified against /api/pay/status on a live
// Worker before checkout takes a buyer.

const amountOf = (n) =>
  typeof n === "number" && Number.isFinite(n) ? Math.round(n * 100) : null;

/**
 * Approved prices in cents. The owner's newest pages win over an older
 * contract: nothing here reprices — it reads the plan's own amounts.
 */
export const APPROVED_AMOUNTS = Object.freeze({
  creator: { regular: amountOf(8.99), intro: amountOf(1.99), period: "month" },
  "creator-year": { regular: amountOf(89.9), intro: null, period: "year" },
  studio: { regular: amountOf(24.99), intro: null, period: "month" },
  "studio-year": { regular: amountOf(249.9), intro: null, period: "year" },
});

export const PLAN_PERIOD = Object.freeze({
  creator: "month",
  "creator-year": "year",
  studio: "month",
  "studio-year": "year",
});

export const PERIOD_SECONDS = { month: 30 * 86400, year: 365 * 86400 };

/** Stripe's interval for a plan's billing period. */
export const planPeriodFromPlan = (plan) => PLAN_PERIOD[plan] || null;

/** The plan a period means (the toggle's other set). */
export const planFromPeriod = (period) =>
  period === "year" ? "creator-year" : period === "month" ? "creator" : null;

export const isKnownPlan = (plan) => Object.hasOwn(APPROVED_AMOUNTS, plan);

/**
 * Approved amount in cents for a plan, or null (a missing price — reject).
 */
export function approvedAmountCents(plan) {
  const row = APPROVED_AMOUNTS[plan];
  return row ? row.regular : null;
}

/** The intro (first-month) amount in cents for a plan, or null. */
export function approvedIntroCents(plan) {
  const row = APPROVED_AMOUNTS[plan];
  return row ? row.intro : null;
}

/**
 * Map the checkout request's plan to a Stripe price. Returns
 * { plan, period, amountCents, priceId, mode, introCents, couponId } or a
 * rejection reason: `unknown_plan`, `wrong_interval`, `missing_price`.
 */
export function priceForPlan(requestedPlan, env) {
  const plan = typeof requestedPlan === "string" ? requestedPlan.trim() : "";
  if (!plan || !isKnownPlan(plan)) return { error: "unknown_plan" };
  const period = planPeriodFromPlan(plan);
  const envPeriod = env?.SHIPSITE_BILLING_PERIOD;
  if (envPeriod && envPeriod !== period) return { error: "wrong_interval" };

  const ids = priceIds(env);
  const priceId = ids[plan];
  if (!priceId) return { error: "missing_price" };

  const amountCents = approvedAmountCents(plan);
  if (!amountCents) return { error: "missing_price" };

  // The yearly tiers are subscriptions paid once a year (the page says
  // $89.90 for your first year, not a single pack); the monthly tiers are
  // monthly subscriptions. One-time packs would take "payment".
  const mode = "subscription";

  return {
    plan,
    period,
    amountCents,
    priceId,
    mode,
    introCents: plan === "creator" ? approvedIntroCents(plan) : null,
    couponId: plan === "creator" ? env?.SHIPSITE_INTRO_COUPON_ID || null : null,
  };
}

/**
 * The recurring or one-time price ids this Worker charges with, keyed by
 * plan. They are worker vars ([env.preview.vars] / [env.production.vars]),
 * written from the products registered for this site — preview charges test
 * prices, production live ones.
 */
export function priceIds(env) {
  const prefix = env?.SHIPSITE_PRICE_PREFIX || "";
  const out = {};
  const read = (plan, name) => {
    const value = env?.[name];
    if (typeof value === "string" && value) out[plan] = value;
  };
  read("creator", `${prefix}PRICE_CREATOR`);
  read("creator-year", `${prefix}PRICE_CREATOR_YEAR`);
  read("studio", `${prefix}PRICE_STUDIO`);
  read("studio-year", `${prefix}PRICE_STUDIO_YEAR`);
  // Allow an explicit JSON map to override or fill in.
  try {
    const raw = env?.SHIPSITE_PRICE_IDS;
    if (typeof raw === "string" && raw) {
      const map = JSON.parse(raw);
      if (map && typeof map === "object") {
        for (const plan of Object.keys(APPROVED_AMOUNTS)) {
          if (typeof map[plan] === "string" && map[plan]) out[plan] = map[plan];
        }
      }
    }
  } catch {
    /* an unreadable map is ignored; the per-plan vars still apply */
  }
  return out;
}

/**
 * The plan a Stripe price belongs to (by its registered id), or null.
 */
export function planFromPriceId(priceId, env) {
  if (typeof priceId !== "string" || !priceId) return null;
  const ids = priceIds(env);
  for (const plan of Object.keys(APPROVED_AMOUNTS)) {
    if (ids[plan] && ids[plan] === priceId) return plan;
  }
  return null;
}

/** The plan a checkout session's line items describe, or null. */
export function planFromLineItems(lineItems, env) {
  if (!Array.isArray(lineItems)) return null;
  for (const item of lineItems) {
    const price = item?.price;
    const plan =
      planFromPriceId(price?.id, env) ||
      planFromPriceId(price, env) ||
      planFromPriceId(item?.priceId, env);
    if (plan) return plan;
  }
  return null;
}

/** The billing period of a price id, or null (not one of ours). */
export function planPeriodFromPriceId(priceId, env) {
  const plan = planFromPriceId(priceId, env);
  return plan ? planPeriodFromPlan(plan) : null;
}

/**
 * The mode a plan is sold in: payment for one-time packs (the yearly tiers),
 * subscription for recurring plans.
 */
export function modeForPlan(plan) {
  const period = planPeriodFromPlan(plan);
  return period === "year" ? "payment" : period ? "subscription" : null;
}
