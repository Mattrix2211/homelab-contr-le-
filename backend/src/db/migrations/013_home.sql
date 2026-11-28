-- Maison & énergie: Home Assistant stays the engine (states, services, history). This only stores what
-- Master Dashboard owns: which entities the household chose to show, which of them may be commanded
-- (allowlist), the energy configuration and the threshold alerts.
CREATE TABLE IF NOT EXISTS home_entities (
  household_id TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  label TEXT NOT NULL,
  room TEXT NOT NULL DEFAULT '',
  commandable INTEGER NOT NULL DEFAULT 0 CHECK (commandable IN (0, 1)),
  kind TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (household_id, entity_id)
);
CREATE TABLE IF NOT EXISTS home_settings (
  household_id TEXT PRIMARY KEY,
  power_entity TEXT,
  energy_entity TEXT,
  price_kwh REAL,                 -- EUR/kWh; NULL until the household sets it (no cost shown then)
  offpeak_price_kwh REAL,
  offpeak_start TEXT,
  offpeak_end TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS home_alert_rules (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  op TEXT NOT NULL CHECK (op IN ('lt', 'gt')),
  threshold REAL NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_home_alert_rules_h ON home_alert_rules(household_id);
