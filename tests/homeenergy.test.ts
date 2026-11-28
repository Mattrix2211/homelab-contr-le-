import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import bcrypt from '../backend/node_modules/bcryptjs/index.js';
// SIMULATOR of Home Assistant (scripts/demo/fake-ha.mjs): passing here does NOT qualify the integration on a real Home Assistant.
import { createFakeHa, listen } from '../scripts/demo/fake-ha.mjs';
import { createApp } from '../backend/src/app.js';
import { runMigrations, db } from '../backend/src/db/client.js';
import { usersRepo } from '../backend/src/db/repo.js';
import { env } from '../backend/src/config/env.js';
import { addMember, createHousehold, setMemberLevel, setModuleEnabled } from '../backend/src/engines/households.js';
import * as home from '../backend/src/engines/home.js';
import { MODULES } from '../backend/src/config/modules.js';

const fake = createFakeHa();
const app = createApp();
const pw = 'fictional-password';
const mk = (e: string, role: any = 'viewer') => usersRepo.create(e, bcrypt.hashSync(pw, 4), role, e, 'all');
let hid: string; let aliceId: string; let bobId: string;
const ses: Record<string, { cookie: string; csrf: string }> = {};
const login = async (email: string) => {
  const r = await request(app).post('/api/auth/login').send({ email, password: pw });
  return { cookie: r.headers['set-cookie'][0].split(';')[0], csrf: r.body.csrfToken };
};
const as = (n: string, h?: () => string) => {
  const set = (r: request.Test) => r.set('Cookie', ses[n].cookie).set('x-csrf-token', ses[n].csrf);
  const p = (x: string) => `/api/home/${h ? h() : hid}${x}`;
  return {
    get: (x: string) => set(request(app).get(p(x))),
    post: (x: string, b?: unknown) => set(request(app).post(p(x))).send(b ?? {}),
    put: (x: string, b?: unknown) => set(request(app).put(p(x))).send(b ?? {}),
    del: (x: string) => set(request(app).delete(p(x))),
  };
};
const alice = () => as('alice');
const sel = (entityId: string, label: string, kind: string, room = '', commandable = false) => ({ entityId, label, room, kind, commandable });
const SELECTION = [
  sel('sensor.salon_temperature', 'Température', 'temperature', 'Salon'),
  sel('sensor.salon_humidite', 'Humidité', 'humidity', 'Salon'),
  sel('sensor.chambre_temperature', 'Température', 'temperature', 'Chambre'),
  sel('sensor.cave_temperature', 'Température', 'temperature', 'Cave'),
  sel('sensor.compteur_puissance', 'Puissance', 'power', 'Compteur'),
  sel('sensor.compteur_energie_jour', 'Énergie du jour', 'energy', 'Compteur'),
  sel('light.salon', 'Lumière', 'light', 'Salon', true),
  sel('light.chambre', 'Lumière', 'light', 'Chambre', false), // shown, NOT commandable
  sel('switch.prise_cafetiere', 'Cafetière', 'switch', 'Cuisine', true),
  sel('cover.volet_salon', 'Volet', 'cover', 'Salon', true),
  sel('scene.soiree', 'Soirée', 'scene', 'Salon', true),
  sel('climate.thermostat_salon', 'Thermostat', 'climate', 'Salon', true),
];
const auditCount = (action: string, result?: string) =>
  (db.prepare(`SELECT COUNT(*) n FROM audit_log WHERE action = ? ${result ? 'AND result = ?' : ''}`).get(...(result ? [action, result] : [action])) as any).n as number;
const haState = (id: string) => fake.state.entities.get(id)!;

beforeAll(async () => {
  vi.unstubAllGlobals(); runMigrations();
  MODULES.find((m) => m.id === 'home')!.implemented = true;
  env.homeassistant.enabled = true; env.homeassistant.baseUrl = await listen(fake.server); env.homeassistant.token = fake.token;
  mk('root@home.invalid', 'admin'); aliceId = mk('alice@home.invalid'); bobId = mk('bob@home.invalid'); mk('eve@home.invalid', 'admin');
  hid = createHousehold('H', aliceId); addMember(hid, bobId, 'member'); setModuleEnabled(hid, 'home', true);
  for (const n of ['root', 'alice', 'bob', 'eve']) ses[n] = await login(`${n}@home.invalid`);
});
afterAll(() => { fake.server.close(); });

