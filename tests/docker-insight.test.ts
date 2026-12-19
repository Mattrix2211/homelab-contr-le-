import { beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import bcrypt from '../backend/node_modules/bcryptjs/index.js';
import { abnormalContainers, dockerSummary } from '../backend/src/engines/dockerInsight.js';
import { clampTail, redactLogs, MAX_LOG_BYTES } from '../backend/src/engines/logRedaction.js';

const ctr = (name: string, o: any = {}) => ({ id: `id-${name}`, name, image: `registry.invalid/${name}`, status: 'online', state: 'running', ports: [], createdAt: '2026-01-01T00:00:00Z', ...o });
const snap: any = { generatedAt: '2026-01-01T00:00:00Z', hosts: [{ id: 'h1', name: 'H1', role: '', ip: '192.0.2.1', kind: 'standalone', status: 'online', state: 'operational' }, { id: 'h2', name: 'H2', role: '', ip: '192.0.2.2', kind: 'standalone', status: 'online', state: 'operational' }],
  services: [{ id: 's1', name: 'S1', category: 'misc', hostId: 'h1', containerName: 'ok-1', status: 'online', critical: false }], containers: [ctr('ok-1'), ctr('hog', { ramMb: 950, ramLimitMb: 1000, cpuPercent: 95 }), ctr('loop', { state: 'restarting', status: 'degraded' }), ctr('sick', { health: 'unhealthy', status: 'degraded' }), ctr('off', { state: 'exited', status: 'offline' }), ctr('nolimit', { ramMb: 900, ramLimitMb: 32 * 1024 * 1024 })] };
vi.mock('../backend/src/engines/monitoring.js', async (orig) => ({ ...(await orig<any>()), getSnapshot: () => snap, refreshSnapshot: vi.fn() }));
vi.mock('../backend/src/integrations/docker.js', async (orig) => ({ ...(await orig<any>()),
  getContainerLogs: vi.fn(async () => 'start\npassword=hunter2 ok\nAuthorization: Bearer abcdefghijklmnop\nurl=postgres://bob:s3cret@db/x\nplain line'),
  getContainerDetail: vi.fn(async () => ({ restartCount: 3, restartPolicy: 'always', startedAt: null, finishedAt: null, exitCode: null, oomKilled: false, health: null, image: 'x', imageId: 'abc', memoryLimitMb: 512, cpuLimitCores: null, mounts: [{ type: 'volume', name: 'data', destination: '/data', rw: true }], networks: [{ name: 'net', ip: '172.18.0.2' }], ports: ['80:80/tcp'] })),
  getDockerUsage: vi.fn(async () => ({ images: { count: 3, sizeBytes: 300, unusedCount: 1, reclaimableBytes: 100, unused: [] }, buildCache: { count: 0, sizeBytes: 0, reclaimableBytes: 0 }, volumes: { count: 1, sizeBytes: 10, unusedCount: 0, reclaimableBytes: 0 }, measuredAt: '2026-01-01T00:00:00Z' })) }));
import { createApp } from '../backend/src/app.js';
import { runMigrations } from '../backend/src/db/client.js';
import { usersRepo, grantsRepo } from '../backend/src/db/repo.js';

describe('docker summary and abnormal consumption', () => {
  it('counts running / stopped / degraded / restarting / unhealthy from real states', () => {
    expect(dockerSummary(snap.containers)).toEqual({ total: 6, running: 4, stopped: 1, degraded: 2, restarting: 1, paused: 0, unhealthy: 1 });
  });
  it('flags only what the engine measured: RAM near a real limit, high CPU, restart loop, failing health; a host-sized "limit" is no limit', () => {
    const a = abnormalContainers(snap.containers); const by = (n: string) => a.filter((x) => x.name === n).map((x) => x.reason).sort();
    expect(by('hog')).toEqual(['cpu_high', 'ram_near_limit']); expect(by('loop')).toEqual(['restarting']); expect(by('sick')).toEqual(['unhealthy']); expect(by('nolimit')).toEqual([]); expect(by('ok-1')).toEqual([]); expect(by('off')).toEqual([]);
    expect(abnormalContainers([ctr('x', { ramMb: 50 })])).toEqual([]);   // usage without a limit: nothing invented
  });
});
describe('log protections', () => {
  it('masks secrets and credentials, keeps the rest, clamps tail and size', () => {
    const r = redactLogs('start\npassword=hunter2 ok\nAuthorization: Bearer abcdefghijklmnop\nurl=postgres://bob:s3cret@db/x\nAPI_KEY: "abc123"\nplain line');
    expect(r.redacted).toBe(true); expect(r.text).not.toMatch(/hunter2|abcdefghijklmnop|s3cret|abc123/); expect(r.text).toContain('plain line'); expect(r.text).toContain('postgres://bob:[masqué]@db/x');
    expect(redactLogs('rien à masquer').redacted).toBe(false);
    expect(redactLogs('x'.repeat(MAX_LOG_BYTES + 10)).truncated).toBe(true);
    expect([clampTail(undefined), clampTail('99999'), clampTail('-4'), clampTail('abc')]).toEqual([200, 500, 1, 200]);
  });
});
describe('routes', () => {
  const app = createApp(); const pw = 'fictional-password'; let admin: any, carla: any;
  beforeAll(async () => {
    runMigrations(); usersRepo.create('a@d.invalid', bcrypt.hashSync(pw, 4), 'admin', 'a', 'all'); const cid = usersRepo.create('c@d.invalid', bcrypt.hashSync(pw, 4), 'viewer', 'c', 'restricted');
    grantsRepo.replaceForUser(cid, [{ resourceType: 'host', resourceId: 'h1', level: 'view' }]);
    const login = async (e: string) => { const r = await request(app).post('/api/auth/login').send({ email: e, password: pw }); return r.headers['set-cookie'][0].split(';')[0]; };
    admin = await login('a@d.invalid'); carla = await login('c@d.invalid');
  });
  const get = (c: string, p: string) => request(app).get('/api' + p).set('Cookie', c);
  it('logs are redacted for everybody', async () => { const r = await get(admin, '/containers/id-ok-1/logs'); expect(r.body.redacted).toBe(true); expect(r.body.logs).not.toMatch(/hunter2|s3cret/); });
  it('summary counts only what the account may see (a restricted account never counts the others)', async () => {
    expect((await get(admin, '/containers/summary')).body.summary.total).toBe(6);
    const c = await get(carla, '/containers/summary'); expect(c.body.summary.total).toBe(1); expect(JSON.stringify(c.body)).not.toMatch(/hog|loop|sick/);
  });
  it('detail: mounts, networks and ports only for full-technical accounts; restart count for both', async () => {
    const a = (await get(admin, '/containers/id-ok-1/detail')).body.detail; expect(a.restartCount).toBe(3); expect(a.mounts).toHaveLength(1); expect(a.networks[0].ip).toBe('172.18.0.2');
    const c = (await get(carla, '/containers/id-ok-1/detail')).body.detail; expect(c.restartCount).toBe(3); expect(c).not.toHaveProperty('mounts'); expect(c).not.toHaveProperty('networks'); expect(c).not.toHaveProperty('ports');
    expect((await get(carla, '/containers/id-hog/detail')).status).toBe(404);
  });
  it('disk usage estimate is full-tech only and states nothing is deleted', async () => {
    expect((await get(carla, '/containers/usage')).status).toBe(403);
    const u = (await get(admin, '/containers/usage')).body; expect(u.available).toBe(true); expect(u.usage.images.reclaimableBytes).toBe(100); expect(u.note).toMatch(/rien n’est supprimé/);
  });
});
