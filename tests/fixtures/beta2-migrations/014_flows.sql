-- Cross-module automations ("si ... alors ..."), scoped by space and executed with their AUTHOR's current rights.
CREATE TABLE IF NOT EXISTS flows (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  space_id TEXT NOT NULL,
  name TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  trigger_kind TEXT NOT NULL,
  trigger_params TEXT NOT NULL DEFAULT '{}',
  action_kind TEXT NOT NULL,
  action_params TEXT NOT NULL DEFAULT '{}',
  cooldown_hours INTEGER NOT NULL DEFAULT 24,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_run_at TEXT,
  last_status TEXT
);
CREATE INDEX IF NOT EXISTS idx_flows_household ON flows(household_id);
-- One row per (flow, occurrence, cooldown bucket): the idempotency key that prevents double effects.
CREATE TABLE IF NOT EXISTS flow_runs (
  key TEXT PRIMARY KEY,
  flow_id TEXT NOT NULL REFERENCES flows(id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  message TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_flow_runs_flow ON flow_runs(flow_id, created_at);
