-- V4.1: optional recurring schedules per resource. 'off' = a recurring voluntary stop (night, week-end…); 'on' = the only hours the resource is expected to run
-- (outside them it is expected off); 'once' = an exceptional period (holiday, long maintenance). Everything that is expected off is excluded from alerts and from
-- availability exactly like a declared voluntary stop. Nothing here is mandatory: a resource without schedule behaves as before.
CREATE TABLE node_schedules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  node_id TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  mode TEXT NOT NULL CHECK (mode IN ('off', 'on')),
  kind TEXT NOT NULL CHECK (kind IN ('weekly', 'once')),
  days TEXT NOT NULL DEFAULT '',            -- ISO weekdays "1,2,3,4,5" (1 = Monday … 7 = Sunday); weekly only
  start_time TEXT,                           -- "HH:MM" local to tz; weekly only
  end_time TEXT,                             -- "HH:MM"; earlier than start_time = the window ends the next day
  tz TEXT NOT NULL DEFAULT 'Europe/Paris',
  once_from TEXT,                            -- UTC ISO instants; once only
  once_to TEXT,
  grace_minutes INTEGER,                     -- delay after the window before supervision resumes; NULL = the global resume rule
  enabled INTEGER NOT NULL DEFAULT 1,
  suspended_until TEXT,                      -- temporary suspension: the schedule does not apply before this instant
  created_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX idx_node_schedules_node ON node_schedules(node_id);
CREATE TABLE node_schedule_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  schedule_id INTEGER,
  node_id TEXT NOT NULL,
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  actor TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL,                      -- created | updated | suspended | resumed | enabled | disabled | deleted
  detail TEXT NOT NULL DEFAULT ''
);
CREATE INDEX idx_node_schedule_log_node ON node_schedule_log(node_id, at);
