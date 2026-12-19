import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import http from 'node:http';
import request from 'supertest';
import WebSocket from '../backend/node_modules/ws/index.js';
import bcrypt from '../backend/node_modules/bcryptjs/index.js';

// End-to-end qualification of the Cockpit's confidentiality: what a restricted account receives from the REST API, from the live WebSocket,
// from aggregated counters, dashboards and templates — and what changes (immediately) when her rights change DURING her session.
// Synthetic infrastructure with unmistakable names, served through the REAL filtering code (routes, authz, ws broadcaster).
const mkHost = (id: string, name: string, ip: string) => ({ id, name, role: `Rôle ${name}`, ip, kind: 'proxmox', status: 'online', state: 'operational', cpuPercent: 40, ramPercent: 50, uptimeSeconds: 1000, promInstance: `${ip}:9100`, lastSeenAt: '2026-01-01T00:00:00Z', timestamps: { collectedAt: '2026-01-01T00:00:00Z' } });
const snap: any = {
  generatedAt: '2026-01-01T00:00:00Z',
  hosts: [mkHost('atlas', 'Atlas', '192.0.2.11'), mkHost('boree', 'Borée', '192.0.2.12'), mkHost('cassini', 'Cassini', '192.0.2.13'), mkHost('delphes', 'Delphes', '192.0.2.14')],
  services: ['atlas', 'boree', 'cassini', 'delphes'].map((h) => ({ id: `svc-${h}`, name: `Service ${h}`, category: 'misc', hostId: h, containerName: `ctr-${h}`, status: 'online', critical: true })),
  containers: ['atlas', 'boree', 'cassini', 'delphes'].map((h) => ({ id: `cid-${h}`, name: `ctr-${h}`, image: `registry.invalid/img-${h}:1`, status: 'online', state: 'running', cpuPercent: 3, ramMb: 100, ports: [], createdAt: '2026-01-01T00:00:00Z' })),
};
vi.mock('../backend/src/engines/monitoring.js', async (orig) => ({ ...(await orig<any>()), getSnapshot: () => snap, refreshSnapshot: vi.fn() }));
import { createApp } from '../backend/src/app.js';
import { runMigrations } from '../backend/src/db/client.js';
import { usersRepo, eventsRepo, grantsRepo } from '../backend/src/db/repo.js';
import { createSnapshotBroadcaster } from '../backend/src/ws/index.js';

const app = createApp(); const pw = 'fictional-password';
type Who = { cookie: string; csrf: string };
const mk = (e: string, role: any, scope: any) => usersRepo.create(e, bcrypt.hashSync(pw, 4), role, e.split('@')[0], scope);
const login = async (e: string): Promise<Who> => { const r = await request(app).post('/api/auth/login').send({ email: e, password: pw }); return { cookie: r.headers['set-cookie'][0].split(';')[0], csrf: r.body.csrfToken }; };
const get = (w: Who, p: string) => request(app).get('/api' + p).set('Cookie', w.cookie);
const put = (w: Who, p: string, b: unknown) => request(app).put('/api' + p).set('Cookie', w.cookie).set('x-csrf-token', w.csrf).send(b as object);
const post = (w: Who, p: string, b: unknown) => request(app).post('/api' + p).set('Cookie', w.cookie).set('x-csrf-token', w.csrf).send(b as object);

const NAMES: Record<string, string[]> = {
  atlas: ['Atlas', '192.0.2.11', 'svc-atlas', 'ctr-atlas', 'img-atlas', 'cid-atlas', 'Rôle Atlas'],
  boree: ['Borée', '192.0.2.12', 'svc-boree', 'ctr-boree', 'img-boree', 'cid-boree', 'Rôle Borée'],
  cassini: ['Cassini', '192.0.2.13', 'svc-cassini', 'ctr-cassini', 'img-cassini', 'cid-cassini', 'Rôle Cassini'],
  delphes: ['Delphes', '192.0.2.14', 'svc-delphes', 'ctr-delphes', 'img-delphes', 'cid-delphes', 'Rôle Delphes'],
};
const leaksOf = (text: string, allowed: string[]) => Object.entries(NAMES).filter(([h]) => !allowed.includes(h)).flatMap(([, ts]) => ts).filter((t) => text.toLowerCase().includes(t.toLowerCase()));

