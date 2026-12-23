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
    // The page offers no Studio intro price; Studio sells at $24.99 from month one.
  }),
]);

export const PLAN_IDS = Object.freeze({
  // The contract's own tier ids (pricing.md): every checkout link uses these.
  "creator": { tier: "creator", interval: "month", amount: 8.99 },
  "creator-year": { tier: "creator", interval: "year", amount: 89.9 },
  "studio": { tier: "studio", interval: "month", amount: 24.99 },
  "studio-year": { tier: "studio", interval: "year", amount: 249.9 },
  // Older page-side spellings, kept as aliases so nothing that links them breaks.
  "creator-monthly": { tier: "creator", interval: "month", amount: 8.99 },
  "creator-annual": { tier: "creator", interval: "year", amount: 89.9 },
  "studio-monthly": { tier: "studio", interval: "month", amount: 24.99 },
  "studio-annual": { tier: "studio", interval: "year", amount: 249.9 },
});

export const PLAN_IDS_LIST = Object.freeze(Object.keys(PLAN_IDS));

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
 * Whether sales are open. An empty plan contract (offline-checkout.json with
 * "plans": []) is the owner's pause: nobody can buy, there is nothing to map a
 * checkout to, and only rejection tests are allowed.
 */
/**
 * The provider the checkout charges with. The platform binds the payment key
 * (PAYMENT_TEST_SECRET_KEY / PAYMENT_SECRET_KEY) without setting
 * PAYMENT_PROVIDER, so a bound key alone is a bound provider: the site only
 * ever speaks Stripe. Returns "" when no key is bound.
 */
export function paymentProvider(env) {
  const key = env?.PAYMENT_TEST_SECRET_KEY || env?.PAYMENT_SECRET_KEY || "";
  if (!env?.PAYMENT_PROVIDER) return key ? "stripe" : "";
  return env.PAYMENT_PROVIDER;
}

export function salesState(env, offlinePlans) {
  const contractOpen = Array.isArray(offlinePlans) && offlinePlans.length > 0;
  const releaseOpen = env?.SHIPSITE_PUBLIC_SALES === "true";
  const key = env?.PAYMENT_TEST_SECRET_KEY || env?.PAYMENT_SECRET_KEY || "";
  const provider = paymentProvider(env);
  const mode = key.startsWith("rk_live_") || key.startsWith("sk_live_") ? "live" : "test";
  const keysBound = Boolean(key);
  return { contractOpen, releaseOpen, keysBound, mode, provider };
}

export const SALES_CLOSED_REASON = Object.freeze({
  contract: "sales_paused",
  release: "sales_paused",
  key: "stripe_not_connected",
  provider: "stripe_not_connected",
});
