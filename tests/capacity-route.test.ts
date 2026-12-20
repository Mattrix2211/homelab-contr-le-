import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import bcrypt from '../backend/node_modules/bcryptjs/index.js';

// Capacity view: reads existing collectors only (no Prometheus here: the honest "no history" answer), rankings from the Docker agent snapshot, thresholds admin-only and validated.
const ct = (id: string, name: string, cpu: number, ram: number) => ({ id, name, image: 'x', status: 'online', state: 'running', ports: [], createdAt: '2026-01-01T00:00:00Z', cpuPercent: cpu, ramMb: ram });
const snap: any = { generatedAt: '2026-01-01T00:00:00Z', hosts: [], services: [], containers: [ct('a', 'alpha', 5, 100), ct('b', 'beta', 40, 900), ct('c', 'gamma', 12, 300)] };
vi.mock('../backend/src/engines/monitoring.js', async (orig) => ({ ...(await orig<any>()), getSnapshot: () => snap, refreshSnapshot: vi.fn() }));
import { createApp } from '../backend/src/app.js';
import { runMigrations } from '../backend/src/db/client.js';
import { usersRepo } from '../backend/src/db/repo.js';

const app = createApp(); const pw = 'fictional-password';
const mk = (e: string, role: any, scope = 'all') => usersRepo.create(e, bcrypt.hashSync(pw, 4), role, e.split('@')[0], scope);
const login = async (e: string) => { const r = await request(app).post('/api/auth/login').send({ email: e, password: pw }); return { cookie: r.headers['set-cookie'][0].split(';')[0], csrf: r.body.csrfToken ?? r.body.csrf }; };
const send = (m: 'get' | 'put', w: any, p: string, body?: any) => { const r = (request(app) as any)[m]('/api' + p).set('Cookie', w.cookie).set('x-csrf-token', w.csrf); return body ? r.send(body) : r; };
let admin: any, op: any;
beforeAll(async () => { runMigrations(); mk('admin@cap.invalid', 'admin'); mk('op@cap.invalid', 'operator'); admin = await login('admin@cap.invalid'); op = await login('op@cap.invalid'); }, 60000);
afterAll(() => vi.restoreAllMocks());

describe('capacity', () => {
  it('without Prometheus: says so, never invents a forecast; container rankings come from the agent and are sorted', async () => {
    const r = await send('get', op, '/capacity'); expect(r.status).toBe(200);
    expect(r.body.available).toBe(false); expect(r.body.reason).toMatch(/Prometheus/); expect(r.body.disks).toEqual([]);
    expect(r.body.topCpu.source).toBe('agent'); expect(r.body.topCpu.items.map((i: any) => i.name)).toEqual(['beta', 'gamma', 'alpha']);
    expect(r.body.topRam.items[0]).toMatchObject({ name: 'beta', value: 900 });
    expect(r.body.topStorage.measurable).toBe(false); expect(r.body.topStorage.reason).toMatch(/docker system df/);
  });
  it('thresholds: admin only, validated, and persisted', async () => {
    expect((await send('put', op, '/capacity/thresholds', { diskWarnPercent: 70 })).status).toBe(403);
    expect((await send('put', admin, '/capacity/thresholds', { diskWarnPercent: 95, diskCritPercent: 90 })).status).toBe(400);
    expect((await send('put', admin, '/capacity/thresholds', { forecastWarnDays: 0 })).status).toBe(400);
    const ok = await send('put', admin, '/capacity/thresholds', { diskWarnPercent: 70, diskCritPercent: 85, forecastWarnDays: 45 });
    expect(ok.status).toBe(200); expect(ok.body.thresholds).toMatchObject({ diskWarnPercent: 70, diskCritPercent: 85, forecastWarnDays: 45, minHistoryDays: 7 });
    expect((await send('get', op, '/capacity')).body.thresholds.diskWarnPercent).toBe(70);
  });
  it('is closed to a user without technical scope', async () => {
    mk('h@cap.invalid', 'viewer', 'restricted'); const h = await login('h@cap.invalid');
    expect((await send('get', h, '/capacity')).status).toBe(403);
  });
});
