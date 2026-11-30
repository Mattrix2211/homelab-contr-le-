import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import bcrypt from '../backend/node_modules/bcryptjs/index.js';
import { createApp } from '../backend/src/app.js';
import { runMigrations, db } from '../backend/src/db/client.js';
import { usersRepo } from '../backend/src/db/repo.js';
import { MODULES } from '../backend/src/config/modules.js';
import { canAccessSpace, createHousehold, addMember, ensureDefaultHousehold, setMemberLevel, setModuleEnabled, spacesVisibleTo } from '../backend/src/engines/households.js';

const app = createApp();
const pw = 'fictional-password';
const mk = (email: string, role: any = 'viewer', scope: any = 'all') => usersRepo.create(email, bcrypt.hashSync(pw, 4), role, email.split('@')[0], scope);
async function login(email: string) {
  const r = await request(app).post('/api/auth/login').send({ email, password: pw });
  return { cookie: r.headers['set-cookie'][0].split(';')[0] as string, csrf: r.body.csrfToken as string };
}
const api = (who: { cookie: string; csrf: string }) => ({
  get: (p: string) => request(app).get('/api' + p).set('Cookie', who.cookie),
  post: (p: string, b?: unknown) => request(app).post('/api' + p).set('Cookie', who.cookie).set('x-csrf-token', who.csrf).send(b ?? {}),
  put: (p: string, b?: unknown) => request(app).put('/api' + p).set('Cookie', who.cookie).set('x-csrf-token', who.csrf).send(b ?? {}),
  del: (p: string) => request(app).delete('/api' + p).set('Cookie', who.cookie).set('x-csrf-token', who.csrf),
});
let adminId: string, aliceId: string, bobId: string, outsiderId: string, hid: string;
const spaceOf = (uid: string, kind: 'common' | 'private') => spacesVisibleTo(uid, hid).find((s) => s.kind === kind)!.id;

beforeAll(() => {
  runMigrations();
  MODULES.find((m) => m.id === 'finance')!.implemented = true; // finance lands in the same increment
  adminId = mk('root@example.invalid', 'admin', 'all');
  aliceId = mk('alice@example.invalid', 'viewer', 'all');
  bobId = mk('bob@example.invalid', 'operator', 'all');
  outsiderId = mk('eve@example.invalid', 'admin', 'all');
  hid = createHousehold('Foyer test', aliceId);
  addMember(hid, bobId, 'member');
});

describe('private vs common spaces', () => {
  it('first-run migration creates one household without enabling any module', () => {
    ensureDefaultHousehold(); // households already exist -> no-op
    expect((db.prepare('SELECT COUNT(*) n FROM households').get() as any).n).toBe(1);
  });
  it('a private space is reachable by its owner only — not by a technical admin, a household owner, or an outsider', () => {
    setModuleEnabled(hid, 'finance', true);
    const bobPrivate = spaceOf(bobId, 'private');
    expect(canAccessSpace(bobId, bobPrivate, 'finance', 'write')).toBe(true);
    expect(canAccessSpace(aliceId, bobPrivate, 'finance', 'read')).toBe(false); // household OWNER
    expect(canAccessSpace(adminId, bobPrivate, 'finance', 'read')).toBe(false); // technical admin, tech_scope=all (legacy)
    expect(canAccessSpace(outsiderId, bobPrivate, 'finance', 'read')).toBe(false);
  });
  it('legacy full technical scope grants nothing on business spaces, even the common one', () => {
    const common = spaceOf(aliceId, 'common');
    expect(canAccessSpace(adminId, common, 'finance', 'read')).toBe(false);
    expect(canAccessSpace(outsiderId, common, 'finance', 'read')).toBe(false);
  });
  it('common space follows per-member module levels and the household module switch', () => {
    const common = spaceOf(aliceId, 'common');
    expect(canAccessSpace(bobId, common, 'finance', 'write')).toBe(true);
    setMemberLevel(hid, bobId, 'finance', 'read');
    expect(canAccessSpace(bobId, common, 'finance', 'read')).toBe(true);
    expect(canAccessSpace(bobId, common, 'finance', 'write')).toBe(false);
    setMemberLevel(hid, bobId, 'finance', 'none');
    expect(canAccessSpace(bobId, common, 'finance', 'read')).toBe(false);
    setMemberLevel(hid, bobId, 'finance', 'write');
    setModuleEnabled(hid, 'finance', false);
    expect(canAccessSpace(bobId, common, 'finance', 'read')).toBe(false); // disabled module = no access for anyone
    setModuleEnabled(hid, 'finance', true);
  });
  it('unknown space ids are denied', () => {
    expect(canAccessSpace(aliceId, 'does-not-exist', 'finance', 'read')).toBe(false);
  });
});

