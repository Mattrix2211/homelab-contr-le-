-- Maintenance window: reason (the end date is infra_nodes.maintenance_until; surveillance resumes by itself when it passes).
ALTER TABLE infra_nodes ADD COLUMN maintenance_reason TEXT;
