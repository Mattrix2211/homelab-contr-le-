import { beforeAll, describe, expect, it } from 'vitest';
import bcrypt from '../backend/node_modules/bcryptjs/index.js';
import { runMigrations, db } from '../backend/src/db/client.js';
import { usersRepo } from '../backend/src/db/repo.js';
import { MODULES } from '../backend/src/config/modules.js';
import { createHousehold, addMember, setModuleEnabled, setMemberLevel, removeMember, spacesVisibleTo } from '../backend/src/engines/households.js';
import { createAgent, grant, revokeGrant, setAgentStatus, authorize, proposeMission, decideMission, completeMission, agentLog, MAX_AGENTS_PER_USER } from '../backend/src/engines/agents/gateway.js';

const mk = (email: string) => usersRepo.create(email, bcrypt.hashSync('x', 4), 'viewer', email.split('@')[0], 'all');
let alice: string, bob: string, hid: string, shared: string, alicePrivate: string;
beforeAll(() => {
  runMigrations();
  alice = mk('a@example.invalid'); bob = mk('b@example.invalid');
  hid = createHousehold('Foyer', alice); addMember(hid, bob, 'member');
  MODULES.find((m) => m.id === 'finance')!.implemented = true;
  setModuleEnabled(hid, 'finance', true);
  setMemberLevel(hid, alice, 'finance', 'write'); setMemberLevel(hid, bob, 'finance', 'read');
  const sp = (u: string) => spacesVisibleTo(u, hid);
  shared = sp(alice).find((s) => s.kind !== 'private')!.id;
  alicePrivate = sp(alice).find((s) => s.kind === 'private')!.id;
});
const R = (spaceId: string, access: 'read' | 'write' = 'read') => ({ spaceId, moduleId: 'finance', access });

