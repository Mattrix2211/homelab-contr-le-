import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import bcrypt from '../backend/node_modules/bcryptjs/index.js';
import { createApp } from '../backend/src/app.js';
import { runMigrations, db } from '../backend/src/db/client.js';
import { usersRepo } from '../backend/src/db/repo.js';
import { memberRole, setModuleEnabled, spacesVisibleTo } from '../backend/src/engines/households.js';

const app = createApp();
const pw = 'fictional-password';
const mk = (email: string, role: any = 'viewer') => usersRepo.create(email, bcrypt.hashSync(pw, 4), role, email.split('@')[0], 'all');
const ses: Record<string, { cookie: string; csrf: string }> = {};
const api = (n: string) => ({
  get: (p: string) => request(app).get('/api' + p).set('Cookie', ses[n].cookie),
  post: (p: string, b?: unknown) => request(app).post('/api' + p).set('Cookie', ses[n].cookie).set('x-csrf-token', ses[n].csrf).send(b ?? {}),
  put: (p: string, b?: unknown) => request(app).put('/api' + p).set('Cookie', ses[n].cookie).set('x-csrf-token', ses[n].csrf).send(b ?? {}),
  patch: (p: string, b?: unknown) => request(app).patch('/api' + p).set('Cookie', ses[n].cookie).set('x-csrf-token', ses[n].csrf).send(b ?? {}),
  del: (p: string, b?: unknown) => request(app).delete('/api' + p).set('Cookie', ses[n].cookie).set('x-csrf-token', ses[n].csrf).send(b ?? {}),
});
let adminId: string, meId: string, carlaId: string;
beforeAll(async () => {
  runMigrations();
  adminId = mk('admin@hm.invalid', 'admin'); meId = mk('me@hm.invalid'); carlaId = mk('carla@hm.invalid');
  for (const n of ['admin', 'me', 'carla']) {
    const r = await request(app).post('/api/auth/login').send({ email: `${n}@hm.invalid`, password: pw });
    ses[n] = { cookie: r.headers['set-cookie'][0].split(';')[0], csrf: r.body.csrfToken };
  }
});


