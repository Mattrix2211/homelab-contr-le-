import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import bcrypt from '../backend/node_modules/bcryptjs/index.js';
import { createApp } from '../backend/src/app.js';
import { db, runMigrations } from '../backend/src/db/client.js';
import { usersRepo } from '../backend/src/db/repo.js';
import { createManualNode, getNode, updateNode, isExpectedStopped } from '../backend/src/engines/infra.js';
import { availability, probeAvailability } from '../backend/src/engines/availabilityCore.js';
import { setSetting } from '../backend/src/engines/permissions.js';
import { RESUME_KEY, resumeGraceMinutes } from '../backend/src/engines/statePeriods.js';

const H = 3_600_000, D = 24 * H;
describe('lot 5: availability maths (pure)', () => {
  it('a declared stop leaves the denominator; an outage outside it still counts', () => {
    const r = availability([{ from: 0, to: 10 * H }], [{ from: 0, to: 5 * H }], 0, 20 * H);
    expect(r).toMatchObject({ observableMs: 15 * H, excludedMs: 5 * H, downMs: 5 * H }); expect(r.availability).toBeCloseTo(1 - 5 / 15);
  });
  it('a period with no observable time is indeterminate (null), never 0 % nor 100 %', () => {
    expect(availability([{ from: 0, to: 4 * H }], [{ from: 0, to: 4 * H }], 0, 4 * H).availability).toBeNull();
    expect(availability([], [{ from: -H, to: 9 * H }], 0, 4 * H).availability).toBeNull();
  });
  it('a probe that was down only during the voluntary stop is not penalised; without a declared stop it is', () => {
    const ch = [{ at: 2 * H, status: 'down' }];
    expect(probeAvailability(ch, 'up', [{ from: 2 * H, to: 10 * H }], 0, 10 * H)).toBe(1);
    expect(probeAvailability(ch, 'up', [], 0, 10 * H)).toBeCloseTo(0.2);
    expect(probeAvailability([], 'down', [{ from: 0, to: 10 * H }], 0, 10 * H)).toBeNull();
  });
});

const app = createApp(); const pw = 'fictional-password';
let admin: { cookie: string; csrf: string }, nas = '', plain = '';
beforeAll(async () => {
  runMigrations(); usersRepo.create('a@v.invalid', bcrypt.hashSync(pw, 4), 'admin', 'a', 'all');
  const r = await request(app).post('/api/auth/login').send({ email: 'a@v.invalid', password: pw }); admin = { cookie: r.headers['set-cookie'][0].split(';')[0], csrf: r.body.csrfToken };
  nas = createManualNode({ type: 'device', kind: 'nas', name: 'Stockage fictif', address: '10.2.0.5', expected: 'stopped' });
  plain = createManualNode({ type: 'device', kind: 'standalone', name: 'Machine fictive', address: '10.2.0.6' });
  const t = (ms: number) => new Date(Date.now() - ms).toISOString();
  db.prepare("UPDATE node_state_periods SET started_at = ? WHERE node_id = ?").run(t(40 * D), nas);          // stopped for longer than the window
  // the probe watching the stopped machine has been "down" the whole time
  db.prepare("INSERT INTO probe_changes (instance_id, monitor, at, status) VALUES ('k1', 'Stockage fictif', ?, 'down')").run(t(25 * D));
  db.prepare("INSERT INTO probe_changes (instance_id, monitor, at, status) VALUES ('k1', 'Machine fictive', ?, 'down')").run(t(1 * D));
}, 60000);
afterAll(() => { db.prepare("DELETE FROM admin_settings WHERE key = ?").run(RESUME_KEY); });
const av = async () => (await request(app).get('/api/incidents/availability?days=30').set('Cookie', admin.cookie)).body;

describe('lot 5: voluntary stop through the API', () => {
  it('the stopped machine is indeterminate (not 0 %), its probe too; an unrelated probe that is down still counts', async () => {
    const b = await av();
    expect(b.resources.find((r: any) => r.id === nas)).toMatchObject({ availability: null, indeterminate: true, voluntaryStop: true });
    expect(b.probes.find((p: any) => p.monitor === 'Stockage fictif')).toMatchObject({ availability: null, resource: nas });
    expect(b.probes.find((p: any) => p.monitor === 'Machine fictive').availability).toBeLessThan(1);
  });
  it('powering it on opens the configurable resume period; alerts stay silent during it and the history is kept', async () => {
    setSetting(RESUME_KEY, '15', 'test');
    expect(resumeGraceMinutes()).toBe(15);
    updateNode(nas, { expected: 'running' });
    const n = getNode(nas)!; expect(n.expected).toBe('running'); expect(isExpectedStopped(nas)).toBe(true);        // still silent: grace period
    expect(Date.parse(n.maintenanceUntil!) - Date.now()).toBeGreaterThan(14 * 60_000);
    const kinds = (db.prepare("SELECT kind, ended_at FROM node_state_periods WHERE node_id = ? ORDER BY id").all(nas) as any[]);
    expect(kinds.map((k) => k.kind)).toEqual(['stopped', 'resume']); expect(kinds[0].ended_at).not.toBeNull();
  });
  it('a rule of 0 minutes resumes supervision immediately; stopping again opens a new period', () => {
    setSetting(RESUME_KEY, '0', 'test');
    updateNode(plain, { expected: 'stopped' }); expect(db.prepare("SELECT COUNT(*) n FROM node_state_periods WHERE node_id = ? AND ended_at IS NULL").get(plain)).toEqual({ n: 1 });
    updateNode(plain, { expected: 'running' }); expect(getNode(plain)!.maintenanceUntil).toBeNull(); expect(isExpectedStopped(plain)).toBe(false);
  });
});
