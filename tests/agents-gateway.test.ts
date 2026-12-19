import { beforeAll, describe, expect, it } from 'vitest';
import { Worker } from 'node:worker_threads';
import { createRequire } from 'node:module';
import bcrypt from '../backend/node_modules/bcryptjs/index.js';
import { runMigrations, db } from '../backend/src/db/client.js';
import { usersRepo } from '../backend/src/db/repo.js';
import { MODULES } from '../backend/src/config/modules.js';
import { createHousehold, addMember, setModuleEnabled, setMemberLevel, removeMember, spacesVisibleTo } from '../backend/src/engines/households.js';
import { createAgent, grant, revokeGrant, setAgentStatus, authorize, proposeMission, decideMission, missionForApproval, consumeApproval, stillAuthorized, finishMission, reconcileInterrupted, agentLog, MAX_AGENTS_PER_USER, type ActionSpec } from '../backend/src/engines/agents/gateway.js';

const mk = (email: string) => usersRepo.create(email, bcrypt.hashSync('x', 4), 'viewer', email.split('@')[0], 'all');
let alice: string, bob: string, hid: string, shared: string, alicePrivate: string;
beforeAll(() => {
  runMigrations();
  alice = mk('a@example.invalid'); bob = mk('b@example.invalid');
  hid = createHousehold('Foyer', alice); addMember(hid, bob, 'member');
  MODULES.find((m) => m.id === 'finance')!.implemented = true;
  setModuleEnabled(hid, 'finance', true);
  setMemberLevel(hid, alice, 'finance', 'write'); setMemberLevel(hid, bob, 'finance', 'read');
  shared = spacesVisibleTo(alice, hid).find((s) => s.kind !== 'private')!.id;
  alicePrivate = spacesVisibleTo(alice, hid).find((s) => s.kind === 'private')!.id;
});
const R = (spaceId: string, access: 'read' | 'write' = 'read') => ({ spaceId, moduleId: 'finance', access });
const ACT = (over: Partial<ActionSpec> = {}): ActionSpec => ({ ...R(shared, 'write'), action: 'finance.add_transaction', resource: 'acc-1', params: { amount: 1250, label: 'Courses' }, ...over });
// an agent with a write grant on the shared space + one approved mission for ACT()
let seq = 0;
const fresh = () => { const u = mk(`f${++seq}@example.invalid`); addMember(hid, u, 'member'); setMemberLevel(hid, u, 'finance', 'write'); return u; };
function approved(act: ActionSpec = ACT(), ownerOverride?: string) {
  let owner = ownerOverride;
  if (!owner) { owner = mk(`w${++seq}@example.invalid`); addMember(hid, owner, 'member'); setMemberLevel(hid, owner, 'finance', 'write'); }   // a fresh human per call (10-agent cap)
  const a = createAgent(owner, 'W').id!;
  grant(owner, a, { spaceId: act.spaceId, moduleId: act.moduleId, access: 'write' });
  const m = proposeMission(a, owner, { ...act, summary: 'ajoute 12,50 €' });
  expect(m.reason).toBe('awaiting_approval');
  expect(decideMission(owner, m.missionId!, 'approved').ok).toBe(true);
  return { a, mid: m.missionId!, owner };
}

