-- B3-05a: free grouping of resources and cross-source duplicate handling.
-- A duplicate (the same machine seen by two sources) is HIDDEN and points at the node it duplicates; its identity (source, external_ref) is kept
-- so a later discovery run recognises it and never proposes it again.
ALTER TABLE infra_nodes ADD COLUMN group_name TEXT;
ALTER TABLE infra_nodes ADD COLUMN duplicate_of TEXT;
