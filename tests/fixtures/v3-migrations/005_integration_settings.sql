-- L1-C: integration configuration edited from the UI. Non-secret values in
-- `config` (JSON); secrets only as AES-GCM ciphertext in `secrets` (JSON of
-- name -> ciphertext), never returned by any API.
CREATE TABLE IF NOT EXISTS integration_settings (
  integration TEXT PRIMARY KEY,
  enabled INTEGER,                 -- NULL = fall back to the environment value
  config TEXT NOT NULL DEFAULT '{}',
  secrets TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_by TEXT,
  last_test_at TEXT,
  last_test_ok INTEGER,
  last_test_message TEXT
);
