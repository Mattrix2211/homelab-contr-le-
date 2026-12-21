import { beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import bcrypt from '../backend/node_modules/bcryptjs/index.js';
import { createApp } from '../backend/src/app.js';
import { db, runMigrations } from '../backend/src/db/client.js';
import { usersRepo } from '../backend/src/db/repo.js';
import { env } from '../backend/src/config/env.js';
import { kumaInstances } from '../backend/src/integrations/uptimeKuma.js';
import { groupEvents, normaliseMessage } from '../backend/src/engines/eventGroups.js';

const ev = (id: string, msg: string, at: string, over: Record<string, unknown> = {}) => ({ id, category: 'alert', severity: 'warning', source: 'docker', message: msg, active: 0, created_at: at, resolved_at: null, ...over });
describe('lot 6: repeated events are grouped (pure)', () => {
  it('same event, different numbers → one group with count, first and last occurrence; an active one makes the group active', () => {
    const g = groupEvents([ev('1', 'Docker injoignable depuis 3 sondages', '2026-12-20T10:00:00Z', { resolved_at: '2026-12-20T10:05:00Z' }), ev('2', 'Docker injoignable depuis 7 sondages', '2026-12-21T09:00:00Z', { active: 1 }), ev('3', 'Autre chose', '2026-12-21T08:00:00Z')]);
    expect(g).toHaveLength(2); expect(g[0]).toMatchObject({ count: 2, activeCount: 1, status: 'active', firstAt: '2026-12-20T10:00:00Z', lastAt: '2026-12-21T09:00:00Z', lastResolvedAt: '2026-12-20T10:05:00Z' });
    expect(normaliseMessage('Conteneur 24d04b3ddbec arrêté après 12 min')).toBe(normaliseMessage('Conteneur 99aabbccdd11 arrêté après 3 min'));
  });
});

const app = createApp(); const pw = 'fictional-password'; let admin: any, viewer: any;
const login = async (e: string) => { const r = await request(app).post('/api/auth/login').send({ email: e, password: pw }); return { cookie: r.headers['set-cookie'][0].split(';')[0] as string, csrf: r.body.csrfToken as string }; };
const sync = (m: 'get' | 'put', p: string, u: any, b?: any) => { const r = (request(app) as any)[m]('/api' + p).set('Cookie', u.cookie).set('x-csrf-token', u.csrf); return b ? r.send(b) : r; };
beforeAll(async () => {
  runMigrations(); usersRepo.create('a@k.invalid', bcrypt.hashSync(pw, 4), 'admin', 'a', 'all'); usersRepo.create('v@k.invalid', bcrypt.hashSync(pw, 4), 'viewer', 'v', 'restricted');
  admin = await login('a@k.invalid'); viewer = await login('v@k.invalid');
}, 60000);

describe('lot 6: two Uptime Kuma instances configured from the UI', () => {
  it('the catalog offers one entry per instance, with a selectable vantage point', async () => {
    const r = await sync('get', '/integrations', admin); expect(r.status).toBe(200);
    const ids = (r.body.integrations ?? r.body).map((i: any) => i.id); expect(ids).toEqual(expect.arrayContaining(['uptimeKuma', 'uptimeKuma2']));
  });
  it('saving the second instance (URL, key, label, independent) makes it a probe source, next to the first, without environment variables', async () => {
    const save = (id: string, config: any, key: string) => sync('put', `/integrations/${id}`, admin, { enabled: true, config, secrets: { apiKey: key } });
    expect((await save('uptimeKuma', { baseUrl: 'http://kuma-a.invalid:3002', label: 'Kuma Docker', vantage: 'internal' }, 'key-a')).status).toBe(200);
    expect((await save('uptimeKuma2', { baseUrl: 'http://kuma-b.invalid:3001', label: 'Kuma HAOS', vantage: 'independent' }, 'key-b')).status).toBe(200);
    expect(kumaInstances().map((i) => [i.id, i.label, i.vantage])).toEqual([['default', 'Kuma Docker', 'internal'], ['kuma2', 'Kuma HAOS', 'independent']]);
  });
  it('the key and the address of an instance never come back to the browser', async () => {
    expect(JSON.stringify((await sync('get', '/integrations', admin)).body)).not.toMatch(/key-a|key-b/);
  });
  it('restricted accounts cannot read grouped events; full-technical accounts can', async () => {
    expect((await sync('get', '/events/grouped', viewer)).status).toBe(403);
    expect((await sync('get', '/events/grouped', admin)).status).toBe(200);
  });
});
