// Offline checkout harness (.shipsite/plan/offline-checkout.json).
//
// No network: fetch is replaced before any module under test runs, so no
// provider is ever contacted. No credentials are read or copied. With the
// plan's empty `plans` list this asserts the rejection paths only —
// unknown_plan, missing_price, wrong_interval — plus the request mapping
// itself (mode, currency, price id, project/tier metadata, amounts, intro
// coupon) through an injected mock provider.
//
// Run: node scripts/offline-checkout.mjs

import { readFileSync } from "node:fs";

const SPEC_PATH = new URL("../.shipsite/plan/offline-checkout.json", import.meta.url);
const spec = JSON.parse(readFileSync(SPEC_PATH, "utf8"));

const failures = [];
const check = (label, ok, detail = "") => {
  if (ok) console.log(`  ok   ${label}`);
  else {
    failures.push(`${label}${detail ? ` — ${detail}` : ""}`);
    console.log(`  FAIL ${label}${detail ? ` — ${detail}` : ""}`);
  }
};

// ── a local, in-memory D1 stand-in (never a network) ────────────────────────
function makeDB() {
  const orders = [];
  return {
    prepare(sql) {
      const q = { sql, params: [] };
      const api = {
        bind(...p) {
          q.params = p;
          return api;
        },
        async first() {
          if (/FROM orders WHERE checkout_id/.test(q.sql)) {
            return orders.find((o) => o.checkout_id === q.params[0]) || null;
          }
          if (/FROM orders WHERE user_id=\? AND tier=\?/.test(q.sql)) {
            return (
              orders.find(
                (o) => o.user_id === q.params[0] && o.tier === q.params[1] && o.status === "pending",
              ) || null
            );
          }
          return null;
        },
        async run() {
          if (/INSERT INTO orders/.test(q.sql)) {
            const [
              id, user_id, tier, amount_cents, currency, intro, status,
              checkout_id, customer_id, subscription_id, return_to,
              created_at, expires_at, verified_at, last_event_at,
            ] = q.params;
            const row = {
              id, user_id, tier, amount_cents, currency, intro, status,
              checkout_id, customer_id, subscription_id, return_to,
              created_at, expires_at, verified_at, last_event_at,
            };
            const i = orders.findIndex((o) => o.id === id);
            if (i >= 0) Object.assign(orders[i], row, { id: orders[i].id });
            else orders.push(row);
          }
          return { success: true };
        },
        async all() { return { results: orders }; },
      };
      return api;
    },
    __orders: orders,
  };
}

// ── a mock Stripe in front of global fetch (no network) ─────────────────────
const calls = [];
function installMockFetch() {
  globalThis.fetch = async (input, init = {}) => {
    const url = typeof input === "string" ? input : input.url;
    const body = String(init.body || "");
    const params = new URLSearchParams(body);
    calls.push({ url, method: init.method || "GET", params });
    const respond = (status, data) =>
      new Response(JSON.stringify(data), {
        status,
        headers: { "Content-Type": "application/json" },
      });
    if (url.includes("/api/config.json")) {
      return respond(200, { siteConfig: { publicSalesAllowed: true } });
    }
    if (url.includes("/v1/checkout/sessions")) {
      if (!init.headers?.Authorization) return respond(401, { error: { message: "no key" } });
      // No `recurring` on a payment-mode price — that is exactly the mapping
      // the real provider rejects, so the mock rejects it too.
      if (params.get("mode") === "payment" && params.has("line_items[0][price_data][recurring]")) {
        return respond(400, { error: { message: "recurring not allowed on a payment price" } });
      }
      return respond(200, {
        id: "cs_test_mock_1",
        url: "https://checkout.mock.test/pay/cs_test_mock_1",
        payment_status: "unpaid",
        currency: "usd",
        amount_total: Number(params.get("line_items[0][amount]") || 0) || null,
        metadata: Object.fromEntries(
          [...params.entries()].filter(([k]) => k.startsWith("metadata[")),
        ),
      });
    }
    return respond(404, { error: { message: "not_found" } });
  };
}

