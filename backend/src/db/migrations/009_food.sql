-- Food module: Grocy (stock, shopping list) and Mealie (recipes, meal plan) stay the engines;
-- these tables only hold what Master Dashboard owns: the movement history, idempotency of
-- mutations (no double counting) and the ingredient -> product mapping.
CREATE TABLE IF NOT EXISTS food_ops (
  key TEXT PRIMARY KEY,
  household_id TEXT NOT NULL,
  user_id TEXT,
  state TEXT NOT NULL,             -- 'done' | 'stocked' (receipt line: stock added, list row not yet cleared)
  result TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS food_movements (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL,
  user_id TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('add','consume','spoil','receive')),
  product_id INTEGER NOT NULL,
  product_name TEXT NOT NULL,
  amount REAL NOT NULL,
  ref TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_food_movements_h ON food_movements(household_id, created_at);
CREATE TABLE IF NOT EXISTS food_product_map (
  household_id TEXT NOT NULL,
  ingredient_key TEXT NOT NULL,
  product_id INTEGER NOT NULL,
  PRIMARY KEY (household_id, ingredient_key)
);
