-- The signed relay/webhook fulfillment needs the provider payment intent on the
-- durable order (refund matching) and a per-plan replay guard for renewals.
ALTER TABLE orders ADD COLUMN payment_intent TEXT;
ALTER TABLE plans ADD COLUMN event_ids TEXT NOT NULL DEFAULT '[]';
