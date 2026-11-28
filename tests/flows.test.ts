import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import bcrypt from '../backend/node_modules/bcryptjs/index.js';
import { createFakeGrocy, createFakeMealie, listen } from '../scripts/demo/fake-food.mjs';
import { createApp } from '../backend/src/app.js';
import { runMigrations, db } from '../backend/src/db/client.js';
import { usersRepo } from '../backend/src/db/repo.js';
import { env } from '../backend/src/config/env.js';
import { addMember, createHousehold, setMemberLevel, setModuleEnabled, spacesVisibleTo } from '../backend/src/engines/households.js';
import { createTask } from '../backend/src/engines/organization.js';
import { runAllFlows, runFlow, type FlowRow } from '../backend/src/engines/flows.js';
import { MODULES } from '../backend/src/config/modules.js';

const grocy = createFakeGrocy(); const mealie = createFakeMealie();
const app = createApp();
const pw = 'fictional-password';
const mk = (e: string, role: any = 'viewer') => usersRepo.create(e, bcrypt.hashSync(pw, 4), role, e, 'all');
let hid: string; let aliceId: string; let bobId: string; let common: string; let alicePriv: string;
const ses: Record<string, { cookie: string; csrf: string }> = {};
const as = (n: string) => ({
  get: (p: string) => request(app).get('/api' + p).set('Cookie', ses[n].cookie),
  post: (p: string, b?: unknown) => request(app).post('/api' + p).set('Cookie', ses[n].cookie).set('x-csrf-token', ses[n].csrf).send(b ?? {}),
  put: (p: string, b?: unknown) => request(app).put('/api' + p).set('Cookie', ses[n].cookie).set('x-csrf-token', ses[n].csrf).send(b ?? {}),
  del: (p: string) => request(app).delete('/api' + p).set('Cookie', ses[n].cookie).set('x-csrf-token', ses[n].csrf),
});
const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const flowRow = (id: string) => db.prepare('SELECT * FROM flows WHERE id = ?').get(id) as FlowRow;
const mkFlow = async (who: string, o: any) => (await as(who).post('/flows', { spaceId: common, name: 'Règle', cooldownHours: 24, ...o }));

beforeAll(async () => {
  vi.unstubAllGlobals(); runMigrations();
  for (const id of ['food', 'organization']) MODULES.find((m) => m.id === id)!.implemented = true;
  env.grocy.enabled = true; env.grocy.baseUrl = await listen(grocy.server); env.grocy.apiKey = grocy.apiKey;
  env.mealie.enabled = true; env.mealie.baseUrl = await listen(mealie.server); env.mealie.apiKey = mealie.token;
  mk('root@fl.invalid', 'admin'); aliceId = mk('alice@fl.invalid'); bobId = mk('bob@fl.invalid'); mk('eve@fl.invalid', 'admin');
  hid = createHousehold('F', aliceId); addMember(hid, bobId, 'member'); setModuleEnabled(hid, 'food', true); setModuleEnabled(hid, 'organization', true);
  common = spacesVisibleTo(aliceId, hid).find((s) => s.kind === 'common')!.id; alicePriv = spacesVisibleTo(aliceId, hid).find((s) => s.kind === 'private')!.id;
  for (const n of ['root', 'alice', 'bob', 'eve']) {
    const r = await request(app).post('/api/auth/login').send({ email: `${n}@fl.invalid`, password: pw });
    ses[n] = { cookie: r.headers['set-cookie'][0].split(';')[0], csrf: r.body.csrfToken };
  }
});
afterAll(() => { grocy.server.close(); mealie.server.close(); });

describe('editor catalogue and creation rules', () => {
  it('exposes triggers and actions; rejects incompatible or unknown combinations', async () => {
    const c = (await as('alice').get('/flows/catalog')).body;
    expect(c.triggers.map((t: any) => t.id)).toEqual(expect.arrayContaining(['stock_low', 'food_due_soon', 'task_overdue', 'budget_exceeded', 'schedule_due']));
    expect(c.actions.map((a: any) => a.id)).toEqual(expect.arrayContaining(['notify', 'create_task', 'add_shopping']));
    expect((await mkFlow('alice', { trigger: { kind: 'task_overdue', params: {} }, action: { kind: 'add_shopping', params: {} } })).body.error).toBe('incompatible_action');
    expect((await mkFlow('alice', { trigger: { kind: 'nope', params: {} }, action: { kind: 'notify', params: {} } })).body.error).toBe('unknown_kind');
  });
  it('needs real rights on the trigger and action modules; private flows are private', async () => {
    setMemberLevel(hid, bobId, 'food', 'none');
    expect((await mkFlow('bob', { trigger: { kind: 'stock_low', params: {} }, action: { kind: 'notify', params: {} } })).body.error).toBe('trigger_not_permitted');
    setMemberLevel(hid, bobId, 'food', 'read'); setMemberLevel(hid, bobId, 'organization', 'read');
    expect((await mkFlow('bob', { trigger: { kind: 'stock_low', params: {} }, action: { kind: 'add_shopping', params: {} } })).body.error).toBe('action_not_permitted'); // read-only on food
    setMemberLevel(hid, bobId, 'food', 'write'); setMemberLevel(hid, bobId, 'organization', 'write');
    expect((await mkFlow('eve', { trigger: { kind: 'stock_low', params: {} }, action: { kind: 'notify', params: {} } })).status).toBe(404); // outsider
    const priv = await as('alice').post('/flows', { spaceId: alicePriv, name: 'Perso', trigger: { kind: 'task_overdue', params: {} }, action: { kind: 'notify', params: {} } });
    expect(priv.status).toBe(201);
    expect((await as('bob').get('/flows')).body.flows.map((f: any) => f.id)).not.toContain(priv.body.id);
    expect((await as('bob').post(`/flows/${priv.body.id}/simulate`)).status).toBe(404);
    expect((await as('bob').post('/flows', { spaceId: alicePriv, name: 'x', trigger: { kind: 'task_overdue', params: {} }, action: { kind: 'notify', params: {} } })).status).toBe(404);
  });
});

