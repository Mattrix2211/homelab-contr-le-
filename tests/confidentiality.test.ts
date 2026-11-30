import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import http from 'node:http';
import bcrypt from '../backend/node_modules/bcryptjs/index.js';
import WebSocket from '../backend/node_modules/ws/index.js';
import { createApp } from '../backend/src/app.js';
import { runMigrations } from '../backend/src/db/client.js';
import { usersRepo, grantsRepo } from '../backend/src/db/repo.js';
import { createSnapshotBroadcaster } from '../backend/src/ws/index.js';
import { addEdge, createManualNode, reconcileDiscovery, containerCandidates } from '../backend/src/engines/infra.js';
import { getSnapshot, raiseAlert, refreshSnapshot } from '../backend/src/engines/monitoring.js';

// An account that may only see ONE service must not be able to learn — directly or by inference — that anything else exists:
// names, addresses, relations, metadata, alerts, notifications, search hits, existence (404 vs 403) and live pushes included.
const app = createApp(); const pw = 'fictional-password';
const mk = (e: string, role: any, scope: any) => usersRepo.create(e, bcrypt.hashSync(pw, 4), role, e.split('@')[0], scope);
const ses: Record<string, { cookie: string; csrf: string }> = {};
const get = (who: string, p: string) => request(app).get('/api' + p).set('Cookie', ses[who].cookie);
let carlaId: string; let server: http.Server; let broadcaster: ReturnType<typeof createSnapshotBroadcaster>; let port = 0;
const SECRETS = ['Raspberry Pi', 'M710q', 'TrueNAS', 'Mosquitto', 'Frigate', 'Coffre NAS', 'secret-db', '192.168.1.152', '192.168.1.22', '192.0.2.77', 'Proxmox'];
const leaks = (text: string) => SECRETS.filter((s) => text.toLowerCase().includes(s.toLowerCase()));

beforeAll(async () => {
  runMigrations(); mk('admin@cf.invalid', 'admin', 'all'); mk('op@cf.invalid', 'operator', 'all'); carlaId = mk('carla@cf.invalid', 'viewer', 'restricted');
  for (const n of ['admin', 'op', 'carla']) { const r = await request(app).post('/api/auth/login').send({ email: `${n}@cf.invalid`, password: pw }); ses[n] = { cookie: r.headers['set-cookie'][0].split(';')[0], csrf: r.body.csrfToken }; }
  grantsRepo.replaceForUser(carlaId, [{ resourceType: 'service', resourceId: 'adguard', level: 'view' }]);
  await refreshSnapshot();
  reconcileDiscovery(containerCandidates([{ name: 'secret-db', image: 'postgres' }], 'm83'));
  const dev = createManualNode({ type: 'device', kind: 'nas', name: 'Coffre NAS', address: '192.0.2.77' }); addEdge('m83', dev, 'connected_to');
  raiseAlert('host:m710q', 'critical', 'TrueNAS est hors ligne');
  server = http.createServer(app); broadcaster = createSnapshotBroadcaster(server);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r)); port = (server.address() as any).port;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

