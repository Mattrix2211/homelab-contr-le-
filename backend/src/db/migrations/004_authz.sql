-- L1-B: technical authorization scoped per resource.
-- Existing users keep their current behaviour ('all'); accounts created
-- afterwards through the admin API default to 'restricted' (deny by default).
ALTER TABLE users ADD COLUMN tech_scope TEXT NOT NULL DEFAULT 'all' CHECK (tech_scope IN ('all','restricted'));

CREATE TABLE IF NOT EXISTS resource_grants (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  resource_type TEXT NOT NULL CHECK (resource_type IN ('host','service','container')),
  resource_id TEXT NOT NULL,
  level TEXT NOT NULL CHECK (level IN ('view','operate')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, resource_type, resource_id)
);