describe('access control', () => {
  it('members need a level on the home module; technical admins and outsiders get nothing', async () => {
    expect((await alice().get('/entities')).status).toBe(200);
    expect((await as('eve').get('/entities')).status).toBe(404);
    expect((await as('root').get('/dashboard')).status).toBe(404);
    expect((await as('root').post('/command', { entityId: 'light.salon', command: 'turn_on' })).status).toBe(404);
    setMemberLevel(hid, bobId, 'home', 'read');
    expect((await as('bob').get('/entities')).status).toBe(200);
    for (const r of [await as('bob').put('/entities', { entities: [] }), await as('bob').post('/command', { entityId: 'light.salon', command: 'turn_on' }), await as('bob').get('/discover'),
      await as('bob').put('/energy/settings', { powerEntity: null, energyEntity: null, tariff: { priceKwh: 0.2, offpeak: null } }), await as('bob').post('/alerts/rules', { entityId: 'sensor.salon_temperature', op: 'lt', threshold: 12 })]) {
      expect(r.status).toBe(403); expect(r.body.error).toBe('read_only');
    }
    setMemberLevel(hid, bobId, 'home', 'none');
    expect((await as('bob').get('/entities')).status).toBe(404);
    setMemberLevel(hid, bobId, 'home', 'write');
  });
  it('only one household may bind the single Home Assistant', async () => {
    const other = createHousehold('Autre', mk('zed@home.invalid'));
    const z = await login('zed@home.invalid');
    const res = await request(app).put(`/api/households/${other}/modules/home`).set('Cookie', z.cookie).set('x-csrf-token', z.csrf).send({ enabled: true });
    expect(res.status).toBe(409); expect(res.body.error).toBe('home_engine_in_use');
  });
});

describe('entity selection', () => {
  it('discovers entities, suggests kinds and rooms, and never offers scripts or locks', async () => {
    const list = (await alice().get('/discover')).body.entities as any[];
    const by = (id: string) => list.find((e) => e.entityId === id);
    expect(by('sensor.salon_temperature')).toMatchObject({ kind: 'temperature', room: 'Salon', unit: '°C', commandable: false, selected: false });
    expect(by('climate.thermostat_salon')).toMatchObject({ kind: 'climate', commandable: true });
    expect(by('sensor.compteur_energie_jour').kind).toBe('energy');
    expect(by('script.redemarrer_tout')).toBeUndefined();
    expect(by('lock.porte_entree')).toBeUndefined();
  });
  it('rejects inconsistent or dangerous selections', async () => {
    const bad = async (e: any) => (await alice().put('/entities', { entities: [e] })).status;
    expect(await bad(sel('lock.porte_entree', 'Serrure', 'switch', '', true))).toBe(400);
    expect(await bad(sel('script.redemarrer_tout', 'Script', 'switch', '', true))).toBe(400);
    expect(await bad(sel('sensor.salon_temperature', 'T', 'light'))).toBe(400); // kind does not match the domain
    expect(await bad(sel('sensor.salon_temperature', 'T', 'temperature', '', true))).toBe(400); // sensors cannot be commanded
    expect(await bad(sel('Light.Salon', 'x', 'light'))).toBe(400);
    expect((await alice().put('/entities', { entities: [SELECTION[0], SELECTION[0]] })).status).toBe(400); // duplicate
  });
  it('saves the selection and the allowlist (audited)', async () => {
    const before = auditCount('home.entities.update');
    const r = await alice().put('/entities', { entities: SELECTION });
    expect(r.status).toBe(200);
    const saved = (await as('bob').get('/entities')).body.entities as any[];
    expect(saved).toHaveLength(SELECTION.length);
    expect(saved.find((e) => e.entityId === 'light.chambre').commandable).toBe(false);
    expect(auditCount('home.entities.update')).toBe(before + 1);
  });
});