let admin: Who, carla: Who, carlaId: string, server: http.Server, port = 0, bc: ReturnType<typeof createSnapshotBroadcaster>;
// Changing a scope through the API closes her live sockets at once (4001); her session stays valid and every read is recomputed per request.
const setGrants = async (hosts: string[]) => { const r = await put(admin, `/config/users/${carlaId}/scope`, { techScope: 'restricted', grants: hosts.map((h) => ({ resourceType: 'host', resourceId: h, level: 'view' })) }); return r; };
// Same change WITHOUT revocation (direct store write): the live push and the reads must still follow it at once.
const setGrantsSilently = (hosts: string[]) => grantsRepo.replaceForUser(carlaId, hosts.map((h) => ({ resourceType: 'host', resourceId: h, level: 'view' })));

beforeAll(async () => {
  runMigrations();
  mk('admin@pc.invalid', 'admin', 'all'); carlaId = mk('carla@pc.invalid', 'viewer', 'restricted');
  admin = await login('admin@pc.invalid'); carla = await login('carla@pc.invalid');
  for (const h of ['atlas', 'boree', 'cassini', 'delphes']) eventsRepo.record({ category: 'alert', severity: 'critical', source: h, message: `Alerte sur ${h.toUpperCase()}-SECRET`, metadata: null, active: 1 } as any);
  server = http.createServer(app); bc = createSnapshotBroadcaster(server);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r)); port = (server.address() as any).port;
  expect((await setGrants(['boree'])).status).toBe(200);
}, 60000);
afterAll(() => new Promise<void>((r) => server.close(() => r())));

const GET_SURFACES = ['/hosts', '/services', '/containers', '/events', '/events/alerts', '/infra', '/search?q=a', '/search?q=192', '/search?q=ctr', '/dashboards?target=homelab', '/dashboards?target=home', '/dashboards/templates?target=homelab', '/dashboards/templates?target=home', '/setup/checklist', '/quick-actions', '/me/notifications'];

describe('REST: nothing beyond the granted host, in any surface, counter or widget configuration', () => {
  it('every readable surface (lists, search, infra, dashboards, templates, checklist) carries no other resource name, address, id, container, image, role or alert', async () => {
    for (const p of GET_SURFACES) { const r = await get(carla, p); expect(r.status, p).toBeLessThan(500); expect(leaksOf(JSON.stringify(r.body), ['boree']), p).toEqual([]); expect(JSON.stringify(r.body), p).not.toMatch(/-SECRET/); }
    expect((await get(admin, '/hosts')).body.hosts).toHaveLength(4);   // control: the data exists
    expect(JSON.stringify((await get(admin, '/events/alerts')).body)).toContain('ATLAS-SECRET');
  });
  it('aggregated counts only count what she may see: 1 host, 1 service, 1 container, 0 alerts/events', async () => {
    expect((await get(carla, '/hosts')).body.hosts).toHaveLength(1);
    expect((await get(carla, '/services')).body.services).toHaveLength(1);
    expect((await get(carla, '/containers')).body.containers).toHaveLength(1);
    expect((await get(carla, '/events/alerts')).body.alerts).toEqual([]);
    expect((await get(carla, '/events')).body.events).toEqual([]);
    const s = (await get(carla, '/search?q=a')).body; expect(s.hosts.length + s.services.length + s.containers.length).toBeLessThanOrEqual(3);
  });
  it('graphs, history, activity and every technical surface are closed to her (403), with no body that names a resource', async () => {
    for (const p of ['/metrics/range?promql=' + encodeURIComponent('node_cpu{instance="192.0.2.11:9100"}'), '/metrics/available', '/events/audit', '/updates', '/diagnostics', '/anomalies', '/proxmox/guests', '/uptime-kuma/monitors']) {
      const r = await get(carla, p); expect([401, 403, 404], p).toContain(r.status); expect(leaksOf(JSON.stringify(r.body), []), p).toEqual([]);
    }
  });
  it('a forbidden resource answers exactly like a non-existent one (no existence oracle)', async () => {
    const a = await get(carla, '/hosts/atlas'), b = await get(carla, '/hosts/nope'); expect(a.status).toBe(b.status); expect(a.body).toEqual(b.body);
    const c = await get(carla, '/containers/ctr-atlas/logs'), d = await get(carla, '/containers/nope/logs'); expect(c.status).toBe(d.status); expect(c.body).toEqual(d.body);
  });
});

