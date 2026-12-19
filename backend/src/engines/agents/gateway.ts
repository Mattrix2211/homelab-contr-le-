// SLO-01 — agent permission gateway. Pure SQLite + households.ts: no AI model call, no network, no orchestration engine.
//
// Guarantees (each one has a negative test in tests/agents-gateway*.test.ts):
//  1. Deny by default. An agent has its own identity and acts for ONE human owner. Its effective rights are the INTERSECTION of
//     its grants and what that human can still reach through canAccessSpace (re-checked live on every call).
//  2. V1: EVERY write by an agent needs a human approval. There is no way to grant a write without it (API, trigger in 026).
//  3. An approval covers one exact action: agent, requester, space, module, access, action type, target resource, business
//     parameters, expiry, mission id — all folded into `action_hash`. Any difference at execution time = refusal (new mission).
//  4. An approval is consumed ONCE, atomically, BEFORE any business effect (`consumeApproval`, BEGIN IMMEDIATE + conditional
//     UPDATE): concurrent callers, double submissions and retries after a crash can never obtain a second execution.
//     An interrupted or failed execution is never re-armed automatically; the business layer must use the mission id as the
//     idempotency key of its effect and ask for a new approval to try again.
//  5. Revocation (grant, suspension, agent, loss of the human's access) takes effect at the next call and cancels open missions,
//     including one being executed (`stillAuthorized` must be called right before the effect).
//  6. The decision log is append-only and content-free: ids, space/module, access, action TYPE and a 12-hex hash prefix —
//     never parameters, resource ids, summaries or any business data.
//  Level-3 / destructive actions are not representable (access is only read|write): they stay behind the native UI.
import { createHash, randomUUID } from "node:crypto";
import { db } from "../../db/client.js";
import { canAccessSpace, getSpace } from "../households.js";

export type Access = "read" | "write";
export type AgentRow = { id: string; owner_user_id: string; name: string; status: "active" | "suspended" | "revoked"; created_at: string; revoked_at: string | null };
type GrantRow = { id: string; agent_id: string; space_id: string; module_id: string; access: Access; needs_approval: number; expires_at: string | null; revoked_at: string | null };
export type MissionRow = { id: string; agent_id: string; requester_user_id: string; space_id: string; module_id: string; access: Access; action: string; resource: string; params_json: string; action_hash: string; summary: string; status: string; expires_at: string; claim_token: string | null; claimed_at: string | null };
export const MAX_AGENTS_PER_USER = 10;
export const MAX_GRANTS_PER_AGENT = 50;
export const MAX_SUMMARY = 200;
export const MAX_PARAMS_BYTES = 4096;
export type Decision = { allowed: boolean; reason: string; missionId?: string };
export type ActionSpec = { spaceId: string; moduleId: string; access: Access; action: string; resource?: string; params?: unknown };
export type Claim = { missionId: string; token: string };

const now = () => new Date().toISOString();
const ACTION_RE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){0,3}$/;   // e.g. finance.add_transaction — a type, never free text

