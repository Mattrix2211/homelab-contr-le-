import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import bcrypt from '../backend/node_modules/bcryptjs/index.js';

// B3-05d: protected resources (mandatory = computed, cannot be removed; custom = admin), dedicated permissions, Proxmox actions OFF by default.
// Only fictional resources; the Docker / Proxmox integrations are replaced by spies so nothing real is ever touched.
const ct = (id: string, name: string, stack?: string) => ({ id, name, image: 'x', status: 'online', state: 'running', ports: [], createdAt: '2026-01-01T00:00:00Z', stack });
const snap: any = { generatedAt: '2026-01-01T00:00:00Z', hosts: [], services: [], containers: [ct('c-self', 'squale-backend', 'squale'), ct('c-agent', 'squale-agent', 'squale'), ct('c-npm', 'nginx-proxy-manager'), ct('c-free', 'jeu-test'), ct('c-custom', 'base-test')] };
const calls: string[] = [];
vi.mock('../backend/src/engines/monitoring.js', async (orig) => ({ ...(await orig<any>()), getSnapshot: () => snap, refreshSnapshot: vi.fn() }));
vi.mock('../backend/src/integrations/docker.js', async (orig) => ({ ...(await orig<any>()), performContainerAction: async (id: string, a: string) => { calls.push(`${a}:${id}`); }, getContainerLogs: async () => 'ligne 1\nligne 2' }));
vi.mock('../backend/src/integrations/proxmox.js', async (orig) => ({ ...(await orig<any>()), performGuestAction: async (t: string, v: number, a: string) => { calls.push(`guest:${a}:${t}/${v}`); } }));
vi.mock('node:os', async (orig) => ({ ...(await orig<any>()), default: { ...(await orig<any>()).default, hostname: () => 'c-self0000000' } }));
import { createApp } from '../backend/src/app.js';
import { runMigrations, db } from '../backend/src/db/client.js';
import { usersRepo } from '../backend/src/db/repo.js';

const app = createApp(); const pw = 'fictional-password';
const mk = (e: string, role: any) => usersRepo.create(e, bcrypt.hashSync(pw, 4), role, e.split('@')[0], 'all');
const login = async (e: string) => { const r = await request(app).post('/api/auth/login').send({ email: e, password: pw }); return { cookie: r.headers['set-cookie'][0].split(';')[0], csrf: r.body.csrfToken ?? r.body.csrf }; };
const send = (m: 'get' | 'post' | 'put' | 'delete', w: any, p: string, body?: any) => { const r = (request(app) as any)[m]('/api' + p).set('Cookie', w.cookie).set('x-csrf-token', w.csrf); return body ? r.send(body) : r; };
let admin: any, op: any, viewer: any, viewerId: string, opId: string;
beforeAll(async () => {
  runMigrations(); mk('admin@ad.invalid', 'admin'); opId = mk('op@ad.invalid', 'operator'); viewerId = mk('viewer@ad.invalid', 'viewer');
  admin = await login('admin@ad.invalid'); op = await login('op@ad.invalid'); viewer = await login('viewer@ad.invalid');
}, 60000);
afterAll(() => vi.restoreAllMocks());

describe('protected resources', () => {
  it('Squale itself and its stack are protected: no stop, no restart, even by an administrator; starting stays possible', async () => {
    calls.length = 0;
    for (const id of ['c-self', 'c-agent', 'c-npm']) for (const action of ['stop', 'restart', 'pause']) {
      const r = await send('post', admin, `/containers/${id}/actions`, { action }); expect(r.status).toBe(409); expect(r.body.error).toBe('protected_resource'); expect(r.body.protection.mandatory).toBe(true);
    }
    expect(calls).toEqual([]);
    expect((await send('post', admin, '/containers/c-agent/actions', { action: 'start' })).status).toBe(200);
    expect(calls).toEqual(['start:c-agent']);
  });
  it('an ordinary container can be stopped by an operator, and every refusal and success is audited', async () => {
    calls.length = 0; expect((await send('post', op, '/containers/c-free/actions', { action: 'stop' })).status).toBe(200); expect(calls).toEqual(['stop:c-free']);
    const denied = db.prepare("SELECT COUNT(*) n FROM audit_log WHERE result = 'denied' AND error LIKE 'protected_resource%'").get() as any; expect(denied.n).toBeGreaterThan(0);
  });
  it('mandatory protections cannot be removed from the API; custom ones can be added and removed by an administrator only', async () => {
    const list = (await send('get', admin, '/administration/protections')).body.protections as any[]; const m = list.find((p) => p.mandatory)!;
    expect((await send('delete', admin, `/administration/protections/${encodeURIComponent(m.id)}`)).status).toBe(403);
    expect((await send('post', op, '/administration/protections', { kind: 'container', ref: 'base-test' })).status).toBe(403);
    const add = await send('post', admin, '/administration/protections', { kind: 'container', ref: 'base-test', reason: 'Base de données du test' }); expect(add.status).toBe(201);
    expect((await send('post', admin, '/administration/protections', { kind: 'container', ref: 'base-test' })).status).toBe(409);
    expect((await send('post', admin, '/administration/protections', { kind: 'container', ref: 'squale-backend' })).status).toBe(409);   // already mandatory
    calls.length = 0; expect((await send('post', op, '/containers/c-custom/actions', { action: 'restart' })).status).toBe(409); expect(calls).toEqual([]);
    expect((await send('delete', admin, `/administration/protections/${add.body.protection.id}`)).status).toBe(200);
    expect((await send('post', op, '/containers/c-custom/actions', { action: 'restart' })).status).toBe(200);
  });
  it('a guest ref must look like qemu/<id> or lxc/<id>', async () => { expect((await send('post', admin, '/administration/protections', { kind: 'guest', ref: 'machine' })).status).toBe(400); });
});

