-- Idempotency keys for sensitive finance writes (a retried or double-clicked request returns the first result, never a second effect).
CREATE TABLE IF NOT EXISTS finance_ops (
  space_id TEXT NOT NULL,
  op_key TEXT NOT NULL,
  op TEXT NOT NULL,
  status INTEGER NOT NULL,
  response TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (space_id, op_key)
);