describe('commands: closed allowlist', () => {
  const cmd = (b: any) => alice().post('/command', b);
  it('commands an allowlisted light and audits it', async () => {
    const before = auditCount('home.command', 'success');
    expect((await cmd({ entityId: 'light.salon', command: 'turn_off' })).status).toBe(200);
    expect(haState('light.salon').state).toBe('off');
    expect((await cmd({ entityId: 'light.salon', command: 'toggle' })).status).toBe(200);
    expect(haState('light.salon').state).toBe('on');
    expect((await cmd({ entityId: 'switch.prise_cafetiere', command: 'turn_on' })).status).toBe(200);
    expect((await cmd({ entityId: 'cover.volet_salon', command: 'close' })).status).toBe(200);
    expect(haState('cover.volet_salon').state).toBe('closed');
    expect((await cmd({ entityId: 'scene.soiree', command: 'activate' })).status).toBe(200);
    expect(auditCount('home.command', 'success')).toBe(before + 5);
    expect((await as('bob').post('/command', { entityId: 'light.salon', command: 'turn_off' })).status).toBe(200); // writer
  });
  it('refuses entities that are not selected or not commandable (403, audited, nothing sent to Home Assistant)', async () => {
    const calls = fake.state.calls.length;
    const denied = auditCount('home.command', 'denied');
    for (const entityId of ['light.chambre', 'light.cuisine', 'lock.porte_entree', 'script.redemarrer_tout', 'sensor.salon_temperature', 'input_boolean.mode_absent']) {
      const r = await cmd({ entityId, command: 'turn_on' });
      expect(r.status).toBe(403); expect(r.body.error).toBe('entity_not_allowed');
    }
    expect(fake.state.calls.length).toBe(calls);
    expect(auditCount('home.command', 'denied')).toBe(denied + 6);
  });
  it('refuses services outside the closed set, even on an allowlisted entity', async () => {
    const calls = fake.state.calls.length;
    expect((await cmd({ entityId: 'cover.volet_salon', command: 'turn_on' })).status).toBe(403);
    expect((await cmd({ entityId: 'light.salon', command: 'open' })).status).toBe(403);
    expect((await cmd({ entityId: 'scene.soiree', command: 'toggle' })).status).toBe(403);
    expect((await cmd({ entityId: 'climate.thermostat_salon', command: 'turn_off' })).status).toBe(403);
    expect((await cmd({ entityId: 'light.salon', command: 'unlock' })).status).toBe(400); // not even a known command
    expect((await cmd({ entityId: 'light.salon', command: 'turn_on', domain: 'lock' })).status).toBe(200); // extra fields are ignored, never forwarded
    expect(fake.state.calls.slice(calls).map((c: any) => `${c.domain}.${c.service}`)).toEqual(['light.turn_on']);
  });
  it('keeps thermostat setpoints within 5-30 °C', async () => {
    const t = (temperature?: number) => cmd({ entityId: 'climate.thermostat_salon', command: 'set_temperature', temperature });
    for (const v of [4.9, 30.5, 99, -3]) { const r = await t(v); expect(r.status).toBe(403); expect(r.body.error).toBe('setpoint_out_of_range'); }
    expect((await t()).status).toBe(400);
    expect((await cmd({ entityId: 'climate.thermostat_salon', command: 'set_temperature', temperature: '21' })).status).toBe(400);
    expect((await t(21.5)).status).toBe(200);
    expect(haState('climate.thermostat_salon').attributes.temperature).toBe(21.5);
    expect(home.resolveCommand('climate.thermostat_salon', 'set_temperature', 5).data).toMatchObject({ temperature: 5 });
    expect(() => home.resolveCommand('script.x', 'turn_on')).toThrow('command_not_allowed');
  });
  it('reports a Home Assistant refusal as an audited error, not a success', async () => {
    fake.set('climate.thermostat_salon', 'heat', { min_temp: 16 }); // simulator now refuses 15 although Master Dashboard allows it
    const err = auditCount('home.command', 'error');
    expect((await cmd({ entityId: 'climate.thermostat_salon', command: 'set_temperature', temperature: 15 })).status).toBe(502);
    expect(auditCount('home.command', 'error')).toBe(err + 1);
    fake.set('climate.thermostat_salon', 'heat', { min_temp: 7 });
  });
});