describe('a restricted account that may see one service cannot learn about anything else', () => {
  it('HTTP resource lists contain only the granted service, its host without address, and no other name', async () => {
    for (const p of ['/hosts', '/services', '/containers']) { const t = JSON.stringify((await get('carla', p)).body); expect(leaks(t)).toEqual([]); }
    const hosts = (await get('carla', '/hosts')).body.hosts; expect(hosts.map((h: any) => h.id)).toEqual(['m83']); expect(hosts[0]).toMatchObject({ ip: '', role: '' });
    expect((await get('carla', '/services')).body.services.map((s: any) => s.id)).toEqual(['adguard']);
  });
  it('search cannot reveal names or addresses, not even by typing an exact address or name', async () => {
    for (const q of ['raspberry', 'truenas', 'm710q', 'mosquitto', '192.168.1.152', '192.168.1.22', '192.168.1.23', '192.168', 'coffre', 'secret-db', 'proxmox']) {
      const b = (await get('carla', '/search?q=' + encodeURIComponent(q))).body; expect(b.hosts).toEqual([]); expect(b.services).toEqual([]); expect(b.containers).toEqual([]);
    }
    expect((await get('carla', '/search?q=adguard')).body.services.map((s: any) => s.id)).toEqual(['adguard']);
  });
  it('no existence oracle: a forbidden resource answers exactly like a non-existent one', async () => {
    const a = await get('carla', '/hosts/m710q'); const b = await get('carla', '/hosts/does-not-exist');
    expect(a.status).toBe(b.status); expect(a.body).toEqual(b.body);
    const c = await get('carla', '/services/truenas'); const d = await get('carla', '/services/does-not-exist');
    expect(c.status).toBe(d.status); expect(c.body).toEqual(d.body);
    const e = await get('carla', '/containers/secret-db/logs'); const f = await get('carla', '/containers/does-not-exist/logs');
    expect(e.status).toBe(f.status); expect(e.body).toEqual(f.body);
  });
  it('topology: no proposal, hidden node, device, address, metadata, or relation to an invisible node', async () => {
    const t = JSON.stringify((await get('carla', '/infra')).body); expect(leaks(t)).toEqual([]);
    expect(t).not.toMatch(/proposed|hidden|archived|discovered:/);
    const r = (await get('carla', '/infra')).body; const ids = r.nodes.map((n: any) => n.id);
    expect(r.edges.every((e: any) => ids.includes(e.from) && ids.includes(e.to))).toBe(true);
  });
  it('alerts, events, quick actions and notifications carry no technical information', async () => {
    expect((await get('carla', '/events')).body.events).toEqual([]); expect((await get('carla', '/events/alerts')).body.alerts).toEqual([]);
    expect((await get('carla', '/quick-actions')).body.quickActions ?? []).toEqual([]);
    const n = JSON.stringify((await get('carla', '/me/notifications')).body); expect(leaks(n)).toEqual([]);
    expect(JSON.stringify((await get('admin', '/events/alerts')).body)).toContain('TrueNAS');   // control: the alert exists for full-scope users
  });
  it('every technical surface is closed (403) to the restricted account: management, metrics, exports, diagnostics, integrations', async () => {
    for (const p of ['/proxmox/guests', '/metrics/hosts', '/truenas/pools', '/network/adguard/stats', '/frigate/status', '/updates', '/diagnostics', '/diagnostics/export', '/integrations', '/uptime-kuma/monitors', '/anomalies', '/system-backups', '/automation-rules', '/notification-channels', '/links']) {
      const r = await get('carla', p); expect([401, 403, 404]).toContain(r.status); expect(leaks(JSON.stringify(r.body))).toEqual([]);
    }
    expect((await get('carla', '/events/audit')).status).toBe(403);
  });
  it('WebSocket pushes: the live snapshot is filtered per user, with no address and no other name', async () => {
    const received = (who: string) => new Promise<string>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers: { cookie: ses[who].cookie.replace(/^/, '') } });
      ws.on('open', () => setTimeout(() => broadcaster.broadcast(getSnapshot()), 100));
      ws.on('message', (m) => { ws.close(); resolve(String(m)); }); ws.on('error', reject); setTimeout(() => reject(new Error('no ws message')), 4000);
    });
    const carla = await received('carla'); expect(leaks(carla)).toEqual([]);
    const d = JSON.parse(carla).data; expect(d.hosts.map((h: any) => h.id)).toEqual(['m83']); expect(d.hosts[0].ip).toBe(''); expect(d.services.map((s: any) => s.id)).toEqual(['adguard']);
    const admin = await received('op'); expect(JSON.parse(admin).data.hosts.length).toBeGreaterThan(1);   // control
  });
});