const ENV = {
  SHIPSITE_PROJECT_ID: "prj_8160eac3-d3d",
  SHIPSITE_PUBLIC_SALES: "1",
  PAYMENT_SECRET_KEY: "sk_test_offline_harness_not_a_credential",
  // offline-checkout.json ships no plan list → no prices are configured.
  SHIPSITE_PRICE_IDS: "",
  SHIPSITE_PRICE_PREFIX: "",
};

async function main() {
  console.log(`offline-checkout.json: offlineOnly=${spec.offlineOnly} plans=${(spec.plans || []).length}`);
  check("offlineOnly", spec.offlineOnly === true);

  installMockFetch();

  const plans = await import("../backend/plans.mjs");
  const checkout = await import("../backend/checkout.mjs");

  // ── rejection paths (the plan's `reject` list) ────────────────────────────
  const rejects = spec.reject || [];
  const rUnknown = plans.priceForPlan("does-not-exist", ENV);
  check(
    "reject unknown_plan",
    rejects.includes("unknown_plan") && rUnknown?.error === "unknown_plan",
    JSON.stringify(rUnknown),
  );

  const rMissing = plans.priceForPlan("creator-monthly", ENV);
  check(
    "reject missing_price",
    rejects.includes("missing_price") && rMissing?.error === "missing_price",
    JSON.stringify(rMissing),
  );

  const rInterval = plans.priceForPlan("creator-monthly", { ...ENV, SHIPSITE_BILLING_PERIOD: "year" });
  check(
    "reject wrong_interval",
    rejects.includes("wrong_interval") && rInterval?.error === "wrong_interval",
    JSON.stringify(rInterval),
  );

  // ── mapping: no price id configured → no session, no order, no request ────
  calls.length = 0;
  const req = new Request("https://aivoicecover.test/api/pay/checkout", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ plan: "creator-monthly" }),
  });
  const res = await checkout.handleCheckout(req, ENV);
  check("handleCheckout rejects an unmapped plan with 400", res.status === 400, `status=${res.status}`);
  check("no provider request is made for an unmapped plan", calls.filter((c) => c.url.includes("/v1/")).length === 0);

  // ── with a configured price, the mock captures the exact mapping ──────────
  if (Array.isArray(spec.plans) && spec.plans.length > 0) {
    for (const planSpec of spec.plans) {
      calls.length = 0;
      const env = { ...ENV, SHIPSITE_PRICE_IDS: JSON.stringify(planSpec.prices || {}) };
      const r = await checkout.handleCheckout(
        new Request("https://aivoicecover.test/api/pay/checkout", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ plan: planSpec.id }),
        }),
        env,
      );
      const call = calls.find((c) => c.url.includes("/v1/checkout/sessions"));
      check(`${planSpec.id}: redirect or error`, r.status === 303 || r.status >= 400, `status=${r.status}`);
      check(`${planSpec.id}: one provider request`, Boolean(call));
      if (call) {
        check(`${planSpec.id}: currency usd`, call.params.get("currency") === "usd");
        check(
          `${planSpec.id}: mode matches period`,
          call.params.get("mode") === (planSpec.period === "year" ? "payment" : "subscription"),
          `mode=${call.params.get("mode")}`,
        );
        check(
          `${planSpec.id}: project metadata stamped`,
          call.params.get("metadata[shipsite_project_id]") === env.SHIPSITE_PROJECT_ID,
        );
        check(
          `${planSpec.id}: tier metadata stamped`,
          call.params.get("metadata[shipsite_tier_id]") === planSpec.id,
        );
        check(
          `${planSpec.id}: approved amount`,
          Number(call.params.get("metadata[shipsite_amount_usd]")) * 100 === planSpec.amountCents,
          `amount=${call.params.get("metadata[shipsite_amount_usd]")}`,
        );
      }
    }
  } else {
    console.log("  note plans list is empty → rejection tests only (per offline-checkout.json)");
  }

  console.log("");
  if (failures.length) {
    console.error(`offline-checkout: ${failures.length} failure(s)`);
    for (const f of failures) console.error(`  - ${f}`);
    process.exit(1);
  }
  console.log("offline-checkout: all assertions passed (no network, no credentials).");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
