import { beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import bcrypt from '../backend/node_modules/bcryptjs/index.js';
import { createApp } from '../backend/src/app.js';
import { runMigrations } from '../backend/src/db/client.js';
import { env } from '../backend/src/config/env.js';
import { usersRepo, grantsRepo } from '../backend/src/db/repo.js';
import { createManualNode } from '../backend/src/engines/infra.js';
import { clearSeriesCache, resourceSeries, safeLabel, seriesCounters, HOST_SERIES, PERIODS } from '../backend/src/engines/seriesCatalog.js';

// A fictitious Prometheus: answers query_range with a ramp, records every PromQL it receives, can be told to go silent for a series.
const seen: string[] = []; let silent: RegExp | null = null; let failing = false; let lastAgeSec = 0;
const app = createApp(); const pw = 'fictional-password';
const mk = (e: string, role: any, scope: any) => usersRepo.create(e, bcrypt.hashSync(pw, 4), role, e.split('@')[0], scope);
let admin: { cookie: string }, carla: { cookie: string }, carlaId: string, hostId: string, ctrId: string, stackId: string;

beforeAll(async () => {
  // tests/setup.ts forbids real network: the fictitious Prometheus is a stubbed fetch, nothing leaves the process
  vi.stubGlobal('fetch', async (input: URL | string) => {
    const u = new URL(String(input)); const reply0 = (status: number, body: unknown) => ({ ok: status < 300, status, json: async () => body });
    if (u.pathname === '/api/v1/targets') return reply0(200, { status: 'success', data: { activeTargets: [] } });   // B3-05e: the target list is a different endpoint from query_range
    const q = u.searchParams.get('query') ?? ''; seen.push(q);
    const reply = reply0;
    if (failing) return reply(500, {});
    if (silent && silent.test(q)) return reply(200, { data: { result: [] } });
    const start = Number(u.searchParams.get('start')), end = Number(u.searchParams.get('end')) - lastAgeSec, step = Number(u.searchParams.get('step'));
    const values: [number, string][] = []; for (let t = start; t <= end; t += step) values.push([t, String(((t - start) / step) % 100)]);
    if (/swap/i.test(q)) values.push([end + step, 'NaN']);
    return reply(200, { data: { result: [{ values }] } });
  });
  env.prometheus.enabled = true; env.prometheus.baseUrl = 'http://prometheus.invalid:9090';
  runMigrations(); mk('a@s.invalid', 'admin', 'all'); carlaId = mk('c@s.invalid', 'viewer', 'restricted');
  const login = async (e: string) => { const r = await request(app).post('/api/auth/login').send({ email: e, password: pw }); return { cookie: r.headers['set-cookie'][0].split(';')[0] }; };
  admin = await login('a@s.invalid'); carla = await login('c@s.invalid');
  hostId = createManualNode({ type: 'host', kind: 'standalone', name: 'Hôte S', address: '192.0.2.50' });
  ctrId = createManualNode({ type: 'service', kind: 'container', name: 'ctr-s', meta: { containerNames: ['ctr-s'] } });
  stackId = createManualNode({ type: 'device', kind: 'stack', name: 'pile' });
  grantsRepo.replaceForUser(carlaId, [{ resourceType: 'host', resourceId: hostId, level: 'view' }]);
});
const get = (who: { cookie: string }, p: string) => request(app).get('/api' + p).set('Cookie', who.cookie);

describe('server-side history (B3-05b)', () => {
  it('builds the queries itself from the resource identity and returns real sample times and stats', async () => {
    clearSeriesCache(); seen.length = 0;
    const r = await get(admin, `/infra/${hostId}/series?period=1h`); expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ kind: 'host', available: true, period: '1h' });
    expect(seen.every((q) => q.includes('192.0.2.50:9100'))).toBe(true);
    const cpu = r.body.series.find((s: any) => s.key === 'cpu'); expect(cpu.points.length).toBeGreaterThan(50); expect(cpu.stats.min).toBeLessThanOrEqual(cpu.stats.avg); expect(cpu.stats.avg).toBeLessThanOrEqual(cpu.stats.max);
    expect(cpu.lastSampleAt).toBeTruthy(); expect(cpu.stale).toBe(false);
  });
  it('drops non-finite samples and never invents a value for a silent series', async () => {
    clearSeriesCache(); silent = /node_hwmon_temp/;
    const r = await get(admin, `/infra/${hostId}/series?period=6h`); const temp = r.body.series.find((s: any) => s.key === 'temp');
    expect(temp.points).toEqual([]); expect(temp.stats).toBeNull(); expect(temp.lastSampleAt).toBeNull(); expect(temp.stale).toBe(false);
    expect(r.body.series.find((s: any) => s.key === 'swap').points.every((p: any) => Number.isFinite(p.v))).toBe(true);
    silent = null;
  });
  it('marks a series whose last real sample is old as stale', async () => {
    clearSeriesCache(); lastAgeSec = 1800;
    const r = await get(admin, `/infra/${hostId}/series?period=1h`); expect(r.body.series.find((s: any) => s.key === 'cpu')).toMatchObject({ stale: true }); lastAgeSec = 0;
  });
  it('shares one upstream call between identical requests (cache + in-flight), keyed by period', async () => {
    clearSeriesCache(); const u0 = seriesCounters.upstream;
    await Promise.all([get(admin, `/infra/${hostId}/series?period=24h`), get(admin, `/infra/${hostId}/series?period=24h`), get(admin, `/infra/${hostId}/series?period=24h`)]);
    expect(seriesCounters.upstream - u0).toBe(HOST_SERIES.length);   // one call per metric, not per request
    await get(admin, `/infra/${hostId}/series?period=7d`); expect(seriesCounters.upstream - u0).toBe(2 * HOST_SERIES.length);
  });
  it('compare overlays the previous period shifted onto the current axis', async () => {
    clearSeriesCache(); const r = await get(admin, `/infra/${hostId}/series?period=1h&compare=1`); const cpu = r.body.series.find((s: any) => s.key === 'cpu');
    expect(cpu.compare.length).toBeGreaterThan(50); expect(cpu.compare[0].t).toBeGreaterThanOrEqual(cpu.points[0].t - 60);
  });
  it('containers use cAdvisor series; a stack or a proposal has none; unknown ids and periods are refused', async () => {
    clearSeriesCache(); seen.length = 0;
    const c = await get(admin, `/infra/${encodeURIComponent(ctrId)}/series?period=1h`); expect(c.body.kind).toBe('container'); expect(seen.every((q) => q.includes('name="ctr-s"'))).toBe(true);
    expect((await get(admin, `/infra/${stackId}/series`)).status).toBe(404);
    expect((await get(admin, `/infra/nope/series`)).status).toBe(404);
    expect((await get(admin, `/infra/${hostId}/series?period=2y`)).status).toBe(400);
  });
  it('a restricted account gets nothing, even for a resource she is granted (graphs reveal the whole host)', async () => {
    const r = await get(carla, `/infra/${hostId}/series?period=1h`); expect([401, 403, 404]).toContain(r.status); expect(JSON.stringify(r.body)).not.toMatch(/192\.0\.2\.50|points/);
  });
  it('Prometheus errors are reported, not hidden behind an empty chart; label injection is refused', async () => {
    clearSeriesCache(); failing = true; const r = await get(admin, `/infra/${hostId}/series?period=1h`); failing = false;
    expect(r.body.available).toBe(true); expect(r.body.reason).toMatch(/erreur|Aucune donnée/); expect(r.body.series.every((s: any) => s.points.length === 0)).toBe(true);
    expect(safeLabel('a"} or vector(1) #')).toBeNull(); expect(safeLabel('192.0.2.1:9100')).toBe('192.0.2.1:9100'); expect(safeLabel('ctr-s')).toBe('ctr-s');
    const x = await resourceSeries(HOST_SERIES, 'x"}', '1h', false); expect(x.available).toBe(false);
  });
  it('periods are exactly 1 h / 6 h / 24 h / 7 d / 30 d', () => { expect(Object.keys(PERIODS)).toEqual(['1h', '6h', '24h', '7d', '30d']); });
});
