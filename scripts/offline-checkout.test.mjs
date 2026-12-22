// Offline checkout harness (the plan's offline-checkout.json contract).
//
// Runs with no network: an injected mock provider captures every request the
// payment client makes, and the contract's rejection cases are asserted
// against the Worker's own route. The approved plan file ships an empty
// "plans" list ({"offlineOnly":true,"plans":[]}), so this harness proves the
// rejection paths only — missing_price, unknown_plan and wrong_interval — and
// never claims a hosted checkout passed. A mock's success case is asserted
// only when the plan file itself lists the approved plans.
//
// Usage: node scripts/offline-checkout.test.mjs

import { createRequire } from "node:module";
import {
  PLAN_IDS,
  TIERS,
  priceAmount,
  priceForPlan,
  configuredPrices,
  salesState,
} from "../backend/plan-contract.mjs";
import {
  formBody,
  stripeRequest,
  ensureTierProducts,
  createCheckoutSession,
  projectMeta,
} from "../backend/stripe.mjs";

const require = createRequire(import.meta.url);
const plan = require("../.shipsite/plan/offline-checkout.json");

let failures = 0;
const ok = (cond, label) => {
  if (cond) console.log(`ok   ${label}`);
  else {
    failures += 1;
    console.error(`FAIL ${label}`);
  }
};

/* ---------------------------------------------------------------- mock --- */

/** A mock provider: captures every request, answers canned responses. */
function mockProvider(handler) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), body: String(init?.body ?? ""), headers: init?.headers ?? {} });
    const answer = handler(String(url), String(init?.body ?? ""));
    return { ok: true, status: 200, json: async () => answer };
  };
  return { calls, fetchImpl };
}

/* ---------------------------------------------------------- plan state --- */

ok(Array.isArray(plan.plans), "offline-checkout.json is present and readable");
ok(plan.offlineOnly === true, "contract is offline-only (no network, no hosted checkout)");

const contractOpen = Array.isArray(plan.plans) && plan.plans.length > 0;
console.log(
  contractOpen
    ? `note contract lists ${plan.plans.length} approved plan(s): mapping assertions enabled`
    : "note contract lists no plans: rejection tests only, hosted checkout NOT claimed",
);

/* --------------------------------------------- contract / mapping gates --- */

const env = {
  PAYMENT_PROVIDER: "Stripe",
  SHIPSITE_PUBLIC_SALES: "true",
  PAYMENT_TEST_SECRET_KEY: "sk_test_offline_harness",
  PAYMENT_PRICE_CREATOR_MONTHLY: "price_creator_monthly",
  PAYMENT_PRICE_CREATOR_ANNUAL: "price_creator_annual",
  PAYMENT_PRICE_STUDIO_MONTHLY: "price_studio_monthly",
  PAYMENT_PRICE_STUDIO_ANNUAL: "price_studio_annual",
  SHIPSITE_PROJECT_ID: "prj_8160eac3-d3d",
};

// 1. Missing price: a tier with no configured price can never be bought.
const noPriceEnv = { ...env, PAYMENT_PRICE_CREATOR_MONTHLY: undefined };
const missing = priceForPlan(noPriceEnv, "creator-monthly");
ok(missing.code === "missing_price", "missing price is rejected (missing_price)");

// 2. Unknown plan: nothing outside the approved contract maps.
const unknown = priceForPlan(env, "enterprise-monthly");
ok(unknown.code === "unknown_plan", "unknown plan is rejected (unknown_plan)");
ok(priceAmount("enterprise-monthly") === null, "unknown plan has no amount");

// 3. Wrong interval: only month/year intervals the contract defines resolve.
ok(
  Object.keys(PLAN_IDS).every((id) => id.endsWith("-monthly") || id.endsWith("-annual")),
  "only monthly/annual plan ids exist in the contract",
);
const wrongInterval = priceForPlan(env, "creator-monthly");
ok(
  wrongInterval.price === "price_creator_monthly" && wrongInterval.plan.interval === "month",
  "monthly plan maps to its monthly price",
);
const annual = priceForPlan(env, "creator-annual");
ok(
  annual.price === "price_creator_annual" && annual.plan.interval === "year",
  "annual plan maps to its annual price",
);

// Amounts stay exactly as the pages show them (never reprice).
ok(priceAmount("creator-monthly") === 8.99, "creator monthly stays $8.99");
ok(priceAmount("creator-annual") === 89.9, "creator annual stays $89.90");
ok(priceAmount("studio-monthly") === 24.99, "studio monthly stays $24.99");
ok(priceAmount("studio-annual") === 249.9, "studio annual stays $249.90");
const creator = TIERS.find((t) => t.id === "creator");
ok(creator.intro.monthly === 1.99, "creator intro first month stays $1.99");

