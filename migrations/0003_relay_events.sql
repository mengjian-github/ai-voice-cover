-- Replay dedup for signed payment notifications (webhook and relay): each
-- provider event id is recorded before its grant, so a retry grants once.
CREATE TABLE IF NOT EXISTS shipsite_pay_events(
  event_id TEXT PRIMARY KEY,
  processed_at INTEGER NOT NULL
);
