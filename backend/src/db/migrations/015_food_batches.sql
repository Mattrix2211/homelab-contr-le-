CREATE TABLE IF NOT EXISTS food_batches (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL,
  recipe_slug TEXT,
  name TEXT NOT NULL,
  location TEXT NOT NULL CHECK (location IN ('fridge','freezer')),
  count INTEGER NOT NULL CHECK (count >= 0),
  prepared_on TEXT NOT NULL,
  fridge_days INTEGER NOT NULL DEFAULT 3,
  freezer_days INTEGER NOT NULL DEFAULT 90,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_food_batches_h ON food_batches(household_id, prepared_on);
