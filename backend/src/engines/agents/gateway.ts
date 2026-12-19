// SLO-01 — agent permission gateway. Pure SQLite + households.ts: no AI model call, no network, no orchestration engine.
// Rules (deny by default):
//  * an agent has its own identity and acts for ONE owner; its effective rights are the INTERSECTION of its grants and what
//    the owner (the requester of the mission) can still reach through canAccessSpace — never more;
//  * grants are per (space, module, read|write), time-limited, revocable; write grants may require a human approval per mission;
//  * level-3 / destructive actions are not representable here (access is only read|write) — they stay behind the native UI;
//  * every decision (allowed or denied) is appended to agent_log, without any content.
import { randomUUID } from "node:crypto";
import { db } from "../../db/client.js";
import { canAccessSpace, getSpace } from "../households.js";

export type Access = "read" | "write";
export type AgentRow = { id: string; owner_user_id: string; name: string; status: "active" | "suspended" | "revoked"; created_at: string; revoked_at: string | null };
type GrantRow = { id: string; agent_id: string; space_id: string; module_id: string; access: Access; needs_approval: number; expires_at: string | null; revoked_at: string | null };
export type MissionRow = { id: string; agent_id: string; requester_user_id: string; space_id: string; module_id: string; access: Access; summary: string; status: string; expires_at: string | null };
export const MAX_AGENTS_PER_USER = 10;
export const MAX_SUMMARY = 200;
export type Decision = { allowed: boolean; reason: string; missionId?: string };

const now = () => new Date().toISOString();
function log(e: { agent?: string; mission?: string; user?: string; event: string; space?: string; module?: string; access?: string; allowed: boolean; reason: string }): void {
  db.prepare("INSERT INTO agent_log (agent_id, mission_id, user_id, event, space_id, module_id, access, allowed, reason) VALUES (?,?,?,?,?,?,?,?,?)")
    .run(e.agent ?? null, e.mission ?? null, e.user ?? null, e.event, e.space ?? null, e.module ?? null, e.access ?? null, e.allowed ? 1 : 0, e.reason);
}
const getAgent = (id: string) => db.prepare("SELECT * FROM agents WHERE id = ?").get(id) as AgentRow | undefined;

export function createAgent(ownerUserId: string, name: string): { id?: string; error?: "limit_reached" | "invalid_name" } {
  const n = name.trim();
  if (!n || n.length > 40) return { error: "invalid_name" };
  const c = (db.prepare("SELECT COUNT(*) n FROM agents WHERE owner_user_id = ? AND status != 'revoked'").get(ownerUserId) as { n: number }).n;
  if (c >= MAX_AGENTS_PER_USER) return { error: "limit_reached" };
  const id = randomUUID();
  db.prepare("INSERT INTO agents (id, owner_user_id, name) VALUES (?,?,?)").run(id, ownerUserId, n);
  log({ agent: id, user: ownerUserId, event: "agent.created", allowed: true, reason: "ok" });
  return { id };
}

// A grant can only be given by the owner, only on something the owner can reach with that very access (no escalation).
export function grant(actorUserId: string, agentId: string, g: { spaceId: string; moduleId: string; access: Access; needsApproval?: boolean; expiresAt?: string | null }): { id?: string; error?: "not_found" | "forbidden" | "invalid_expiry" } {
  const a = getAgent(agentId);
  if (!a || a.owner_user_id !== actorUserId || a.status === "revoked") return { error: "not_found" };
  if (!getSpace(g.spaceId) || !canAccessSpace(actorUserId, g.spaceId, g.moduleId, g.access)) { log({ agent: agentId, user: actorUserId, event: "grant.denied", space: g.spaceId, module: g.moduleId, access: g.access, allowed: false, reason: "owner_lacks_access" }); return { error: "forbidden" }; }
  if (g.expiresAt && (Number.isNaN(Date.parse(g.expiresAt)) || Date.parse(g.expiresAt) <= Date.now())) return { error: "invalid_expiry" };
  // a write grant always needs a human approval unless the owner explicitly says otherwise
  const needs = g.access === "write" ? (g.needsApproval === false ? 0 : 1) : 0;
  const id = randomUUID();
  db.prepare("INSERT INTO agent_grants (id, agent_id, space_id, module_id, access, needs_approval, expires_at, created_by) VALUES (?,?,?,?,?,?,?,?)").run(id, agentId, g.spaceId, g.moduleId, g.access, needs, g.expiresAt ?? null, actorUserId);
  log({ agent: agentId, user: actorUserId, event: "grant.created", space: g.spaceId, module: g.moduleId, access: g.access, allowed: true, reason: "ok" });
  return { id };
}