describe('SLO-01 — identities, grants, partitioning (deny by default)', () => {
  it('a fresh agent can do nothing', () => {
    const a = createAgent(alice, 'Coach').id!;
    expect(authorize(a, alice, R(shared))).toMatchObject({ allowed: false, reason: 'no_grant' });
  });
  it('an owner cannot grant more than they can reach (no escalation, no other private space)', () => {
    const a = createAgent(bob, 'Bob agent').id!;
    expect(grant(bob, a, { spaceId: shared, moduleId: 'finance', access: 'write' }).error).toBe('forbidden');
    expect(grant(bob, a, { spaceId: alicePrivate, moduleId: 'finance', access: 'read' }).error).toBe('forbidden');
    expect(grant(bob, a, { spaceId: 'unknown', moduleId: 'finance', access: 'read' }).error).toBe('forbidden');
    expect(grant(bob, a, { spaceId: shared, moduleId: 'finance', access: 'read' }).id).toBeTruthy();
  });
  it('only the owner can grant, revoke, suspend; another human cannot drive the agent', () => {
    const a = createAgent(alice, 'A2').id!;
    expect(grant(bob, a, { spaceId: shared, moduleId: 'finance', access: 'read' }).error).toBe('not_found');
    const g = grant(alice, a, { spaceId: shared, moduleId: 'finance', access: 'read' }).id!;
    expect(revokeGrant(bob, g)).toBe(false);
    expect(setAgentStatus(bob, a, 'revoked')).toBe(false);
    expect(authorize(a, bob, R(shared)).reason).toBe('not_owner');
  });
  it('a grant on one space/module/access never opens another', () => {
    const a = createAgent(alice, 'A3').id!;
    grant(alice, a, { spaceId: shared, moduleId: 'finance', access: 'read' });
    expect(authorize(a, alice, R(shared)).allowed).toBe(true);
    expect(authorize(a, alice, R(alicePrivate)).reason).toBe('no_grant');
    expect(authorize(a, alice, { spaceId: shared, moduleId: 'organisation', access: 'read' }).allowed).toBe(false);
    expect(authorize(a, alice, R(shared, 'write')).allowed).toBe(false);
  });
  it("the human's live rights cap the agent: losing membership kills access at once", () => {
    const c = mk('c@example.invalid'); addMember(hid, c, 'member'); setMemberLevel(hid, c, 'finance', 'read');
    const a = createAgent(c, 'C').id!; grant(c, a, { spaceId: shared, moduleId: 'finance', access: 'read' });
    expect(authorize(a, c, R(shared)).allowed).toBe(true);
    removeMember(hid, c);
    expect(authorize(a, c, R(shared))).toMatchObject({ allowed: false, reason: 'requester_lacks_access' });
  });
  it('expired grants do not work; invalid expiries are refused; expiry is normalised', () => {
    const a = createAgent(alice, 'Exp').id!;
    expect(grant(alice, a, { spaceId: shared, moduleId: 'finance', access: 'read', expiresAt: '2000-01-01T00:00:00Z' }).error).toBe('invalid_expiry');
    expect(grant(alice, a, { spaceId: shared, moduleId: 'finance', access: 'read', expiresAt: 'tomorrow-ish' }).error).toBe('invalid_expiry');
    const g = grant(alice, a, { spaceId: shared, moduleId: 'finance', access: 'read', expiresAt: new Date(Date.now() + 60000).toISOString() }).id!;
    db.prepare("UPDATE agent_grants SET expires_at = '2000-01-01T00:00:00.000Z' WHERE id = ?").run(g);
    expect(authorize(a, alice, R(shared)).reason).toBe('no_grant');
  });
  it('limits and names are validated', () => {
    const u = mk('d@example.invalid');
    expect(createAgent(u, '   ').error).toBe('invalid_name');
    for (let i = 0; i < MAX_AGENTS_PER_USER; i++) expect(createAgent(u, 'n' + i).id).toBeTruthy();
    expect(createAgent(u, 'one more').error).toBe('limit_reached');
  });
});

