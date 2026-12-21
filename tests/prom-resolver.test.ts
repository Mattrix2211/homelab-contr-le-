import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import bcrypt from '../backend/node_modules/bcryptjs/index.js';
import { createApp } from '../backend/src/app.js';
import { db, runMigrations } from '../backend/src/db/client.js';
import { env } from '../backend/src/config/env.js';
import { usersRepo } from '../backend/src/db/repo.js';
import { createManualNode } from '../backend/src/engines/infra.js';
import { promInstanceFor } from '../backend/src/integrations/prometheus.js';
import { currentPromView, refreshPromView, resetPromViewForTests } from '../backend/src/engines/promResolver.js';

// B3-05e / lot 2 — fictitious Prometheus (stubbed fetch, nothing leaves the process). Custom job names and a relabelled instance on purpose.
let mode: 'ok' | 'down' = 'ok'; const queries: string[] = [];
const target = (job: string, instance: string, address: string, health = 'up') =>
  ({ labels: { job, instance }, discoveredLabels: { __address__: address }, scrapeUrl: `http://${address}/metrics?secret=never-returned`, health, lastScrape: new Date().toISOString(), scrapeInterval: '15s', lastError: '' });
const TARGETS = [
  target('node-alpha', '10.1.0.2:9100', '10.1.0.2:9100'),
  target('node-beta', 'beta-friendly-name', '10.1.0.3:9100'),                 // relabelled instance: only the scraped address says whose it is
  target('node-gamma', '10.1.0.4:9100', '10.1.0.4:9100', 'down'),
  target('exporter-pve', '10.1.0.2:9221', '10.1.0.2:9221'),
  target('node-lxc', 'lxc-friendly', '10.1.0.8:9100'),
];
const app = createApp(); const pw = 'fictional-password';
const mk = (e: string, role: any, scope: any) => usersRepo.create(e, bcrypt.hashSync(pw, 4), role, e.split('@')[0], scope);
let admin: { cookie: string; csrf: string }, viewer: { cookie: string; csrf: string };
let alpha = '', beta = '', gamma = '', orphan = '';
const login = async (e: string) => { const r = await request(app).post('/api/auth/login').send({ email: e, password: pw }); return { cookie: r.headers['set-cookie'][0].split(';')[0] as string, csrf: r.body.csrfToken as string }; };
const get = (p: string, u = admin) => request(app).get('/api' + p).set('Cookie', u.cookie);
const put = (p: string, b: unknown, u = admin) => request(app).put('/api' + p).set('Cookie', u.cookie).set('x-csrf-token', u.csrf).send(b as object);
const del = (p: string, u = admin) => request(app).delete('/api' + p).set('Cookie', u.cookie).set('x-csrf-token', u.csrf);
const view = async () => (await get('/infra/prometheus/targets')).body;

beforeAll(async () => {
  vi.stubGlobal('fetch', async (input: URL | string) => {
    const u = new URL(String(input)); const reply = (status: number, body: unknown) => ({ ok: status < 300, status, json: async () => body });
    if (mode === 'down') return reply(503, {});
    if (u.pathname === '/api/v1/query_range' || u.pathname === '/api/v1/query') queries.push(u.searchParams.get('query') ?? '');
    if (u.pathname === '/api/v1/targets') return reply(200, { status: 'success', data: { activeTargets: TARGETS } });
    return reply(200, { status: 'success', data: { result: [] } });
  });
  env.prometheus.enabled = true; env.prometheus.baseUrl = 'http://prometheus.invalid:9090';
  runMigrations(); mk('a@p.invalid', 'admin', 'all'); mk('v@p.invalid', 'viewer', 'all');
  alpha = createManualNode({ type: 'host', kind: 'standalone', name: 'Alpha', address: '10.1.0.2' });
  beta = createManualNode({ type: 'host', kind: 'standalone', name: 'Beta', address: '10.1.0.3' });
  gamma = createManualNode({ type: 'host', kind: 'standalone', name: 'Gamma', address: '10.1.0.4', expected: 'stopped' });
  orphan = createManualNode({ type: 'host', kind: 'standalone', name: 'Delta', address: '10.1.0.99' });
  admin = await login('a@p.invalid'); viewer = await login('v@p.invalid');
});
afterAll(() => { db.prepare('DELETE FROM prom_target_map').run(); resetPromViewForTests(); });