export function revokeGrant(actorUserId: string, grantId: string): boolean {
  const r = db.prepare("SELECT g.agent_id FROM agent_grants g JOIN agents a ON a.id = g.agent_id WHERE g.id = ? AND a.owner_user_id = ? AND g.revoked_at IS NULL").get(grantId, actorUserId) as { agent_id: string } | undefined;
  if (!r) return false;
  db.prepare("UPDATE agent_grants SET revoked_at = ? WHERE id = ?").run(now(), grantId);
  cancelOpenMissions(r.agent_id, "grant_revoked");
  log({ agent: r.agent_id, user: actorUserId, event: "grant.revoked", allowed: true, reason: "ok" });
  return true;
}

// Immediate: status flips first, then every open mission is revoked; later checks fail at once.
export function setAgentStatus(actorUserId: string, agentId: string, status: "active" | "suspended" | "revoked"): boolean {
  const a = getAgent(agentId);
  if (!a || a.owner_user_id !== actorUserId || a.status === "revoked") return false;
  db.transaction(() => {
    db.prepare("UPDATE agents SET status = ?, revoked_at = CASE WHEN ? = 'revoked' THEN ? ELSE revoked_at END WHERE id = ?").run(status, status, now(), agentId);
    if (status !== "active") cancelOpenMissions(agentId, "agent_" + status);
    if (status === "revoked") db.prepare("UPDATE agent_grants SET revoked_at = COALESCE(revoked_at, ?) WHERE agent_id = ?").run(now(), agentId);
  })();
  log({ agent: agentId, user: actorUserId, event: "agent." + status, allowed: true, reason: "ok" });
  return true;
}
function cancelOpenMissions(agentId: string, reason: string): void {
  const open = db.prepare("SELECT id FROM agent_missions WHERE agent_id = ? AND status IN ('proposed','awaiting_approval','approved')").all(agentId) as { id: string }[];
  for (const m of open) { db.prepare("UPDATE agent_missions SET status = 'revoked', updated_at = ? WHERE id = ?").run(now(), m.id); log({ agent: agentId, mission: m.id, event: "mission.revoked", allowed: false, reason }); }
}

// Core check, used for every access. `requesterUserId` is the human on whose behalf the agent acts.
export function authorize(agentId: string, requesterUserId: string, req: { spaceId: string; moduleId: string; access: Access }, missionId?: string): Decision {
  const deny = (reason: string): Decision => { log({ agent: agentId, mission: missionId, user: requesterUserId, event: "access", space: req.spaceId, module: req.moduleId, access: req.access, allowed: false, reason }); return { allowed: false, reason }; };
  const a = getAgent(agentId);
  if (!a || a.status !== "active") return deny("agent_inactive");
  if (a.owner_user_id !== requesterUserId) return deny("not_owner");
  if (!canAccessSpace(requesterUserId, req.spaceId, req.moduleId, req.access)) return deny("requester_lacks_access");   // live check: a revoked member loses the agent at once
  const g = (db.prepare("SELECT * FROM agent_grants WHERE agent_id = ? AND space_id = ? AND module_id = ? AND revoked_at IS NULL").all(agentId, req.spaceId, req.moduleId) as GrantRow[])
    .filter((x) => !x.expires_at || Date.parse(x.expires_at) > Date.now())
    .filter((x) => req.access === "read" || x.access === "write")[0];
  if (!g) return deny("no_grant");
  if (g.needs_approval && req.access === "write") {
    const m = missionId ? (db.prepare("SELECT * FROM agent_missions WHERE id = ? AND agent_id = ?").get(missionId, agentId) as MissionRow | undefined) : undefined;
    if (!m || m.status !== "approved" || m.space_id !== req.spaceId || m.module_id !== req.moduleId || m.access !== "write" || m.requester_user_id !== requesterUserId) return deny("approval_required");
    if (m.expires_at && Date.parse(m.expires_at) <= Date.now()) { db.prepare("UPDATE agent_missions SET status = 'expired', updated_at = ? WHERE id = ?").run(now(), m.id); return deny("approval_expired"); }
  }
  log({ agent: agentId, mission: missionId, user: requesterUserId, event: "access", space: req.spaceId, module: req.moduleId, access: req.access, allowed: true, reason: "ok" });
  return { allowed: true, reason: "ok", missionId };
}

