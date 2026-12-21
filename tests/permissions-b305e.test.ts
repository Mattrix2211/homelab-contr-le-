import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import bcrypt from '../backend/node_modules/bcryptjs/index.js';
import { createApp } from '../backend/src/app.js';
import { runMigrations } from '../backend/src/db/client.js';
import { usersRepo, grantsRepo } from '../backend/src/db/repo.js';
import { createManualNode } from '../backend/src/engines/infra.js';

// B3-05e v2: a restricted account (Carla) sees ONLY what she is granted — through every new surface of the lot (topology, sources, histories, capacity, lifecycle, merges, grouped events, HA, Kuma).
const app = createApp(); const pw = 'fictional-password';
const mk = (e: string, role: any, scope: any) => usersRepo.create(e, bcrypt.hashSync(pw, 4), role, e.split('@')[0], scope);
const login = async (e: string) => { const r = await request(app).post('/api/auth/login').send({ email: e, password: pw }); return { cookie: r.headers['set-cookie'][0].split(';')[0], csrf: r.body.csrfToken as string }; };
let carla: { cookie: string; csrf: string }, admin: { cookie: string; csrf: string }, carlaId: string, mine: string, secret: string;
const get = (w: { cookie: string }, p: string) => request(app).get('/api' + p).set('Cookie', w.cookie);
beforeAll(async () => {
  delete process.env.LEGACY_REGISTRY_SEED; runMigrations(); mk('a@p.invalid', 'admin', 'all'); carlaId = mk('carla@p.invalid', 'viewer', 'restricted');
  mine = createManualNode({ type: 'service', kind: 'container', name: 'carla-service', meta: { containerNames: ['carla-service'] } });
  secret = createManualNode({ type: 'host', kind: 'standalone', name: 'serveur-secret', address: '192.0.2.99', meta: { promInstance: '192.0.2.99:9100' } });
  grantsRepo.replaceForUser(carlaId, [{ resourceType: 'service', resourceId: mine, level: 'view' }]);
  admin = await login('a@p.invalid'); carla = await login('carla@p.invalid');
});

describe('Carla: nothing leaks through the new surfaces', () => {
  it('topology: only her resource, without discovery identity or supervision sources', async () => {
    const b = (await get(carla, '/infra')).body; expect(b.nodes.map((n: any) => n.id)).toEqual([mine]);
    expect(b.nodes[0].sources).toBeUndefined(); expect(b.nodes[0].externalRef).toBeNull(); expect(JSON.stringify(b)).not.toMatch(/serveur-secret|192\.0\.2\.99/);
  });
  it('administrator sees sources and everything', async () => {
    const b = (await get(admin, '/infra')).body; expect(b.nodes.length).toBeGreaterThanOrEqual(2); expect(b.nodes.every((n: any) => Array.isArray(n.sources))).toBe(true);
  });
  it('histories, capacity, lifecycle, targets, merges, grouped events, HA diagnostic, Kuma: closed to her', async () => {
    for (const p of [`/infra/${encodeURIComponent(secret)}/series?period=1h`, '/capacity', '/infra/lifecycle', '/infra/prometheus/targets', '/infra/merges', '/events/grouped', '/home-assistant/diagnostic', '/home-assistant/entities-health', '/uptime-kuma/status', '/metrics/hosts']) {
      const r = await get(carla, p); expect([401, 403, 404], `${p} -> ${r.status}`).toContain(r.status);
    }
  });
  it('search never reveals a resource she has no grant on', async () => {
    const r = await get(carla, '/search?q=serveur-secret'); expect(JSON.stringify(r.body)).not.toMatch(/serveur-secret|192\.0\.2\.99/);
  });
  it('a grant revoked during her session takes effect on the next request', async () => {
    expect((await get(carla, '/infra')).body.nodes).toHaveLength(1);
    grantsRepo.replaceForUser(carlaId, []);
    expect((await get(carla, '/infra')).body.nodes).toHaveLength(0);
    grantsRepo.replaceForUser(carlaId, [{ resourceType: 'service', resourceId: mine, level: 'view' }]);
  });
  it('write surfaces of the lot are administrator-only', async () => {
    for (const [m, p] of [['put', '/infra/prometheus/associations/' + mine], ['post', '/infra/lifecycle/apply'], ['put', '/infra/lifecycle/rule'], ['put', '/infra/supervision/resume-rule']] as const) {
      const r = await (request(app) as any)[m]('/api' + p).set('Cookie', carla.cookie).set('x-csrf-token', carla.csrf).send({}); expect([401, 403, 404], `${m} ${p} -> ${r.status}`).toContain(r.status);
    }
  });
});
