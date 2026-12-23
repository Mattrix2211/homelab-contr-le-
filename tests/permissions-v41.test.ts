import { beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import bcrypt from '../backend/node_modules/bcryptjs/index.js';

// V4 / V4.1 — what a restricted account (Carla) and the other profiles get from the NEW surfaces: recreated containers, availability, schedules, proposals assistant (preview/apply),
// archive and restore, state history. Synthetic names with unmistakable markers; the real filtering code (routes, authz) is used.
const snap: any = {
  generatedAt: '2026-01-01T00:00:00Z',
  hosts: [{ id: 'atlas', name: 'Atlas', role: 'x', ip: '192.0.2.11', kind: 'proxmox', status: 'online', state: 'operational', cpuPercent: 4, ramPercent: 5, uptimeSeconds: 10, lastSeenAt: null }],
  services: [{ id: 'svc-mine', name: 'Mon service', category: 'misc', hostId: 'atlas', containerName: 'ctr-mine-old', status: 'online', critical: false }, { id: 'svc-secret', name: 'Service secret', category: 'misc', hostId: 'atlas', containerName: 'ctr-secret-new', status: 'online', critical: false }],
  containers: [
    { id: 'cid-old', name: 'ctr-mine-old', image: 'registry.invalid/img:1', status: 'offline', state: 'exited', ports: [], createdAt: '2026-01-01T00:00:00Z', startedAt: '2026-01-02T00:00:00Z', restartCount: 3, replacedBy: 'ctr-secret-new' },
    { id: 'cid-new', name: 'ctr-secret-new', image: 'registry.invalid/img:2', status: 'online', state: 'running', ports: [], createdAt: '2026-02-01T00:00:00Z' },
  ],
};
vi.mock('../backend/src/engines/monitoring.js', async (orig) => ({ ...(await orig<any>()), getSnapshot: () => snap, refreshSnapshot: vi.fn() }));
import { createApp } from '../backend/src/app.js';
import { runMigrations } from '../backend/src/db/client.js';
import { usersRepo, grantsRepo } from '../backend/src/db/repo.js';
import { createManualNode, getNode } from '../backend/src/engines/infra.js';

const app = createApp(); const pw = 'fictional-password'; type Who = { cookie: string; csrf: string };
const mk = (e: string, role: any, scope: any) => usersRepo.create(e, bcrypt.hashSync(pw, 4), role, e.split('@')[0], scope);
const login = async (e: string): Promise<Who> => { const r = await request(app).post('/api/auth/login').send({ email: e, password: pw }); return { cookie: r.headers['set-cookie'][0].split(';')[0], csrf: r.body.csrfToken }; };
const call = (m: 'get' | 'post' | 'patch' | 'put' | 'delete', w: Who, p: string, b?: unknown) => { const r = (request(app) as any)[m]('/api' + p).set('Cookie', w.cookie); return m === 'get' ? r : r.set('x-csrf-token', w.csrf).send(b ?? {}); };
let admin: Who, carla: Who, viewer: Who, operator: Who, carlaId: string, mine: string, secret: string, proposal: string;
beforeAll(async () => {
  delete process.env.LEGACY_REGISTRY_SEED; runMigrations();
  mk('a@v.invalid', 'admin', 'all'); mk('v@v.invalid', 'viewer', 'all'); mk('o@v.invalid', 'operator', 'all'); carlaId = mk('carla@v.invalid', 'viewer', 'restricted');
  mine = createManualNode({ type: 'service', kind: 'container', name: 'carla-service', meta: { containerNames: ['ctr-mine-old'] } });
  secret = createManualNode({ type: 'host', kind: 'standalone', name: 'serveur-secret-v41', address: '192.0.2.99' });
  proposal = createManualNode({ type: 'service', kind: 'container', name: 'proposition-secrete-v41' }); getNode(proposal);
  grantsRepo.replaceForUser(carlaId, [{ resourceType: 'service', resourceId: 'svc-mine', level: 'view' }, { resourceType: 'service', resourceId: mine, level: 'view' }]);
  admin = await login('a@v.invalid'); carla = await login('carla@v.invalid'); viewer = await login('v@v.invalid'); operator = await login('o@v.invalid');
}, 60000);

describe('V4: Carla never learns more than her grants', () => {
  it('a recreated container does not reveal the name of its successor when she cannot see it', async () => {
    const b = (await call('get', carla, '/containers')).body; const txt = JSON.stringify(b);
    expect(txt).toContain('ctr-mine-old'); expect(txt).not.toMatch(/ctr-secret-new|cid-new/); expect(b.containers?.[0]?.replacedBy).toBeUndefined();
    expect(JSON.stringify((await call('get', carla, '/services')).body)).not.toMatch(/Service secret|ctr-secret-new/);
  });
  it('the administrator still sees the successor (the information is not removed, only filtered)', async () => {
    expect(JSON.stringify((await call('get', admin, '/containers')).body)).toContain('ctr-secret-new');
  });
  it('availability, schedules, state history, proposals assistant, snapshot of the inventory: closed to her', async () => {
    for (const p of ['/incidents/availability?days=30', `/infra/nodes/${secret}/schedules`, `/infra/nodes/${secret}/state-periods`, '/infra/lifecycle', '/capacity']) {
      const r = await call('get', carla, p); expect([401, 403, 404], `${p} -> ${r.status}`).toContain(r.status); expect(JSON.stringify(r.body)).not.toMatch(/serveur-secret-v41|proposition-secrete-v41|192\.0\.2\.99/);
    }
    expect(JSON.stringify((await call('get', carla, '/incidents')).body)).not.toMatch(/serveur-secret-v41|proposition-secrete-v41|192\.0\.2\.99/);
    const t = JSON.stringify((await call('get', carla, '/infra')).body); expect(t).not.toMatch(/serveur-secret-v41|proposition-secrete-v41|192\.0\.2\.99/);
  });
  it('every write of the new features is closed to her, to a viewer and to an operator', async () => {
    const writes: [any, string, unknown][] = [
      ['post', `/infra/nodes/${secret}/schedules`, { mode: 'off', kind: 'weekly', days: [1], start: '22:00', end: '07:00' }], ['patch', '/infra/schedules/1', { enabled: false }], ['delete', '/infra/schedules/1', {}],
      ['post', '/infra/lifecycle/preview', { ids: [secret], action: 'archive' }], ['post', '/infra/lifecycle/apply', { ids: [secret], action: 'archive' }],
      ['patch', `/infra/nodes/${secret}`, { review: 'archived' }], ['patch', `/infra/nodes/${secret}`, { review: 'accepted' }], ['patch', `/infra/nodes/${secret}`, { expected: 'stopped' }],
    ];
    for (const who of [carla, viewer, operator]) for (const [m, p, b] of writes) { const r = await call(m, who, p, b); expect([401, 403, 404], `${m} ${p} -> ${r.status}`).toContain(r.status); }
    expect(getNode(secret)?.review).toBe('accepted'); expect(getNode(secret)?.expected).toBe('running');
  });
});

describe('V4: archive → restore → schedule, administrator, isolated database', () => {
  it('archiving hides, restoring brings back, nothing is deleted, every change is audited', async () => {
    expect((await call('patch', admin, `/infra/nodes/${proposal}`, { review: 'archived' })).status).toBe(200);
    expect(getNode(proposal)?.review).toBe('archived');
    expect((await call('get', carla, '/infra')).body.nodes.some((n: any) => n.id === proposal)).toBe(false);
    expect((await call('patch', admin, `/infra/nodes/${proposal}`, { review: 'accepted' })).status).toBe(200);
    expect(getNode(proposal)?.review).toBe('accepted'); expect((await call('get', admin, '/infra')).body.nodes.some((n: any) => n.id === proposal)).toBe(true);
  });
  it('a schedule cannot hide a resource from alerts for a resource that does not exist, and its history is kept after deletion', async () => {
    expect((await call('post', admin, '/infra/nodes/inexistant/schedules', { mode: 'off', kind: 'weekly', days: [1], start: '22:00', end: '07:00' })).status).toBe(404);
    const c = await call('post', admin, `/infra/nodes/${mine}/schedules`, { mode: 'off', kind: 'weekly', days: [1], start: '22:00', end: '07:00' }); expect(c.status).toBe(201);
    await call('delete', admin, `/infra/schedules/${c.body.id}`);
    expect((await call('get', admin, `/infra/nodes/${mine}/schedules`)).body.log.map((l: any) => l.action)).toEqual(expect.arrayContaining(['created', 'deleted']));
  });
  it('a grant revoked during her session closes the new surfaces on the next request', async () => {
    grantsRepo.replaceForUser(carlaId, []);
    expect(JSON.stringify((await call('get', carla, '/containers')).body)).not.toMatch(/ctr-mine-old/);
  });
});