describe('lot 2: Prometheus targets are discovered, not guessed', () => {
  it('migration 032 creates the association table', () => {
    expect((db.prepare('PRAGMA table_info(prom_target_map)').all() as any[]).map((c) => c.name)).toEqual(expect.arrayContaining(['resource_id', 'instance', 'created_by', 'created_at']));
  });
  it('matches by scraped address, including a relabelled instance, and distinguishes every state', async () => {
    const v = await view(); const by = (id: string) => v.resources.find((r: any) => r.id === id);
    expect(v.readable).toBe(true);
    expect(by(alpha)).toMatchObject({ status: 'automatic', instance: '10.1.0.2:9100', targetState: 'collecting' });
    expect(by(beta)).toMatchObject({ status: 'automatic', instance: 'beta-friendly-name', targetState: 'collecting' });
    expect(by(gamma)).toMatchObject({ status: 'automatic', targetState: 'voluntary_stop' });   // target down AND declared stopped: not a failure
    expect(by(orphan)).toMatchObject({ status: 'none', targetState: 'unresolved', instance: null });
    expect(by(alpha).siblings.map((s: any) => s.job)).toEqual(['exporter-pve']);                // other exporters are informative, never its machine metrics
  });
  it('never returns a scrape URL (it can carry credentials)', async () => {
    expect(JSON.stringify(await view())).not.toContain('never-returned');
  });
  it('queries use the RESOLVED instance label', async () => {
    await refreshPromView(true);
    expect(promInstanceFor({ id: beta, ip: '10.1.0.3' })).toBe('beta-friendly-name');
    expect(promInstanceFor({ id: orphan, ip: '10.1.0.99' })).toBe('10.1.0.99:9100');   // last resort only
  });
  it('an unreadable Prometheus is reported as unknown, never as "no target"', async () => {
    mode = 'down';
    const v = await view();
    expect(v.readable).toBe(false);
    for (const r of v.resources) expect(r.targetState).toBe('unreadable');
    expect(currentPromView().readable).toBe(false);
    mode = 'ok'; await refreshPromView(true);
  });
  it('association: validated against the live list, administrators only, reversible, audited', async () => {
    expect((await put(`/infra/prometheus/associations/${orphan}`, { instance: 'ghost:9100' })).status).toBe(404);
    expect((await put(`/infra/prometheus/associations/${orphan}`, { instance: 'beta-friendly-name' }, viewer)).status).toBe(403);
    expect((await put(`/infra/prometheus/associations/${orphan}`, { instance: 'beta-friendly-name' })).status).toBe(200);
    const r = (await view()).resources.find((x: any) => x.id === orphan);
    expect(r).toMatchObject({ status: 'confirmed', instance: 'beta-friendly-name' });
    expect((db.prepare("SELECT COUNT(*) n FROM audit_log WHERE action = 'infra.prometheus.associate'").get() as any).n).toBeGreaterThan(0);
    expect((await del(`/infra/prometheus/associations/${orphan}`)).status).toBe(200);
    expect((await view()).resources.find((x: any) => x.id === orphan).status).toBe('none');
    expect((await del(`/infra/prometheus/associations/${orphan}`)).status).toBe(404);
  });
  it('refuses to confirm while Prometheus cannot be read', async () => {
    mode = 'down';
    expect((await put(`/infra/prometheus/associations/${orphan}`, { instance: 'beta-friendly-name' })).status).toBe(503);
    mode = 'ok'; await refreshPromView(true);
  });
});

describe('lot 2: histories follow the resolved instance', () => {
  it('an LXC without any manual label gets its history from the instance Prometheus really scrapes; one with no target gets an explicit, actionable error', async () => {
    const lxc = createManualNode({ type: 'device', kind: 'lxc', name: 'Conteneur fictif', address: '10.1.0.8' });
    const none = createManualNode({ type: 'device', kind: 'lxc', name: 'Conteneur sans cible', address: '10.1.0.77' });
    queries.length = 0; const ok = await get(`/infra/${encodeURIComponent(lxc)}/series?period=24h`);
    expect(ok.status).toBe(200); expect(queries.some((q) => q.includes('lxc-friendly'))).toBe(true); expect(queries.some((q) => q.includes('10.1.0.8:9100'))).toBe(false);
    const ko = await get(`/infra/${encodeURIComponent(none)}/series?period=24h`);
    expect(ko.status).toBe(404); expect(ko.body.error).toBe('no_prometheus_target');
  });
});