describe('WebSocket: live pushes are filtered per user, and follow rights changes made during the session', () => {
  const open = (w: Who) => new Promise<{ ws: WebSocket; next: () => Promise<any> }>((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers: { cookie: w.cookie } });
    const queue: any[] = []; const waiters: ((m: any) => void)[] = [];
    ws.on('message', (m) => { const v = JSON.parse(String(m)); const waiter = waiters.shift(); if (waiter) waiter(v); else queue.push(v); });
    ws.on('error', reject);
    ws.on('open', () => setTimeout(() => resolve({ ws, next: () => new Promise((res, rej) => { if (queue.length) return res(queue.shift()); waiters.push(res); setTimeout(() => rej(new Error('no ws message')), 4000); }) }), 150));
  });
  it('rights changed through the API: her socket is closed (4001) at once, every read follows, and the reconnected socket carries only the new set', async () => {
    let c = await open(carla); bc.broadcast(snap); let f = await c.next();
    expect(f.data.hosts.map((h: any) => h.id)).toEqual(['boree']); expect(leaksOf(JSON.stringify(f), ['boree'])).toEqual([]);
    expect(f.data.services.map((x: any) => x.id)).toEqual(['svc-boree']); expect(f.data.containers.map((x: any) => x.name)).toEqual(['ctr-boree']);
    const closed = new Promise<number>((res) => c.ws.on('close', (code) => res(code)));
    expect((await setGrants(['cassini'])).status).toBe(200);
    expect(await closed).toBe(4001);
    expect((await get(carla, '/hosts')).body.hosts.map((h: any) => h.id)).toEqual(['cassini']);
    c = await open(carla); bc.broadcast(snap); f = await c.next();
    expect(f.data.hosts.map((h: any) => h.id)).toEqual(['cassini']); expect(leaksOf(JSON.stringify(f), ['cassini'])).toEqual([]);
    c.ws.close(); await setGrants(['boree']);
  });
  it('rights changed without revocation, during the session: the very next push and the next read follow, nothing of the previous set remains', async () => {
    const c = await open(carla); bc.broadcast(snap); let f = await c.next();
    expect(f.data.hosts.map((h: any) => h.id)).toEqual(['boree']);
    setGrantsSilently(['cassini']);
    bc.broadcast(snap); f = await c.next(); expect(f.data.hosts.map((h: any) => h.id)).toEqual(['cassini']); expect(leaksOf(JSON.stringify(f), ['cassini'])).toEqual([]);
    expect(leaksOf(JSON.stringify((await get(carla, '/hosts')).body), ['cassini'])).toEqual([]);
    setGrantsSilently([]);
    bc.broadcast(snap); f = await c.next(); expect(f.data.hosts).toEqual([]); expect(f.data.services).toEqual([]); expect(f.data.containers).toEqual([]);
    expect(leaksOf(JSON.stringify(f), [])).toEqual([]);
    for (const p of ['/hosts', '/services', '/containers', '/infra', '/search?q=a']) expect(leaksOf(JSON.stringify((await get(carla, p)).body), []), p).toEqual([]);
    c.ws.close(); setGrantsSilently(['boree']);
  });
  it('the administrator control receives everything on the same push', async () => {
    const a = await open(admin); bc.broadcast(snap); const f = await a.next(); expect(f.data.hosts).toHaveLength(4); a.ws.close();
  });
});

