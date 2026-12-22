-- The payment path records the PaymentIntent id on the order so refunds and
-- renewals match the exact charge (backend/relay.mjs grantCheckout).
ALTER TABLE orders ADD COLUMN payment_intent TEXT;
