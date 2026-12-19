import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import bcrypt from '../backend/node_modules/bcryptjs/index.js';

// Permission « voir les alertes des ressources autorisées » : désactivée par défaut, jamais d'alertes globales pour un compte restreint,
// texte reconstruit côté serveur (jamais le message stocké), tri critique d'abord, effet immédiat d'un changement de droits.
const mkHost = (id: string, name: string) => ({ id, name, role: 'r', ip: '192.0.2.1', kind: 'proxmox', status: 'online', state: 'operational', cpuPercent: 1, ramPercent: 1, uptimeSeconds: 1, lastSeenAt: '2026-01-01T00:00:00Z', timestamps: { collectedAt: '2026-01-01T00:00:00Z' } });
const snap: any = { generatedAt: '2026-01-01T00:00:00Z', hosts: [mkHost('atlas', 'Atlas'), mkHost('boree', 'Borée')], services: [], containers: [] };
vi.mock('../backend/src/engines/monitoring.js', async (orig) => ({ ...(await orig<any>()), getSnapshot: () => snap, refreshSnapshot: vi.fn() }));
import { createApp } from '../backend/src/app.js';
import { runMigrations, db } from '../backend/src/db/client.js';
import { usersRepo, eventsRepo } from '../backend/src/db/repo.js';

const app = createApp(); const pw = 'fictional-password';
type Who = { cookie: string; csrf: string; body: any };
const mk = (e: string, role: any, scope: any) => usersRepo.create(e, bcrypt.hashSync(pw, 4), role, e.split('@')[0], scope);
const login = async (e: string): Promise<Who> => { const r = await request(app).post('/api/auth/login').send({ email: e, password: pw }); return { cookie: r.headers['set-cookie'][0].split(';')[0], csrf: r.body.csrfToken, body: r.body }; };
const get = (w: Who, p: string) => request(app).get('/api' + p).set('Cookie', w.cookie);
const put = (w: Who, p: string, b: unknown) => request(app).put('/api' + p).set('Cookie', w.cookie).set('x-csrf-token', w.csrf).send(b as object);
let admin: Who, carla: Who, carlaId: string, nobody: Who;
const grant = (alertsView?: boolean, hosts = ['atlas']) => put(admin, `/config/users/${carlaId}/scope`, { techScope: 'restricted', grants: hosts.map((h) => ({ resourceType: 'host', resourceId: h, level: 'view' })), ...(alertsView === undefined ? {} : { alertsView }) });

beforeAll(async () => {
  runMigrations();
  mk('admin@pa.invalid', 'admin', 'all'); carlaId = mk('carla@pa.invalid', 'viewer', 'restricted'); mk('nul@pa.invalid', 'viewer', 'restricted');
  admin = await login('admin@pa.invalid'); nobody = await login('nul@pa.invalid');
  eventsRepo.record({ category: 'alert', severity: 'warning', source: 'host:atlas', message: 'Atlas lent ; dépend de BOREE-SECRET', metadata: null, active: 1 } as any);
  eventsRepo.record({ category: 'alert', severity: 'critical', source: 'host:atlas', message: 'Atlas HS (cause: BOREE-SECRET)', metadata: null, active: 1 } as any);
  eventsRepo.record({ category: 'alert', severity: 'critical', source: 'host:boree', message: 'Borée HS BOREE-SECRET', metadata: null, active: 1 } as any);
  expect((await grant()).status).toBe(200); carla = await login('carla@pa.invalid');
}, 60000);

describe('migration 027', () => { it('adds users.alerts_view, default 0', () => { const c = (db.prepare("PRAGMA table_info(users)").all() as any[]).find((x) => x.name === 'alerts_view'); expect(c).toBeTruthy(); expect(c.dflt_value).toBe('0'); }); });

describe('permission off by default', () => {
  it('no alert, no counter source, and techAccess/alertsView flags are exposed', async () => {
    expect((await get(carla, '/events/alerts')).body.alerts).toEqual([]);
    expect((await get(carla, '/events?limit=50')).body.events).toEqual([]);
    const me = (await get(carla, '/auth/me')).body.user; expect(me.techAccess).toBe(true); expect(me.alertsView).toBe(false);
  });
  it('an account with no grant has no technical access at all', async () => {
    const me = (await get(nobody, '/auth/me')).body.user; expect(me.techAccess).toBe(false);
    expect((await get(nobody, '/hosts')).body.hosts).toEqual([]);
  });
  it('the admin keeps the whole stream, critical first', async () => {
    const a = (await get(admin, '/events/alerts')).body.alerts; expect(a).toHaveLength(3); expect(a[0].severity).toBe('critical'); expect(a[a.length - 1].severity).toBe('warning');
  });
});

describe('permission on', () => {
  it('only granted resources, neutral text, never the stored message, critical first', async () => {
    expect((await grant(true)).status).toBe(200);
    const r = await get(carla, '/events/alerts'); const a = r.body.alerts;
    expect(a).toHaveLength(2); expect(a[0].severity).toBe('critical'); expect(a[1].severity).toBe('warning');
    expect(a.map((x: any) => x.message)).toEqual(['Atlas : état critique', 'Atlas : avertissement']);
    const all = JSON.stringify((await get(carla, '/events?limit=50')).body) + JSON.stringify(r.body); expect(all).not.toMatch(/BOREE|Borée/i);
    expect((await get(carla, '/auth/me')).body.user.alertsView).toBe(true);
  });
  it('is revoked immediately, mid-session, when the flag or the grant goes away', async () => {
    expect((await grant(false)).status).toBe(200); expect((await get(carla, '/events/alerts')).body.alerts).toEqual([]);
    expect((await grant(true, ['boree'])).status).toBe(200); expect(JSON.stringify((await get(carla, '/events/alerts')).body)).not.toMatch(/Atlas/);
  });
  it('is dropped when the account becomes full scope or loses every grant', async () => {
    expect((await put(admin, `/config/users/${carlaId}/scope`, { techScope: 'restricted', grants: [], alertsView: true })).status).toBe(200);
    expect((await get(carla, '/events/alerts')).body.alerts).toEqual([]);
  });
  it('a viewer cannot grant herself the permission', async () => { expect([401, 403]).toContain((await put(carla, `/config/users/${carlaId}/scope`, { techScope: 'restricted', grants: [], alertsView: true })).status); });
});
afterAll(() => undefined);