describe('SLO-01 A — every agent write needs a human approval (no bypass)', () => {
  it('grant() has no way to waive the approval: even a smuggled needsApproval:false is ignored', () => {
    const a = createAgent(alice, 'NoBypass').id!;
    const g = grant(alice, a, { spaceId: shared, moduleId: 'finance', access: 'write', needsApproval: false } as any).id!;
    expect((db.prepare('SELECT needs_approval FROM agent_grants WHERE id = ?').get(g) as any).needs_approval).toBe(1);
  });
  it('the database itself refuses a write grant without approval (trigger), at insert and at update', () => {
    const a = createAgent(alice, 'Trig').id!;
    expect(() => db.prepare("INSERT INTO agent_grants (id, agent_id, space_id, module_id, access, needs_approval, created_by) VALUES ('x', ?, ?, 'finance', 'write', 0, ?)").run(a, shared, alice)).toThrow(/always need approval/);
    const g = grant(alice, a, { spaceId: shared, moduleId: 'finance', access: 'write' }).id!;
    expect(() => db.prepare('UPDATE agent_grants SET needs_approval = 0 WHERE id = ?').run(g)).toThrow(/always need approval/);
  });
  it('authorize() can never allow a write, whatever the grants; a write mission needs a WRITE grant', () => {
    const a = createAgent(alice, 'RO').id!; grant(alice, a, { spaceId: shared, moduleId: 'finance', access: 'read' });
    expect(authorize(a, alice, R(shared, 'write')).allowed).toBe(false);
    expect(proposeMission(a, alice, { ...ACT(), summary: 'x' })).toMatchObject({ allowed: false, reason: 'no_grant' });
    const w = createAgent(alice, 'RW').id!; grant(alice, w, { spaceId: shared, moduleId: 'finance', access: 'write' });
    expect(authorize(w, alice, R(shared, 'write')).allowed).toBe(false);
    expect(authorize(w, alice, R(shared, 'write')).reason).toBe('approval_required');
  });
  it('a pending, denied or someone-else-decided mission cannot be consumed; an agent cannot approve itself', () => {
    const a = createAgent(alice, 'P').id!; grant(alice, a, { spaceId: shared, moduleId: 'finance', access: 'write' });
    const m = proposeMission(a, alice, { ...ACT(), summary: 'x' }).missionId!;
    expect(consumeApproval(a, alice, m, ACT()).reason).toBe('not_approved');
    expect(decideMission(bob, m, 'approved')).toEqual({ ok: false, error: 'not_found' });
    expect(consumeApproval(a, alice, m, ACT()).allowed).toBe(false);
    decideMission(alice, m, 'denied');
    expect(consumeApproval(a, alice, m, ACT()).reason).toBe('not_approved');
  });
});

