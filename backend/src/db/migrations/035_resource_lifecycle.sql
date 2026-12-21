-- B3-05e lot 3: a resource that a SUCCESSFUL collection no longer reports is "absent" (never deleted). absent_since is only written by a healthy,
-- non-empty collection: an outage of the collector cannot make anything absent or obsolete.
ALTER TABLE infra_nodes ADD COLUMN absent_since TEXT;
