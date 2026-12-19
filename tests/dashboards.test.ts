import { beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import bcrypt from '../backend/node_modules/bcryptjs/index.js';

const snap = {
  generatedAt: '2026-01-01T00:00:00Z',
  hosts: [{ id: 'h1', name: 'H1', ip: '10.0.0.1', status: 'online' }, { id: 'h2', name: 'H2', ip: '10.0.0.2', status: 'online' }],
  services: [{ id: 's1', name: 'Svc1', hostId: 'h1', containerName: 'c1', status: 'online' }, { id: 's2', name: 'Svc2', hostId: 'h2', containerName: 'c2', status: 'online' }],
  containers: [],
};
vi.mock('../backend/src/engines/monitoring.js', () => ({ getSnapshot: () => snap, refreshSnapshot: vi.fn() }));
import { createApp } from '../backend/src/app.js';
import { runMigrations, db } from '../backend/src/db/client.js';
import { usersRepo, grantsRepo, userPreferencesRepo } from '../backend/src/db/repo.js';
import { MODULES } from '../backend/src/config/modules.js';
import { createHousehold, addMember, setModuleEnabled, setMemberLevel } from '../backend/src/engines/households.js';

const app = createApp();
const pw = 'fictional-password';
type Who = { cookie: string; csrf: string };
async function login(email: string): Promise<Who> {
  const r = await request(app).post('/api/auth/login').send({ email, password: pw });
  return { cookie: r.headers['set-cookie'][0].split(';')[0], csrf: r.body.csrfToken };
}
const api = (w: Who) => ({
  get: (p: string) => request(app).get('/api' + p).set('Cookie', w.cookie),
  post: (p: string, b?: unknown) => request(app).post('/api' + p).set('Cookie', w.cookie).set('x-csrf-token', w.csrf).send(b ?? {}),
  put: (p: string, b?: unknown) => request(app).put('/api' + p).set('Cookie', w.cookie).set('x-csrf-token', w.csrf).send(b ?? {}),
  del: (p: string) => request(app).delete('/api' + p).set('Cookie', w.cookie).set('x-csrf-token', w.csrf),
});
const mk = (email: string, role: any, scope: any) => usersRepo.create(email, bcrypt.hashSync(pw, 4), role, email.split('@')[0], scope);
let admin: Who, alice: Who, bob: Who, restricted: Who, aliceId: string, bobId: string, restrictedId: string, hid: string;
const item = (id: string, type: string, settings: any = {}) => ({ id, type, format: 'standard', settings });
const cfg = (items: any[]) => ({ schema: 1, items, layouts: { desktop: items.map((it, i) => ({ i: it.id, x: 0, y: i * 5, w: 6, h: 5, hidden: false })), mobile: items.map((it, i) => ({ i: it.id, order: i, hidden: false })) } });

beforeAll(async () => {
  runMigrations();
  mk('admin@example.invalid', 'admin', 'all');
  aliceId = mk('alice@example.invalid', 'viewer', 'all');
  bobId = mk('bob@example.invalid', 'viewer', 'all');
  restrictedId = mk('rest@example.invalid', 'viewer', 'restricted');
  hid = createHousehold('Foyer', aliceId);
  addMember(hid, bobId, 'member');
  addMember(hid, restrictedId, 'member');
  MODULES.find((m) => m.id === 'finance')!.implemented = true;
  setModuleEnabled(hid, 'finance', true);
  setMemberLevel(hid, aliceId, 'finance', 'write');
  admin = await login('admin@example.invalid'); alice = await login('alice@example.invalid'); bob = await login('bob@example.invalid'); restricted = await login('rest@example.invalid');
});

describe('dashboards: model, API, ownership', () => {
  it('requires authentication and CSRF', async () => {
    expect((await request(app).get('/api/dashboards')).status).toBe(401);
    const r = await request(app).post('/api/dashboards').set('Cookie', alice.cookie).send({ target: 'home', name: 'X' });
    expect(r.status).toBe(403);
  });
  it('creates the first dashboard lazily from the legacy layout and does not touch the legacy column', async () => {
    const legacy = { widgets: [{ id: 'finance', visible: true, size: 'm', x: 6, y: 0, w: 6, h: 5 }, { id: 'tasks', visible: false, size: 'm' }], mobileOrder: ['finance'] };
    userPreferencesRepo.setHomeLayout(aliceId, legacy);
    const l = await api(alice).get('/dashboards?target=home');
    expect(l.status).toBe(200);
    expect(l.body.dashboards).toHaveLength(1);
    expect(l.body.dashboards[0]).toMatchObject({ name: 'Accueil', isDefault: true, version: 1, target: 'home' });
    const d = await api(alice).get('/dashboards/' + l.body.dashboards[0].id);
    const fin = d.body.dashboard.config.layouts.desktop.find((c: any) => c.i === 'finance');
    expect(fin).toMatchObject({ x: 6, y: 0, w: 6, h: 5, hidden: false });
    // Organisation is not enabled for this household: a Tâches card could only say "not available", so the default layout does not carry it
    expect(d.body.dashboard.config.items.map((i: any) => i.type)).not.toContain('tasks');
    expect(JSON.parse(userPreferencesRepo.get(aliceId)!.home_layout!)).toEqual(legacy); // legacy column untouched
    expect((await api(alice).get('/dashboards?target=home')).body.dashboards).toHaveLength(1); // idempotent
  });
  it('a user can only read, edit, duplicate, delete their own dashboards (404 otherwise)', async () => {
    const mine = (await api(alice).get('/dashboards?target=home')).body.dashboards[0].id;
    expect((await api(bob).get('/dashboards/' + mine)).status).toBe(404);
    expect((await api(bob).put('/dashboards/' + mine, { version: 1, name: 'hack' })).status).toBe(404);
    expect((await api(bob).post(`/dashboards/${mine}/duplicate`)).status).toBe(404);
    expect((await api(bob).put(`/dashboards/${mine}/default`)).status).toBe(404);
    expect((await api(bob).del('/dashboards/' + mine)).status).toBe(404);
    expect((await api(admin).get('/dashboards/' + mine)).status).toBe(404); // not even a technical admin
    expect((await api(bob).post('/dashboards', { target: 'home', name: 'copie', copyFrom: mine })).status).toBe(404);
    expect((await api(alice).get('/dashboards/' + mine)).status).toBe(200);
  });
  it('validates structure, unknown types, target and settings', async () => {
    const id = (await api(alice).get('/dashboards?target=home')).body.dashboards[0].id;
    const put = (config: any) => api(alice).put('/dashboards/' + id, { version: 1, config });
    expect((await put({ schema: 2, items: [], layouts: { desktop: [], mobile: [] } })).status).toBe(400);
    expect((await put(cfg([item('a', 'nope')]))).status).toBe(400);
    expect((await put(cfg([item('a', 'cockpit-machines')]))).status).toBe(400);               // composite type refused on the Home
    expect((await put(cfg([item('a', 'alerts', { limit: 999 })]))).status).toBe(400);          // settings schema
    expect((await put(cfg([item('a', 'household'), item('a', 'household')]))).status).toBe(400); // duplicate id
    expect((await put({ ...cfg([item('a', 'household')]), layouts: { desktop: [{ i: 'zz', x: 0, y: 0, w: 4, h: 4, hidden: false }], mobile: [] } })).status).toBe(400);
    expect((await put(cfg(Array.from({ length: 41 }, (_, i) => item('w' + i, 'household'))))).status).toBe(400); // 40 widgets max
  });
  it('saves with optimistic versioning: a stale version is refused, never silently overwritten', async () => {
    const id = (await api(alice).get('/dashboards?target=home')).body.dashboards[0].id;
    const ok = await api(alice).put('/dashboards/' + id, { version: 1, config: cfg([item('h', 'household'), item('s', 'shortcuts')]) });
    expect(ok.status).toBe(200); expect(ok.body.dashboard.version).toBe(2);
    const stale = await api(alice).put('/dashboards/' + id, { version: 1, name: 'Ancien appareil' });
    expect(stale.status).toBe(409); expect(stale.body).toMatchObject({ error: 'version_conflict', version: 2 });
    expect((await api(alice).get('/dashboards/' + id)).body.dashboard.name).toBe('Accueil');
  });
  it('multiple dashboards: create, duplicate, default, reorder, delete (keeps at least one), 20 max', async () => {
    const first = (await api(alice).get('/dashboards?target=home')).body.dashboards[0].id;
    const b = await api(alice).post('/dashboards', { target: 'home', name: 'Soirée' });
    expect(b.status).toBe(201); expect(b.body.dashboard.config.items).toEqual([]);
    const dup = await api(alice).post(`/dashboards/${first}/duplicate`);
    expect(dup.status).toBe(201); expect(dup.body.dashboard.name).toBe('Accueil (copie)'); expect(dup.body.dashboard.config.items).toHaveLength(2);
    await api(alice).put(`/dashboards/${b.body.dashboard.id}/default`);
    let list = (await api(alice).get('/dashboards?target=home')).body.dashboards;
    expect(list.filter((d: any) => d.isDefault).map((d: any) => d.name)).toEqual(['Soirée']);
    const ids = list.map((d: any) => d.id).reverse();
    expect((await api(alice).put('/dashboards/order', { target: 'home', ids })).status).toBe(200);
    expect((await api(alice).put('/dashboards/order', { target: 'home', ids: ids.slice(1) })).status).toBe(400);
    expect((await api(alice).del('/dashboards/' + b.body.dashboard.id)).status).toBe(200);
    list = (await api(alice).get('/dashboards?target=home')).body.dashboards;
    expect(list.filter((d: any) => d.isDefault)).toHaveLength(1); // a new default was promoted
    for (const d of list.slice(1)) expect((await api(alice).del('/dashboards/' + d.id)).status).toBe(200);
    expect((await api(alice).del('/dashboards/' + list[0].id)).status).toBe(409);
    for (let i = 0; i < 19; i++) expect((await api(alice).post('/dashboards', { target: 'home', name: 'T' + i })).status).toBe(201);
    expect((await api(alice).post('/dashboards', { target: 'home', name: 'trop' })).status).toBe(409);
  });
});

describe('dashboards: permissions on widget types and resources', () => {
  it('the catalogue only offers what the user can use now', async () => {
    const types = async (w: Who) => (await api(w).get('/dashboards/catalog?target=home')).body.widgets.map((x: any) => x.type);
    const a = await types(alice);
    expect(a).toContain('finance-summary'); expect(a).toContain('quick-actions'); expect(a).not.toContain('cockpit-machines');
    const b = await types(bob);          // household member without any module level: only his own PRIVATE finance space; Organisation is not enabled
    expect(b).toContain('finance-summary'); expect(b).not.toContain('tasks'); expect(b).toContain('household'); expect(b).toContain('shortcuts');
    const r = await types(restricted);   // restricted technical scope, no grants
    expect(r).not.toContain('alerts'); expect(r).not.toContain('host-metrics'); expect(r).not.toContain('quick-actions');
  });
  it('refuses a widget whose module is unavailable to the user (403); a private space makes the module reachable for its owner only', async () => {
    const id = (await api(bob).get('/dashboards?target=home')).body.dashboards[0].id;
    expect((await api(bob).put('/dashboards/' + id, { version: 1, config: cfg([item('f', 'tasks')]) })).status).toBe(403); // module not enabled in the household
    expect((await api(bob).put('/dashboards/' + id, { version: 1, config: cfg([item('f', 'finance-summary')]) })).status).toBe(200); // own private space
    expect((await api(restricted).put('/dashboards/' + (await api(restricted).get('/dashboards?target=home')).body.dashboards[0].id, { version: 1, config: cfg([item('q', 'quick-actions')]) })).status).toBe(403);
  });
  it('refuses an injected resource id the user was never granted, with a response identical to a non-existent id', async () => {
    grantsRepo.replaceForUser(restrictedId, [{ resourceType: 'host', resourceId: 'h1', level: 'view' }]);
    const id = (await api(restricted).get('/dashboards?target=home')).body.dashboards[0].id;
    const put = (hostId: string) => api(restricted).put('/dashboards/' + id, { version: 1, config: cfg([item('m', 'host-metrics', { hostId })]) });
    const other = await put('h2'), ghost = await put('does-not-exist');
    expect(other.status).toBe(403); expect(ghost.status).toBe(403);
    expect(other.body).toEqual(ghost.body);
    expect((await put('h1')).status).toBe(200);
  });
  it('a right removed after saving makes the widget "blocked" (flag only, no name/address) and it is neither leaked nor re-grantable', async () => {
    const id = (await api(restricted).get('/dashboards?target=home')).body.dashboards[0].id;
    grantsRepo.replaceForUser(restrictedId, []);
    const g = await api(restricted).get('/dashboards/' + id);
    expect(g.body.blocked).toEqual({ m: 'type_unavailable' });
    expect(JSON.stringify(g.body)).not.toMatch(/10\.0\.0|H1|Svc1/);
    // an unrelated edit (moving things around) keeps the stale item untouched but cannot re-validate it
    const keep = await api(restricted).put('/dashboards/' + id, { version: 2, config: g.body.dashboard.config });
    expect(keep.status).toBe(200);
    // ...but changing its settings is refused
    const edit = await api(restricted).put('/dashboards/' + id, { version: 3, config: cfg([item('m', 'host-metrics', { hostId: 'h2' })]) });
    expect(edit.status).toBe(403);
    // the owner can remove it
    expect((await api(restricted).put('/dashboards/' + id, { version: 3, config: cfg([]) })).status).toBe(200);
    // granting back a resource changes the verdict
    grantsRepo.replaceForUser(restrictedId, [{ resourceType: 'service', resourceId: 's2', level: 'view' }]);
    expect((await api(restricted).put('/dashboards/' + id, { version: 4, config: cfg([item('m', 'host-metrics', { hostId: 'h2' })]) })).status).toBe(403); // service grant = host seen as context only
  });
  it('blocked resource after a grant is revoked while the dashboard stays valid', async () => {
    grantsRepo.replaceForUser(restrictedId, [{ resourceType: 'host', resourceId: 'h1', level: 'view' }]);
    const id = (await api(restricted).get('/dashboards?target=home')).body.dashboards[0].id;
    const cur = (await api(restricted).get('/dashboards/' + id)).body.dashboard;
    await api(restricted).put('/dashboards/' + id, { version: cur.version, config: cfg([item('m', 'host-metrics', { hostId: 'h1' })]) });
    grantsRepo.replaceForUser(restrictedId, [{ resourceType: 'host', resourceId: 'h2', level: 'view' }]);
    expect((await api(restricted).get('/dashboards/' + id)).body.blocked).toEqual({ m: 'resource_unavailable' });
  });
  it('private-space rule: a finance widget is not available to someone who can reach no finance space', async () => {
    // the common space is members-by-level; Bob has a private space too but the module level only governs the common one
    setMemberLevel(hid, bobId, 'finance', 'none');
    const types = (await api(bob).get('/dashboards/catalog?target=home')).body.widgets.map((x: any) => x.type);
    expect(types).toContain('finance-summary'); // his own PRIVATE finance space is reachable by him alone
    expect(db.prepare("SELECT COUNT(*) n FROM spaces WHERE kind='private' AND owner_user_id = ?").get(bobId)).toMatchObject({ n: 1 });
  });
  it('removing a user removes their dashboards', async () => {
    const id = mk('gone@example.invalid', 'viewer', 'all');
    const w = await login('gone@example.invalid');
    await api(w).get('/dashboards?target=home');
    expect((db.prepare('SELECT COUNT(*) n FROM dashboards WHERE user_id = ?').get(id) as any).n).toBe(1);
    usersRepo.remove(id);
    expect((db.prepare('SELECT COUNT(*) n FROM dashboards WHERE user_id = ?').get(id) as any).n).toBe(0);
  });
});