describe('household management without touching the database by hand', () => {
  let hid: string;
  it('double creation of the same household is refused (regression: two households with one name)', async () => {
    const rs = await Promise.all([1, 2, 3].map(() => api('admin').post('/households', { name: 'Maison' })));
    // supertest requests run sequentially in the single-threaded server: exactly one is created whatever the order
    expect(rs.filter((r) => r.status === 201)).toHaveLength(1);
    expect(rs.filter((r) => r.status === 409).every((r) => r.body.error === 'household_exists' && !!r.body.id)).toBe(true);
    expect((await api('admin').post('/households', { name: '  maison ' })).status).toBe(409);   // case and spacing do not matter
    hid = rs.find((r) => r.status === 201)!.body.id;
    expect((await api('admin').get('/households/me')).body.households).toHaveLength(1);
  });
  it('another person may use the same name for their own household', async () => {
    expect((await api('me').post('/households', { name: 'Maison' })).status).toBe(201);
  });
  it('rename: owners only, no clash with another of their households', async () => {
    expect((await api('admin').patch(`/households/${hid}`, { name: 'Chez nous' })).status).toBe(200);
    expect((await api('admin').get('/households/me')).body.households[0].name).toBe('Chez nous');
    const other = (await api('admin').post('/households', { name: 'Secondaire' })).body.id;
    expect((await api('admin').patch(`/households/${other}`, { name: 'chez nous' })).status).toBe(409);
    expect((await api('carla').patch(`/households/${hid}`, { name: 'Pirate' })).status).toBe(404);   // not even a member
    await api('admin').post(`/households/${hid}/members`, { email: 'carla@hm.invalid' });
    expect((await api('carla').patch(`/households/${hid}`, { name: 'Pirate' })).body.error).toBe('owner_required');
    expect((await api('admin').del(`/households/${other}`, { confirmName: 'Secondaire' })).status).toBe(200); // cleanup of the extra one
  });
  it('promote to co-owner, then the sole remaining owner can never be demoted or removed', async () => {
    await api('admin').post(`/households/${hid}/members`, { email: 'me@hm.invalid' });
    expect((await api('admin').put(`/households/${hid}/members/${meId}/role`, { role: 'owner' })).status).toBe(200);
    expect(memberRole(hid, meId)).toBe('owner');
    expect((await api('me').put(`/households/${hid}/members/${adminId}/role`, { role: 'member' })).status).toBe(200); // two owners: allowed
    const last = await api('me').put(`/households/${hid}/members/${meId}/role`, { role: 'member' });
    expect(last.status).toBe(400); expect(last.body.error).toBe('cannot_remove_last_owner');
    expect((await api('me').del(`/households/${hid}/members/${meId}`)).body.error).toBe('cannot_remove_last_owner');
    expect((await api('me').put(`/households/${hid}/members/${adminId}/role`, { role: 'owner' })).status).toBe(200);
  });
  it('transfer of ownership is atomic and only an owner can do it', async () => {
    expect((await api('carla').post(`/households/${hid}/transfer-ownership`, { userId: carlaId })).status).toBe(403);
    expect((await api('admin').post(`/households/${hid}/transfer-ownership`, { userId: carlaId })).status).toBe(200);
    expect(memberRole(hid, carlaId)).toBe('owner'); expect(memberRole(hid, adminId)).toBe('member');
    expect((await api('carla').post(`/households/${hid}/transfer-ownership`, { userId: 'nobody' })).status).toBe(404);
    expect((await api('carla').post(`/households/${hid}/transfer-ownership`, { userId: carlaId })).body.error).toBe('same_user');
    await api('carla').put(`/households/${hid}/members/${adminId}/role`, { role: 'owner' }); // restore two owners
  });
  it('deletion is refused while the household holds members, enabled modules or data, and never without the typed name', async () => {
    const e = (await api('me').post('/households', { name: 'À supprimer' })).body.id;
    expect((await api('me').get(`/households/${e}/deletion-check`)).body).toMatchObject({ members: 1, enabledModules: [], rows: {}, deletable: true });
    expect((await api('me').del(`/households/${e}`, {})).body.error).toBe('confirmation_required');
    expect((await api('me').del(`/households/${e}`, { confirmName: 'autre' })).body.error).toBe('confirmation_mismatch');
    setModuleEnabled(e, 'finance', true);
    const r1 = await api('me').del(`/households/${e}`, { confirmName: 'À supprimer' });
    expect(r1.status).toBe(409); expect(r1.body.error).toBe('household_not_empty'); expect(r1.body.enabledModules).toContain('finance');
    setModuleEnabled(e, 'finance', false);
    const sp = spacesVisibleTo(meId, e).find((s) => s.kind === 'common')!.id;
    db.prepare("INSERT INTO org_tasks (id, space_id, title) VALUES ('t-del', ?, 'x')").run(sp);
    const r2 = await api('me').del(`/households/${e}`, { confirmName: 'À supprimer' });
    expect(r2.status).toBe(409); expect(Object.keys(r2.body.rows).length).toBeGreaterThan(0);
    db.prepare("DELETE FROM org_tasks WHERE id = 't-del'").run();
    expect((await api('me').del(`/households/${e}`, { confirmName: 'À supprimer' })).status).toBe(200);
    expect((await api('me').get('/households/me')).body.households.some((h: any) => h.id === e)).toBe(false);
    expect(db.prepare("SELECT COUNT(*) n FROM spaces WHERE household_id = ?").get(e)).toMatchObject({ n: 0 });
    expect(db.prepare("SELECT COUNT(*) n FROM audit_log WHERE action = 'household.delete'").get()).toMatchObject({ n: expect.any(Number) });
  });
  it('a household with other members cannot be deleted', async () => {
    const r = await api('carla').del(`/households/${hid}`, { confirmName: 'Chez nous' });
    expect(r.status).toBe(409); expect(r.body.error).toBe('household_not_empty'); expect(r.body.members).toBeGreaterThan(1);
  });
});