type LogEntry = { agent?: string; mission?: string; user?: string; event: string; space?: string; module?: string; access?: string; action?: string; hash?: string; allowed: boolean; reason: string };
function log(e: LogEntry): void {
  db.prepare("INSERT INTO agent_log (agent_id, mission_id, user_id, event, space_id, module_id, access, action, action_ref, allowed, reason) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
    .run(e.agent ?? null, e.mission ?? null, e.user ?? null, e.event, e.space ?? null, e.module ?? null, e.access ?? null, e.action ?? null, e.hash ? e.hash.slice(0, 12) : null, e.allowed ? 1 : 0, e.reason);
}
const getAgent = (id: string) => db.prepare("SELECT * FROM agents WHERE id = ?").get(id) as AgentRow | undefined;
const getMission = (id: string) => db.prepare("SELECT * FROM agent_missions WHERE id = ?").get(id) as MissionRow | undefined;

// ---- canonical form + hash of an action ----
function canon(v: unknown, depth = 0): string {
  if (depth > 4) throw new Error("too_deep");
  if (v === null || typeof v === "boolean") return JSON.stringify(v);
  if (typeof v === "number") { if (!Number.isFinite(v)) throw new Error("bad_number"); return JSON.stringify(v); }
  if (typeof v === "string") { if (v.length > 500) throw new Error("too_long"); return JSON.stringify(v); }
  if (Array.isArray(v)) { if (v.length > 50) throw new Error("too_many"); return "[" + v.map((x) => canon(x, depth + 1)).join(",") + "]"; }
  if (typeof v === "object") { const o = v as Record<string, unknown>; const ks = Object.keys(o).filter((k) => o[k] !== undefined).sort(); if (ks.length > 50) throw new Error("too_many"); return "{" + ks.map((k) => JSON.stringify(k) + ":" + canon(o[k], depth + 1)).join(",") + "}"; }
  throw new Error("bad_type");
}
function actionHash(missionId: string, agentId: string, requester: string, s: ActionSpec, paramsCanon: string, expiresAt: string): string {
  return createHash("sha256").update(canon({ missionId, agentId, requester, space: s.spaceId, module: s.moduleId, access: s.access, action: s.action, resource: s.resource ?? "", expiresAt })).update("|").update(paramsCanon).digest("hex");
}

// ---- identities and grants ----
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

// Only the owner, only on what the owner can reach with that very access (no escalation). A write grant ALWAYS needs approval:
// there is deliberately no parameter for it.
export function grant(actorUserId: string, agentId: string, g: { spaceId: string; moduleId: string; access: Access; expiresAt?: string | null }): { id?: string; error?: "not_found" | "forbidden" | "invalid_expiry" | "limit_reached" } {
  const a = getAgent(agentId);
  if (!a || a.owner_user_id !== actorUserId || a.status === "revoked") return { error: "not_found" };
  if (!getSpace(g.spaceId) || !canAccessSpace(actorUserId, g.spaceId, g.moduleId, g.access)) { log({ agent: agentId, user: actorUserId, event: "grant.denied", space: g.spaceId, module: g.moduleId, access: g.access, allowed: false, reason: "owner_lacks_access" }); return { error: "forbidden" }; }
  let exp: string | null = null;
  if (g.expiresAt) { const t = Date.parse(g.expiresAt); if (Number.isNaN(t) || t <= Date.now()) return { error: "invalid_expiry" }; exp = new Date(t).toISOString(); }
  const n = (db.prepare("SELECT COUNT(*) n FROM agent_grants WHERE agent_id = ? AND revoked_at IS NULL").get(agentId) as { n: number }).n;
  if (n >= MAX_GRANTS_PER_AGENT) return { error: "limit_reached" };
  const id = randomUUID();
  db.prepare("INSERT INTO agent_grants (id, agent_id, space_id, module_id, access, needs_approval, expires_at, created_by) VALUES (?,?,?,?,?,?,?,?)").run(id, agentId, g.spaceId, g.moduleId, g.access, g.access === "write" ? 1 : 0, exp, actorUserId);
  log({ agent: agentId, user: actorUserId, event: "grant.created", space: g.spaceId, module: g.moduleId, access: g.access, allowed: true, reason: "ok" });
  return { id };
}

const OPEN = "('awaiting_approval','approved','executing')";
function cancelOpenMissions(agentId: string, reason: string, spaceId?: string, moduleId?: string): void {
  const open = db.prepare(`SELECT id FROM agent_missions WHERE agent_id = ? AND status IN ${OPEN} AND (? IS NULL OR space_id = ?) AND (? IS NULL OR module_id = ?)`).all(agentId, spaceId ?? null, spaceId ?? null, moduleId ?? null, moduleId ?? null) as { id: string }[];
  for (const m of open) { db.prepare(`UPDATE agent_missions SET status = 'revoked', updated_at = ? WHERE id = ? AND status IN ${OPEN}`).run(now(), m.id); log({ agent: agentId, mission: m.id, event: "mission.revoked", allowed: false, reason }); }
}
export function revokeGrant(actorUserId: string, grantId: string): boolean {
  const r = db.prepare("SELECT g.agent_id, g.space_id, g.module_id FROM agent_grants g JOIN agents a ON a.id = g.agent_id WHERE g.id = ? AND a.owner_user_id = ? AND g.revoked_at IS NULL").get(grantId, actorUserId) as { agent_id: string; space_id: string; module_id: string } | undefined;
  if (!r) return false;
  db.transaction(() => { db.prepare("UPDATE agent_grants SET revoked_at = ? WHERE id = ?").run(now(), grantId); cancelOpenMissions(r.agent_id, "grant_revoked", r.space_id, r.module_id); })();
  log({ agent: r.agent_id, user: actorUserId, event: "grant.revoked", allowed: true, reason: "ok" });
  return true;
}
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

// ---- checks ----
// Silent core: agent active + owner is the requester + the human still has the access + a live grant covers it.
function check(agentId: string, requester: string, spaceId: string, moduleId: string, access: Access): string | null {
  const a = getAgent(agentId);
  if (!a || a.status !== "active") return "agent_inactive";
  if (a.owner_user_id !== requester) return "not_owner";
  if (!canAccessSpace(requester, spaceId, moduleId, access)) return "requester_lacks_access";
  const ok = (db.prepare("SELECT * FROM agent_grants WHERE agent_id = ? AND space_id = ? AND module_id = ? AND revoked_at IS NULL").all(agentId, spaceId, moduleId) as GrantRow[])
    .some((x) => (!x.expires_at || Date.parse(x.expires_at) > Date.now()) && (access === "read" || x.access === "write"));
  return ok ? null : "no_grant";
}

// Read-side check. A WRITE can never be authorised here: it must go through a mission and consumeApproval().
export function authorize(agentId: string, requesterUserId: string, req: { spaceId: string; moduleId: string; access: Access }): Decision {
  const why = req.access === "write" ? "approval_required" : check(agentId, requesterUserId, req.spaceId, req.moduleId, "read");
  const base = req.access === "write" ? (check(agentId, requesterUserId, req.spaceId, req.moduleId, "write") ?? why) : why;
  const allowed = base === null;
  log({ agent: agentId, user: requesterUserId, event: "access", space: req.spaceId, module: req.moduleId, access: req.access, allowed, reason: allowed ? "ok" : base! });
  return { allowed, reason: allowed ? "ok" : base! };
}

// ---- missions and approvals ----
export function proposeMission(agentId: string, requesterUserId: string, spec: ActionSpec & { summary: string; ttlMinutes?: number }): Decision {
  const deny = (reason: string): Decision => { log({ agent: agentId, user: requesterUserId, event: "mission.proposed", space: spec.spaceId, module: spec.moduleId, access: spec.access, action: ACTION_RE.test(spec.action ?? "") ? spec.action : undefined, allowed: false, reason }); return { allowed: false, reason }; };
  if (!ACTION_RE.test(spec.action ?? "")) return deny("invalid_action");
  if (spec.resource !== undefined && (typeof spec.resource !== "string" || spec.resource.length > 200)) return deny("invalid_resource");
  let pc: string; try { pc = canon(spec.params ?? {}); } catch { return deny("invalid_params"); }
  if (Buffer.byteLength(pc) > MAX_PARAMS_BYTES) return deny("invalid_params");
  const why = check(agentId, requesterUserId, spec.spaceId, spec.moduleId, spec.access);   // a write mission needs a WRITE grant (not just a read one)
  if (why) return deny(why);
  const id = randomUUID();
  const exp = new Date(Date.now() + Math.min(Math.max(spec.ttlMinutes ?? 60, 1), 1440) * 60000).toISOString();
  const hash = actionHash(id, agentId, requesterUserId, spec, pc, exp);
  const summary = (spec.summary ?? "").trim().slice(0, MAX_SUMMARY);
  // every mission (read or write) is single-use and goes through the human; the V1 has no auto-approved agent action
  db.prepare("INSERT INTO agent_missions (id, agent_id, requester_user_id, space_id, module_id, access, action, resource, params_json, action_hash, summary, status, expires_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,'awaiting_approval',?)")
    .run(id, agentId, requesterUserId, spec.spaceId, spec.moduleId, spec.access, spec.action, spec.resource ?? "", pc, hash, summary, exp);
  log({ agent: agentId, mission: id, user: requesterUserId, event: "mission.proposed", space: spec.spaceId, module: spec.moduleId, access: spec.access, action: spec.action, hash, allowed: true, reason: "awaiting_approval" });
  return { allowed: true, reason: "awaiting_approval", missionId: id };
}

// What the human is shown before deciding: exactly what will be executed (and its hash).
export function missionForApproval(userId: string, missionId: string): { action: string; resource: string; params: unknown; summary: string; spaceId: string; moduleId: string; access: Access; expiresAt: string; hash: string } | null {
  const m = getMission(missionId);
  if (!m || m.requester_user_id !== userId || m.status !== "awaiting_approval") return null;
  return { action: m.action, resource: m.resource, params: JSON.parse(m.params_json), summary: m.summary, spaceId: m.space_id, moduleId: m.module_id, access: m.access, expiresAt: m.expires_at, hash: m.action_hash };
}

// Only the human requester decides (an agent cannot approve itself). `seenHash` = the hash they were shown: a mission changed
// between display and click cannot be approved. Everything is re-checked at decision time.
export function decideMission(userId: string, missionId: string, decision: "approved" | "denied", seenHash?: string): { ok: boolean; error?: "not_found" | "not_pending" | "forbidden" | "expired" | "changed" } {
  const m = getMission(missionId);
  if (!m || m.requester_user_id !== userId) return { ok: false, error: "not_found" };
  const fail = (error: "not_pending" | "forbidden" | "expired" | "changed", reason: string) => { log({ agent: m.agent_id, mission: missionId, user: userId, event: "mission.approval", action: m.action, hash: m.action_hash, allowed: false, reason }); return { ok: false, error } as const; };
  return db.transaction(() => {
    const cur = getMission(missionId)!;
    if (cur.status !== "awaiting_approval") return fail("not_pending", "not_pending");
    if (Date.parse(cur.expires_at) <= Date.now()) { db.prepare("UPDATE agent_missions SET status = 'expired', updated_at = ? WHERE id = ? AND status = 'awaiting_approval'").run(now(), missionId); return fail("expired", "expired"); }
    if (seenHash !== undefined && seenHash !== cur.action_hash) return fail("changed", "changed_since_display");
    if (decision === "approved") { const why = check(cur.agent_id, userId, cur.space_id, cur.module_id, cur.access); if (why) return fail("forbidden", why); }
    db.prepare("INSERT INTO agent_approvals (id, mission_id, approver_user_id, decision, action_hash) VALUES (?,?,?,?,?)").run(randomUUID(), missionId, userId, decision, cur.action_hash);
    db.prepare("UPDATE agent_missions SET status = ?, updated_at = ? WHERE id = ? AND status = 'awaiting_approval'").run(decision, now(), missionId);
    log({ agent: cur.agent_id, mission: missionId, user: userId, event: "mission." + decision, action: cur.action, hash: cur.action_hash, allowed: decision === "approved", reason: "human_decision" });
    return { ok: true } as const;
  }).immediate();
}

// THE gate before any business effect. Atomic: BEGIN IMMEDIATE (write lock, also across processes) + every condition re-checked
// + a conditional UPDATE approved -> executing. At most one caller ever gets a claim for a given mission.
export function consumeApproval(agentId: string, requesterUserId: string, missionId: string, exec: ActionSpec): { allowed: boolean; reason: string; claim?: Claim } {
  const res = db.transaction((): { allowed: boolean; reason: string; claim?: Claim; log?: LogEntry } => {
    const m = getMission(missionId);
    const L = (reason: string, allowed = false): LogEntry => ({ agent: agentId, mission: missionId, user: requesterUserId, event: "mission.consume", space: exec.spaceId, module: exec.moduleId, access: exec.access, action: m?.action, hash: m?.action_hash, allowed, reason });
    const deny = (reason: string) => ({ allowed: false, reason, log: L(reason) });
    if (!m || m.agent_id !== agentId || m.requester_user_id !== requesterUserId) return deny("not_found");
    if (m.status !== "approved") return deny(["executing", "done", "failed", "interrupted"].includes(m.status) ? "already_consumed" : "not_approved");
    if (Date.parse(m.expires_at) <= Date.now()) { db.prepare("UPDATE agent_missions SET status = 'expired', updated_at = ? WHERE id = ? AND status = 'approved'").run(now(), missionId); return deny("approval_expired"); }
    const why = check(agentId, requesterUserId, m.space_id, m.module_id, m.access);
    if (why) return deny(why);
    // exact action: recompute the hash from what the caller is about to do and compare with the one the human approved
    let pc: string; try { pc = canon(exec.params ?? {}); } catch { return deny("invalid_params"); }
    const h = actionHash(missionId, agentId, requesterUserId, exec, pc, m.expires_at);
    const ap = db.prepare("SELECT action_hash, decision FROM agent_approvals WHERE mission_id = ?").get(missionId) as { action_hash: string; decision: string } | undefined;
    if (!ap || ap.decision !== "approved" || ap.action_hash !== m.action_hash || h !== m.action_hash) return deny("action_changed");
    const token = randomUUID();
    const r = db.prepare("UPDATE agent_missions SET status = 'executing', claim_token = ?, claimed_at = ?, updated_at = ? WHERE id = ? AND status = 'approved' AND claim_token IS NULL").run(token, now(), now(), missionId);
    if (r.changes !== 1) return deny("already_consumed");
    return { allowed: true, reason: "ok", claim: { missionId, token }, log: L("ok", true) };
  }).immediate();
  if (res.log) log(res.log);
  return { allowed: res.allowed, reason: res.reason, claim: res.claim };
}

// Call right before the business effect: false = revoked / suspended / human lost access since the claim -> do NOT apply it.
export function stillAuthorized(claim: Claim): boolean {
  const m = getMission(claim.missionId);
  if (!m || m.status !== "executing" || m.claim_token !== claim.token) return false;
  return check(m.agent_id, m.requester_user_id, m.space_id, m.module_id, m.access) === null;
}
// Close a claimed mission. Only the holder of the claim can; only from `executing` (a revoked mission stays revoked).
export function finishMission(claim: Claim, outcome: "done" | "failed"): boolean {
  const r = db.prepare("UPDATE agent_missions SET status = ?, finished_at = ?, updated_at = ? WHERE id = ? AND claim_token = ? AND status = 'executing'").run(outcome, now(), now(), claim.missionId, claim.token);
  const m = getMission(claim.missionId);
  if (r.changes) log({ agent: m?.agent_id, mission: claim.missionId, event: "mission." + outcome, action: m?.action, hash: m?.action_hash, allowed: outcome === "done", reason: "ok" });
  return r.changes > 0;
}
// Crash recovery: a claim that never finished is parked as `interrupted` — NEVER made approvable/executable again. Whether the
// effect happened is for the business layer to find out through its idempotency key (= mission id); a retry needs a new approval.
export function reconcileInterrupted(maxAgeMs = 10 * 60000): number {
  const cutoff = new Date(Date.now() - maxAgeMs).toISOString();
  const rows = db.prepare("SELECT id, agent_id, action, action_hash FROM agent_missions WHERE status = 'executing' AND claimed_at <= ?").all(cutoff) as { id: string; agent_id: string; action: string; action_hash: string }[];
  let n = 0;
  for (const m of rows) { if (db.prepare("UPDATE agent_missions SET status = 'interrupted', updated_at = ? WHERE id = ? AND status = 'executing'").run(now(), m.id).changes) { n++; log({ agent: m.agent_id, mission: m.id, event: "mission.interrupted", action: m.action, hash: m.action_hash, allowed: false, reason: "claim_not_finished" }); } }
  return n;
}
export const agentLog = (agentId: string, limit = 100) => db.prepare("SELECT * FROM agent_log WHERE agent_id = ? ORDER BY id DESC LIMIT ?").all(agentId, Math.min(limit, 500));
