import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import bcrypt from '../backend/node_modules/bcryptjs/index.js';
import { createApp } from '../backend/src/app.js';
import { runMigrations } from '../backend/src/db/client.js';
import { usersRepo } from '../backend/src/db/repo.js';
import { env } from '../backend/src/config/env.js';
import { causes, groupBy, kindOf, type EntityRow } from '../backend/src/engines/haEntities.js';
import { findIntegration } from '../backend/src/integrations/catalog.js';

const row = (entityId: string, state: string, over: Partial<EntityRow> = {}): EntityRow => ({ entityId, state, area: '', device: '', deviceId: '', restored: false, ...over });
describe('lot 7: classification (pure) — unknown is never a certain failure', () => {
  it('unavailable / unknown / orphan', () => {
    expect(kindOf(row('sensor.a', 'unavailable'))).toBe('unavailable'); expect(kindOf(row('sensor.a', 'unknown'))).toBe('unknown'); expect(kindOf(row('sensor.a', 'unavailable', { restored: true }))).toBe('orphan');
  });
  it('causes carry their degree of certainty; an offline integration is recognised; a mostly-unknown fleet is only "possible"', () => {
    const rows = [...Array.from({ length: 9 }, (_, i) => row(`light.z${i}`, 'unavailable')), row('sensor.k1', 'unknown'), row('sensor.k2', 'unknown'), row('sensor.o', 'unavailable', { restored: true }),
      row('sensor.d1', 'unavailable', { deviceId: 'D' }), row('sensor.d2', 'unavailable', { deviceId: 'D' })];
    const integ = new Map(rows.filter((r) => r.entityId.startsWith('light.')).map((r) => [r.entityId, 'zha'] as const));
    const c = causes(rows, integ, new Map([['zha', 10]]));
    expect(c.find((x) => x.id === 'integration_offline')).toMatchObject({ count: 9, certainty: 'probable' });
    expect(c.find((x) => x.id === 'no_value')).toMatchObject({ count: 2, certainty: 'possible' });
    expect(c.find((x) => x.id === 'orphan')!.count).toBe(1); expect(c.find((x) => x.id === 'device_down')!.count).toBe(2);
  });
  it('groups by key; the share is null when the denominator is not known (never guessed)', () => {
    const g = groupBy([row('light.a', 'unavailable', { area: 'Salon' }), row('light.b', 'unknown', { area: 'Salon' })], (e) => e.area, (k) => k);
    expect(g[0]).toMatchObject({ label: 'Salon', total: 2, unavailable: 1, unknown: 1, share: null });
  });
});

const states = [
  { entity_id: 'light.salon_1', state: 'unavailable', attributes: {} }, { entity_id: 'light.salon_2', state: 'unavailable', attributes: {} }, { entity_id: 'sensor.temp', state: '21', attributes: {} },
  { entity_id: 'sensor.vide', state: 'unknown', attributes: {} }, { entity_id: 'sensor.vieux', state: 'unavailable', attributes: { restored: true } },
];
let templates: string[] = []; let mode: 'ok' | 'down' | 'no_template' | 'unauthorized' = 'ok';
const app = createApp(); const pw = 'fictional-password'; let admin: any;
beforeAll(async () => {
  vi.stubGlobal('fetch', async (input: URL | string, init?: any) => {
    const u = new URL(String(input)); const reply = (status: number, body: unknown) => ({ ok: status < 300, status, json: async () => body, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) });
    if (mode === 'down') throw new Error('fetch failed');
    if (mode === 'unauthorized') return reply(401, { message: '401: Unauthorized' });
    if (u.pathname === '/api/states') return reply(200, states);
    if (u.pathname === '/api/config') return reply(200, { version: '2025.1.0', components: ['zha', 'sensor', 'mqtt'] });
    if (u.pathname === '/api/template') {
      if (mode === 'no_template') return reply(400, 'nope'); const t = JSON.parse(init.body).template as string; templates.push(t);
      if (t.includes('integration_entities(c)')) return reply(200, JSON.stringify([['zha', ['light.salon_1', 'light.salon_2']]]));
      if (t.includes("zigbee2mqtt_")) return reply(200, '12');
      return reply(200, JSON.stringify([['light.salon_1', 'unavailable', 'Salon', 'Lampe', 'D1', false], ['light.salon_2', 'unavailable', 'Salon', 'Lampe', 'D1', false], ['sensor.vide', 'unknown', '', '', '', false], ['sensor.vieux', 'unavailable', '', '', '', true]]));
    }
    return reply(404, {});
  });
  Object.assign(env.homeassistant, { enabled: true, baseUrl: 'http://ha.invalid:8123', token: 'fictional-token' });
  runMigrations(); usersRepo.create('a@h.invalid', bcrypt.hashSync(pw, 4), 'admin', 'a', 'all');
  const r = await request(app).post('/api/auth/login').send({ email: 'a@h.invalid', password: pw }); admin = { cookie: r.headers['set-cookie'][0].split(';')[0] };
}, 60000);
afterAll(() => { env.homeassistant.enabled = false; });
const get = () => request(app).get('/api/home-assistant/entities-health').set('Cookie', admin.cookie);

