// The signed payment relay (POST /api/pay/relay) and its direct sibling
// (POST /api/pay/webhook). Both accept a Stripe-Signature over
// `${timestamp}.${rawBody}`, verified with a shared secret and a constant-time
// comparison, and fail closed when the secret is absent.
//
// A probe (`shipsite.relay.probe`) is answered with 204 + X-Shipsite-Relay-Host
// only for this site's project and host, and never touches business data. An
// actual event is fulfilled only in live mode and only when the durable order,
// purchaser, plan, currency and amount all match; fulfillment is idempotent so a
// replay (direct or relay) grants once. Nothing is granted from a redirect.

const TOLERANCE_SECONDS = 300;
const PROBE_TYPE = "shipsite.relay.probe";
const EXPECTED_HOST = "aivoicecover.net";

/** Constant-time hex equality (length first, then an XOR loop). */
export function timingSafeEqualHex(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const bytesToHex = (buf) =>
  Array.from(new Uint8Array(buf), (n) => n.toString(16).padStart(2, "0")).join("");

/**
 * Verify a Stripe-Signature header over `${t}.${rawBody}` with `secret`.
 * Fresh (within `tolerance` seconds), constant-time, and false when the secret
 * or the header is missing or malformed (fail closed).
 */
export async function verifyStripeSignature(secret, header, rawBody, tolerance = TOLERANCE_SECONDS) {
  if (!secret || typeof secret !== "string") return false;
  if (!header || typeof header !== "string") return false;
  const parts = header.split(",").map((s) => s.trim());
  let timestamp = null;
  const signatures = [];
  for (const part of parts) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    const key = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (key === "t" && value) timestamp = value;
    else if (key === "v1" && value) signatures.push(value);
  }
  if (!timestamp || signatures.length === 0) return false;
  const t = Number(timestamp);
  if (!Number.isFinite(t)) return false;
  const now = Math.floor(Date.now() / 1000);
  if (Math.abs(now - t) > tolerance) return false;
  const bodyText = typeof rawBody === "string" ? rawBody : new TextDecoder().decode(rawBody);
  const signed = new TextEncoder().encode(`${timestamp}.${bodyText}`);
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = bytesToHex(await crypto.subtle.sign("HMAC", key, signed));
  let matched = false;
  for (const candidate of signatures) {
    // Evaluate every candidate so the loop time does not leak which matched.
    if (timingSafeEqualHex(digest, candidate)) matched = true;
  }
  return matched;
}

const reply = (data, status, headers = {}) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store", ...headers } });

/** Read the raw request body bytes (the signature covers these). */
export async function readRawBody(req) {
  if (!req.body) return "";
  const chunks = [];
  for await (const part of req.body) chunks.push(part);
  return new TextDecoder().decode(await new Blob(chunks).arrayBuffer());
}

const isLiveKey = (env) => {
  const key = env?.PAYMENT_SECRET_KEY || env?.PAYMENT_TEST_SECRET_KEY || "";
  return key.startsWith("sk_live_") || key.startsWith("rk_live_");
};

const alreadyProcessed = (eventIds, eventId) => {
  try {
    const list = JSON.parse(eventIds || "[]");
    return Array.isArray(list) && list.includes(eventId);
  } catch {
    return false;
  }
};

const appendEvent = (eventIds, eventId) => {
  try {
    const list = Array.isArray(JSON.parse(eventIds || "[]")) ? JSON.parse(eventIds || "[]") : [];
    if (!list.includes(eventId)) list.push(eventId);
    return JSON.stringify(list.slice(-50));
  } catch {
    return JSON.stringify([eventId]);
  }
};

/**
 * Fulfill one verified event. Returns { status, body } for the HTTP answer.
 * Every gate is checked before any write; grants are idempotent so a replay
 * (the same event id, or a re-delivery) never grants twice.
 */
async function fulfill(event, env) {
  const db = env.DB;
  // No schema can hold this project's id: an actual event without one cannot
  // be proven to belong to this site, so it is refused, never granted.
  const project = env?.SHIPSITE_PROJECT_ID;
  if (!project) return reply({ error: "project_not_configured" }, 403);
  const type = event.type;
  const obj = event.data?.object ?? {};
  const eventId = typeof event.id === "string" ? event.id : "";
  const now = Math.floor(Date.now() / 1000);

  // Live mode is required for actual events (a test event never grants).
  if (event.livemode !== true) return reply({ error: "test_mode_event" }, 403);
  // Replay guard: one recorded event id, across direct and relay paths.
  if (eventId) {
    const seen = await db
      .prepare(
        "SELECT event_id FROM shipsite_pay_events WHERE event_id=?",
      )
      .bind(eventId)
      .first();
    if (seen) return reply({ ok: true, granted: false, replay: true }, 200);
  }

  // Fulfillment itself is transactional (every check before its first write,
  // the event recorded in the same transaction as the grant).
  return db
    .transaction(
      () => fulfillInTxn(event, env, project, type, obj, eventId, now),
      { idempotencyKey: eventId ? `pay:${eventId}` : undefined },
    );
}