describe('households API', () => {
  it('lists only my spaces; modules not implemented cannot be enabled', async () => {
    const bob = api(await login('bob@example.invalid'));
    const me = (await bob.get('/households/me')).body.households[0];
    expect(me.spaces.filter((s: any) => s.kind === 'private')).toHaveLength(1);
    expect(me.spaces).toHaveLength(2);
    expect(me.modules.find((m: any) => m.id === 'finance')).toMatchObject({ enabled: true, level: 'write' });
    const alice = api(await login('alice@example.invalid'));
    expect((await alice.put(`/households/${hid}/modules/subscriptions`, { enabled: true })).status).toBe(400);
    expect((await alice.put(`/households/${hid}/modules/nope`, { enabled: true })).status).toBe(400);
  });
  it('only owners manage members/modules/permissions; members cannot see each other\'s email', async () => {
    const bob = api(await login('bob@example.invalid'));
    expect((await bob.post(`/households/${hid}/members`, { email: 'eve@example.invalid' })).status).toBe(403);
    expect((await bob.put(`/households/${hid}/modules/finance`, { enabled: false })).status).toBe(403);
    expect((await bob.put(`/households/${hid}/members/${bobId}/permissions`, { moduleId: 'finance', level: 'write' })).status).toBe(403);
    const members = (await bob.get(`/households/${hid}/members`)).body.members;
    expect(members.find((m: any) => m.id === aliceId).email).toBeUndefined();
    expect(members.find((m: any) => m.id === bobId).email).toBe('bob@example.invalid');
    const eve = api(await login('eve@example.invalid'));
    expect((await eve.get(`/households/${hid}/members`)).status).toBe(404); // not even existence is revealed
    expect((await eve.put(`/households/${hid}/modules/finance`, { enabled: false })).status).toBe(404);
  });
  it('owner adds/removes members; removal deletes their private space and access; last owner is protected', async () => {
    const alice = api(await login('alice@example.invalid'));
    expect((await alice.post(`/households/${hid}/members`, { email: 'eve@example.invalid' })).status).toBe(201);
    expect((await alice.post(`/households/${hid}/members`, { email: 'eve@example.invalid' })).status).toBe(409);
    const evePrivate = spaceOf(outsiderId, 'private');
    expect(canAccessSpace(outsiderId, evePrivate, 'finance', 'read')).toBe(true);
    expect((await alice.del(`/households/${hid}/members/${outsiderId}`)).status).toBe(200);
    expect(canAccessSpace(outsiderId, evePrivate, 'finance', 'read')).toBe(false);
    expect((await alice.del(`/households/${hid}/members/${aliceId}`)).body.error).toBe('cannot_remove_last_owner');
    const c = await alice.put(`/households/${hid}/members/${bobId}/permissions`, { moduleId: 'finance', level: 'read' });
    expect(c.status).toBe(200);
  });
  it('deleting a user removes their memberships and private spaces', async () => {
    const id = mk('tmp@example.invalid');
    const h2 = createHousehold('Autre', id);
    expect((db.prepare('SELECT COUNT(*) n FROM spaces WHERE household_id=?').get(h2) as any).n).toBe(2);
    usersRepo.remove(id);
    expect((db.prepare('SELECT COUNT(*) n FROM household_members WHERE household_id=?').get(h2) as any).n).toBe(0);
    expect((db.prepare("SELECT COUNT(*) n FROM spaces WHERE household_id=? AND kind='private'").get(h2) as any).n).toBe(0);
  });
});