describe('dashboard honesty', () => {
  it('groups by room, shows live values and never invents unavailable, stale or missing ones', async () => {
    haState('sensor.chambre_temperature').last_updated = new Date(Date.now() - 20 * 3600_000).toISOString();
    const withMissing = [...SELECTION, sel('sensor.disparu_temperature', 'Disparu', 'temperature', 'Garage')];
    await alice().put('/entities', { entities: withMissing });
    const d = (await alice().get('/dashboard')).body;
    const rooms = d.rooms.map((r: any) => r.room);
    expect(rooms).toEqual([...rooms].sort((a: string, b: string) => a.localeCompare(b, 'fr'))); // sorted
    const ent = (id: string) => d.rooms.flatMap((r: any) => r.entities).find((e: any) => e.entityId === id);
    expect(ent('sensor.salon_temperature')).toMatchObject({ status: 'ok', value: 20.4, unit: '°C' });
    expect(ent('sensor.cave_temperature')).toMatchObject({ status: 'unavailable', value: null, state: null });
    expect(ent('sensor.chambre_temperature').status).toBe('stale');
    expect(ent('sensor.disparu_temperature')).toMatchObject({ status: 'missing', value: null });
    expect(ent('climate.thermostat_salon')).toMatchObject({ status: 'ok', target: 21.5, current: 20.4, minTemp: 7 });
    expect(ent('cover.volet_salon').position).toBe(0);
    await alice().put('/entities', { entities: SELECTION });
  });
});

describe('alerts', () => {
  it('stores threshold rules for selected sensors only and evaluates current breaches', async () => {
    expect((await alice().post('/alerts/rules', { entityId: 'light.salon', op: 'gt', threshold: 1 })).status).toBe(400); // not a sensor
    expect((await alice().post('/alerts/rules', { entityId: 'sensor.cpu_temp_nas', op: 'gt', threshold: 80 })).status).toBe(400); // not selected
    const cold = (await alice().post('/alerts/rules', { entityId: 'sensor.chambre_temperature', op: 'lt', threshold: 19 })).body.id;
    await alice().post('/alerts/rules', { entityId: 'sensor.compteur_puissance', op: 'gt', threshold: 3000 });
    await alice().post('/alerts/rules', { entityId: 'sensor.salon_humidite', op: 'gt', threshold: 70 });
    await alice().post('/alerts/rules', { entityId: 'sensor.cave_temperature', op: 'lt', threshold: 12 }); // unavailable: never a breach
    expect((await alice().get('/alerts/rules')).body.rules).toHaveLength(4);
    expect((await alice().get('/alerts')).body.breaches).toEqual([expect.objectContaining({ entityId: 'sensor.chambre_temperature', value: 18.2, unit: '°C', op: 'lt', threshold: 19 })]);
    fake.set('sensor.compteur_puissance', 4200);
    home.clearHomeCaches();
    expect((await home.evaluateHomeAlerts(hid)).map((b) => b.entityId).sort()).toEqual(['sensor.chambre_temperature', 'sensor.compteur_puissance']);
    expect((await alice().put(`/alerts/rules/${cold}`, { enabled: false })).status).toBe(200);
    expect((await alice().get('/alerts')).body.breaches.map((b: any) => b.entityId)).toEqual(['sensor.compteur_puissance']);
    expect((await alice().get('/dashboard')).body.alerts).toHaveLength(1);
    expect((await alice().del(`/alerts/rules/${cold}`)).status).toBe(200);
    expect((await alice().del(`/alerts/rules/${cold}`)).status).toBe(404);
    fake.set('sensor.compteur_puissance', 640);
    home.clearHomeCaches();
  });
  it('evaluateRules is pure: thresholds are strict, disabled and non numeric states are ignored', () => {
    const st = (state: string) => ({ entity_id: 'sensor.x', state, attributes: { unit_of_measurement: 'W' } });
    const rule = (op: 'lt' | 'gt', threshold: number, enabled = true) => ({ id: 'r', entityId: 'sensor.x', op, threshold, enabled });
    const ev = (r: any, state: string) => home.evaluateRules([r], () => 'X', new Map([['sensor.x', st(state)]]));
    expect(ev(rule('gt', 3000), '3000')).toEqual([]);
    expect(ev(rule('gt', 3000), '3000.5')).toHaveLength(1);
    expect(ev(rule('lt', 12), '11.9')).toHaveLength(1);
    expect(ev(rule('lt', 12), 'unavailable')).toEqual([]);
    expect(ev(rule('lt', 12), 'abc')).toEqual([]);
    expect(ev(rule('lt', 12, false), '1')).toEqual([]);
    expect(home.evaluateRules([rule('lt', 12)], () => 'X', new Map())).toEqual([]);
  });
  it('homeSignals exposes live values for the automation engine', async () => {
    const sig = await home.homeSignals(hid);
    expect(sig.find((s) => s.entityId === 'sensor.salon_temperature')).toEqual({ entityId: 'sensor.salon_temperature', label: 'Température', value: 20.4, unit: '°C' });
    expect(sig.find((s) => s.entityId === 'sensor.cave_temperature')!.value).toBeNull();
    expect(sig.find((s) => s.entityId === 'light.salon')!.value).toBe('on');
  });
});