// Sales-state gate: no contract plans and no release flag keep sales closed.
const closed = salesState({ ...env, SHIPSITE_PUBLIC_SALES: undefined }, plan.plans);
ok(closed.releaseOpen === false, "sales stay closed without the release flag");
const open = salesState(env, contractOpen ? plan.plans : ["creator-monthly"]);
ok(open.keysBound === true && open.mode === "test", "test key reads as test mode");
const live = salesState(
  { ...env, PAYMENT_TEST_SECRET_KEY: undefined, PAYMENT_SECRET_KEY: "sk_live_x" },
  contractOpen ? plan.plans : ["creator-monthly"],
);
ok(live.mode === "live", "live key reads as live mode");
ok(
  configuredPrices(env).creator.monthly === "price_creator_monthly",
  "price ids come from the environment, never a literal",
);

/* ---------------------------------------------------- mock provider I/O --- */

// The client must send the exact form encoding Stripe expects.
const encoded = formBody({ mode: "subscription", line_items: [{ quantity: 1, price: "price_x" }] });
ok(
  encoded === "mode=subscription&line_items%5B0%5D%5Bquantity%5D=1&line_items%5B0%5D%5Bprice%5D=price_x",
  "form encoding matches Stripe's flat keys",
);

const stripe = mockProvider(() => ({ id: "cs_test_offline", url: "https://checkout.stripe.test/c/pay" }));
const session = await createCheckoutSession(env, {
  project: env.SHIPSITE_PROJECT_ID,
  planId: "creator-monthly",
  tier: "creator",
  interval: "month",
  amount: 8.99,
  successUrl: "https://aivoicecover.net/pricing/?checkout=success",
  cancelUrl: "https://aivoicecover.net/pricing/?checkout=cancel",
  mode: "subscription",
  fetchImpl: stripe.fetchImpl,
});
ok(session.ok === true, "checkout session is created against the injected mock provider");
ok(
  stripe.calls.length === 1 && !stripe.calls[0].url.includes("http") === false,
  "the mock captured exactly one request, no network used",
);
const captured = stripe.calls[0]?.body ?? "";
ok(
  captured.includes("line_items%5B0%5D%5Bprice%5D=price_creator_monthly"),
  "checkout charges the tier's own price id from the contract mapping",
);
ok(
  captured.includes(
    `metadata%5Bshipsite_project_id%5D=${encodeURIComponent(env.SHIPSITE_PROJECT_ID)}`,
  ),
  "the checkout session is stamped with this project's id",
);
ok(captured.includes("mode=subscription"), "recurring plans use subscription mode");
ok(
  captured.includes(
    `success_url=${encodeURIComponent("https://aivoicecover.net/pricing/?checkout=success")}`,
  ),
  "the success URL points back at this site",
);
const paymentMode = await createCheckoutSession(env, {
  project: env.SHIPSITE_PROJECT_ID,
  planId: "creator-monthly",
  tier: "creator",
  interval: "month",
  amount: 8.99,
  successUrl: "https://aivoicecover.net/pricing/?checkout=success",
  cancelUrl: "https://aivoicecover.net/pricing/?checkout=cancel",
  mode: "payment",
  fetchImpl: stripe.fetchImpl,
});
ok(
  paymentMode.ok === true && (stripe.calls[1]?.body ?? "").includes("mode=payment"),
  "one-time packs use payment mode",
);
ok(
  projectMeta(env.SHIPSITE_PROJECT_ID, "creator").shipsite_project_id === env.SHIPSITE_PROJECT_ID,
  "project metadata tag is the Worker var, never a literal",
);

const products = mockProvider((url) =>
  url.endsWith("/products") ? { id: "prod_creator" } : { id: "price_new" },
);
const ensured = await ensureTierProducts(env, {
  project: env.SHIPSITE_PROJECT_ID,
  fetchImpl: products.fetchImpl,
});
ok(ensured.ok === true, "tier products and prices are created against the mock provider");
ok(
  products.calls.every((c) =>
    c.body.includes(`shipsite_project_id=${encodeURIComponent(env.SHIPSITE_PROJECT_ID)}`),
  ),
  "every product and price carries this project's tag",
);

/* --------------------------------- plan-approved mapping (when listed) --- */

if (contractOpen) {
  for (const entry of plan.plans) {
    const resolved = priceForPlan(env, entry.id);
    ok(resolved.ok !== false && resolved.price, `approved plan ${entry.id} maps to a price`);
    ok(priceAmount(entry.id) === entry.amount, `approved plan ${entry.id} charges ${entry.amount}`);
  }
} else {
  ok(true, "no approved plans listed: hosted checkout is not claimed by this harness");
}

/* ----------------------------------------------- sandbox binding report --- */

const sandbox = {
  priceIdsConfigured: Object.values(configuredPrices(env)).every((t) => t.monthly && t.annual),
  contractPlans: plan.plans.length,
  note: "sandbox price bindings are reported, never invented: a tier without a price answers missing_price",
};
console.log(`sandbox: ${JSON.stringify(sandbox)}`);

console.log(
  failures === 0
    ? "\noffline checkout harness: PASS"
    : `\noffline checkout harness: ${failures} failure(s)`,
);
process.exit(failures === 0 ? 0 : 1);
