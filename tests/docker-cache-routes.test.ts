import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import bcrypt from '../backend/node_modules/bcryptjs/index.js';

// Cache of /containers/usage and /containers/:id/detail: one agent call for many viewers, and NO leak across accounts or scopes
// (authorisation happens before the cache, field filtering after it).
const host = { id: 'atlas', name: 'Atlas', role: 'r', ip: '192.0.2.1', kind: 'standalone', status: 'online', state: 'operational', cpuPercent: 1, ramPercent: 1, uptimeSeconds: 1, lastSeenAt: null };
const ct = (id: string, name: string) => ({ id, name, image: 'x', status: 'online', state: 'running', ports: [], createdAt: '2026-01-01T00:00:00Z' });
const snap: any = { generatedAt: '2026-01-01T00:00:00Z', hosts: [host], services: [{ id: 'svc-a', name: 'A', category: 'c', hostId: 'atlas2', status: 'online', critical: false, containerName: 'alpha' }], containers: [ct('c-alpha', 'alpha'), ct('c-beta', 'beta')] };
vi.mock('../backend/src/engines/monitoring.js', async (orig) => ({ ...(await orig<any>()), getSnapshot: () => snap, refreshSnapshot: vi.fn() }));
const calls = { detail: 0, usage: 0 };
vi.mock('../backend/src/integrations/docker.js', async (orig) => ({ ...(await orig<any>()),
  getContainerDetail: async (id: string) => { calls.detail++; return { restartCount: 0, restartPolicy: 'always', startedAt: null, finishedAt: null, exitCode: null, oomKilled: false, health: null, image: id, imageId: 'i', memoryLimitMb: null, cpuLimitCores: null, mounts: [{ type: 'volume', name: 'SECRET-VOLUME', destination: '/d', rw: true }], networks: [{ name: 'n', ip: '10.0.0.9' }], ports: ['80'] }; },
  getDockerUsage: async () => { calls.usage++; return { images: { count: 1, sizeBytes: 1, unusedCount: 0, reclaimableBytes: 0, unused: [] }, buildCache: { count: 0, sizeBytes: 0, reclaimableBytes: 0 }, volumes: { count: 0, sizeBytes: 0, unusedCount: 0, reclaimableBytes: 0 }, measuredAt: 'x' }; } }));
import { createApp } from '../backend/src/app.js';
import { runMigrations } from '../backend/src/db/client.js';
import { usersRepo } from '../backend/src/db/repo.js';
import { clearSharedCache } from '../backend/src/engines/sharedCache.js';

const app = createApp(); const pw = 'fictional-password';
const mk = (e: string, role: any, scope: any) => usersRepo.create(e, bcrypt.hashSync(pw, 4), role, e.split('@')[0], scope);
const login = async (e: string) => { const r = await request(app).post('/api/auth/login').send({ email: e, password: pw }); return { cookie: r.headers['set-cookie'][0].split(';')[0], csrf: r.body.csrfToken as string }; };
const get = (w: any, p: string) => request(app).get('/api' + p).set('Cookie', w.cookie);
let admin: any, lim: any, none: any, limId: string;
beforeAll(async () => {
  runMigrations(); mk('admin@dc.invalid', 'admin', 'all'); limId = mk('lim@dc.invalid', 'viewer', 'restricted'); mk('none@dc.invalid', 'viewer', 'restricted');
  admin = await login('admin@dc.invalid'); none = await login('none@dc.invalid');
  await request(app).put(`/api/config/users/${limId}/scope`).set('Cookie', admin.cookie).set('x-csrf-token', admin.csrf).send({ techScope: 'restricted', grants: [{ resourceType: 'container', resourceId: 'alpha', level: 'view' }] });
  lim = await login('lim@dc.invalid'); clearSharedCache();
}, 60000);
afterAll(() => vi.restoreAllMocks());

describe('docker routes: shared cache without leak', () => {
  it('50 concurrent viewers cost one agent call (detail and usage)', async () => {
    calls.detail = 0; calls.usage = 0;
    await Promise.all(Array.from({ length: 50 }, () => get(admin, '/containers/c-alpha/detail')));
    await Promise.all(Array.from({ length: 50 }, () => get(admin, '/containers/usage')));
    expect(calls.detail).toBe(1); expect(calls.usage).toBe(1);
  });
  it('an account without right on a container gets 404 even when its detail is cached, and no agent call is made for it', async () => {
    await get(admin, '/containers/c-beta/detail'); const before = calls.detail;
    const r = await get(lim, '/containers/c-beta/detail'); expect(r.status).toBe(404); expect(JSON.stringify(r.body)).not.toContain('SECRET'); expect(calls.detail).toBe(before);
    expect((await get(none, '/containers/c-alpha/detail')).status).toBe(404);
  });
  it('a restricted account with a right never receives admin fields from a cache filled by an administrator', async () => {
    const a = await get(admin, '/containers/c-alpha/detail'); expect(JSON.stringify(a.body)).toContain('SECRET-VOLUME');
    const r = await get(lim, '/containers/c-alpha/detail'); expect(r.status).toBe(200); const txt = JSON.stringify(r.body);
    expect(txt).not.toContain('SECRET-VOLUME'); expect(txt).not.toContain('10.0.0.9'); expect(r.body.detail.mounts).toBeUndefined();
  });
  it('usage stays closed to restricted accounts whatever the cache holds', async () => { expect((await get(lim, '/containers/usage')).status).toBe(403); expect((await get(none, '/containers/usage')).status).toBe(403); });
});
