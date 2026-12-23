-- CalDAV accounts are attached to a SPACE: a personal iCloud account in the private space (owner only),
-- a shared family calendar in the common space. Passwords (app-specific) live encrypted in the vault.
CREATE TABLE IF NOT EXISTS calendar_accounts (
  id TEXT PRIMARY KEY,
  space_id TEXT NOT NULL,
  name TEXT NOT NULL,
  server_url TEXT NOT NULL,
  username TEXT NOT NULL,
  secret TEXT NOT NULL,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_sync_at TEXT,
  last_error TEXT
);
CREATE INDEX IF NOT EXISTS idx_calendar_accounts_space ON calendar_accounts(space_id);
CREATE TABLE IF NOT EXISTS calendar_selection (
  account_id TEXT NOT NULL REFERENCES calendar_accounts(id) ON DELETE CASCADE,
  calendar_url TEXT NOT NULL,
  display_name TEXT NOT NULL,
  color TEXT,
  enabled INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (account_id, calendar_url)
);

-- Personal notifications (in-app) and personal delivery channels. A private reminder must never go through a shared channel.
CREATE TABLE IF NOT EXISTS user_notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  link TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  read_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_user_notifications_user ON user_notifications(user_id, created_at);
CREATE TABLE IF NOT EXISTS user_channels (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('discord','homeassistant')),
  target TEXT NOT NULL,              -- encrypted (webhook URL or notify service name)
  enabled INTEGER NOT NULL DEFAULT 1,
  last_test_at TEXT,
  last_test_ok INTEGER,
  PRIMARY KEY (user_id, kind)
);
-- Idempotency of reminders: one row per (item, occurrence, recipient).
CREATE TABLE IF NOT EXISTS reminder_log (
  key TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
