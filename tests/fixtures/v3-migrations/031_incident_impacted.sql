-- B3-05c: resources downstream of a confirmed outage whose own state cannot be measured. They are AFFECTED, never declared failed: kept apart from the members.
ALTER TABLE incidents ADD COLUMN impacted TEXT NOT NULL DEFAULT '[]';   -- JSON [{id,name,kind}]