describe('SLO-01 B — single-use, atomic consumption', () => {
  it('first consume wins, second is refused; finishing does not re-arm it', () => {
    const { a, mid, owner } = approved();
    const c1 = consumeApproval(a, owner, mid, ACT());
    expect(c1.allowed).toBe(true);
    expect(consumeApproval(a, owner, mid, ACT())).toMatchObject({ allowed: false, reason: 'already_consumed' });
    expect(stillAuthorized(c1.claim!)).toBe(true);
    expect(finishMission(c1.claim!, 'done')).toBe(true);
    expect(consumeApproval(a, owner, mid, ACT()).reason).toBe('already_consumed');
    expect(finishMission(c1.claim!, 'done')).toBe(false);   // no double close
  });
  it('double submission and retry loops (100 tries) yield exactly one claim', () => {
    const { a, mid, owner } = approved();
    const got = Array.from({ length: 100 }, () => consumeApproval(a, owner, mid, ACT())).filter((r) => r.allowed);
    expect(got).toHaveLength(1);
  });
  it('a failed execution is final: it is not re-armed, a retry needs a new mission and a new approval', () => {
    const { a, mid, owner } = approved();
    const c = consumeApproval(a, owner, mid, ACT()).claim!;
    expect(finishMission(c, 'failed')).toBe(true);
    expect(consumeApproval(a, owner, mid, ACT()).reason).toBe('already_consumed');
    const m2 = proposeMission(a, owner, { ...ACT(), summary: 'retry' }).missionId!;
    expect(consumeApproval(a, owner, m2, ACT()).reason).toBe('not_approved');
  });
  it('crash recovery: a claim that never finished becomes `interrupted` and can never run again; a wrong claim token cannot close it', () => {
    const { a, mid, owner } = approved();
    const c = consumeApproval(a, owner, mid, ACT()).claim!;
    expect(finishMission({ missionId: mid, token: 'forged' }, 'done')).toBe(false);
    expect(reconcileInterrupted(60_000)).toBe(0);                                   // too recent
    db.prepare("UPDATE agent_missions SET claimed_at = '2000-01-01T00:00:00.000Z' WHERE id = ?").run(mid);
    expect(reconcileInterrupted(60_000)).toBeGreaterThanOrEqual(1);
    expect((db.prepare('SELECT status FROM agent_missions WHERE id = ?').get(mid) as any).status).toBe('interrupted');
    expect(consumeApproval(a, owner, mid, ACT()).reason).toBe('already_consumed');
    expect(finishMission(c, 'done')).toBe(false);                                   // the zombie cannot report success afterwards
    expect(stillAuthorized(c)).toBe(false);
  });
  it('an expired approval is refused and parked as expired', () => {
    const { a, mid, owner } = approved();
    db.prepare('DROP TRIGGER agent_missions_immutable').run();   // test-only: age the mission (the trigger is what protects it in production)
    db.prepare("UPDATE agent_missions SET expires_at = '2000-01-01T00:00:00.000Z' WHERE id = ?").run(mid);
    db.exec("CREATE TRIGGER agent_missions_immutable BEFORE UPDATE OF agent_id, requester_user_id, space_id, module_id, access, action, resource, params_json, action_hash, expires_at ON agent_missions BEGIN SELECT RAISE(ABORT, 'mission action is immutable'); END;");
    expect(consumeApproval(a, owner, mid, ACT())).toMatchObject({ allowed: false, reason: 'approval_expired' });
    expect((db.prepare('SELECT status FROM agent_missions WHERE id = ?').get(mid) as any).status).toBe('expired');
  });
  it('an expired proposal cannot be approved either', () => {
    const a = createAgent(alice, 'E').id!; grant(alice, a, { spaceId: shared, moduleId: 'finance', access: 'write' });
    const m = proposeMission(a, alice, { ...ACT(), summary: 'x' }).missionId!;
    db.prepare('DROP TRIGGER agent_missions_immutable').run();
    db.prepare("UPDATE agent_missions SET expires_at = '2000-01-01T00:00:00.000Z' WHERE id = ?").run(m);
    db.exec("CREATE TRIGGER agent_missions_immutable BEFORE UPDATE OF agent_id, requester_user_id, space_id, module_id, access, action, resource, params_json, action_hash, expires_at ON agent_missions BEGIN SELECT RAISE(ABORT, 'mission action is immutable'); END;");
    expect(decideMission(alice, m, 'approved')).toEqual({ ok: false, error: 'expired' });
  });
  it('revocation between approval and execution: grant, suspension, agent revoked, human loses access — all refuse; mid-execution revocation is visible to stillAuthorized', () => {
    for (const how of ['grant', 'suspend', 'revoke', 'member'] as const) {
      const u = mk(`r-${how}@example.invalid`); addMember(hid, u, 'member'); setMemberLevel(hid, u, 'finance', 'write');
      const a = createAgent(u, 'R').id!; const g = grant(u, a, { spaceId: shared, moduleId: 'finance', access: 'write' }).id!;
      const m = proposeMission(a, u, { ...ACT(), summary: 'x' }).missionId!; decideMission(u, m, 'approved');
      if (how === 'grant') revokeGrant(u, g); if (how === 'suspend') setAgentStatus(u, a, 'suspended'); if (how === 'revoke') setAgentStatus(u, a, 'revoked'); if (how === 'member') removeMember(hid, u);
      expect(consumeApproval(a, u, m, ACT()).allowed, how).toBe(false);
    }
    const { a, mid, owner } = approved(); const c = consumeApproval(a, owner, mid, ACT()).claim!;
    expect(stillAuthorized(c)).toBe(true);
    setAgentStatus(owner, a, 'suspended');                                           // revoked WHILE executing
    expect(stillAuthorized(c)).toBe(false);
    expect(finishMission(c, 'done')).toBe(false);
    expect((db.prepare('SELECT status FROM agent_missions WHERE id = ?').get(mid) as any).status).toBe('revoked');
  });
  it('REAL concurrency: 8 worker threads (8 SQLite connections) race for one approval, 5 rounds — exactly one effect each time', async () => {
    db.exec('CREATE TABLE IF NOT EXISTS race_effects (id INTEGER PRIMARY KEY AUTOINCREMENT, mission_id TEXT NOT NULL, worker TEXT NOT NULL)');
    const tsx = createRequire(import.meta.url).resolve('../backend/node_modules/tsx/dist/esm/index.mjs');
    for (let round = 0; round < 5; round++) {
      const { a, mid, owner } = approved();
      const barrier = new SharedArrayBuffer(4); const N = 8;
      const workers = Array.from({ length: N }, (_, n) => new Worker(new URL('./helpers/agent-race-worker.ts', import.meta.url), { execArgv: ['--import', tsx], workerData: { n, missionId: mid, agentId: a, userId: owner, exec: ACT(), barrier, effectsTable: 'race_effects' } }));
      let ready = 0;
      const results: any[] = await new Promise((resolve, reject) => {
        const out: any[] = [];
        for (const w of workers) { w.on('message', (msg) => { if (msg.ready && ++ready === N) { Atomics.store(new Int32Array(barrier), 0, 1); Atomics.notify(new Int32Array(barrier), 0); } if (msg.allowed !== undefined) { out.push(msg); if (out.length === N) resolve(out); } }); w.on('error', reject); }
      });
      await Promise.all(workers.map((w) => w.terminate()));
      expect(results.filter((r) => r.allowed), `round ${round}`).toHaveLength(1);
      expect(results.filter((r) => !r.allowed).every((r) => r.reason === 'already_consumed')).toBe(true);
      expect((db.prepare('SELECT COUNT(*) n FROM race_effects WHERE mission_id = ?').get(mid) as any).n).toBe(1);
    }
  }, 60000);
});

