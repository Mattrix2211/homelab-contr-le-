-- B3-05e lot 5: periods during which a resource was deliberately stopped (or resuming after such a stop). They are EXCLUDED from availability:
-- a voluntary stop is not an outage, and a period with no observable time has an "indeterminate" availability (never 0 % nor 100 %).
CREATE TABLE node_state_periods (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  node_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('stopped', 'resume')),
  started_at TEXT NOT NULL,
  ended_at TEXT,
  reason TEXT NOT NULL DEFAULT ''
);
CREATE INDEX idx_node_state_periods_node ON node_state_periods(node_id, started_at);
-- what is already declared stopped when this migration runs: the best known start is the last change of the node (a lower bound, not an invention)
INSERT INTO node_state_periods (node_id, kind, started_at, reason)
  SELECT id, 'stopped', strftime('%Y-%m-%dT%H:%M:%fZ', updated_at), 'Arrêt volontaire déjà déclaré avant l’historique des périodes' FROM infra_nodes WHERE expected = 'stopped';
