-- B3-05c: incidents (grouped outages with a probable cause), their members and timeline, and the changes seen by external probes.
-- Time series stay in Prometheus; only what Squale itself decided or observed is stored here.
CREATE TABLE incidents (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL,                          -- stable identity of the situation: outage:<root> | dep:<target> | disagree:<node>
  kind TEXT NOT NULL CHECK (kind IN ('outage', 'common-dependency', 'probe-disagreement')),
  status TEXT NOT NULL CHECK (status IN ('open', 'acknowledged', 'resolved')),
  severity TEXT NOT NULL CHECK (severity IN ('warning', 'critical')),
  root_node_id TEXT,
  root_name TEXT,
  root_confirmed INTEGER NOT NULL DEFAULT 0,  -- 1: the suspected root was itself measured down; 0: hypothesis (shown as "cause probable")
  cause TEXT NOT NULL DEFAULT '',
  opened_at TEXT NOT NULL,
  acknowledged_at TEXT,
  acknowledged_by TEXT,
  acknowledged_note TEXT,
  resolved_at TEXT,
  clean_ticks INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_incidents_status ON incidents(status, opened_at);
CREATE INDEX idx_incidents_key ON incidents(key, status);

CREATE TABLE incident_members (
  incident_id TEXT NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  node_id TEXT NOT NULL,
  node_name TEXT NOT NULL,
  node_kind TEXT NOT NULL DEFAULT '',
  first_down_at TEXT NOT NULL,
  recovered_at TEXT,
  PRIMARY KEY (incident_id, node_id, first_down_at)
);
CREATE INDEX idx_incident_members_node ON incident_members(node_id, first_down_at);

CREATE TABLE incident_timeline (
  id TEXT PRIMARY KEY,
  incident_id TEXT NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  at TEXT NOT NULL,
  kind TEXT NOT NULL,                         -- opened | member_added | member_recovered | acknowledged | resolved | notified | cause_changed
  detail TEXT NOT NULL DEFAULT ''
);
CREATE INDEX idx_incident_timeline ON incident_timeline(incident_id, at);

-- A probe's verdict is stored only when it CHANGES (one row per transition): enough for availability and history, tiny on disk.
CREATE TABLE probe_changes (
  instance_id TEXT NOT NULL,
  monitor TEXT NOT NULL,
  at TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('up', 'down', 'pending', 'maintenance')),
  PRIMARY KEY (instance_id, monitor, at)
);
