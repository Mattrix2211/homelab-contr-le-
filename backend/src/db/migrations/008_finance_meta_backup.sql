-- Finance metadata kept beside Actual's own data, scoped by space.
CREATE TABLE IF NOT EXISTS finance_schedule_meta (
  space_id TEXT NOT NULL,
  schedule_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('subscription','contract','income','loan','other')),
  PRIMARY KEY (space_id, schedule_id)
);
CREATE TABLE IF NOT EXISTS finance_goals (
  id TEXT PRIMARY KEY,
  space_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('savings','loan')),
  name TEXT NOT NULL,
  data TEXT NOT NULL,                -- JSON: savings {targetCents, accountId, deadline}; loan {principalCents, annualRatePct, months, startDate, accountId}
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_finance_goals_space ON finance_goals(space_id);

-- Finance data of removed members/users is archived, never silently destroyed.
CREATE TABLE IF NOT EXISTS archived_spaces (
  id TEXT PRIMARY KEY,
  space_id TEXT NOT NULL,
  former_owner TEXT NOT NULL,
  reason TEXT NOT NULL,
  path TEXT NOT NULL,
  archived_at TEXT NOT NULL DEFAULT (datetime('now')),
  purged_at TEXT
);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