// ---- energy maths (pure) ----
const at = (d: number, h: number, m = 0) => new Date(2026, 10, d, h, m).getTime(); // 2026-11-<d> local time
const flat = { priceKwh: 0.2, offpeak: null };
describe('energy maths', () => {
  const NOW = at(20, 12);
  it('sums a total_increasing counter and handles a reset (new reading = consumption since reset)', () => {
    const pts = [{ t: at(19, 8), v: 1 }, { t: at(19, 12), v: 3 }, { t: at(19, 23, 30), v: 8 }, { t: at(20, 0, 30), v: 0.4 }, { t: at(20, 12), v: 4.4 }];
    const r = home.buildEnergyReport(pts, 'energy', flat, NOW);
    // today: 0.2 kWh of the 23:30-00:30 increment fall after midnight + 4.0 until noon
    expect(r.today.kwh).toBeCloseTo(4.2, 6);
    expect(r.today.cost).toBeCloseTo(0.84, 2);
    expect(r.last30.kwh).toBeCloseTo(2 + 5 + 0.4 + 4, 6);
    expect(r.month.kwh).toBeCloseTo(r.last30.kwh, 6);
    expect(r.daily).toHaveLength(30);
    expect(r.daily.at(-1)!.date).toBe('2026-11-20');
    expect(r.daily.at(-2)!.kwh).toBeCloseTo(7.2, 6); // 19th
  });
  it('ignores sensor noise and unavailable readings, never counting a recovery twice', () => {
    const pts = [{ t: at(20, 6), v: 10 }, { t: at(20, 7), v: 9.8 }, { t: at(20, 8), v: 10.5 }, { t: at(20, 9), v: null }, { t: at(20, 10), v: 11 }];
    const incs = home.energyIncrements(pts, 'energy', at(20, 0), NOW);
    expect(incs.reduce((s, i) => s + i.kwh, 0)).toBeCloseTo(1, 6);
  });
  it('is partial when the sensor only started recording today: no fake zero before, dataSince reported', () => {
    const pts = [{ t: at(20, 9), v: 0 }, { t: at(20, 12), v: 1.5 }];
    const r = home.buildEnergyReport(pts, 'energy', flat, NOW);
    expect(r.today.kwh).toBeCloseTo(1.5, 6);
    expect(r.dataSince).toBe(new Date(at(20, 9)).toISOString());
    expect(r.daily.slice(0, -1).every((d) => d.kwh === null)).toBe(true);
    expect(r.daily.at(-1)!.kwh).toBeCloseTo(1.5, 6);
    const none = home.buildEnergyReport([], 'energy', flat, NOW);
    expect(none.today).toEqual({ kwh: 0, cost: 0 }); expect(none.dataSince).toBeNull(); expect(none.daily.every((d) => d.kwh === null)).toBe(true);
  });
  it('clips an increment that began before the window (proportionally)', () => {
    const d1 = at(1, 0), r = home.energyIncrements([{ t: at(1, 0) - 24 * 3600_000, v: 0 }, { t: at(1, 0) + 24 * 3600_000, v: 10 }], 'energy', d1, NOW);
    expect(r.reduce((s, i) => s + i.kwh, 0)).toBeCloseTo(5, 6);
  });
  it('integrates a power sensor as a step function; unavailable contributes nothing', () => {
    const pts = [{ t: at(20, 6), v: 1000 }, { t: at(20, 8), v: null }, { t: at(20, 9), v: 500 }];
    const r = home.buildEnergyReport(pts, 'power', flat, NOW);
    // 1 kW for 2 h + 0.5 kW from 09:00 to 12:00 (last value holds until now)
    expect(r.today.kwh).toBeCloseTo(2 + 1.5, 6);
  });
  it('prices peak and off-peak slices, with a window that crosses midnight, and returns no cost without a price', () => {
    const tariff = { priceKwh: 0.25, offpeak: { priceKwh: 0.15, start: '22:00', end: '06:00' } };
    expect(home.priceAt(tariff, at(20, 23))).toBe(0.15);
    expect(home.priceAt(tariff, at(20, 3))).toBe(0.15);
    expect(home.priceAt(tariff, at(20, 6))).toBe(0.25);
    expect(home.priceAt(tariff, at(20, 21, 59))).toBe(0.25);
    expect(home.priceAt({ priceKwh: 0.25, offpeak: { priceKwh: 0.1, start: '01:00', end: '05:00' } }, at(20, 4))).toBe(0.1);
    // 1 kWh/h on the counter from 04:00 to 08:00: 2 h off-peak (04-06) + 2 h peak (06-08)
    const r = home.buildEnergyReport([{ t: at(20, 4), v: 0 }, { t: at(20, 8), v: 4 }], 'energy', tariff, NOW);
    expect(r.today.kwh).toBeCloseTo(4, 6);
    expect(r.today.cost).toBeCloseTo(2 * 0.15 + 2 * 0.25, 2);
    const free = home.buildEnergyReport([{ t: at(20, 4), v: 0 }, { t: at(20, 8), v: 4 }], 'energy', { priceKwh: null, offpeak: null }, NOW);
    expect(free.today).toEqual({ kwh: 4, cost: null });
  });
  it('parses Home Assistant history defensively', () => {
    expect(home.parseHistory({})).toEqual([]);
    expect(home.parseHistory([])).toEqual([]);
    expect(home.parseHistory([[{ state: '1.5', last_changed: '2026-11-20T10:00:00Z' }, { state: 'unavailable', last_changed: '2026-11-20T11:00:00Z' }, { state: '2', last_changed: 'nope' }, null]]))
      .toEqual([{ t: Date.parse('2026-11-20T10:00:00Z'), v: 1.5 }, { t: Date.parse('2026-11-20T11:00:00Z'), v: null }]);
  });
});

