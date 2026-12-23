-- SLO-01: agent identities, granular grants, missions, approvals, decision log. No AI call, no engine dependency.
CREATE TABLE agents (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','revoked')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  revoked_at TEXT
);
CREATE INDEX idx_agents_owner ON agents(owner_user_id);
-- One grant = one capability on one space (or on one tech resource kind), never a wildcard.
CREATE TABLE agent_grants (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL REFERENCES agents(id),
  space_id TEXT NOT NULL,
  module_id TEXT NOT NULL,
  access TEXT NOT NULL CHECK (access IN ('read','write')),
  needs_approval INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  revoked_at TEXT
);
CREATE INDEX idx_agent_grants_agent ON agent_grants(agent_id);
CREATE TABLE agent_missions (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL REFERENCES agents(id),
  requester_user_id TEXT NOT NULL,
  space_id TEXT NOT NULL,
  module_id TEXT NOT NULL,
  access TEXT NOT NULL CHECK (access IN ('read','write')),
  summary TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed','awaiting_approval','approved','denied','expired','cancelled','done','revoked')),
  expires_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_agent_missions_agent ON agent_missions(agent_id, status);
CREATE TABLE agent_approvals (
  id TEXT PRIMARY KEY,
  mission_id TEXT NOT NULL REFERENCES agent_missions(id),
  approver_user_id TEXT NOT NULL,
  decision TEXT NOT NULL CHECK (decision IN ('approved','denied')),
  decided_at TEXT NOT NULL DEFAULT (datetime('now'))
);
-- Append-only decision log. No FK on purpose: history must survive the deletion of an agent or user. Never stores prompts or content.
CREATE TABLE agent_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL DEFAULT (datetime('now')),
  agent_id TEXT,
  mission_id TEXT,
  user_id TEXT,
  event TEXT NOT NULL,
  space_id TEXT,
  module_id TEXT,
  access TEXT,
  allowed INTEGER NOT NULL,
  reason TEXT NOT NULL
);
CREATE INDEX idx_agent_log_agent ON agent_log(agent_id, id);