describe('SLO-01 C — the approval covers the exact action', () => {
  it('any change of agent, requester, space, module, access, action type, resource or parameters is refused', () => {
    const variants: Partial<ActionSpec>[] = [
      { action: 'finance.delete_transaction' }, { resource: 'acc-2' }, { resource: '' }, { params: { amount: 125000, label: 'Courses' } },
      { params: { amount: 1250 } }, { params: { amount: 1250, label: 'Courses', extra: true } }, { params: { amount: '1250', label: 'Courses' } },
      { moduleId: 'organisation' }, { spaceId: alicePrivate }, { access: 'read' },
    ];
    for (const v of variants) { const { a, mid, owner } = approved(); expect(consumeApproval(a, owner, mid, ACT(v)).allowed, JSON.stringify(v)).toBe(false); }
  });
  it('key order of parameters does not matter (canonical form); the unchanged action passes', () => {
    const { a, mid, owner } = approved(ACT({ params: { b: 2, a: { y: 1, x: [1, 2] } } }));
    expect(consumeApproval(a, owner, mid, ACT({ params: { a: { x: [1, 2], y: 1 }, b: 2 } })).allowed).toBe(true);
  });
  it('a refused (altered) attempt does not burn the approval: the genuine action still passes once', () => {
    const { a, mid, owner } = approved();
    expect(consumeApproval(a, owner, mid, ACT({ resource: 'other' })).reason).toBe('action_changed');
    expect(consumeApproval(a, owner, mid, ACT()).allowed).toBe(true);
  });
  it('approval is bound to its mission, agent and requester (no transfer to another mission / agent / human)', () => {
    const x = approved(); const y = approved();
    expect(consumeApproval(y.a, x.owner, x.mid, ACT()).reason).toBe('not_found');   // other agent
    expect(consumeApproval(x.a, bob, x.mid, ACT()).reason).toBe('not_found');       // other human
    expect(consumeApproval(x.a, x.owner, y.mid, ACT()).reason).toBe('not_found');   // other mission
  });
  it('the human is shown exactly what will run, and an approval of a different hash is refused', () => {
    const u = fresh(); const a = createAgent(u, 'Show').id!; grant(u, a, { spaceId: shared, moduleId: 'finance', access: 'write' });
    const m = proposeMission(a, u, { ...ACT(), summary: 'ajoute 12,50 €' }).missionId!;
    const shown = missionForApproval(u, m)!;
    expect(shown).toMatchObject({ action: 'finance.add_transaction', resource: 'acc-1', params: { amount: 1250, label: 'Courses' }, access: 'write' });
    expect(missionForApproval(bob, m)).toBeNull();
    expect(decideMission(u, m, 'approved', 'f'.repeat(64))).toEqual({ ok: false, error: 'changed' });
    expect(decideMission(u, m, 'approved', shown.hash).ok).toBe(true);
  });
  it('the stored mission is immutable (trigger) and a tampered stored hash blocks execution', () => {
    const { a, mid, owner } = approved();
    for (const col of ['action', 'resource', 'params_json', 'action_hash', 'space_id', 'expires_at', 'agent_id']) expect(() => db.prepare(`UPDATE agent_missions SET ${col} = 'zz' WHERE id = ?`).run(mid), col).toThrow(/immutable/);
    expect(() => db.prepare("UPDATE agent_approvals SET decision = 'denied' WHERE mission_id = ?").run(mid)).toThrow(/immutable/);
    expect(consumeApproval(a, owner, mid, ACT()).allowed).toBe(true);
  });
  it('invalid action types, resources and parameters are refused at proposal time', () => {
    const a = createAgent(alice, 'V').id!; grant(alice, a, { spaceId: shared, moduleId: 'finance', access: 'write' });
    for (const v of [{ action: 'Drop Table;' }, { action: '' }, { resource: 'x'.repeat(201) }, { params: { f: () => 1 } }, { params: { s: 'x'.repeat(501) } }, { params: { n: Infinity } }, { params: { big: Array.from({ length: 51 }, () => 1) } }])
      expect(proposeMission(a, alice, { ...ACT(v as any), summary: 'x' }).allowed, JSON.stringify(v)).toBe(false);
  });
});