describe('dedicated permissions', () => {
  it('logs: an existing viewer keeps access (migration), a new viewer has none until granted, an operator has it by default; admin can revoke', async () => {
    expect((await send('get', viewer, '/containers/c-free/logs')).status).toBe(403);   // created after the migration: role default (no logs)
    db.prepare("INSERT INTO user_permissions (user_id, permission, granted, updated_by) SELECT id, 'logs.view', 1, 'migration' FROM users WHERE id = ?").run(viewerId);   // what 030 does for accounts that existed
    expect((await send('get', viewer, '/containers/c-free/logs')).status).toBe(200);
    const fresh = mk('fresh@ad.invalid', 'viewer'); const f = await login('fresh@ad.invalid');
    expect((await send('get', f, '/containers/c-free/logs')).body).toMatchObject({ error: 'permission_required', permission: 'logs.view' });
    expect((await send('put', admin, '/administration/permissions', { userId: fresh, permission: 'logs.view', granted: true })).status).toBe(200);
    expect((await send('get', f, '/containers/c-free/logs')).status).toBe(200);
    expect((await send('put', admin, '/administration/permissions', { userId: opId, permission: 'logs.view', granted: false })).status).toBe(200);
    expect((await send('get', op, '/containers/c-free/logs')).status).toBe(403);
    expect((await send('put', op, '/administration/permissions', { userId: opId, permission: 'logs.view', granted: true })).status).toBe(403);   // not an admin
    await send('put', admin, '/administration/permissions', { userId: opId, permission: 'logs.view', granted: true });
  });
  it('Proxmox guest actions are off by default, need the global switch AND the permission, and honour protections', async () => {
    calls.length = 0;
    expect((await send('post', admin, '/proxmox/guests/200/actions', { type: 'lxc', action: 'reboot' })).body.error).toBe('proxmox_actions_disabled');
    expect((await send('put', op, '/administration/settings', { proxmoxActionsEnabled: true })).status).toBe(403);
    expect((await send('put', admin, '/administration/settings', { proxmoxActionsEnabled: true })).status).toBe(200);
    expect((await send('post', op, '/proxmox/guests/200/actions', { type: 'lxc', action: 'reboot' })).body.error).toBe('permission_required');
    expect((await send('put', admin, '/administration/permissions', { userId: opId, permission: 'proxmox.actions', granted: true })).status).toBe(200);
    expect((await send('post', op, '/proxmox/guests/200/actions', { type: 'lxc', action: 'reboot' })).status).toBe(200);
    expect(calls).toEqual(['guest:reboot:lxc/200']);
    await send('post', admin, '/administration/protections', { kind: 'guest', ref: 'lxc/201', reason: 'test' });
    expect((await send('post', op, '/proxmox/guests/201/actions', { type: 'lxc', action: 'shutdown' })).body.error).toBe('protected_resource');
    expect(calls).toEqual(['guest:reboot:lxc/200']);
    await send('put', admin, '/administration/settings', { proxmoxActionsEnabled: false });
    expect((await send('post', admin, '/proxmox/guests/200/actions', { type: 'lxc', action: 'reboot' })).body.error).toBe('proxmox_actions_disabled');
  });
  it('the overview is administrator only and /me tells each account what it can do', async () => {
    expect((await send('get', op, '/administration/overview')).status).toBe(403);
    const o = await send('get', admin, '/administration/overview'); expect(o.status).toBe(200); expect(o.body.users.length).toBeGreaterThanOrEqual(3); expect(o.body.protections.some((p: any) => p.mandatory)).toBe(true);
    const me = await send('get', viewer, '/administration/me'); expect(me.body.permissions['proxmox.actions']).toBe(false); expect(viewerId).toBeTruthy();
  });
});