describe('lot 7: entities-health through the API', () => {
  it('groups by integration, device, domain and zone; read-only templates; nothing invented', async () => {
    const b = (await get()).body;
    expect(b).toMatchObject({ readable: true, enrichment: 'complete', totalEntities: 5, problemEntities: 4, counts: { unavailable: 2, unknown: 1, orphan: 1 } });
    expect(b.byIntegration.find((g: any) => g.key === 'zha')).toMatchObject({ total: 2, share: 1 });
    expect(b.byZone.map((g: any) => g.label)).toContain('Salon'); expect(b.byDevice[0]).toMatchObject({ label: 'Lampe', total: 2 });
    expect(b.byDomain.find((g: any) => g.key === 'light').total).toBe(2); expect(b.notObservable.disabled).toBeTruthy();
    expect(templates.every((t) => !/(call_service|homeassistant\.|\.update\()/.test(t))).toBe(true);
  });
  it('without the template API it still counts, flags the enrichment as absent, and invents no group', async () => {
    mode = 'no_template'; const b = (await get()).body;
    expect(b).toMatchObject({ readable: true, enrichment: 'none', problemEntities: 4 }); expect(b.byZone.map((g: any) => g.key)).toEqual(['—']); mode = 'ok';
  });
  it('an unreachable Home Assistant is "unknown", not zero', async () => {
    mode = 'down'; expect((await get()).body).toMatchObject({ readable: false }); mode = 'ok';
  });
  it('Zigbee2MQTT: the direct HTTP read fails, Home Assistant MQTT tells the bridge state and device count', async () => {
    Object.assign(env.zigbee2mqtt, { enabled: true, baseUrl: 'http://z2m.invalid:8080' });
    states.push({ entity_id: 'binary_sensor.zigbee2mqtt_bridge_connection_state', state: 'on', attributes: {} });
    const r = await findIntegration('zigbee2mqtt')!.test(); expect(r.ok).toBe(true); expect(r.message).toMatch(/en ligne.*12 appareil/);
    states[states.length - 1].state = 'off'; expect((await findIntegration('zigbee2mqtt')!.test()).ok).toBe(false);
  });
});

describe('v2: a precise, non-destructive diagnosis (never "restart" as the first answer)', () => {
  const diag = () => request(app).get('/api/home-assistant/diagnostic').set('Cookie', admin.cookie);
  it('reachable: step by step, counters add up, no restart advice', async () => {
    const b = (await diag()).body;
    expect(b).toMatchObject({ available: true, reachable: true, version: '2025.1.0', verdict: 'ok' });
    expect(b.steps.map((x: any) => x.id)).toEqual(['config', 'api', 'entities', 'enrichment', 'zigbee']);
    expect(b.steps.find((x: any) => x.id === 'entities').detail).toMatch(/\d+ entités lues, 4 sans réponse \(2 indisponibles, 1 inconnues, 1 orphelines probables\)/);
    expect(b.checks.every((c: string) => !/^Redémarrer/i.test(c))).toBe(true);   // verifications first; a restart is never the instruction
  });
  it('unreachable vs refused token are told apart, with verifications first', async () => {
    mode = 'down'; let b = (await diag()).body; expect(b).toMatchObject({ reachable: false, verdict: 'unreachable' }); expect(b.checks.join(' ')).toMatch(/joignable/); expect(b.checks.join(' ')).toMatch(/avant de songer à un redémarrage/);
    mode = 'unauthorized'; b = (await diag()).body; expect(b).toMatchObject({ reachable: false, verdict: 'unauthorized' }); expect(b.steps.find((x: any) => x.id === 'api').detail).toMatch(/refuse le jeton/); mode = 'ok';
  });
});
