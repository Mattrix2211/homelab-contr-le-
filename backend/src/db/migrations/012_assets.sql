-- Actifs du foyer (véhicules, animaux, biens immobiliers) : un seul moteur, trois modules.
-- Chaque actif appartient à un espace (privé = propriétaire seul, commun = membres selon le niveau du module).
CREATE TABLE IF NOT EXISTS assets (
  id TEXT PRIMARY KEY,
  space_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('vehicle','pet','property')),
  name TEXT NOT NULL,
  data TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  archived_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_assets_space ON assets(space_id, kind);
CREATE TABLE IF NOT EXISTS asset_records (
  id TEXT PRIMARY KEY,
  asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  date TEXT NOT NULL,
  amount_cents INTEGER,
  value REAL,
  note TEXT NOT NULL DEFAULT '',
  due_date TEXT,
  -- champs propres au type (JSON) : odometerKm, nextKm
  extra TEXT NOT NULL DEFAULT '{}',
  -- marqueur de la transaction Finances créée à partir de ce relevé (jamais postée deux fois)
  ref TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_asset_records_asset ON asset_records(asset_id, date);
CREATE INDEX IF NOT EXISTS idx_asset_records_due ON asset_records(due_date) WHERE due_date IS NOT NULL;
