-- B3-03: customizable dashboards (Home now, Homelab cockpit later), one set per user.
-- Additive only: user_preferences.home_layout / cockpit_layout are NOT touched (they stay as the rollback path).
-- config holds ids and display settings only — never resource names, addresses or business data.
CREATE TABLE IF NOT EXISTS dashboards (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  target TEXT NOT NULL CHECK (target IN ('home', 'homelab')),
  name TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  is_default INTEGER NOT NULL DEFAULT 0,
  schema_version INTEGER NOT NULL DEFAULT 1,
  version INTEGER NOT NULL DEFAULT 1,       -- optimistic concurrency: bumped on every save
  config TEXT NOT NULL,                     -- JSON, validated by engines/dashboards/model.ts
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_dashboards_user_target ON dashboards (user_id, target, position);
