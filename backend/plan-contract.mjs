// The site's approved plan contract: one source for every tier, amount and
// price id the Worker and the pricing page use.
//
// The amounts are exactly what the owner's pricing page shows ($8.99/mo,
// $89.90/yr, $24.99/mo, $249.90/yr, Creator's $1.99 first month, Free $0).
// Nothing here reprices anything; a price id is always read from the
// environment (never a literal, never a fallback).

/** Every tier the pages show. */
export const TIERS = [
  {
    id: "creator",
    name: "Creator",
    amounts: { month: 8.99, year: 89.9 },
    intro: { monthly: 1.99 },
    limits: {
      enhanced_exports_per_month: 30,
      metered_units_per_month: 30,
      saved_projects: 10,
      basic_export_unlimited: true,
    },
  },
  {
    id: "studio",
    name: "Studio",
    amounts: { month: 24.99, year: 249.9 },
    intro: {},
    limits: {
      enhanced_exports_per_month: 120,
      metered_units_per_month: 120,
      saved_projects: 40,
      batch_exports: 8,
      basic_export_unlimited: true,
    },
  },
];

/** The plan ids the pages link to (the checkout link's ?plan= value). */
export const PLAN_IDS = {
  "creator-monthly": { tier: "creator", interval: "month" },
  "creator-annual": { tier: "creator", interval: "year" },
  "studio-monthly": { tier: "studio", interval: "month" },
  "studio-annual": { tier: "studio", interval: "year" },
};

/** The plan ids with no charge: the free tier. */
export const FREE_PLAN_IDS = new Set(["free"]);

/** The amount (USD) a plan id charges; null when it is not a paid plan. */
export function priceAmount(planId) {
  const plan = PLAN_IDS[planId];
  if (!plan) return null;
  const tier = TIERS.find((t) => t.id === plan.tier);
  if (!tier) return null;
  const amount = tier.amounts[plan.interval];
  return typeof amount === "number" ? amount : null;
}

/** The intro (first-period) amount for a paid plan id; null when there is none. */
export function introAmount(planId) {
  const plan = PLAN_IDS[planId];
  if (!plan || plan.interval !== "month") return null;
  const tier = TIERS.find((t) => t.id === plan.tier);
  const intro = tier?.intro?.monthly;
  return typeof intro === "number" ? intro : null;
}

/** How a plan id is billed: subscription for recurring, payment for one-time. */
export function planMode(planId) {
  return FREE_PLAN_IDS.has(planId) ? "payment" : "subscription";
}

/** Which env var holds each tier's price id (monthly and annual). */
const PRICE_VARS = {
  creator: { month: "PAYMENT_PRICE_CREATOR_MONTHLY", year: "PAYMENT_PRICE_CREATOR_ANNUAL" },
  studio: { month: "PAYMENT_PRICE_STUDIO_MONTHLY", year: "PAYMENT_PRICE_STUDIO_ANNUAL" },
};

/** Every price id the Worker reads, by tier. */
export function configuredPrices(env) {
  const out = {};
  for (const tier of TIERS) {
    const vars = PRICE_VARS[tier.id] ?? { month: "", year: "" };
    out[tier.id] = {
      monthly: env?.[vars.month] || "",
      annual: env?.[vars.year] || "",
    };
  }
  return out;
}

/**
 * Map a plan id to its price id. Rejects (never guesses): unknown_plan,
 * missing_price, wrong_interval.
 */
export function priceForPlan(env, planId) {
  const plan = PLAN_IDS[planId];
  if (!plan) return { ok: false, code: "unknown_plan", error: "unknown_plan" };
  const tier = TIERS.find((t) => t.id === plan.tier);
  if (!tier) return { ok: false, code: "unknown_plan", error: "unknown_plan" };
  if (!["month", "year"].includes(plan.interval))
    return { ok: false, code: "wrong_interval", error: "wrong_interval" };
  const prices = configuredPrices(env)[tier.id] ?? {};
  const price = plan.interval === "month" ? prices.monthly : prices.annual;
  if (!price) return { ok: false, code: "missing_price", error: "missing_price" };
  return { ok: true, price, plan, tier, amount: priceAmount(planId) };
}

/**
 * Is the site selling right now?
 *
 * - `releaseOpen` — the site's own release flag (SHIPSITE_PUBLIC_SALES).
 * - `publicSalesAllowed` — the owner's release authority, as the platform's
 *   own rules read it (the root `publicSalesAllowed` key, or the nested
 *   `releaseAuthority.public_sales`). Missing means "not paused".
 * - `keysBound` / `mode` — the key checkout would charge with.
 */
export function salesState(env, approvedPlans = []) {
  const key = env?.PAYMENT_SECRET_KEY || env?.PAYMENT_TEST_SECRET_KEY || "";
  const keysBound = Boolean(key);
  const mode = key.startsWith("sk_live_") || key.startsWith("rk_live_") ? "live" : "test";
  const approved = Array.isArray(approvedPlans) ? approvedPlans : [];
  const hasApprovedPlans = approved.length > 0;
  const releaseOpen = env?.SHIPSITE_PUBLIC_SALES === "true" && hasApprovedPlans;
  const root = typeof env?.publicSalesAllowed === "boolean" ? env.publicSalesAllowed : undefined;
  const nested =
    typeof env?.releaseAuthority?.public_sales === "boolean"
      ? env.releaseAuthority.public_sales
      : undefined;
  const publicSalesAllowed = nested ?? root ?? true;
  return {
    keysBound,
    mode,
    project: env?.SHIPSITE_PROJECT_ID || "",
    products: Object.fromEntries(
      TIERS.map((t) => {
        const p = configuredPrices(env)[t.id] ?? {};
        return [t.id, { monthly: p.monthly || "", annual: p.annual || "" }];
      }),
    ),
    releaseOpen,
    publicSalesAllowed,
    approvedPlans: approved,
    canSell: releaseOpen && publicSalesAllowed && keysBound,
  };
}

/** The env var names this Worker reads for its payment and sign-in keys. */
export const PAYMENT_ENV_NAMES = [
  "PAYMENT_PROVIDER",
  "PAYMENT_SECRET_KEY",
  "PAYMENT_TEST_SECRET_KEY",
  "PAYMENT_PRICE_CREATOR_MONTHLY",
  "PAYMENT_PRICE_CREATOR_ANNUAL",
  "PAYMENT_PRICE_STUDIO_MONTHLY",
  "PAYMENT_PRICE_STUDIO_ANNUAL",
  "PAYMENT_PAYPAL_CLIENT_ID",
  "PAYMENT_PAYPAL_CLIENT_SECRET",
  "PAYMENT_WEBHOOK_SECRET",
  "STRIPE_WEBHOOK_SECRET",
  "OWNER_RELAY_SECRET",
  "SHIPSITE_PUBLIC_SALES",
  "SHIPSITE_PROJECT_ID",
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "GOOGLE_REDIRECT_URI",
];
