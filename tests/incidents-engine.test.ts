import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import bcrypt from '../backend/node_modules/bcryptjs/index.js';

// Life cycle of an incident: opened once, one notification at the opening and one at the end, grouped members, acknowledgement, resolution after clean ticks,
// no per-container notification while an incident covers it, and no leak to restricted accounts.
const snap: any = { generatedAt: '2026-01-01T00:00:00Z', hosts: [{ id: 'pve', name: 'Hyperviseur', status: 'offline', state: 'down' }], services: [], containers: [] };
vi.mock('../backend/src/engines/monitoring.js', async (orig) => ({ ...(await orig<any>()), getSnapshot: () => snap, refreshSnapshot: vi.fn() }));
import { createApp } from '../backend/src/app.js';
import { db, runMigrations } from '../backend/src/db/client.js';
import { usersRepo } from '../backend/src/db/repo.js';
import { syncIncidents, acknowledge, setIncidentNotifier, RESOLVE_TICKS, isCoveredAlertSource, humanDuration } from '../backend/src/engines/incidents.js';
import type { Candidate } from '../backend/src/engines/incidentsCore.js';

const sent: { severity: string; source: string; message: string }[] = [];
const cand = (members: string[], over: Partial<Candidate> = {}): Candidate => ({ key: 'outage:pve', kind: 'outage', severity: 'critical', rootId: 'pve', rootName: 'Hyperviseur', rootConfirmed: true, cause: 'Hyperviseur est en panne (mesure directe) ; cause probable de l’ensemble',
  members: members.map((id) => ({ id, name: id, kind: 'container' })), ...over });
const T0 = Date.parse('2026-01-01T10:00:00Z'); const min = (n: number) => T0 + n * 60_000;
const app = createApp(); const pw = 'fictional-password';
const mk = (e: string, role: any, scope: any) => usersRepo.create(e, bcrypt.hashSync(pw, 4), role, e.split('@')[0], scope);
const login = async (e: string) => { const r = await request(app).post('/api/auth/login').send({ email: e, password: pw }); return { cookie: r.headers['set-cookie'][0].split(';')[0], csrf: r.body.csrfToken as string }; };
let admin: any, viewer: any, none: any;
beforeAll(async () => { runMigrations(); mk('admin@inc.invalid', 'admin', 'all'); mk('viewer@inc.invalid', 'viewer', 'all'); mk('none@inc.invalid', 'viewer', 'restricted'); admin = await login('admin@inc.invalid'); viewer = await login('viewer@inc.invalid'); none = await login('none@inc.invalid'); }, 60000);
beforeEach(() => { db.exec('DELETE FROM incident_timeline; DELETE FROM incident_members; DELETE FROM incidents;'); sent.length = 0; setIncidentNotifier((i) => { sent.push(i); return 2; }); });

