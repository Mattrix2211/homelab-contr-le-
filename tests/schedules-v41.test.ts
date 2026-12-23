import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import bcrypt from '../backend/node_modules/bcryptjs/index.js';
import { createApp } from '../backend/src/app.js';
import { runMigrations } from '../backend/src/db/client.js';
import { usersRepo } from '../backend/src/db/repo.js';
import { createManualNode, isExpectedStopped } from '../backend/src/engines/infra.js';
import { periodsFor } from '../backend/src/engines/statePeriods.js';
import { availability, merge, total } from '../backend/src/engines/availabilityCore.js';
import { expectedOff, isOffAt, windows, zonedToUtc, type Schedule } from '../backend/src/engines/scheduleCore.js';

const H = 3_600_000, D = 24 * H;
const S = (o: Partial<Schedule> = {}): Schedule => ({ id: 1, nodeId: 'n', label: '', mode: 'off', kind: 'weekly', days: [1, 2, 3, 4, 5, 6, 7], start: '22:00', end: '07:00', tz: 'Europe/Paris', onceFrom: null, onceTo: null, graceMinutes: null, enabled: true, suspendedUntil: null, ...o });
const utc = (s: string) => Date.parse(s);

describe('scheduleCore — pure rules', () => {
  it('a night window crosses midnight and follows the zone (winter = UTC+1)', () => {
    const w = windows(S(), utc('2026-12-21T00:00:00Z'), utc('2026-12-23T00:00:00Z'));
    expect(w.some((x) => x.from === utc('2026-12-21T21:00:00Z') && x.to === utc('2026-12-22T06:00:00Z'))).toBe(true);
  });
  it('clock changes: the night of the autumn change lasts 10 h, the one of the spring change 8 h', () => {
    const fall = windows(S({ days: [6] }), utc('2026-10-24T00:00:00Z'), utc('2026-10-26T00:00:00Z'))[0]; expect((fall.to - fall.from) / H).toBe(10);
    const spring = windows(S({ days: [6] }), utc('2027-03-27T00:00:00Z'), utc('2027-03-29T00:00:00Z'))[0]; expect((spring.to - spring.from) / H).toBe(8);
  });
  it('the same wall-clock hours are different instants in another zone', () => {
    const a = windows(S({ tz: 'UTC', days: [1] }), utc('2026-12-21T00:00:00Z'), utc('2026-12-23T00:00:00Z'))[0], b = windows(S({ tz: 'Pacific/Auckland', days: [1] }), utc('2026-12-20T00:00:00Z'), utc('2026-12-23T00:00:00Z'))[0];
    expect(a.from).toBe(utc('2026-12-21T22:00:00Z')); expect(b.from).not.toBe(a.from);
  });
  it('only the chosen weekdays count', () => {
    const w = windows(S({ days: [6, 7], start: '00:00', end: '23:59', tz: 'UTC' }), utc('2026-12-21T00:00:00Z'), utc('2026-12-28T00:00:00Z'));
    expect(w.map((x) => new Date(x.from).getUTCDay()).sort()).toEqual([0, 6]);
  });
  it('resume grace extends the expected-off time, and only by its length', () => {
    const l = [S({ graceMinutes: 30 })]; const end = utc('2026-12-22T06:00:00Z');
    expect(isOffAt(l, end + 29 * 60_000, 10)).toBe(true); expect(isOffAt(l, end + 31 * 60_000, 10)).toBe(false);
    expect(isOffAt([S({ graceMinutes: null })], end + 9 * 60_000, 10)).toBe(true);   // the global rule applies when no own delay is set
  });
  it('operating hours: outside them the resource is expected off, inside it is not', () => {
    const l = [S({ mode: 'on', days: [1, 2, 3, 4, 5], start: '08:00', end: '18:00' })];
    expect(isOffAt(l, utc('2026-12-23T10:00:00Z'), 0)).toBe(false);    // Wednesday 11:00 Paris
    expect(isOffAt(l, utc('2026-12-23T20:00:00Z'), 0)).toBe(true);     // Wednesday 21:00 Paris
    expect(isOffAt(l, utc('2026-12-26T11:00:00Z'), 0)).toBe(true);     // Saturday
  });
  it('an exceptional operating period cancels the off time inside it; an exceptional stop adds to it', () => {
    const base = S({ mode: 'on', days: [1, 2, 3, 4, 5], start: '08:00', end: '18:00' });
    const extra = S({ id: 2, mode: 'on', kind: 'once', onceFrom: '2026-12-26T08:00:00Z', onceTo: '2026-12-26T18:00:00Z' });
    expect(isOffAt([base], utc('2026-12-26T11:00:00Z'), 0)).toBe(true); expect(isOffAt([base, extra], utc('2026-12-26T11:00:00Z'), 0)).toBe(false);
    const holiday = S({ id: 3, mode: 'off', kind: 'once', onceFrom: '2026-12-23T00:00:00Z', onceTo: '2026-12-25T00:00:00Z' });
    expect(isOffAt([base, holiday], utc('2026-12-23T10:00:00Z'), 0)).toBe(true);
  });
  it('a suspension disables the schedule until its end, then it applies again; a disabled schedule never applies', () => {
    const t = utc('2026-12-22T01:00:00Z'); const l = S({ suspendedUntil: '2026-12-22T05:00:00Z' });
    expect(isOffAt([l], t, 0)).toBe(false); expect(isOffAt([S({ suspendedUntil: '2026-12-22T00:30:00Z' })], t, 0)).toBe(true);
    expect(isOffAt([S({ enabled: false })], t, 0)).toBe(false);
  });
  it('invalid input never produces a window', () => {
    for (const bad of [S({ start: '25:00' }), S({ start: '22:00', end: '22:00' }), S({ tz: 'Mars/Olympus' }), S({ days: [] }), S({ kind: 'once', onceFrom: 'x', onceTo: 'y' })])
      expect(windows(bad, utc('2026-12-21T00:00:00Z'), utc('2026-12-28T00:00:00Z'))).toEqual([]);
  });
  it('availability: scheduled off time leaves the denominator, a real outage inside the on time still counts', () => {
    const a = utc('2026-12-14T00:00:00Z'), b = utc('2026-12-21T00:00:00Z'); const off = expectedOff([S()], a, b, 0);
    expect(total(merge(off, a, b)) / H).toBeCloseTo(63, 0);      // 7 nights × 9 h
    const nightOnly = availability([{ from: utc('2026-12-15T22:00:00Z'), to: utc('2026-12-16T04:00:00Z') }], off, a, b);
    expect(nightOnly.downMs).toBe(0); expect(nightOnly.availability).toBe(1);
    const daytime = availability([{ from: utc('2026-12-16T10:00:00Z'), to: utc('2026-12-16T12:00:00Z') }], off, a, b);
    expect(daytime.downMs).toBe(2 * H); expect(daytime.availability!).toBeLessThan(1);
    expect(availability([], expectedOff([S({ start: '00:00', end: '23:59' })], a, b, 1440), a, b).availability).not.toBe(0);
  });
  it('zonedToUtc handles a skipped hour', () => { expect(zonedToUtc('Europe/Paris', 2027, 3, 28, 2, 30)).toBe(utc('2027-03-28T01:30:00Z')); expect(zonedToUtc('Europe/Paris', 2026, 10, 25, 2, 30)).toBe(utc('2026-10-25T00:30:00Z')); expect(zonedToUtc('Europe/Paris', 2026, 12, 21, 22, 0)).toBe(utc('2026-12-21T21:00:00Z')); });
});