describe('energy through the API (simulator)', () => {
  const settings = (over: any = {}) => ({ powerEntity: 'sensor.compteur_puissance', energyEntity: 'sensor.compteur_energie_jour', tariff: { priceKwh: 0.2, offpeak: null }, ...over });
  it('is not configured until the household chooses its sensors; only selected power/energy sensors are accepted', async () => {
    expect((await alice().get('/energy')).body).toMatchObject({ configured: false });
    expect((await alice().put('/energy/settings', settings({ energyEntity: 'sensor.salon_temperature' }))).status).toBe(400);
    expect((await alice().put('/energy/settings', settings({ powerEntity: 'sensor.cpu_temp_nas' }))).status).toBe(400);
    expect((await alice().put('/energy/settings', settings({ tariff: { priceKwh: 0.2, offpeak: { priceKwh: 0.1, start: '25:00', end: '06:00' } } }))).status).toBe(400);
    expect((await alice().put('/energy/settings', settings({ tariff: { priceKwh: -1, offpeak: null } }))).status).toBe(400);
    expect((await alice().put('/energy/settings', settings({ tariff: { priceKwh: 0.25, offpeak: { priceKwh: 0.15, start: '22:00', end: '06:00' } } }))).status).toBe(200);
    expect((await as('bob').get('/energy/settings')).body.tariff.offpeak).toMatchObject({ start: '22:00' });
  });
  it('computes consumption and cost from the history of the daily (resetting) energy counter', async () => {
    const r = (await alice().get('/energy')).body;
    expect(r).toMatchObject({ configured: true, source: 'energy', unit: 'kWh', currentPowerW: 640 });
    expect(r.last30.kwh).toBeGreaterThan(r.today.kwh);
    expect(r.month.kwh).toBeGreaterThanOrEqual(r.today.kwh);
    expect(r.last30.cost).toBeGreaterThan(0);
    expect(r.last30.cost).toBeLessThan(r.last30.kwh * 0.25 + 0.01); // off-peak slices make it cheaper than the peak price
    expect(r.daily).toHaveLength(30);
    expect(r.daily.at(-2).kwh).toBeGreaterThan(5); // a full day of the simulated profile (~ 11 kWh)
  });
  it('uses the power sensor when no energy counter is chosen, converting units', async () => {
    await alice().put('/energy/settings', settings({ energyEntity: null }));
    home.clearHomeCaches();
    const r = (await alice().get('/energy')).body;
    expect(r.source).toBe('power'); expect(r.last30.kwh).toBeGreaterThan(0);
    // explicit history in kW: 2 kW for 1 h = 2 kWh (unit factor applied)
    fake.set('sensor.compteur_puissance', 2, { unit_of_measurement: 'kW' });
    const t = Date.now();
    fake.state.history['sensor.compteur_puissance'] = [{ state: '2', last_changed: new Date(t - 3600_000).toISOString() }];
    home.clearHomeCaches();
    const kw = (await alice().get('/energy')).body;
    expect(kw.currentPowerW).toBe(2000);
    expect(kw.last30.kwh).toBeCloseTo(2, 1);
    delete fake.state.history['sensor.compteur_puissance'];
    fake.set('sensor.compteur_puissance', 640, { unit_of_measurement: 'W' });
    home.clearHomeCaches();
  });
  it('drops settings and rules that referenced a de-selected sensor', async () => {
    await alice().put('/entities', { entities: SELECTION.filter((e) => e.entityId !== 'sensor.compteur_puissance') });
    expect((await alice().get('/energy/settings')).body.powerEntity).toBeNull();
    expect((await alice().get('/alerts/rules')).body.rules.some((r: any) => r.entityId === 'sensor.compteur_puissance')).toBe(false);
    await alice().put('/entities', { entities: SELECTION });
  });
});

