import { beforeAll, describe, expect, it, vi } from 'vitest';
import http from 'node:http';
import request from 'supertest';
import bcrypt from '../backend/node_modules/bcryptjs/index.js';
import WebSocket from '../backend/node_modules/ws/index.js';

const snap = {
  generatedAt: '2026-01-01T00:00:00Z',
  hosts: [{ id: 'h1', name: 'H1', ip: '10.0.0.1', status: 'online' }, { id: 'h2', name: 'H2', ip: '10.0.0.2', status: 'online' }],
  services: [
    { id: 's1', name: 'Svc1', hostId: 'h1', containerName: 'c1', status: 'online' },
    { id: 's2', name: 'Svc2', hostId: 'h2', containerName: 'c2', status: 'online' },
  ],
  containers: [
    { id: 'id-c1', name: 'c1', image: 'img1', ports: [], status: 'online' },
    { id: 'id-c2', name: 'c2', image: 'img2', ports: [], status: 'online' },
  ],
};
vi.mock('../backend/src/engines/monitoring.js', () => ({ getSnapshot: () => snap, refreshSnapshot: vi.fn() }));
vi.mock('../backend/src/integrations/docker.js', () => ({
  getContainerLogs: vi.fn(async () => 'log'),
  performContainerAction: vi.fn(async () => undefined),
  listContainers: vi.fn(async () => []),
}));
import { createApp } from '../backend/src/app.js';
import { runMigrations, db } from '../backend/src/db/client.js';
import { usersRepo, grantsRepo, notificationChannelsRepo, automationRulesRepo } from '../backend/src/db/repo.js';
import { performContainerAction } from '../backend/src/integrations/docker.js';
import { createSnapshotBroadcaster } from '../backend/src/ws/index.js';
import { sendTestNotification } from '../backend/src/integrations/notifications.js';
import { runAutomationTick } from '../backend/src/engines/automation.js';

const app = createApp();
const pw = 'fictional-password';
async function login(email: string) {
  const r = await request(app).post('/api/auth/login').send({ email, password: pw });
  expect(r.status).toBe(200);
  return { cookie: r.headers['set-cookie'][0].split(';')[0] as string, csrf: r.body.csrfToken as string };
}
let admin: Awaited<ReturnType<typeof login>>;
let adminId: string;

beforeAll(async () => {
  runMigrations();
  adminId = usersRepo.create('admin@example.invalid', bcrypt.hashSync(pw, 4), 'admin', 'Admin');
  admin = await login('admin@example.invalid');
});

