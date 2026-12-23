-- The signed relay/webhook path deduplicates retries by provider event id
-- (replays, duplicate callbacks) before any grant is attempted.
CREATE TABLE IF NOT EXISTS shipsite_pay_events(event_id TEXT PRIMARY KEY, processed_at INTEGER NOT NULL);
