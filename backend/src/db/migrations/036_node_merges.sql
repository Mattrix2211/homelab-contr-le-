-- B3-05e v2: every manual merge of two resources is journalled with what it moved, so that it can be undone. Nothing is deleted by a merge:
-- the duplicate is hidden (duplicate_of), its access grants stay on it and are NEVER copied to the survivor.
CREATE TABLE node_merges (
  id TEXT PRIMARY KEY,
  dup_id TEXT NOT NULL,
  into_id TEXT NOT NULL,
  snapshot TEXT NOT NULL,            -- JSON: previous state of the duplicate and everything moved
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  undone_at TEXT,
  undone_by TEXT
);
CREATE INDEX idx_node_merges_dup ON node_merges(dup_id, undone_at);
