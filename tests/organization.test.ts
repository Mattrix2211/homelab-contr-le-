import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import bcrypt from '../backend/node_modules/bcryptjs/index.js';
import { createApp } from '../backend/src/app.js';
import { runMigrations } from '../backend/src/db/client.js';
import { usersRepo } from '../backend/src/db/repo.js';
import { addMember, createHousehold, setMemberLevel, setModuleEnabled, spacesVisibleTo } from '../backend/src/engines/households.js';
import { nextDue } from '../backend/src/engines/organization.js';
import { MODULES } from '../backend/src/config/modules.js';

const app = createApp();
const pw = 'fictional-password';
const mk = (e: string, role: any = 'viewer') => usersRepo.create(e, bcrypt.hashSync(pw, 4), role, e, 'all');
let hid: string; let aliceId: string; let bobId: string; let common: string; let alicePriv: string; let bobPriv: string;
const ses: Record<string, { cookie: string; csrf: string }> = {};
const as = (n: string) => ({
  get: (p: string) => request(app).get('/api/org' + p).set('Cookie', ses[n].cookie),
  post: (p: string, b?: unknown) => request(app).post('/api/org' + p).set('Cookie', ses[n].cookie).set('x-csrf-token', ses[n].csrf).send(b ?? {}),
  patch: (p: string, b?: unknown) => request(app).patch('/api/org' + p).set('Cookie', ses[n].cookie).set('x-csrf-token', ses[n].csrf).send(b ?? {}),
  put: (p: string, b?: unknown) => request(app).put('/api/org' + p).set('Cookie', ses[n].cookie).set('x-csrf-token', ses[n].csrf).send(b ?? {}),
  del: (p: string) => request(app).delete('/api/org' + p).set('Cookie', ses[n].cookie).set('x-csrf-token', ses[n].csrf),
});
const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

beforeAll(async () => {
  runMigrations();
  MODULES.find((m) => m.id === 'organization')!.implemented = true;
  mk('root@org.invalid', 'admin'); aliceId = mk('alice@org.invalid'); bobId = mk('bob@org.invalid'); mk('eve@org.invalid', 'admin');
  hid = createHousehold('F', aliceId); addMember(hid, bobId, 'member'); setModuleEnabled(hid, 'organization', true);
  common = spacesVisibleTo(aliceId, hid).find((s) => s.kind === 'common')!.id;
  alicePriv = spacesVisibleTo(aliceId, hid).find((s) => s.kind === 'private')!.id; bobPriv = spacesVisibleTo(bobId, hid).find((s) => s.kind === 'private')!.id;
  for (const n of ['root', 'alice', 'bob', 'eve']) {
    const r = await request(app).post('/api/auth/login').send({ email: `${n}@org.invalid`, password: pw });
    ses[n] = { cookie: r.headers['set-cookie'][0].split(';')[0], csrf: r.body.csrfToken };
  }
});

describe('recurrence maths', () => {
  it('rolls to the next occurrence and never comes back overdue', () => {
    const now = new Date('2026-12-10T10:00:00Z');
    expect(nextDue('2026-12-01', 'weekly', now)).toBe('2026-12-15');
    expect(nextDue('2026-01-31', 'monthly', new Date('2026-01-31T08:00:00Z'))).toBe('2026-02-28'); // month-end clamp
    expect(nextDue('2026-12-09', 'daily', now)).toBe('2026-12-10');
    expect(nextDue('2026-11-30', 'yearly', now)).toBe('2027-11-30');
    expect(nextDue('2026-12-01', 'none', now)).toBeNull();
  });
});

describe('organization access', () => {
  it('private spaces are owner-only; technical admins and the household owner see nothing', async () => {
    expect((await as('bob').post(`/${bobPriv}/tasks`, { title: 'Cadeau secret' })).status).toBe(201);
    for (const who of ['alice', 'root', 'eve']) {
      expect((await as(who).get(`/${bobPriv}/tasks`)).status).toBe(404);
      expect((await as(who).post(`/${bobPriv}/tasks`, { title: 'x' })).status).toBe(404);
    }
    expect((await as('eve').get('/spaces')).body.spaces).toEqual([]);
    expect((await as('bob').get('/spaces')).body.spaces).toHaveLength(2);
    expect((await as('bob').get(`/${alicePriv}/tasks`)).status).toBe(404);
  });
  it('the common space follows module levels and the household switch', async () => {
    expect((await as('alice').post(`/${common}/tasks`, { title: 'Courses du week-end', dueDate: day(1) })).status).toBe(201);
    setMemberLevel(hid, bobId, 'organization', 'read');
    expect((await as('bob').get(`/${common}/tasks`)).body.tasks).toHaveLength(1);
    expect((await as('bob').post(`/${common}/tasks`, { title: 'non' })).body.error).toBe('read_only');
    setMemberLevel(hid, bobId, 'organization', 'none');
    expect((await as('bob').get(`/${common}/tasks`)).status).toBe(404);
    setMemberLevel(hid, bobId, 'organization', 'write');
  });
});

