-- Tables the shipsite auth/relay kit reads and the site's own handlers keep in
-- sync with the direct Google sessions. The kit also creates these itself, but
-- the site's handlers write shipsite_sessions before the module ever runs, so
-- the migration makes the columns exist from the start.
CREATE TABLE IF NOT EXISTS shipsite_sessions (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL,
  user_sub TEXT NOT NULL,
  user_email TEXT,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_shipsite_sessions_token ON shipsite_sessions(token_hash);
CREATE TABLE IF NOT EXISTS shipsite_auth_identities (
  sub TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  user_sub TEXT NOT NULL,
  name TEXT,
  picture TEXT,
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_shipsites_auth_identities_email ON shipsite_auth_identities(email);
-- Entitlements read by the kit's /api/auth/me (client_ref = shipsite_sessions.id).
CREATE TABLE IF NOT EXISTS shipsite_plans (
  id TEXT PRIMARY KEY,
  client_ref TEXT NOT NULL,
  tier TEXT NOT NULL,
  status TEXT NOT NULL,
  current_period_end INTEGER
);
CREATE INDEX IF NOT EXISTS idx_shipsite_plans_ref ON shipsite_plans(client_ref);
