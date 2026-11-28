import { beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import bcrypt from '../backend/node_modules/bcryptjs/index.js';
const signals = vi.hoisted(() => ({ value: 15 as number | null }));
vi.mock('../backend/src/engines/home.js', async (orig) => ({
  ...(await orig<typeof import('../backend/src/engines/home.js')>()),
  homeSignals: async () => [{ entityId: 'sensor.salon_temperature', label: 'Salon', value: signals.value, unit: '°C' }],
}));
import { createApp } from '../backend/src/app.js';
import { runMigrations, db } from '../backend/src/db/client.js';
import { usersRepo } from '../backend/src/db/repo.js';
import { addMember, createHousehold, setMemberLevel, setModuleEnabled, spacesVisibleTo } from '../backend/src/engines/households.js';
import { runReminders } from '../backend/src/engines/reminders.js';
import { runFlow, type FlowRow } from '../backend/src/engines/flows.js';
import { MODULES } from '../backend/src/config/modules.js';

const app = createApp();
const pw = 'fictional-password';
const mk = (e: string) => usersRepo.create(e, bcrypt.hashSync(pw, 4), 'viewer', e, 'all');
let hid: string; let aliceId: string; let bobId: string; let common: string; let alicePriv: string;
const ses: Record<string, { cookie: string; csrf: string }> = {};
const as = (n: string) => ({
  get: (p: string) => request(app).get('/api' + p).set('Cookie', ses[n].cookie),
  post: (p: string, b?: unknown) => request(app).post('/api' + p).set('Cookie', ses[n].cookie).set('x-csrf-token', ses[n].csrf).send(b ?? {}),
});
const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const asset = (space: string, kind: string, name: string, rkind: string, due: string) => {
  const id = `a-${name}`;
  db.prepare("INSERT INTO assets (id, space_id, kind, name) VALUES (?, ?, ?, ?)").run(id, space, kind, name);
  db.prepare("INSERT INTO asset_records (id, asset_id, kind, date, due_date) VALUES (?, ?, ?, ?, ?)").run(`r-${name}`, id, rkind, day(-10), due);
};

beforeAll(async () => {
  runMigrations();
  for (const m of MODULES) m.implemented = true;
  aliceId = mk('alice@cm.invalid'); bobId = mk('bob@cm.invalid');
  hid = createHousehold('F', aliceId); addMember(hid, bobId, 'member');
  for (const m of ['organization', 'vehicles', 'pets', 'home']) setModuleEnabled(hid, m, true);
  common = spacesVisibleTo(aliceId, hid).find((s) => s.kind === 'common')!.id; alicePriv = spacesVisibleTo(aliceId, hid).find((s) => s.kind === 'private')!.id;
  for (const n of ['alice', 'bob']) {
    const r = await request(app).post('/api/auth/login').send({ email: `${n}@cm.invalid`, password: pw });
    ses[n] = { cookie: r.headers['set-cookie'][0].split(';')[0], csrf: r.body.csrfToken };
  }
  asset(common, 'vehicle', 'Clio', 'insurance', day(5));
  asset(alicePriv, 'pet', 'Milo', 'vaccine', day(3));
});

describe('module due dates reach the calendar and the reminders — only for people allowed to see the module', () => {
  it('agenda shows vehicle/pet dues per module permission and per space', async () => {
    const titles = async (who: string, sp: string) => (await as(who).get(`/org/${sp}/agenda?from=${day(0)}&to=${day(20)}`)).body.items.map((i: any) => i.title) as string[];
    expect((await titles('alice', common)).some((t) => t.includes('Clio'))).toBe(true);
    expect((await titles('alice', alicePriv)).some((t) => t.includes('Milo'))).toBe(true);
    expect((await titles('alice', common)).some((t) => t.includes('Milo'))).toBe(false); // private space data stays in its space
    setMemberLevel(hid, bobId, 'vehicles', 'none');
    expect((await titles('bob', common)).some((t) => t.includes('Clio'))).toBe(false); // no vehicles access -> no vehicle dates
    setMemberLevel(hid, bobId, 'vehicles', 'read');
    expect((await titles('bob', common)).some((t) => t.includes('Clio'))).toBe(true);
  });
  it('reminders go only to members who can read the module, once', async () => {
    db.prepare('DELETE FROM reminder_log').run(); db.prepare('DELETE FROM user_notifications').run();
    setMemberLevel(hid, bobId, 'vehicles', 'none');
    await runReminders(); await runReminders();
    const n = async (who: string) => ((await as(who).get('/me/notifications')).body.notifications as any[]).map((x) => x.title);
    expect((await n('alice')).filter((t) => t.includes('Clio'))).toHaveLength(1);
    expect((await n('alice')).filter((t) => t.includes('Milo'))).toHaveLength(1);
    expect((await n('bob')).some((t) => t.includes('Clio'))).toBe(false);
    expect((await n('bob')).some((t) => t.includes('Milo'))).toBe(false); // private pet of Alice
  });
});

describe('automation triggers fed by the modules', () => {
  const flow = async (kind: string, params: object, action: object, space = common) => {
    const r = await as('alice').post('/flows', { spaceId: space, name: kind, trigger: { kind, params }, action, cooldownHours: 24 });
    expect(r.status).toBe(201);
    return db.prepare('SELECT * FROM flows WHERE id = ?').get(r.body.id) as FlowRow;
  };
  it('vehicle_due -> create_task creates one task per due date, whatever the number of runs', async () => {
    const f = await flow('vehicle_due', { days: 10 }, { kind: 'create_task', params: { title: 'Prévoir : {name}', dueInDays: 2 } });
    await runFlow(f); await runFlow(f);
    expect((db.prepare("SELECT COUNT(*) n FROM org_tasks WHERE title LIKE 'Prévoir : %Clio%'").get() as any).n).toBe(1);
  });
  it('home_threshold fires on a real breach once per day and never on unknown values', async () => {
    const f = await flow('home_threshold', { entity: 'sensor.salon_temperature', op: 'below', threshold: 17 }, { kind: 'notify', params: { title: 'Trop froid : {name} ({value} {unit})' } });
    db.prepare('DELETE FROM user_notifications').run();
    signals.value = null; expect((await runFlow(f)).ran).toBe(0);   // unavailable sensor: no alert
    signals.value = 21; expect((await runFlow(f)).ran).toBe(0);     // above the threshold
    signals.value = 15; expect((await runFlow(f)).ran).toBe(1); expect((await runFlow(f)).ran).toBe(0);
    expect(((await as('alice').get('/me/notifications')).body.notifications as any[]).map((x) => x.title)).toContain('Trop froid : Salon (15 °C)');
  });
});