describe('dashboards and widgets: rights changes during the session are applied at once and never delete her configuration', () => {
  it('a machine widget on her granted host survives; once the grant moves, the card is blocked with no name or address, and its configuration is kept', async () => {
    const list = (await get(carla, '/dashboards?target=home')).body.dashboards; const d0 = (await get(carla, '/dashboards/' + list[0].id)).body.dashboard;
    const config = { ...d0.config, items: [...d0.config.items, { id: 'mx', type: 'host-metrics', format: 'standard', settings: { hostId: 'boree' } }], layouts: { desktop: [...d0.config.layouts.desktop, { i: 'mx', x: 0, y: 40, w: 4, h: 'auto', hidden: false }], mobile: [...d0.config.layouts.mobile, { i: 'mx', order: 99, hidden: false }] } };
    const saved = await put(carla, '/dashboards/' + d0.id, { config, version: d0.version }); expect(saved.status).toBe(200);
    // she tries to add a card on a host she does not have: refused, with no hint
    const bad = await put(carla, '/dashboards/' + d0.id, { config: { ...config, items: config.items.map((i: any) => (i.id === 'mx' ? { ...i, settings: { hostId: 'atlas' } } : i)) }, version: saved.body.dashboard.version });
    expect([400, 403, 404, 409]).toContain(bad.status); expect(leaksOf(JSON.stringify(bad.body), ['boree'])).toEqual([]);

    expect((await get(carla, '/dashboards/' + d0.id)).body.blocked).toEqual({});
    setGrantsSilently(['cassini']);
    const after = (await get(carla, '/dashboards/' + d0.id)).body;
    expect(after.blocked.mx).toBe('resource_unavailable'); expect(leaksOf(JSON.stringify(after), ['cassini'])).toEqual([]);
    expect(after.dashboard.config.items.some((i: any) => i.id === 'mx' && i.settings.hostId === 'boree')).toBe(true);   // configuration kept
    setGrantsSilently(['boree']);
    expect((await get(carla, '/dashboards/' + d0.id)).body.blocked).toEqual({});                                       // and it works again when the right comes back
  });
  it('her Cockpit and the templates offered to her only use what she can see; the Cockpit status counters come from the filtered lists', async () => {
    const k = (await get(carla, '/dashboards?target=homelab')).body.dashboards[0]; const d = (await get(carla, '/dashboards/' + k.id)).body;
    const types = d.dashboard.config.items.map((i: any) => i.type);
    expect(types).not.toContain('alerts'); expect(types).not.toContain('cockpit-activity'); expect(types).not.toContain('cockpit-quick-actions');   // full technical scope only
    expect(d.blocked).toEqual({}); expect(leaksOf(JSON.stringify(d), ['boree'])).toEqual([]);
    const t = (await get(carla, '/dashboards/templates?target=homelab')).body.templates;
    for (const x of t) { const made = await post(carla, '/dashboards', { target: 'homelab', name: `Test ${x.id}`, template: x.id }); expect(made.status).toBe(201); expect(leaksOf(JSON.stringify(made.body), ['boree'])).toEqual([]); }
  });
  it('the full-scope operator is not affected by her restrictions (control)', async () => {
    mk('op@pc.invalid', 'operator', 'all'); const op = await login('op@pc.invalid');
    const k = (await get(op, '/dashboards?target=homelab')).body.dashboards[0]; const d = (await get(op, '/dashboards/' + k.id)).body;
    expect(d.dashboard.config.items.map((i: any) => i.type)).toEqual(expect.arrayContaining(['alerts', 'cockpit-activity', 'cockpit-machines']));
  });
});
