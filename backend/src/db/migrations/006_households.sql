-- Households, private/common spaces, per-household modules, per-member
-- module permissions. Access to business data is driven ONLY by these tables;
-- users.role (technical) and users.tech_scope never grant any access here.
CREATE TABLE IF NOT EXISTS households (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS household_members (
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner','member')),
  joined_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (household_id, user_id)
);
CREATE TABLE IF NOT EXISTS spaces (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('common','private')),
  owner_user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  CHECK ((kind = 'private') = (owner_user_id IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_spaces_private ON spaces(household_id, owner_user_id) WHERE kind = 'private';
CREATE UNIQUE INDEX IF NOT EXISTS idx_spaces_common ON spaces(household_id) WHERE kind = 'common';
CREATE TABLE IF NOT EXISTS household_modules (
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  module_id TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (household_id, module_id)
);
CREATE TABLE IF NOT EXISTS member_permissions (
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  module_id TEXT NOT NULL,
  level TEXT NOT NULL CHECK (level IN ('none','read','write')),
  PRIMARY KEY (household_id, user_id, module_id)
);