const app = createApp(); const pw = 'fictional-password';
type Who = { cookie: string; csrf: string };
const login = async (e: string): Promise<Who> => { const r = await request(app).post('/api/auth/login').send({ email: e, password: pw }); return { cookie: r.headers['set-cookie'][0].split(';')[0], csrf: r.body.csrfToken }; };
const call = (m: 'get' | 'post' | 'patch' | 'delete', w: Who, p: string, b?: unknown) => { const r = (request(app) as any)[m]('/api' + p).set('Cookie', w.cookie); return m === 'get' ? r : r.set('x-csrf-token', w.csrf).send(b ?? {}); };
let admin: Who, viewer: Who, nodeId = '';
beforeAll(async () => {
  runMigrations(); usersRepo.create('a@s.invalid', bcrypt.hashSync(pw, 4), 'admin', 'a', 'all'); usersRepo.create('v@s.invalid', bcrypt.hashSync(pw, 4), 'viewer', 'v', 'all'); usersRepo.create('c@s.invalid', bcrypt.hashSync(pw, 4), 'viewer', 'carla', 'restricted' as never);
  admin = await login('a@s.invalid'); viewer = await login('v@s.invalid'); nodeId = createManualNode({ type: 'host', kind: 'standalone', name: 'Machine fictive' });
}, 60000);