describe('SLO-01 agent gateway — deny by default, negative tests', () => {
  it('a fresh agent can do nothing', () => {
    const a = createAgent(alice, 'Coach').id!;
    expect(authorize(a, alice, R(shared))).toMatchObject({ allowed: false, reason: 'no_grant' });
  });
  it('an owner cannot grant more than they can reach (no escalation, no other private space)', () => {
    const a = createAgent(bob, 'Bob agent').id!;
    expect(grant(bob, a, { spaceId: shared, moduleId: 'finance', access: 'write' }).error).toBe('forbidden');      // bob is read-only
    expect(grant(bob, a, { spaceId: alicePrivate, moduleId: 'finance', access: 'read' }).error).toBe('forbidden');  // alice's private space
    expect(grant(bob, a, { spaceId: 'unknown', moduleId: 'finance', access: 'read' }).error).toBe('forbidden');
    expect(grant(bob, a, { spaceId: shared, moduleId: 'finance', access: 'read' }).id).toBeTruthy();
  });
  it('only the owner can grant, revoke, suspend an agent; foreign ids look "not found"', () => {
    const a = createAgent(alice, 'A2').id!;
    expect(grant(bob, a, { spaceId: shared, moduleId: 'finance', access: 'read' }).error).toBe('not_found');
    const g = grant(alice, a, { spaceId: shared, moduleId: 'finance', access: 'read' }).id!;
    expect(revokeGrant(bob, g)).toBe(false);
    expect(setAgentStatus(bob, a, 'revoked')).toBe(false);
    expect(authorize(a, bob, R(shared)).reason).toBe('not_owner');          // another human cannot drive Alice's agent
  });
  it('space partitioning: a grant on one space never opens another, nor another module', () => {
    const a = createAgent(alice, 'A3').id!;
    grant(alice, a, { spaceId: shared, moduleId: 'finance', access: 'read' });
    expect(authorize(a, alice, R(shared)).allowed).toBe(true);
    expect(authorize(a, alice, R(alicePrivate)).reason).toBe('no_grant');
    expect(authorize(a, alice, { spaceId: shared, moduleId: 'organisation', access: 'read' }).allowed).toBe(false);
    expect(authorize(a, alice, R(shared, 'write')).reason).toBe('no_grant');   // read grant is not write
  });
  it('the requester\'s live rights cap the agent: losing membership kills the agent\'s access at once', () => {
    const c = mk('c@example.invalid'); addMember(hid, c, 'member'); setMemberLevel(hid, c, 'finance', 'read');
    const a = createAgent(c, 'C').id!;
    grant(c, a, { spaceId: shared, moduleId: 'finance', access: 'read' });
    expect(authorize(a, c, R(shared)).allowed).toBe(true);
    removeMember(hid, c);
    expect(authorize(a, c, R(shared))).toMatchObject({ allowed: false, reason: 'requester_lacks_access' });
  });
  it('write needs a human approval per mission; the agent cannot approve itself; wrong mission/space/requester fails', () => {
    const a = createAgent(alice, 'Writer').id!;
    grant(alice, a, { spaceId: shared, moduleId: 'finance', access: 'write' });
    expect(authorize(a, alice, R(shared, 'write')).reason).toBe('approval_required');
    const m = proposeMission(a, alice, { ...R(shared, 'write'), summary: 'x' });
    expect(m).toMatchObject({ allowed: true, reason: 'awaiting_approval' });
    expect(authorize(a, alice, R(shared, 'write'), m.missionId).reason).toBe('approval_required');   // not decided yet
    expect(decideMission(bob, m.missionId!, 'approved')).toEqual({ ok: false, error: 'not_found' });  // someone else cannot approve
    expect(decideMission(alice, m.missionId!, 'approved').ok).toBe(true);
    expect(decideMission(alice, m.missionId!, 'approved').error).toBe('not_pending');                 // no double decision
    expect(authorize(a, alice, R(shared, 'write'), m.missionId).allowed).toBe(true);
    const other = createAgent(alice, 'Other').id!; grant(alice, other, { spaceId: shared, moduleId: 'finance', access: 'write' });
    expect(authorize(other, alice, R(shared, 'write'), m.missionId).reason).toBe('approval_required'); // approval is bound to its agent
    expect(authorize(a, alice, R(alicePrivate, 'write'), m.missionId).allowed).toBe(false);            // and to its space
    expect(completeMission(a, m.missionId!)).toBe(true);
    expect(authorize(a, alice, R(shared, 'write'), m.missionId).reason).toBe('approval_required');     // consumed: no replay
  });
  it('denied and expired approvals never allow', () => {
    const a = createAgent(alice, 'W2').id!; grant(alice, a, { spaceId: shared, moduleId: 'finance', access: 'write' });
    const d = proposeMission(a, alice, { ...R(shared, 'write'), summary: 'x' });
    decideMission(alice, d.missionId!, 'denied');
    expect(authorize(a, alice, R(shared, 'write'), d.missionId).allowed).toBe(false);
    const e = proposeMission(a, alice, { ...R(shared, 'write'), summary: 'y' });
    decideMission(alice, e.missionId!, 'approved');
    db.prepare("UPDATE agent_missions SET expires_at = '2000-01-01T00:00:00.000Z' WHERE id = ?").run(e.missionId);
    expect(authorize(a, alice, R(shared, 'write'), e.missionId).reason).toBe('approval_expired');
  });
  it('revocation is immediate: grant, suspension and revocation cancel open missions', () => {
    const a = createAgent(alice, 'Rev').id!;
    const g = grant(alice, a, { spaceId: shared, moduleId: 'finance', access: 'write' }).id!;
    const m = proposeMission(a, alice, { ...R(shared, 'write'), summary: 'x' });
    decideMission(alice, m.missionId!, 'approved');
    expect(revokeGrant(alice, g)).toBe(true);
    expect(authorize(a, alice, R(shared, 'write'), m.missionId).allowed).toBe(false);
    expect((db.prepare('SELECT status FROM agent_missions WHERE id = ?').get(m.missionId) as any).status).toBe('revoked');
    const g2 = grant(alice, a, { spaceId: shared, moduleId: 'finance', access: 'read' }).id!;
    expect(authorize(a, alice, R(shared)).allowed).toBe(true);
    setAgentStatus(alice, a, 'suspended');
    expect(authorize(a, alice, R(shared)).reason).toBe('agent_inactive');
    setAgentStatus(alice, a, 'active');
    expect(authorize(a, alice, R(shared)).allowed).toBe(true);
    setAgentStatus(alice, a, 'revoked');
    expect(authorize(a, alice, R(shared)).allowed).toBe(false);
    expect(setAgentStatus(alice, a, 'active')).toBe(false);            // a revoked identity never comes back
    expect(g2).toBeTruthy();
  });
  it('expired grants do not work; invalid expiries are refused', () => {
    const a = createAgent(alice, 'Exp').id!;
    expect(grant(alice, a, { spaceId: shared, moduleId: 'finance', access: 'read', expiresAt: '2000-01-01T00:00:00Z' }).error).toBe('invalid_expiry');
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
  it('every decision is logged, with no content; the log survives user deletion; the agent does not', () => {
    const u = mk('e@example.invalid'); const a = createAgent(u, 'Log').id!;
    authorize(a, u, R(shared));
    const rows = agentLog(a) as any[];
    expect(rows.some((r) => r.event === 'access' && r.allowed === 0)).toBe(true);
    expect(Object.keys(rows[0]).sort()).toEqual(['access', 'agent_id', 'allowed', 'event', 'id', 'mission_id', 'module_id', 'reason', 'space_id', 'ts', 'user_id']);
    usersRepo.remove(u);
    expect(db.prepare('SELECT COUNT(*) n FROM agents WHERE id = ?').get(a)).toEqual({ n: 0 });
    expect((agentLog(a) as any[]).length).toBeGreaterThan(0);
  });
});