export function proposeMission(agentId: string, requesterUserId: string, req: { spaceId: string; moduleId: string; access: Access; summary: string; ttlMinutes?: number }): Decision {
  const summary = req.summary.trim().slice(0, MAX_SUMMARY);
  const base = authorize(agentId, requesterUserId, { ...req, access: "read" });   // the agent must at least be able to see the target
  if (!base.allowed) return base;
  const id = randomUUID();
  const status = req.access === "write" ? "awaiting_approval" : "approved";
  const exp = new Date(Date.now() + Math.min(Math.max(req.ttlMinutes ?? 60, 1), 1440) * 60000).toISOString();
  db.prepare("INSERT INTO agent_missions (id, agent_id, requester_user_id, space_id, module_id, access, summary, status, expires_at) VALUES (?,?,?,?,?,?,?,?,?)").run(id, agentId, requesterUserId, req.spaceId, req.moduleId, req.access, summary, status, exp);
  log({ agent: agentId, mission: id, user: requesterUserId, event: "mission.proposed", space: req.spaceId, module: req.moduleId, access: req.access, allowed: true, reason: status });
  return { allowed: true, reason: status, missionId: id };
}

// Only the human requester decides; an agent can never approve its own mission. Re-checks that the human still has the access.
export function decideMission(userId: string, missionId: string, decision: "approved" | "denied"): { ok: boolean; error?: "not_found" | "not_pending" | "forbidden" } {
  const m = db.prepare("SELECT * FROM agent_missions WHERE id = ?").get(missionId) as MissionRow | undefined;
  if (!m || m.requester_user_id !== userId) return { ok: false, error: "not_found" };
  if (m.status !== "awaiting_approval") return { ok: false, error: "not_pending" };
  if (decision === "approved" && (getAgent(m.agent_id)?.status !== "active" || !canAccessSpace(userId, m.space_id, m.module_id, m.access))) { log({ agent: m.agent_id, mission: missionId, user: userId, event: "mission.approval", allowed: false, reason: "no_longer_possible" }); return { ok: false, error: "forbidden" }; }
  db.transaction(() => {
    db.prepare("INSERT INTO agent_approvals (id, mission_id, approver_user_id, decision) VALUES (?,?,?,?)").run(randomUUID(), missionId, userId, decision);
    db.prepare("UPDATE agent_missions SET status = ?, updated_at = ? WHERE id = ?").run(decision, now(), missionId);
  })();
  log({ agent: m.agent_id, mission: missionId, user: userId, event: "mission." + decision, allowed: decision === "approved", reason: "human_decision" });
  return { ok: true };
}

export function completeMission(agentId: string, missionId: string): boolean {
  const r = db.prepare("UPDATE agent_missions SET status = 'done', updated_at = ? WHERE id = ? AND agent_id = ? AND status = 'approved'").run(now(), missionId, agentId);
  if (r.changes) log({ agent: agentId, mission: missionId, event: "mission.done", allowed: true, reason: "ok" });
  return r.changes > 0;
}
export const agentLog = (agentId: string, limit = 100) => db.prepare("SELECT * FROM agent_log WHERE agent_id = ? ORDER BY id DESC LIMIT ?").all(agentId, Math.min(limit, 500));
