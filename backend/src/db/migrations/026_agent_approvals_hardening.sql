-- SLO-01 hardening (review of f906751). 025 was never deployed; it is not edited, it is superseded here.
-- * write grants ALWAYS need a human approval (V1): no bypass, also enforced by triggers
-- * a mission carries the EXACT approved action (type, resource, params + hash) and is immutable once created
-- * single-use approvals: statuses executing / done / failed / interrupted + claim token (atomic consumption, see gateway.ts)
-- * the decision log is append-only (triggers) and carries the action type + a hash prefix, never params or resources
UPDATE agent_grants SET needs_approval = 1 WHERE access = 'write';
CREATE TRIGGER agent_grants_write_needs_approval_ins BEFORE INSERT ON agent_grants WHEN NEW.access = 'write' AND NEW.needs_approval != 1
  BEGIN SELECT RAISE(ABORT, 'write grants always need approval'); END;
CREATE TRIGGER agent_grants_write_needs_approval_upd BEFORE UPDATE OF needs_approval, access ON agent_grants WHEN NEW.access = 'write' AND NEW.needs_approval != 1
  BEGIN SELECT RAISE(ABORT, 'write grants always need approval'); END;

CREATE TABLE agent_missions_v2 (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL REFERENCES agents(id),
  requester_user_id TEXT NOT NULL,
  space_id TEXT NOT NULL,
  module_id TEXT NOT NULL,
  access TEXT NOT NULL CHECK (access IN ('read','write')),
  action TEXT NOT NULL,
  resource TEXT NOT NULL DEFAULT '',
  params_json TEXT NOT NULL DEFAULT '{}',
  action_hash TEXT NOT NULL DEFAULT '',
  summary TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'awaiting_approval' CHECK (status IN ('awaiting_approval','approved','denied','expired','cancelled','revoked','executing','done','failed','interrupted')),
  expires_at TEXT NOT NULL,
  claim_token TEXT,
  claimed_at TEXT,
  finished_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE agent_approvals_v2 (
  id TEXT PRIMARY KEY,
  mission_id TEXT NOT NULL UNIQUE REFERENCES agent_missions_v2(id),
  approver_user_id TEXT NOT NULL,
  decision TEXT NOT NULL CHECK (decision IN ('approved','denied')),
  action_hash TEXT NOT NULL,
  decided_at TEXT NOT NULL DEFAULT (datetime('now'))
);
INSERT INTO agent_missions_v2 (id, agent_id, requester_user_id, space_id, module_id, access, action, summary, status, expires_at, created_at, updated_at)
  SELECT id, agent_id, requester_user_id, space_id, module_id, access, 'legacy', summary,
         CASE status WHEN 'proposed' THEN 'awaiting_approval' WHEN 'approved' THEN 'revoked' ELSE status END,   -- legacy approvals were not bound to an action: never reusable
         COALESCE(expires_at, datetime('now')), created_at, updated_at FROM agent_missions;
DROP TABLE agent_approvals;
DROP TABLE agent_missions;
ALTER TABLE agent_missions_v2 RENAME TO agent_missions;
ALTER TABLE agent_approvals_v2 RENAME TO agent_approvals;
CREATE INDEX idx_agent_missions_agent ON agent_missions(agent_id, status);
-- the approved action can never be edited in place: a different action = a different mission = a new human decision
CREATE TRIGGER agent_missions_immutable BEFORE UPDATE OF agent_id, requester_user_id, space_id, module_id, access, action, resource, params_json, action_hash, expires_at ON agent_missions
  BEGIN SELECT RAISE(ABORT, 'mission action is immutable'); END;
CREATE TRIGGER agent_approvals_immutable BEFORE UPDATE ON agent_approvals BEGIN SELECT RAISE(ABORT, 'approvals are immutable'); END;

ALTER TABLE agent_log ADD COLUMN action TEXT;
ALTER TABLE agent_log ADD COLUMN action_ref TEXT;
CREATE TRIGGER agent_log_no_update BEFORE UPDATE ON agent_log BEGIN SELECT RAISE(ABORT, 'agent_log is append-only'); END;
CREATE TRIGGER agent_log_no_delete BEFORE DELETE ON agent_log BEGIN SELECT RAISE(ABORT, 'agent_log is append-only'); END;
