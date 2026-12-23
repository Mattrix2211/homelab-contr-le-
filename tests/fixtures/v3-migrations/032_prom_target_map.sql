-- B3-05e / lot 2: association of a resource with the Prometheus scrape target (the `instance` label) that carries its machine metrics.
-- Only CONFIRMED associations live here (a human decision). Automatic matches are recomputed from /api/v1/targets every cycle and never stored.
CREATE TABLE prom_target_map (
  resource_id TEXT PRIMARY KEY,
  instance TEXT NOT NULL,
  created_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