describe('execution: idempotent, cooldown-aware, side-effect free simulation', () => {
  it('stock_low -> add_shopping adds each product once, even across repeated runs', async () => {
    const id = (await mkFlow('alice', { name: 'Courses auto', trigger: { kind: 'stock_low', params: {} }, action: { kind: 'add_shopping', params: {} } })).body.id;
    const sim = (await as('alice').post(`/flows/${id}/simulate`)).body;
    expect(sim.wouldRun).toBeGreaterThan(0);
    expect(grocy.state.shopping).toHaveLength(0); // simulation changed nothing
    const first = (await as('alice').post(`/flows/${id}/run`)).body;
    expect(first.ran).toBe(sim.wouldRun);
    const listed = grocy.state.shopping.length;
    const second = (await as('alice').post(`/flows/${id}/run`)).body;
    expect(second.ran).toBe(0); expect(second.skipped).toBe(first.ran);
    expect(grocy.state.shopping).toHaveLength(listed);
    expect(new Set(grocy.state.shopping.map((r: any) => r.product_id)).size).toBe(listed);
    // after the cooldown the same occurrences are handled again, but the shopping list still never doubles
    const later = await runFlow(flowRow(id), new Date(Date.now() + 25 * 3600_000));
    expect(later.ran).toBe(first.ran); expect(grocy.state.shopping).toHaveLength(listed);
    await as('alice').put(`/flows/${id}/enabled`, { enabled: false });
  });
  it('task_overdue -> notify and food_due_soon -> create_task fire once per occurrence', async () => {
    db.prepare('DELETE FROM org_tasks').run(); db.prepare('DELETE FROM user_notifications').run();
    createTask(common, aliceId, { title: 'Facture électricité', dueDate: day(-3) });
    const n = (await mkFlow('alice', { name: 'Alerte retard', trigger: { kind: 'task_overdue', params: { days: 2 } }, action: { kind: 'notify', params: { title: 'Retard : {name}' } } })).body.id;
    await runAllFlows(); await runAllFlows();
    const notes = (await as('alice').get('/me/notifications')).body.notifications.map((x: any) => x.title);
    expect(notes.filter((t: string) => t === 'Retard : Facture électricité')).toHaveLength(1);
    expect((await as('bob').get('/me/notifications')).body.notifications.map((x: any) => x.title)).not.toContain('Retard : Facture électricité'); // the author only
    const t = (await mkFlow('alice', { name: 'Péremption -> tâche', trigger: { kind: 'food_due_soon', params: { days: 3 } }, action: { kind: 'create_task', params: { title: 'Cuisiner {name}', dueInDays: 1 } } })).body.id;
    await runFlow(flowRow(t)); await runFlow(flowRow(t));
    const titles = (db.prepare("SELECT title FROM org_tasks WHERE title LIKE 'Cuisiner %'").all() as any[]).map((r) => r.title);
    expect(titles).toEqual(expect.arrayContaining(['Cuisiner Lait demi-écrémé', 'Cuisiner Fromage râpé']));
    expect(new Set(titles).size).toBe(titles.length);
    await as('alice').put(`/flows/${n}/enabled`, { enabled: false }); await as('alice').put(`/flows/${t}/enabled`, { enabled: false });
  });
  it('a failing engine is reported as an error and claims nothing', async () => {
    const id = (await mkFlow('alice', { name: 'Hors service', trigger: { kind: 'stock_low', params: {} }, action: { kind: 'notify', params: {} } })).body.id;
    db.prepare('DELETE FROM flow_runs').run();
    env.grocy.apiKey = 'wrong';
    const r = await runFlow(flowRow(id));
    env.grocy.apiKey = grocy.apiKey;
    expect(r.error).toBeTruthy(); expect(flowRow(id) as any).toMatchObject({ last_status: expect.stringContaining('erreur') });
    expect((db.prepare('SELECT COUNT(*) n FROM flow_runs').get() as any).n).toBe(0);
    await as('alice').put(`/flows/${id}/enabled`, { enabled: false });
  });
});

describe('identity and permissions at run time', () => {
  it('a flow whose author lost access is disabled and audited; re-enabling is refused', async () => {
    const id = (await mkFlow('bob', { name: 'Règle de Bob', trigger: { kind: 'stock_low', params: {} }, action: { kind: 'notify', params: {} } })).body.id;
    setMemberLevel(hid, bobId, 'food', 'none');
    const r = await runFlow(flowRow(id));
    expect(r.error).toBe('not_permitted');
    expect(flowRow(id).enabled).toBe(0);
    expect(JSON.stringify(db.prepare("SELECT * FROM audit_log WHERE action='flow.run' AND result='denied'").all())).toContain(id);
    expect((await as('bob').put(`/flows/${id}/enabled`, { enabled: true })).status).toBe(403);
    setMemberLevel(hid, bobId, 'food', 'write');
    expect((await as('bob').put(`/flows/${id}/enabled`, { enabled: true })).status).toBe(200);
    // only the author or the household owner may delete
    expect((await as('bob').del(`/flows/${id}`)).status).toBe(200);
    const aid = (await mkFlow('alice', { name: 'À Alice', trigger: { kind: 'task_overdue', params: {} }, action: { kind: 'notify', params: {} } })).body.id;
    expect((await as('bob').del(`/flows/${aid}`)).status).toBe(403);
    expect((await as('alice').del(`/flows/${aid}`)).status).toBe(200);
  });
});