describe('engine unavailable', () => {
  it('answers 503 instead of fake data when Home Assistant is not configured or unreachable', async () => {
    const saved = { ...env.homeassistant };
    expect((await alice().put('/energy/settings', { powerEntity: null, energyEntity: 'sensor.compteur_energie_jour', tariff: { priceKwh: 0.2, offpeak: null } })).status).toBe(200);
    env.homeassistant.enabled = false;
    for (const r of [await alice().get('/dashboard'), await alice().get('/energy'), await alice().get('/alerts'), await alice().get('/discover'), await alice().post('/command', { entityId: 'light.salon', command: 'turn_on' })]) {
      expect(r.status).toBe(503); expect(r.body.error).toBe('home_assistant_unavailable');
    }
    expect((await alice().get('/status')).body).toEqual({ homeAssistant: false });
    expect(await home.homeSignals(hid)).toEqual([]);
    Object.assign(env.homeassistant, saved, { baseUrl: 'http://127.0.0.1:9' });
    home.clearHomeCaches();
    const r = await alice().get('/dashboard');
    expect(r.status).toBe(503); expect(r.body.error).toBe('home_assistant_unreachable');
    Object.assign(env.homeassistant, saved);
    home.clearHomeCaches();
    expect((await alice().get('/dashboard')).status).toBe(200);
  });
  it('configuration stays readable while Home Assistant is down', async () => {
    const saved = { ...env.homeassistant };
    env.homeassistant.enabled = false;
    expect((await alice().get('/entities')).status).toBe(200);
    expect((await alice().get('/alerts/rules')).status).toBe(200);
    Object.assign(env.homeassistant, saved);
  });
});