describe('incident life cycle', () => {
  it('a hypervisor outage with 40 resources is one incident and ONE notification; growing then recovering adds none', () => {
    const many = Array.from({ length: 40 }, (_, i) => `c${i}`);
    syncIncidents([cand(['pve', ...many.slice(0, 10)])], min(0));
    syncIncidents([cand(['pve', ...many])], min(1));   // more resources fall with it
    syncIncidents([cand(['pve', ...many])], min(2));
    expect(sent).toHaveLength(1); expect(sent[0].source).toMatch(/^incident:/); expect(sent[0].message).toContain('cause probable');
    expect(db.prepare('SELECT COUNT(*) AS n FROM incidents').get()).toEqual({ n: 1 });
    expect(db.prepare('SELECT COUNT(*) AS n FROM incident_members WHERE recovered_at IS NULL').get()).toEqual({ n: 41 });
    expect(db.prepare("SELECT COUNT(*) AS n FROM incident_timeline WHERE kind = 'member_added'").get()).toEqual({ n: 30 });
  });
  it('is resolved only after clean ticks (no flapping) and notifies once more with its duration', () => {
    syncIncidents([cand(['pve', 'a'])], min(0));
    syncIncidents([], min(5)); expect((db.prepare('SELECT status FROM incidents').get() as any).status).toBe('open');   // one clean tick is not enough
    syncIncidents([cand(['pve', 'a'])], min(6));                                                                         // flaps back: same incident
    expect(db.prepare('SELECT COUNT(*) AS n FROM incidents').get()).toEqual({ n: 1 });
    for (let i = 0; i < RESOLVE_TICKS; i++) syncIncidents([], min(30 + i));
    const row = db.prepare('SELECT * FROM incidents').get() as any;
    expect(row.status).toBe('resolved'); expect(row.resolved_at).toBeTruthy();
    expect(sent).toHaveLength(2); expect(sent[1].message).toMatch(/Rétabli.*durée 31 min/);
    expect(db.prepare('SELECT COUNT(*) AS n FROM incident_members WHERE recovered_at IS NULL').get()).toEqual({ n: 0 });
    // a later failure of the same thing is a NEW incident
    syncIncidents([cand(['pve'])], min(60)); expect(db.prepare('SELECT COUNT(*) AS n FROM incidents').get()).toEqual({ n: 2 });
  });
  it('a member that recovers while the incident goes on is recorded with its own recovery time', () => {
    syncIncidents([cand(['pve', 'a', 'b'])], min(0)); syncIncidents([cand(['pve', 'b'])], min(3));
    expect((db.prepare("SELECT recovered_at FROM incident_members WHERE node_id = 'a'").get() as any).recovered_at).toBe(new Date(min(3)).toISOString());
  });
  it('acknowledgement keeps the incident, records who and when, and is refused twice', () => {
    syncIncidents([cand(['pve'])], min(0)); const id = (db.prepare('SELECT id FROM incidents').get() as any).id;
    expect(acknowledge(id, 'Fictif', 'je regarde', min(2))).toBe('ok'); expect(acknowledge(id, 'Fictif', null, min(3))).toBe('not_open'); expect(acknowledge('x', 'Fictif', null)).toBe('not_found');
    syncIncidents([cand(['pve'])], min(4));
    expect(db.prepare('SELECT status, acknowledged_by AS by FROM incidents').get()).toEqual({ status: 'acknowledged', by: 'Fictif' });
    expect(db.prepare("SELECT detail FROM incident_timeline WHERE kind = 'acknowledged'").get()).toEqual({ detail: 'Fictif : je regarde' });
  });
  it('a resource covered by an open incident does not notify on its own alert; once resolved it does again', () => {
    syncIncidents([cand(['pve', 'svc'])], min(0));
    expect(isCoveredAlertSource('service:svc')).toBe(true); expect(isCoveredAlertSource('host:pve')).toBe(true); expect(isCoveredAlertSource('service:other')).toBe(false); expect(isCoveredAlertSource('integration:docker')).toBe(false);
    for (let i = 0; i < RESOLVE_TICKS; i++) syncIncidents([], min(10 + i));
    expect(isCoveredAlertSource('service:svc')).toBe(false);
  });
  it('human durations', () => { expect(humanDuration(20_000)).toBe('moins d’une minute'); expect(humanDuration(5 * 60_000)).toBe('5 min'); expect(humanDuration(125 * 60_000)).toBe('2 h 05'); expect(humanDuration(60 * 3600_000)).toBe('2 j 12 h'); });
});

describe('incident routes', () => {
  const get = (w: any, p: string) => request(app).get('/api/incidents' + p).set('Cookie', w.cookie);
  it('full-technical accounts read everything, an account without technical right reads nothing', async () => {
    syncIncidents([cand(['pve', 'a'])], Date.now());
    const r = await get(viewer, '/'); expect(r.status).toBe(200); expect(r.body.incidents[0]).toMatchObject({ rootName: 'Hyperviseur', rootConfirmed: true, status: 'open' }); expect(r.body.incidents[0].members).toHaveLength(2);
    const n = await get(none, '/'); expect(n.status).toBe(200); expect(n.body.incidents).toEqual([]);   // restricted, no permission, no grant: nothing
    expect(JSON.stringify(n.body)).not.toContain('Hyperviseur');
    expect((await get(none, '/probes')).status).toBe(403); expect((await get(none, '/availability')).status).toBe(403);
    const ov = await get(none, '/overview'); expect(ov.body).toMatchObject({ open: 0, critical: 0 });
  });
  it('acknowledgement needs operator rights and is audited; a viewer cannot', async () => {
    syncIncidents([cand(['pve'])], Date.now()); const id = (db.prepare('SELECT id FROM incidents').get() as any).id;
    const v = await request(app).post(`/api/incidents/${id}/ack`).set('Cookie', viewer.cookie).set('x-csrf-token', viewer.csrf).send({}); expect(v.status).toBe(403);
    const a = await request(app).post(`/api/incidents/${id}/ack`).set('Cookie', admin.cookie).set('x-csrf-token', admin.csrf).send({ note: 'pris en compte' }); expect(a.status).toBe(200);
    expect((await request(app).post(`/api/incidents/${id}/ack`).set('Cookie', admin.cookie).set('x-csrf-token', admin.csrf).send({})).status).toBe(409);
    const d = await get(admin, `/${id}`); expect(d.body.incident.status).toBe('acknowledged'); expect(d.body.timeline.map((t: any) => t.kind)).toEqual(expect.arrayContaining(['opened', 'notified', 'acknowledged']));
    expect(db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'incident.acknowledge'").get()).toEqual({ n: 1 });
  });
  it('availability counts only measured downtime and says so when nothing was recorded', async () => {
    syncIncidents([cand(['pve'])], Date.now() - 3600_000); for (let i = 0; i < RESOLVE_TICKS; i++) syncIncidents([], Date.now() - 1800_000 + i);
    const r = await get(admin, '/availability?days=30'); expect(r.status).toBe(200); expect(r.body.recordedSince).toBeTruthy();
    expect(Array.isArray(r.body.resources)).toBe(true); expect(Array.isArray(r.body.probes)).toBe(true);
  });
});