describe('tasks', () => {
  it('assignees must belong to the household; private tasks cannot be assigned', async () => {
    expect((await as('alice').post(`/${common}/tasks`, { title: 'A', assigneeId: bobId })).status).toBe(201);
    expect((await as('alice').post(`/${common}/tasks`, { title: 'B', assigneeId: usersRepo.findByEmail('eve@org.invalid')!.id })).body.error).toBe('invalid_assignee');
    expect((await as('alice').post(`/${alicePriv}/tasks`, { title: 'C', assigneeId: bobId })).body.error).toBe('invalid_assignee');
  });
  it('completing is idempotent; recurring tasks roll exactly once per occurrence', async () => {
    const one = (await as('alice').post(`/${common}/tasks`, { title: 'Appeler le plombier' })).body.id;
    expect((await as('alice').post(`/${common}/tasks/${one}/complete`)).body).toMatchObject({ done: true, noop: false });
    expect((await as('alice').post(`/${common}/tasks/${one}/complete`)).body).toMatchObject({ done: true, noop: true });
    expect((await as('alice').get(`/${common}/tasks?status=done`)).body.tasks.map((t: any) => t.id)).toContain(one);
    await as('alice').post(`/${common}/tasks/${one}/reopen`);
    const due = day(-3);
    const rec = (await as('alice').post(`/${common}/tasks`, { title: 'Sortir les poubelles', dueDate: due, recurrence: 'weekly' })).body.id;
    const r1 = (await as('alice').post(`/${common}/tasks/${rec}/complete`, { dueDate: due })).body;
    expect(r1).toMatchObject({ done: false, noop: false }); expect(r1.nextDue > day(0) || r1.nextDue === day(0)).toBe(true);
    const r2 = (await as('alice').post(`/${common}/tasks/${rec}/complete`, { dueDate: due })).body; // stale double click
    expect(r2.noop).toBe(true); expect(r2.nextDue).toBe(r1.nextDue);
    expect((await as('alice').post(`/${common}/tasks`, { title: 'x', recurrence: 'daily' })).body.error).toBe('recurrence_needs_due_date');
  });
  it('lists by due date and summarises overdue / today / next 7 days', async () => {
    await as('alice').post(`/${common}/tasks`, { title: 'En retard', dueDate: day(-2) });
    await as('alice').post(`/${common}/tasks`, { title: 'Aujourd’hui', dueDate: day(0) });
    await as('alice').post(`/${common}/tasks`, { title: 'Cette semaine', dueDate: day(4) });
    const o = (await as('alice').get(`/${common}/overview`)).body;
    expect(o.overdue).toBeGreaterThanOrEqual(1); expect(o.today).toBeGreaterThanOrEqual(1); expect(o.next7).toBeGreaterThanOrEqual(1);
    const list = (await as('alice').get(`/${common}/tasks`)).body.tasks as any[];
    const dated = list.filter((t) => t.dueDate).map((t) => t.dueDate);
    expect(dated).toEqual([...dated].sort());
    const t = list.find((x) => x.title === 'En retard');
    expect((await as('alice').patch(`/${common}/tasks/${t.id}`, { title: 'En retard (modifiée)', priority: 2 })).status).toBe(200);
    expect((await as('alice').del(`/${common}/tasks/${t.id}`)).status).toBe(200);
    expect((await as('alice').del(`/${common}/tasks/${t.id}`)).status).toBe(404);
  });
  it('tasks of another space cannot be touched through this space id', async () => {
    const mine = (await as('bob').get(`/${bobPriv}/tasks`)).body.tasks[0].id;
    expect((await as('alice').patch(`/${common}/tasks/${mine}`, { title: 'hack' })).status).toBe(404);
    expect((await as('alice').del(`/${common}/tasks/${mine}`)).status).toBe(404);
    expect((await as('alice').post(`/${common}/tasks/${mine}/complete`)).status).toBe(404);
  });
});

describe('projects and milestones', () => {
  it('computes progress from tasks and milestones and keeps projects inside their space', async () => {
    const pid = (await as('alice').post(`/${common}/projects`, { name: 'Rénovation salle de bain', dueDate: day(60), budgetCents: 450000 })).body.id;
    const m1 = (await as('alice').post(`/${common}/projects/${pid}/milestones`, { title: 'Devis validés', dueDate: day(10) })).body.id;
    await as('alice').post(`/${common}/projects/${pid}/milestones`, { title: 'Travaux terminés' });
    const t = (await as('alice').post(`/${common}/tasks`, { title: 'Demander 3 devis', projectId: pid })).body.id;
    await as('alice').post(`/${common}/tasks/${t}/complete`);
    await as('alice').put(`/milestones/${m1}`.replace('/milestones', `/${common}/milestones`), { done: true });
    const p = (await as('alice').get(`/${common}/projects`)).body.projects.find((x: any) => x.id === pid);
    expect(p).toMatchObject({ tasks: 1, tasksDone: 1, milestones: 2, milestonesDone: 1, pct: 67, budgetCents: 450000 });
    expect((await as('bob').post(`/${bobPriv}/tasks`, { title: 'x', projectId: pid })).body.error).toBe('invalid_project');
    expect((await as('bob').get(`/${bobPriv}/projects`)).body.projects).toEqual([]);
    expect((await as('alice').del(`/${common}/projects/${pid}`)).status).toBe(200);
  });
});