describe('SLO-01 — log: append-only, content-free', () => {
  it('records decisions with the action TYPE and a short hash, but never parameters, resource, or summary', () => {
    const SECRET = 'très-secret-IBAN-FR76';
    const u = fresh(); const a = createAgent(u, 'Log').id!; grant(u, a, { spaceId: shared, moduleId: 'finance', access: 'write' });
    const m = proposeMission(a, u, { ...ACT({ resource: SECRET, params: { iban: SECRET } }), summary: SECRET }).missionId!;
    decideMission(u, m, 'approved'); const c = consumeApproval(a, u, m, ACT({ resource: SECRET, params: { iban: SECRET } })).claim!; finishMission(c, 'done');
    consumeApproval(a, u, m, ACT({ resource: SECRET, params: { iban: SECRET } }));
    const rows = agentLog(a) as any[];
    expect(JSON.stringify(rows)).not.toContain(SECRET);
    expect(rows.map((r) => r.event)).toEqual(expect.arrayContaining(['mission.proposed', 'mission.approved', 'mission.consume', 'mission.done']));
    expect(rows.find((r) => r.event === 'mission.consume' && r.allowed === 0)!.reason).toBe('already_consumed');
    expect(rows.find((r) => r.event === 'mission.proposed')).toMatchObject({ action: 'finance.add_transaction' });
    expect(rows.find((r) => r.event === 'mission.proposed').action_ref).toMatch(/^[0-9a-f]{12}$/);
    expect(Object.keys(rows[0]).sort()).toEqual(['access', 'action', 'action_ref', 'agent_id', 'allowed', 'event', 'id', 'mission_id', 'module_id', 'reason', 'space_id', 'ts', 'user_id']);
  });
  it('the log cannot be edited or deleted, even by SQL; it survives user deletion while the agent does not', () => {
    const u = mk('e@example.invalid'); const a = createAgent(u, 'Del').id!; authorize(a, u, R(shared));
    expect(() => db.prepare('UPDATE agent_log SET allowed = 1 WHERE agent_id = ?').run(a)).toThrow(/append-only/);
    expect(() => db.prepare('DELETE FROM agent_log WHERE agent_id = ?').run(a)).toThrow(/append-only/);
    usersRepo.remove(u);
    expect(db.prepare('SELECT COUNT(*) n FROM agents WHERE id = ?').get(a)).toEqual({ n: 0 });
    expect((agentLog(a) as any[]).length).toBeGreaterThan(0);
  });
});