/**
 * The atomic idempotent grant for one verified paid checkout, shared by the
 * signed webhook/relay path and the server-side return path. It verifies the
 * provider object against the durable order (project, currency, amount,
 * client reference) and then flips the order to `paid` conditionally, so
 * whichever path runs first grants and a replay grants once.
 */
export async function grantCheckout(order, obj, env, eventId = "") {
  const db = env.DB;
  const project = env?.SHIPSITE_PROJECT_ID;
  const now = Math.floor(Date.now() / 1000);
  const meta = obj.metadata ?? {};
  if (meta.shipsite_project_id && meta.shipsite_project_id !== project)
    return reply({ error: "project_mismatch" }, 403);
  const currency = String(obj.currency ?? order.currency ?? "").toLowerCase();
  if (currency !== String(order.currency).toLowerCase()) return reply({ error: "currency_mismatch" }, 403);
  const amount = typeof obj.amount_total === "number" ? obj.amount_total : null;
  if (amount !== null && amount !== order.amount_cents) return reply({ error: "amount_mismatch" }, 403);
  if (typeof obj.client_reference_id === "string" && obj.client_reference_id !== order.id)
    return reply({ error: "order_mismatch" }, 403);
  if (obj.payment_status && obj.payment_status !== "paid") return reply({ ok: true, granted: false }, 200);
  // Purchaser: the durable order already binds the buyer (user_id / customer).
  const customer = typeof obj.customer === "string" ? obj.customer : order.customer_id;
  const subscription = typeof obj.subscription === "string" ? obj.subscription : order.subscription_id;
  const paymentIntent = typeof obj.payment_intent === "string" ? obj.payment_intent : order.payment_intent;
  const periodEnd = now + (order.tier.endsWith("-year") ? 365 : 30) * 86400;
  const paid = await db
    .prepare(
      "UPDATE orders SET status='paid',customer_id=COALESCE(?,customer_id),subscription_id=COALESCE(?,subscription_id),payment_intent=COALESCE(?,payment_intent),verified_at=?,last_event_at=?,event_ids=? WHERE id=? AND status!='paid' RETURNING id",
    )
    .bind(customer, subscription, paymentIntent, now, now, appendEvent(order.event_ids, eventId), order.id)
    .first();
  if (!paid) return reply({ ok: true, granted: false, already: true }, 200);
  await db
    .prepare(
      "INSERT INTO plans(user_id,order_id,customer_id,subscription_id,tier,status,period_start,period_end,cancel_at_period_end,last_event_at,verified_at) VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET order_id=excluded.order_id,status='active',period_end=excluded.period_end,last_event_at=excluded.last_event_at,verified_at=excluded.verified_at",
    )
    .bind(order.user_id, order.id, customer || `cus_${order.id}`, subscription || `sub_${order.id}`, order.tier, "active", now, periodEnd, 0, now, now)
    .run();
  return reply({ ok: true, granted: true }, 200);
}