describe('appearance and home layout preferences', () => {
  it('persist per account, validate input and stay private', async () => {
    const alice = api(await login('alice@example.invalid'));
    const bob = api(await login('bob@example.invalid'));
    const ap = { theme: 'light', accent: '#6366f1', density: 'compact', navHidden: ['events'], navOrder: [] };
    // space selection preference (UI only): per user and per module, merged, validated, grants nothing
    expect((await alice.get('/preferences/space-choice')).body.choice).toEqual({});
    expect((await alice.put('/preferences/space-choice', { choice: { finance: 'common' } })).status).toBe(200);
    expect((await alice.put('/preferences/space-choice', { choice: { organisation: 'private' } })).status).toBe(200);
    expect((await alice.get('/preferences/space-choice')).body.choice).toEqual({ finance: 'common', organisation: 'private' });  // second module did not erase the first
    expect((await bob.get('/preferences/space-choice')).body.choice).toEqual({});                                                // another user: untouched
    expect((await alice.put('/preferences/space-choice', { choice: { finance: 'everyone' } })).status).toBe(400);
    expect((await alice.put('/preferences/space-choice', { choice: { 'Bad Module!': 'common' } })).status).toBe(400);
    // choosing a space in the preference does not open it: authorisation stays server-side
    const eveSpace = (db.prepare("SELECT s.id id FROM spaces s JOIN household_members m ON m.household_id = s.household_id WHERE s.kind='private' AND s.owner_user_id <> ? LIMIT 1").get(aliceId) as any)?.id;
    if (eveSpace) expect((await alice.get(`/finance/${eveSpace}/accounts`)).status).not.toBe(200);
    expect((await alice.put('/preferences/appearance', ap)).status).toBe(200);
    expect((await alice.get('/preferences/appearance')).body.appearance).toEqual(ap);
    expect((await bob.get('/preferences/appearance')).body.appearance).toBeNull();
    expect((await alice.put('/preferences/appearance', { ...ap, accent: 'red' })).status).toBe(400);
    expect((await alice.put('/preferences/appearance', { ...ap, theme: 'neon' })).status).toBe(400);
    expect((await alice.put('/preferences/appearance', { ...ap, mobileNav: ['finance', 'food', 'calendar', 'pets'] })).status).toBe(400);
    expect((await alice.put('/preferences/appearance', { ...ap, mobileNav: ['finance', 'food', 'calendar'] })).status).toBe(200);
    expect((await alice.put('/preferences/appearance', ap)).status).toBe(200);
    expect((await alice.put('/preferences/home-layout', { widgets: [{ id: 'tasks', visible: true, size: 'm', x: 0, y: 0, w: 6, h: 8 }] })).status).toBe(200);
    expect((await alice.put('/preferences/home-layout', { widgets: [{ id: 'tasks', visible: true, size: 'm', x: 0, y: 0, w: 99, h: 8 }] })).status).toBe(400);
    const layout = { widgets: [{ id: 'alerts', visible: false, size: 'l' }] };
    expect((await alice.put('/preferences/home-layout', layout)).status).toBe(200);
    expect((await alice.get('/preferences/home-layout')).body.layout).toEqual(layout);
    expect((await bob.get('/preferences/home-layout')).body.layout).toBeNull();
    expect((await alice.put('/preferences/home-layout', { widgets: [{ id: 'x', visible: true, size: 'xl' }] })).status).toBe(400);
  });
});

describe('active household data', () => {
  it('space lists carry the household id, cover every household of the member and never another one', async () => {
    const h2 = createHousehold('Second foyer', aliceId);
    setModuleEnabled(h2, 'organization', true); setModuleEnabled(hid, 'organization', true);
    const alice = api(await login('alice@example.invalid'));
    const mine = (await alice.get('/org/spaces')).body.spaces as { householdId: string; household: string }[];
    expect(new Set(mine.map((s) => s.householdId))).toEqual(new Set([hid, h2]));
    const out = api(await login('eve@example.invalid'));
    const theirs = ((await out.get('/org/spaces')).body.spaces ?? []) as { householdId: string }[];
    expect(theirs.some((s) => s.householdId === hid || s.householdId === h2)).toBe(false);
    // the preference is only a UI default: it accepts any string and grants nothing
    const ap = { theme: 'light', accent: '#6366f1', density: 'compact', navHidden: [], navOrder: [], activeHousehold: h2 };
    expect((await alice.put('/preferences/appearance', ap)).status).toBe(200);
    expect((await out.put('/preferences/appearance', { ...ap, activeHousehold: h2 })).status).toBe(200);
    expect(((await out.get('/org/spaces')).body.spaces ?? []).length).toBe(theirs.length); // choosing someone else's household changes nothing
  });
});