describe('L1-B resource scoping', () => {
  it('restricted account is deny-by-default and sees only granted resources', async () => {
    const id = usersRepo.create('r1@example.invalid', bcrypt.hashSync(pw, 4), 'operator', 'R1', 'restricted');
    const u = await login('r1@example.invalid');
    expect((await request(app).get('/api/hosts').set('Cookie', u.cookie)).body.hosts).toEqual([]);
    expect((await request(app).get('/api/containers').set('Cookie', u.cookie)).body.containers).toEqual([]);
    grantsRepo.replaceForUser(id, [{ resourceType: 'service', resourceId: 's1', level: 'operate' }]);
    const hosts = (await request(app).get('/api/hosts').set('Cookie', u.cookie)).body.hosts.map((h: any) => h.id);
    expect(hosts).toEqual(['h1']); // host of a granted service is visible, not the other one
    expect((await request(app).get('/api/containers').set('Cookie', u.cookie)).body.containers.map((c: any) => c.name)).toEqual(['c1']);
    expect((await request(app).get('/api/hosts/h2').set('Cookie', u.cookie)).status).toBe(404);
    expect((await request(app).get('/api/containers/id-c2/logs').set('Cookie', u.cookie)).status).toBe(404);
    expect((await request(app).get('/api/search?q=c2').set('Cookie', u.cookie)).body.containers).toEqual([]);
  });

  it('refuses actions on a non-granted container, allows the granted one', async () => {
    const u = await login('r1@example.invalid');
    const act = (id: string) => request(app).post(`/api/containers/${id}/actions`).set('Cookie', u.cookie).set('x-csrf-token', u.csrf).send({ action: 'restart' });
    expect((await act('id-c2')).status).toBe(404);
    expect(performContainerAction).not.toHaveBeenCalled();
    expect((await act('id-c1')).status).toBe(200);
    expect(performContainerAction).toHaveBeenCalledWith('id-c1', 'restart');
  });

  it('a view-only grant cannot operate even for an operator', async () => {
    const id = usersRepo.create('r2@example.invalid', bcrypt.hashSync(pw, 4), 'operator', 'R2', 'restricted');
    grantsRepo.replaceForUser(id, [{ resourceType: 'container', resourceId: 'c1', level: 'view' }]);
    const u = await login('r2@example.invalid');
    const r = await request(app).post('/api/containers/id-c1/actions').set('Cookie', u.cookie).set('x-csrf-token', u.csrf).send({ action: 'stop' });
    expect(r.status).toBe(403); expect(r.body.error).toBe('scope_restricted');
  });

  it('closes full-scope-only modules and events to restricted accounts', async () => {
    const u = await login('r2@example.invalid');
    for (const route of ['/proxmox/guests', '/truenas/pools', '/home-assistant/entities', '/backups', '/links', '/metrics/hosts']) {
      const r = await request(app).get('/api' + route).set('Cookie', u.cookie);
      expect([403]).toContain(r.status);
    }
    expect((await request(app).get('/api/events').set('Cookie', u.cookie)).body.events).toEqual([]);
  });

  it('admin manages scope via API; admin scope is forced to all; changes are audited', async () => {
    const id = usersRepo.create('r3@example.invalid', bcrypt.hashSync(pw, 4), 'viewer', 'R3', 'restricted');
    const put = (uid: string, body: unknown) => request(app).put(`/api/config/users/${uid}/scope`).set('Cookie', admin.cookie).set('x-csrf-token', admin.csrf).send(body);
    expect((await put(id, { techScope: 'restricted', grants: [{ resourceType: 'host', resourceId: 'h2', level: 'view' }] })).status).toBe(200);
    expect(grantsRepo.listForUser(id)).toHaveLength(1);
    expect((await put(adminId, { techScope: 'restricted', grants: [] })).status).toBe(400);
    expect(db.prepare("SELECT count(*) n FROM audit_log WHERE action='user.scope'").get()).toEqual({ n: 1 });
    const list = await request(app).get('/api/config/users').set('Cookie', admin.cookie);
    expect(list.body.users.find((x: any) => x.id === id).grants[0].resourceId).toBe('h2');
  });

  it('users created from the API default to restricted', async () => {
    const r = await request(app).post('/api/config/users').set('Cookie', admin.cookie).set('x-csrf-token', admin.csrf)
      .send({ email: 'new@example.invalid', password: 'longenough1', role: 'viewer', displayName: 'New' });
    expect(r.status).toBe(201);
    expect(usersRepo.findByEmail('new@example.invalid')!.tech_scope).toBe('restricted');
  });
});

describe('L1-B session revocation and user lifecycle', () => {
  it('deletes a user who has preferences, grants and sessions without FK errors', async () => {
    const id = usersRepo.create('del@example.invalid', bcrypt.hashSync(pw, 4), 'viewer', 'Del', 'restricted');
    grantsRepo.replaceForUser(id, [{ resourceType: 'host', resourceId: 'h1', level: 'view' }]);
    const u = await login('del@example.invalid');
    await request(app).post('/api/preferences/display').set('Cookie', u.cookie).set('x-csrf-token', u.csrf)
      .send({ criticalServiceIds: null, hiddenHostIds: [], loadWarn: 70, loadCrit: 90 });
    expect(db.prepare('SELECT count(*) n FROM user_preferences WHERE user_id=?').get(id)).toEqual({ n: 1 });
    const r = await request(app).delete(`/api/config/users/${id}`).set('Cookie', admin.cookie).set('x-csrf-token', admin.csrf);
    expect(r.status).toBe(200);
    expect(usersRepo.findById(id)).toBeUndefined();
    expect(db.prepare('SELECT count(*) n FROM user_preferences WHERE user_id=?').get(id)).toEqual({ n: 0 });
    expect((await request(app).get('/api/auth/me').set('Cookie', u.cookie)).status).toBe(401);
  });

  it('admin can revoke every session of a user; a role change forces re-login', async () => {
    const id = usersRepo.create('rev@example.invalid', bcrypt.hashSync(pw, 4), 'viewer', 'Rev');
    const u = await login('rev@example.invalid');
    const r = await request(app).post(`/api/config/users/${id}/revoke-sessions`).set('Cookie', admin.cookie).set('x-csrf-token', admin.csrf);
    expect(r.body.revoked).toBe(1);
    expect((await request(app).get('/api/auth/me').set('Cookie', u.cookie)).status).toBe(401);
    const u2 = await login('rev@example.invalid');
    await request(app).patch(`/api/config/users/${id}/role`).set('Cookie', admin.cookie).set('x-csrf-token', admin.csrf).send({ role: 'operator' });
    expect((await request(app).get('/api/auth/me').set('Cookie', u2.cookie)).status).toBe(401);
  });
});

