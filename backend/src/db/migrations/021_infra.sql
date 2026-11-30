-- Dynamic infrastructure topology (replaces the hard-coded registry as source of truth; the registry only seeds it once).
-- Stable ids: legacy nodes keep their historical ids (resource_grants reference them); discovered ones use "<source>:<external_ref>".
-- A temporary unavailability NEVER deletes a node: only last_seen_at is updated. Removal is an explicit archive/hide decision.
CREATE TABLE IF NOT EXISTS infra_nodes (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('host','service','device')),
  kind TEXT NOT NULL,                       -- host: proxmox|truenas|standalone|...; device: router|switch|nas|vm|lxc|docker-host|...
  name TEXT NOT NULL,
  icon TEXT,
  role TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL CHECK (source IN ('registry','discovered','manual')),
  external_ref TEXT,                        -- stable identity in the discovering system (container name, vmid, ...)
  review TEXT NOT NULL DEFAULT 'accepted' CHECK (review IN ('proposed','accepted','hidden','archived')),
  expected TEXT NOT NULL DEFAULT 'running' CHECK (expected IN ('running','stopped')),   -- 'stopped' = voluntarily stopped: not an incident
  maintenance_until TEXT,
  parent_id TEXT,
  critical INTEGER NOT NULL DEFAULT 0,
  meta TEXT NOT NULL DEFAULT '{}',          -- JSON: hostId, category, containerNames, dependsOn, promInstance, dockerHost...
  layout TEXT,                              -- JSON {x,y} (free placement on the topology canvas)
  first_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_seen_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_infra_source_ref ON infra_nodes(source, external_ref) WHERE external_ref IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_infra_review ON infra_nodes(review);
CREATE TABLE IF NOT EXISTS infra_edges (
  id TEXT PRIMARY KEY,
  from_id TEXT NOT NULL REFERENCES infra_nodes(id) ON DELETE CASCADE,
  to_id TEXT NOT NULL REFERENCES infra_nodes(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'depends_on' CHECK (kind IN ('depends_on','hosted_on','connected_to')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (from_id, to_id, kind)
);