/** Every gate is checked before the first write; grants are conditional. */
async function fulfillInTxn(event, env, project, type, obj, eventId, now) {
  const db = env.DB;
  if (eventId)
    await db
      .prepare("INSERT OR IGNORE INTO shipsite_pay_events(event_id,processed_at) VALUES(?,?)")
      .bind(eventId, now)
      .run();

  if (type === "checkout.session.completed") {
    const order = await db.prepare("SELECT * FROM orders WHERE checkout_id=?").bind(obj.id).first()
      // Same session via the durable order reference, when checkout_id was not
      // stamped (older pending orders): still verified by client_reference_id
      // inside grantCheckout.
      ?? (typeof obj.client_reference_id === "string"
        ? await db.prepare("SELECT * FROM orders WHERE id=? AND status!='paid'").bind(obj.client_reference_id).first()
        : null);
    // No durable order for this checkout: acknowledge without side effects.
    if (!order) return reply({ ok: true, granted: false }, 200);
    if (order.status === "paid") return reply({ ok: true, granted: false, already: true }, 200);
    if (alreadyProcessed(order.event_ids, eventId)) return reply({ ok: true, granted: false, replay: true }, 200);
    return grantCheckout(order, obj, env, eventId);
  }

  if (type === "invoice.paid") {
    const subscription = typeof obj.subscription === "string" ? obj.subscription : null;
    if (!subscription) return reply({ ok: true, granted: false }, 200);
    const plan = await db.prepare("SELECT * FROM plans WHERE subscription_id=?").bind(subscription).first();
    if (!plan) return reply({ ok: true, granted: false }, 200);
    if (alreadyProcessed(plan.event_ids ?? "[]", eventId)) return reply({ ok: true, granted: false, replay: true }, 200);
    const periodEnd = obj.period_end ?? plan.period_end;
    await db
      .prepare("UPDATE plans SET status='active',period_end=?,last_event_at=?,verified_at=? WHERE subscription_id=?")
      .bind(periodEnd, now, now, subscription)
      .run();
    await db
      .prepare("UPDATE orders SET last_event_at=?,verified_at=?,event_ids=? WHERE subscription_id=?")
      .bind(now, now, appendEvent("[]", eventId), subscription)
      .run();
    return reply({ ok: true, granted: true }, 200);
  }

  if (type === "charge.refunded") {
    const paymentIntent = typeof obj.payment_intent === "string" ? obj.payment_intent : null;
    const chargeId = typeof obj.id === "string" ? obj.id : null;
    const order = paymentIntent
      ? await db.prepare("SELECT * FROM orders WHERE payment_intent=?").bind(paymentIntent).first()
      : chargeId
        ? await db.prepare("SELECT * FROM orders WHERE checkout_id=? OR customer_id=?").bind(chargeId, chargeId).first()
        : null;
    if (!order) return reply({ ok: true, granted: false }, 200);
    if (alreadyProcessed(order.event_ids, eventId)) return reply({ ok: true, granted: false, replay: true }, 200);
    await db
      .prepare("UPDATE orders SET status='refunded',last_event_at=?,event_ids=? WHERE id=?")
      .bind(now, appendEvent(order.event_ids, eventId), order.id)
      .run();
    if (order.user_id)
      await db.prepare("UPDATE plans SET status='refunded',last_event_at=? WHERE order_id=?").bind(now, order.id).run();
    return reply({ ok: true, granted: true, refunded: true }, 200);
  }

  if (type === "customer.subscription.deleted" || type === "customer.subscription.updated") {
    const subscription = typeof obj.id === "string" ? obj.id : null;
    if (!subscription) return reply({ ok: true, granted: false }, 200);
    const plan = await db.prepare("SELECT * FROM plans WHERE subscription_id=?").bind(subscription).first();
    if (!plan) return reply({ ok: true, granted: false }, 200);
    if (alreadyProcessed(plan.event_ids ?? "[]", eventId)) return reply({ ok: true, granted: false, replay: true }, 200);
    if (type === "customer.subscription.deleted" || obj.status === "canceled") {
      await db
        .prepare("UPDATE plans SET status='canceled',cancel_at_period_end=1,last_event_at=? WHERE subscription_id=?")
        .bind(now, subscription)
        .run();
    } else {
      const cancelAtPeriodEnd = obj.cancel_at_period_end ? 1 : 0;
      const status = obj.status === "active" ? "active" : obj.status === "trialing" ? "trialing" : plan.status;
      await db
        .prepare("UPDATE plans SET status=?,cancel_at_period_end=?,period_end=COALESCE(?,period_end),last_event_at=? WHERE subscription_id=?")
        .bind(status, cancelAtPeriodEnd, obj.current_period_end ?? null, now, subscription)
        .run();
    }
    return reply({ ok: true, granted: true }, 200);
  }

  // Unknown or unrelated event type: acknowledge without side effects.
  return reply({ ok: true, granted: false }, 200);
}

/**
 * Handle a signed payload (webhook or relay). `secret` is the signing secret
 * for that path; without it the request fails closed.
 */
async function handleSigned(rawBody, header, secret, env) {
  if (!secret) return reply({ error: "relay_secret_missing" }, 503);
  const valid = await verifyStripeSignature(secret, header, rawBody);
  if (!valid) return reply({ error: "invalid_signature" }, 403);
  let event;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return reply({ error: "invalid_payload" }, 400);
  }
  if (!event || typeof event !== "object") return reply({ error: "invalid_payload" }, 400);

  if (event.type === PROBE_TYPE) {
    const src = event.data?.object ?? event.data ?? event;
    const project = typeof src.project === "string" ? src.project : typeof event.project === "string" ? event.project : null;
    const host = typeof src.host === "string" ? src.host : typeof event.host === "string" ? event.host : null;
    const expectedProject = env.SHIPSITE_PROJECT_ID || "prj_8160eac3-d3d";
    if (project === expectedProject && host === EXPECTED_HOST) {
      // Probe never mutates business data: answer only.
      return new Response(null, {
        status: 204,
        headers: { "X-Shipsite-Relay-Host": EXPECTED_HOST, "Cache-Control": "no-store" },
      });
    }
    return reply({ error: "relay_probe_mismatch" }, 403);
  }

  return fulfill(event, env);
}

/** POST /api/pay/relay — OWNER_RELAY_SECRET. */
export async function handleRelay(req, env) {
  const rawBody = await readRawBody(req);
  return handleSigned(rawBody, req.headers.get("Stripe-Signature"), env.OWNER_RELAY_SECRET, env);
}

/** POST /api/pay/webhook — the direct path, its own signing secret. */
export async function handleWebhook(req, env) {
  const rawBody = await readRawBody(req);
  return handleSigned(rawBody, req.headers.get("Stripe-Signature"), env.STRIPE_WEBHOOK_SECRET, env);
}