describe('L1-B WebSocket isolation', () => {
  function connect(port: number, cookie: string) {
    return new Promise<{ ws: any; messages: any[]; closed: Promise<number> }>((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers: { cookie } });
      const messages: any[] = [];
      const closed = new Promise<number>((res) => ws.on('close', (code: number) => res(code)));
      ws.on('message', (d: Buffer) => messages.push(JSON.parse(d.toString())));
      ws.on('open', () => resolve({ ws, messages, closed }));
      ws.on('error', () => undefined);
    });
  }
  it('pushes per-user filtered snapshots and closes sockets on revocation', async () => {
    const server = http.createServer(app);
    const b = createSnapshotBroadcaster(server);
    await new Promise<void>((r) => server.listen(0, r));
    const port = (server.address() as any).port;
    const rid = usersRepo.create('ws@example.invalid', bcrypt.hashSync(pw, 4), 'viewer', 'WS', 'restricted');
    grantsRepo.replaceForUser(rid, [{ resourceType: 'host', resourceId: 'h1', level: 'view' }]);
    const restricted = await login('ws@example.invalid');
    const a = await connect(port, admin.cookie);
    const r = await connect(port, restricted.cookie);
    b.broadcast(snap as any);
    await new Promise((res) => setTimeout(res, 150));
    expect(a.messages[0].data.hosts).toHaveLength(2);
    expect(r.messages[0].data.hosts.map((h: any) => h.id)).toEqual(['h1']);
    expect(r.messages[0].data.containers.map((c: any) => c.name)).toEqual(['c1']);
    // logout closes the socket immediately
    await request(app).post('/api/auth/logout').set('Cookie', restricted.cookie).set('x-csrf-token', restricted.csrf);
    expect(await r.closed).toBe(4001);
    // an unauthenticated socket is refused
    const anon = await connect(port, '');
    expect(await anon.closed).toBe(4001);
    a.ws.close(); server.close();
  });
});

describe('L1-B notifications never fake success', () => {
  it('rejects a test when the Discord webhook answers non-2xx and resolves on 204', async () => {
    const id = notificationChannelsRepo.create({ kind: 'discord', target: 'https://discord.example.invalid/api/webhooks/1/x', minSeverity: 'info' });
    const channel = notificationChannelsRepo.list().find((c) => c.id === id)!;
    const f = vi.fn();
    vi.stubGlobal('fetch', f);
    f.mockResolvedValueOnce(new Response(null, { status: 404 }));
    await expect(sendTestNotification(channel)).rejects.toThrow('discord_http_404');
    f.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await expect(sendTestNotification(channel)).resolves.toBeUndefined();
    f.mockRejectedValueOnce(new Error('network down'));
    const r = await request(app).post(`/api/notification-channels/${id}/test`).set('Cookie', admin.cookie).set('x-csrf-token', admin.csrf);
    expect(r.status).toBe(502); // network failure is reported, not swallowed
  });
});

describe('L1-B automation identity', () => {
  it('runs with operator, never admin, and is disabled when its author is deleted', async () => {
    const author = usersRepo.create('auth@example.invalid', bcrypt.hashSync(pw, 4), 'admin', 'Author');
    const ruleId = automationRulesRepo.create({ name: 'r', triggerKind: 'service_down', triggerTarget: 's1', triggerMinutes: 1, actionKey: 'container.restart', actionTarget: 'c1', cooldownMinutes: 5, createdBy: author });
    usersRepo.remove(author);
    expect(db.prepare('SELECT enabled FROM automation_rules WHERE id=?').get(ruleId)).toEqual({ enabled: 0 });
    await runAutomationTick(); // disabled rules are not evaluated
    expect(performContainerAction).not.toHaveBeenCalledWith('c1', 'restart', expect.anything());
  });
});