describe('schedules — API, permissions, consumers', () => {
  it('only an administrator writes; a restricted viewer (Carla) reads nothing; a full-access viewer reads', async () => {
    const body = { mode: 'off', kind: 'weekly', days: [1, 2, 3], start: '22:00', end: '07:00', tz: 'Europe/Paris' };
    expect((await call('post', viewer, `/infra/nodes/${nodeId}/schedules`, body)).status).toBe(403);
    const carla = await login('c@s.invalid'); expect((await call('get', carla, `/infra/nodes/${nodeId}/schedules`)).status).toBe(403);
    expect((await call('get', viewer, `/infra/nodes/${nodeId}/schedules`)).status).toBe(200);
    expect((await call('post', carla, `/infra/nodes/${nodeId}/schedules`, body)).status).toBe(403);
  });
  it('validates, creates, suspends, resumes, disables, deletes — with history', async () => {
    const bad = await call('post', admin, `/infra/nodes/${nodeId}/schedules`, { mode: 'off', kind: 'weekly', days: [1], start: '22:00', end: '22:00' }); expect(bad.status).toBe(400); expect(bad.body.error).toBe('empty_window');
    expect((await call('post', admin, `/infra/nodes/${nodeId}/schedules`, { mode: 'off', kind: 'weekly', days: [1], start: '22:00', end: '07:00', tz: 'Mars/Olympus' })).body.error).toBe('timezone_invalid');
    expect((await call('post', admin, `/infra/nodes/nope/schedules`, { mode: 'off', kind: 'weekly', days: [1], start: '22:00', end: '07:00' })).status).toBe(404);
    const c = await call('post', admin, `/infra/nodes/${nodeId}/schedules`, { mode: 'off', kind: 'weekly', days: [1, 2, 3, 4, 5, 6, 7], start: '00:00', end: '23:59', tz: 'UTC', label: 'Tout le temps (test)' }); expect(c.status).toBe(201);
    expect(isExpectedStopped(nodeId)).toBe(true);                                                      // alerts consumer
    expect(total(merge(periodsFor(nodeId), Date.now() - 390 * D, Date.now())) / D).toBeGreaterThan(380);     // availability consumer: practically the whole year is expected off
    const until = new Date(Date.now() + 3600_000).toISOString();
    expect((await call('patch', admin, `/infra/schedules/${c.body.id}`, { suspendedUntil: until })).status).toBe(200); expect(isExpectedStopped(nodeId)).toBe(false);
    expect((await call('patch', admin, `/infra/schedules/${c.body.id}`, { suspendedUntil: new Date(Date.now() - 1000).toISOString() })).status).toBe(400);
    await call('patch', admin, `/infra/schedules/${c.body.id}`, { suspendedUntil: null }); expect(isExpectedStopped(nodeId)).toBe(true);
    await call('patch', admin, `/infra/schedules/${c.body.id}`, { enabled: false }); expect(isExpectedStopped(nodeId)).toBe(false);
    const ov = await call('get', admin, `/infra/nodes/${nodeId}/schedules`); expect(ov.body.log.map((l: any) => l.action)).toEqual(expect.arrayContaining(['created', 'suspended', 'resumed', 'disabled']));
    expect((await call('delete', admin, `/infra/schedules/${c.body.id}`)).status).toBe(200); expect((await call('get', admin, `/infra/nodes/${nodeId}/schedules`)).body.schedules).toEqual([]);
    expect((await call('delete', admin, `/infra/schedules/${c.body.id}`)).status).toBe(404);
  });
  it('a resource without any schedule behaves exactly as before', () => { const other = createManualNode({ type: 'host', kind: 'standalone', name: 'Sans planning' }); expect(isExpectedStopped(other)).toBe(false); expect(periodsFor(other)).toEqual([]); });
});
