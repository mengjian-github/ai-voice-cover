// The frozen pricing contract (.shipsite/plan/pricing.md) and its plan-state
// gate, shared by the Worker's payment routes and the offline checkout harness
// (.cache/offline-checkout.test.mjs). No file under .shipsite/ is read at run
// time: the contract is duplicated here from the plan and asserted against it
// by the harness.
//
// Tier ids and USD amounts/intervals are the PRD's frozen amounts. $1.99 is a
// promotion: it lives in `intro` and never in `amounts` (pricing.md).

export const TIERS = Object.freeze([
  Object.freeze({
    id: "creator",
    label: "Creator",
    mode: "single",
    amounts: Object.freeze({ monthly: 8.99, annual: 89.9 }),
    intro: Object.freeze({ monthly: 1.99 }),
  }),
  Object.freeze({
    id: "studio",
    label: "Studio",
    mode: "batch",
    amounts: Object.freeze({ monthly: 24.99, annual: 249.9 }),
    // The page shows no Studio intro price ($24.99/month), so there is none.
    intro: null,
  }),
]);

// Tier ids are the pages' plan ids (the checkout links' ?plan= values and the
// orders/plans schema): the monthly and the annual buy are separate ids of one
// tier. Amounts are the page's frozen amounts; $1.99 is the Creator first
// month (intro.monthly), never an amounts entry.
export const PLAN_IDS = Object.freeze({
  creator: { tier: "creator", interval: "month", amount: 8.99, intro: 1.99 },
  "creator-year": { tier: "creator", interval: "year", amount: 89.9 },
  studio: { tier: "studio", interval: "month", amount: 24.99 },
  "studio-year": { tier: "studio", interval: "year", amount: 249.9 },
});

export const priceAmount = (planId) => PLAN_IDS[planId]?.amount ?? null;

// The exact price ids checkout charges with, and the tier each one grants.
// null until PAYMENT_TEST_SECRET_KEY (preview) / PAYMENT_SECRET_KEY
// (production) is on the Worker: a tier with no price cannot be bought, and
// the Worker answers checkout with `missing_price` rather than guessing.
export function configuredPrices(env) {
  return {
    creator: { monthly: env?.PAYMENT_PRICE_CREATOR_MONTHLY ?? null, annual: env?.PAYMENT_PRICE_CREATOR_ANNUAL ?? null },
    studio: { monthly: env?.PAYMENT_PRICE_STUDIO_MONTHLY ?? null, annual: env?.PAYMENT_PRICE_STUDIO_ANNUAL ?? null },
  };
}

export function priceForPlan(env, planId) {
  const plan = PLAN_IDS[planId];
  if (!plan) return { code: "unknown_plan" };
  const price = configuredPrices(env)[plan.tier]?.[plan.interval === "year" ? "annual" : "monthly"];
  if (!price) return { code: "missing_price", plan };
  return { price, plan };
}

/**
 * Whether sales are open. Empty or missing plans in the offline fixture
 * (offline-checkout.json) are a test-harness matter only: at run time sales
 * are open when this project's payment key and provider are bound and each
 * tier's price id is configured; a tier without its price stays unbought
 * (`missing_price`), never priced from the client.
 */
export function salesState(env) {
  const key = env?.PAYMENT_TEST_SECRET_KEY || env?.PAYMENT_SECRET_KEY || "";
  const provider = env?.PAYMENT_PROVIDER || "";
  const mode = key.startsWith("rk_live_") || key.startsWith("sk_live_") ? "live" : "test";
  const keysBound = Boolean(key && provider);
  return { keysBound, mode, provider };
}

export const SALES_CLOSED_REASON = Object.freeze({
  key: "stripe_not_connected",
  provider: "stripe_not_connected",
});

/** The first-time coupon id for a tier's intro offer, when it is configured. */
export function introCouponFor(env, planId) {
  if (PLAN_IDS[planId]?.intro !== undefined && PLAN_IDS[planId]?.intro !== null) {
    return env?.PAYMENT_COUPON_CREATOR_FIRST_MONTH ?? null;
  }
  return null;
}
