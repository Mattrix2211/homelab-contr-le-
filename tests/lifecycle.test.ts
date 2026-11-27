import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import bcrypt from '../backend/node_modules/bcryptjs/index.js';

const state = { services: [{ id: 's1', name: 'S1', hostId: 'h1', containerName: 'c1', status: 'offline' }] as any[] };
vi.mock('../backend/src/engines/monitoring.js', () => ({
  getSnapshot: () => ({
    generatedAt: new Date().toISOString(),
    hosts: [{ id: 'h1', name: 'H1', ip: '1', status: 'online' }],
    services: state.services,
    containers: [{ id: 'id-c1', name: 'c1', image: 'i', ports: [], status: 'offline' }],
  }),
  refreshSnapshot: vi.fn(),
}));
vi.mock('../backend/src/integrations/docker.js', () => ({
  getContainerLogs: vi.fn(async () => ''), performContainerAction: vi.fn(async () => undefined), listContainers: vi.fn(async () => []),
}));
import { createApp } from '../backend/src/app.js';
import { runMigrations, db } from '../backend/src/db/client.js';
import { usersRepo, grantsRepo, automationRulesRepo } from '../backend/src/db/repo.js';
import { performContainerAction } from '../backend/src/integrations/docker.js';
import { runAutomationTick } from '../backend/src/engines/automation.js';

const app = createApp();
const pw = 'fictional-password';
const mk = (email: string, role: any, scope: any = 'all') => usersRepo.create(email, bcrypt.hashSync(pw, 4), role, email, scope);
async function login(email: string, withCookie?: string) {
  const r = request(app).post('/api/auth/login');
  if (withCookie) r.set('Cookie', withCookie);
  const res = await r.send({ email, password: pw });
  expect(res.status).toBe(200);
  return { cookie: res.headers['set-cookie'][0].split(';')[0] as string, csrf: res.body.csrfToken as string };
}
let admin: Awaited<ReturnType<typeof login>>;
beforeAll(async () => { runMigrations(); mk('admin@example.invalid', 'admin'); admin = await login('admin@example.invalid'); });
beforeEach(() => vi.mocked(performContainerAction).mockClear());

function rule(createdBy: string | null) {
  return automationRulesRepo.create({ name: 'restart c1', triggerKind: 'service_down', triggerTarget: 's1', triggerMinutes: 0, actionKey: 'container.restart', actionTarget: 'c1', cooldownMinutes: 5, createdBy: createdBy as any });
}
const enabled = (id: string) => (db.prepare('SELECT enabled e FROM automation_rules WHERE id=?').get(id) as any).e;

describe('automations re-check their identity and target on every firing', () => {
  it('fires for an author who can operate the target', async () => {
    const a = mk('a1@example.invalid', 'operator', 'restricted');
    grantsRepo.replaceForUser(a, [{ resourceType: 'container', resourceId: 'c1', level: 'operate' }]);
    const id = rule(a);
    await runAutomationTick();
    expect(performContainerAction).toHaveBeenCalledWith('c1', 'restart');
    expect(enabled(id)).toBe(1);
  });
  it('is denied, audited and disabled when the author lost the grant', async () => {
    const a = mk('a2@example.invalid', 'operator', 'restricted');
    const id = rule(a); // never granted c1
    await runAutomationTick();
    expect(performContainerAction).not.toHaveBeenCalled();
    expect(enabled(id)).toBe(0);
    expect(db.prepare("SELECT error FROM audit_log WHERE result='denied' AND params LIKE ?").get(`%${id}%`)).toEqual({ error: 'author_not_permitted' });
  });
  it('is denied once the author is demoted to viewer', async () => {
    const a = mk('a3@example.invalid', 'operator');
    const id = rule(a);
    usersRepo.setRole(a, 'viewer');
    await runAutomationTick();
    expect(performContainerAction).not.toHaveBeenCalled();
    expect(enabled(id)).toBe(0);
  });
  it('legacy rules without an author are disabled, never run as admin', async () => {
    const id = rule(null);
    await runAutomationTick();
    expect(performContainerAction).not.toHaveBeenCalled();
    expect(enabled(id)).toBe(0);
  });
});

describe('account switching in one browser and live permission changes', () => {
  it('logging in as B with A\'s cookie ends A\'s session and serves only B\'s data', async () => {
    mk('A@example.invalid', 'viewer');
    const bId = mk('B@example.invalid', 'viewer', 'restricted');
    const a = await login('A@example.invalid');
    expect((await request(app).get('/api/hosts').set('Cookie', a.cookie)).body.hosts).toHaveLength(1);
    const b = await login('B@example.invalid', a.cookie);
    expect((await request(app).get('/api/auth/me').set('Cookie', a.cookie)).status).toBe(401); // A's session is gone
    expect((await request(app).get('/api/hosts').set('Cookie', b.cookie)).body.hosts).toEqual([]); // B has no grants
    expect((await request(app).get('/api/auth/me').set('Cookie', b.cookie)).body.user.techScope).toBe('restricted');
    expect(bId).toBeTruthy();
  });
  it('a CSRF token from another account\'s session is rejected', async () => {
    mk('C@example.invalid', 'operator'); mk('D@example.invalid', 'operator');
    const c = await login('C@example.invalid'); const d = await login('D@example.invalid');
    const r = await request(app).post('/api/containers/id-c1/actions').set('Cookie', d.cookie).set('x-csrf-token', c.csrf).send({ action: 'restart' });
    expect(r.status).toBe(403);
  });
  it('grant changes apply on the very next request, in both directions', async () => {
    const id = mk('E@example.invalid', 'operator', 'restricted');
    const e = await login('E@example.invalid');
    const hosts = async () => (await request(app).get('/api/hosts').set('Cookie', e.cookie)).body.hosts.length;
    const act = async () => (await request(app).post('/api/containers/id-c1/actions').set('Cookie', e.cookie).set('x-csrf-token', e.csrf).send({ action: 'restart' })).status;
    expect(await hosts()).toBe(0);
    await request(app).put(`/api/config/users/${id}/scope`).set('Cookie', admin.cookie).set('x-csrf-token', admin.csrf)
      .send({ techScope: 'restricted', grants: [{ resourceType: 'container', resourceId: 'c1', level: 'operate' }] });
    expect(await act()).toBe(200);
    await request(app).put(`/api/config/users/${id}/scope`).set('Cookie', admin.cookie).set('x-csrf-token', admin.csrf)
      .send({ techScope: 'restricted', grants: [{ resourceType: 'container', resourceId: 'c1', level: 'view' }] });
    expect(await act()).toBe(403);
    await request(app).put(`/api/config/users/${id}/scope`).set('Cookie', admin.cookie).set('x-csrf-token', admin.csrf).send({ techScope: 'restricted', grants: [] });
    expect(await act()).toBe(404);
  });
  it('a role change forces re-login and the new role applies after it', async () => {
    const id = mk('F@example.invalid', 'operator');
    const f = await login('F@example.invalid');
    await request(app).patch(`/api/config/users/${id}/role`).set('Cookie', admin.cookie).set('x-csrf-token', admin.csrf).send({ role: 'viewer' });
    expect((await request(app).get('/api/auth/me').set('Cookie', f.cookie)).status).toBe(401);
    const f2 = await login('F@example.invalid');
    expect((await request(app).post('/api/containers/id-c1/actions').set('Cookie', f2.cookie).set('x-csrf-token', f2.csrf).send({ action: 'restart' })).status).toBe(403);
  });
});
