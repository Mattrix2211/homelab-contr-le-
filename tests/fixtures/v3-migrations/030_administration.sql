-- B3-05d: centralised administration. Dedicated permissions, admin-defined protected resources and a few switches.
-- Mandatory protections (Squale itself, its host, proxy, DNS...) are NEVER stored: they are computed, so they cannot be removed from the UI.
CREATE TABLE user_permissions (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  permission TEXT NOT NULL,                  -- logs.view | proxmox.actions
  granted INTEGER NOT NULL,
  updated_by TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, permission)
);
CREATE TABLE protected_resources (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('container', 'guest')),
  ref TEXT NOT NULL,                          -- container name | <qemu|lxc>/<vmid>
  reason TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (kind, ref)
);
CREATE TABLE admin_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_by TEXT, updated_at TEXT NOT NULL DEFAULT (datetime('now')));
-- Reading container logs becomes a dedicated permission. Accounts that could already read them keep that right (no regression).
INSERT INTO user_permissions (user_id, permission, granted, updated_by) SELECT id, 'logs.view', 1, 'migration' FROM users WHERE role = 'viewer';
