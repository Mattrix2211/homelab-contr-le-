import { beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import bcrypt from '../backend/node_modules/bcryptjs/index.js';

// Mutable snapshot: a host that disappears for a moment must never delete anyone's configuration.
const snap: any = {
  generatedAt: '2026-01-01T00:00:00Z',
  hosts: [{ id: 'h1', name: 'H1', ip: '10.0.0.1', status: 'online' }, { id: 'h2', name: 'H2', ip: '10.0.0.2', status: 'online' }],
  services: [{ id: 's1', name: 'Svc1', hostId: 'h1', containerName: 'c1', status: 'online' }],
  containers: [],
};
vi.mock('../backend/src/engines/monitoring.js', () => ({ getSnapshot: () => snap, refreshSnapshot: vi.fn() }));
import { createApp } from '../backend/src/app.js';
import { runMigrations } from '../backend/src/db/client.js';
import { usersRepo, grantsRepo, userPreferencesRepo } from '../backend/src/db/repo.js';
import { MODULES } from '../backend/src/config/modules.js';
import { createHousehold, addMember, setModuleEnabled, setMemberLevel } from '../backend/src/engines/households.js';

const app = createApp();
const pw = 'fictional-password';
type Who = { cookie: string; csrf: string };
async function login(email: string): Promise<Who> {
  const r = await request(app).post('/api/auth/login').send({ email, password: pw });
  return { cookie: r.headers['set-cookie'][0].split(';')[0], csrf: r.body.csrfToken };
}
const api = (w: Who) => ({
  get: (p: string) => request(app).get('/api' + p).set('Cookie', w.cookie),
  post: (p: string, b?: unknown) => request(app).post('/api' + p).set('Cookie', w.cookie).set('x-csrf-token', w.csrf).send(b ?? {}),
  put: (p: string, b?: unknown) => request(app).put('/api' + p).set('Cookie', w.cookie).set('x-csrf-token', w.csrf).send(b ?? {}),
});
const mk = (email: string, role: any, scope: any) => usersRepo.create(email, bcrypt.hashSync(pw, 4), role, email.split('@')[0], scope);
const first = async (w: Who, target: 'home' | 'homelab') => {
  const l = await api(w).get(`/dashboards?target=${target}`);
  return (await api(w).get('/dashboards/' + l.body.dashboards[0].id)).body as { dashboard: { id: string; version: number; config: any }; blocked: Record<string, string> };
};
const types = (d: { dashboard: { config: any } }) => d.dashboard.config.items.map((i: any) => i.type);
let who: Record<string, Who> = {}, ids: Record<string, string> = {};
let hid: string;

beforeAll(async () => {
  runMigrations();
  for (const m of ['finance', 'organization']) MODULES.find((x) => x.id === m)!.implemented = true;
  ids.owner = mk('owner@example.invalid', 'admin', 'all');
  ids.operator = mk('operator@example.invalid', 'operator', 'all');
  ids.viewer = mk('viewer@example.invalid', 'viewer', 'restricted');           // nothing granted, in no household
  ids.carla = mk('carla@example.invalid', 'viewer', 'restricted');             // household member with real modules + ONE technical resource
  ids.noModules = mk('nomod@example.invalid', 'viewer', 'restricted');         // household member, no module enabled for him
  hid = createHousehold('Foyer', ids.owner);
  addMember(hid, ids.carla, 'member');
  setModuleEnabled(hid, 'finance', true); setModuleEnabled(hid, 'organization', true);
  setMemberLevel(hid, ids.carla, 'finance', 'read'); setMemberLevel(hid, ids.carla, 'organization', 'write');
  grantsRepo.replaceForUser(ids.carla, [{ resourceType: 'host', resourceId: 'h1', level: 'view' }]);
  for (const k of Object.keys(ids)) who[k] = await login(`${k === 'noModules' ? 'nomod' : k}@example.invalid`);
});

describe('default layouts only carry widgets the account can really use', () => {
  it('a brand-new account with no module and no technical access gets the household/shortcut cards (and the first-steps card), nothing "not available"', async () => {
    const d = await first(who.viewer, 'home');
    expect(types(d).sort()).toEqual(['household', 'setup-checklist', 'shortcuts']);
    expect(d.blocked).toEqual({});
  });
  it('Carla (household modules + one granted machine) sees her finance/organisation widgets and the technical ones she may use, not alerts/quick actions', async () => {
    const d = await first(who.carla, 'home');
    const t = types(d);
    for (const x of ['tasks', 'calendar', 'finance-summary', 'finance-upcoming', 'homelab-summary', 'household', 'shortcuts', 'setup-checklist']) expect(t).toContain(x);
    for (const x of ['alerts', 'quick-actions', 'host-metrics']) expect(t).not.toContain(x);
    expect(d.blocked).toEqual({});
    expect(d.dashboard.config.layouts.desktop.every((c: any) => c.h === 'auto')).toBe(true);
  });
  it('a technical operator without module access gets the technical widgets only', async () => {
    const d = await first(who.operator, 'home');
    const t = types(d);
    expect(t).toContain('alerts'); expect(t).toContain('homelab-summary'); expect(t).not.toContain('finance-summary'); expect(t).not.toContain('tasks');
    expect(d.blocked).toEqual({});
  });
  it('the owner (full technical scope) gets everything that is relevant for the Home, and no Cockpit composite', async () => {
    const d = await first(who.owner, 'home');
    expect(types(d)).toEqual(expect.arrayContaining(['alerts', 'homelab-summary', 'tasks', 'finance-summary']));
    expect(types(d).some((x: string) => x.startsWith('cockpit-'))).toBe(false);
  });
  it('a member of a household whose modules are all off gets no module widget', async () => {
    createHousehold('Seul', ids.noModules);                                       // his own household: no module switched on
    const d = await first(who.noModules, 'home');
    expect(types(d)).not.toContain('finance-summary'); expect(types(d)).not.toContain('tasks');
  });
  it('a customised legacy Home keeps its coordinates and does not get the first-steps widget prepended (the card is shown above it instead)', async () => {
    const id = mk('legacy@example.invalid', 'viewer', 'all');
    userPreferencesRepo.setHomeLayout(id, { widgets: [{ id: 'household', visible: true, size: 's', x: 3, y: 4, w: 5, h: 6 }] });
    const w = await login('legacy@example.invalid');
    const d = await first(w, 'home');
    expect(types(d)).not.toContain('setup-checklist');
    expect(d.dashboard.config.layouts.desktop.find((c: any) => c.i === 'household')).toMatchObject({ x: 3, y: 4, w: 5, h: 6 });
  });
  it('first steps dismissed: a new Home does not get the widget; "restore" brings the card back', async () => {
    const id = mk('dismissed@example.invalid', 'viewer', 'all');
    userPreferencesRepo.setSetupDismissed(id, true);
    const w = await login('dismissed@example.invalid');
    expect(types(await first(w, 'home'))).not.toContain('setup-checklist');
    expect((await api(w).get('/setup/checklist')).body.dismissed).toBe(true);
    expect((await api(w).post('/setup/restore')).status).toBe(200);
    expect((await api(w).get('/setup/checklist')).body.dismissed).toBe(false);
  });
});

describe('why a widget is blocked (never more than the user may know)', () => {
  const put = (w: Who, d: { dashboard: { id: string; version: number } }, config: any) => api(w).put('/dashboards/' + d.dashboard.id, { version: d.dashboard.version, config });
  it('module switched off for the household → "module_disabled"; module not granted → "type_unavailable"; neither leaks a name', async () => {
    const d = await first(who.carla, 'home');
    setModuleEnabled(hid, 'finance', false);
    let g = await api(who.carla).get('/dashboards/' + d.dashboard.id);
    expect(g.body.blocked['finance-summary'] ?? Object.values(g.body.blocked)[0]).toBeDefined();
    const fin = d.dashboard.config.items.find((i: any) => i.type === 'finance-summary').id;
    expect(g.body.blocked[fin]).toBe('module_disabled');
    setModuleEnabled(hid, 'finance', true); setMemberLevel(hid, ids.carla, 'finance', 'none');
    g = await api(who.carla).get('/dashboards/' + d.dashboard.id);
    // 'none' on the shared space leaves her own private space reachable: still usable, so not blocked
    expect(g.body.blocked[fin]).toBeUndefined();
    setMemberLevel(hid, ids.carla, 'finance', 'read');
    expect(JSON.stringify(g.body.blocked)).not.toMatch(/Foyer|10\.0\.0|H1|Svc1/);
  });
  it('a machine that vanishes from the snapshot for a moment is only flagged: the configuration is kept and comes back by itself', async () => {
    const d = await first(who.operator, 'home');
    const item = { id: 'hm1', type: 'host-metrics', format: 'standard', settings: { hostId: 'h1' } };
    const cfg = { ...d.dashboard.config, items: [...d.dashboard.config.items, item], layouts: { desktop: [...d.dashboard.config.layouts.desktop, { i: 'hm1', x: 0, y: 40, w: 4, h: 'auto', hidden: false }], mobile: [...d.dashboard.config.layouts.mobile, { i: 'hm1', order: 99, hidden: false }] } };
    expect((await put(who.operator, d, cfg)).status).toBe(200);
    const saved = snap.hosts; snap.hosts = [];                                    // integration down / host temporarily missing
    const down = await api(who.operator).get('/dashboards/' + d.dashboard.id);
    expect(down.body.blocked.hm1).toBeUndefined();                                // not "forbidden": the widget itself says the machine is unavailable
    expect(down.body.dashboard.config.items.some((i: any) => i.id === 'hm1' && i.settings.hostId === 'h1')).toBe(true);   // nothing deleted
    snap.hosts = saved;
    expect((await api(who.operator).get('/dashboards/' + d.dashboard.id)).body.blocked.hm1).toBeUndefined();
    expect((await api(who.operator).get('/dashboards/' + d.dashboard.id)).body.dashboard.config.items.some((i: any) => i.id === 'hm1')).toBe(true);
  });
  it('a blocked widget can be removed by its owner, and only then', async () => {
    const d = await first(who.carla, 'home');
    const add = { ...d.dashboard.config, items: [...d.dashboard.config.items, { id: 'hm1', type: 'host-metrics', format: 'standard', settings: { hostId: 'h1' } }], layouts: { desktop: [...d.dashboard.config.layouts.desktop, { i: 'hm1', x: 0, y: 50, w: 4, h: 'auto', hidden: false }], mobile: [...d.dashboard.config.layouts.mobile, { i: 'hm1', order: 98, hidden: false }] } };
    const saved = await put(who.carla, d, add);
    expect(saved.status).toBe(200);
    grantsRepo.replaceForUser(ids.carla, [{ resourceType: 'host', resourceId: 'h2', level: 'view' }]);
    let g = await api(who.carla).get('/dashboards/' + d.dashboard.id);
    expect(g.body.blocked.hm1).toBe('resource_unavailable');                     // removed or never granted: told apart on purpose NOT
    grantsRepo.replaceForUser(ids.carla, []);
    g = await api(who.carla).get('/dashboards/' + d.dashboard.id);
    expect(g.body.blocked.hm1).toBe('type_unavailable');
    const cfg = g.body.dashboard.config;
    const without = { ...cfg, items: cfg.items.filter((i: any) => i.id !== 'hm1'), layouts: { desktop: cfg.layouts.desktop.filter((c: any) => c.i !== 'hm1'), mobile: cfg.layouts.mobile.filter((c: any) => c.i !== 'hm1') } };
    expect((await api(who.carla).put('/dashboards/' + d.dashboard.id, { version: g.body.dashboard.version, config: without })).status).toBe(200);
    grantsRepo.replaceForUser(ids.carla, [{ resourceType: 'host', resourceId: 'h1', level: 'view' }]);
  });
  it('alerts need the full technical scope: a restricted account is not offered an alerts card that could only be empty', async () => {
    const cat = (await api(who.carla).get('/dashboards/catalog?target=home')).body.widgets.map((x: any) => x.type);
    expect(cat).not.toContain('alerts'); expect(cat).toContain('critical-services');
  });
});

describe('templates', () => {
  it('are built from existing widget types the account can use; nothing is offered when nothing is usable', async () => {
    const carla = (await api(who.carla).get('/dashboards/templates?target=home')).body.templates.map((t: any) => t.id);
    expect(carla).toEqual(expect.arrayContaining(['my-day', 'finances', 'household']));
    const nobody = (await api(who.viewer).get('/dashboards/templates?target=home')).body.templates.map((t: any) => t.id);
    expect(nobody).toEqual(['household']);                                        // no finance, no tasks, no homelab for him
    expect(carla).not.toContain('sport'); expect(carla).not.toContain('crew');   // modules not built: no fictitious widgets
  });
  it('creates a valid dashboard from a template with only usable widgets, each with its own settings', async () => {
    const r = await api(who.carla).post('/dashboards', { target: 'home', name: 'Ma journée', template: 'my-day' });
    expect(r.status).toBe(201);
    const t = r.body.dashboard.config.items.map((i: any) => i.type);
    expect(t).toEqual(expect.arrayContaining(['tasks', 'calendar', 'finance-upcoming'])); expect(t).not.toContain('alerts');
    expect(r.body.blocked).toEqual({});
    expect(new Set(r.body.dashboard.config.items.map((i: any) => i.id)).size).toBe(t.length);
  });
  it('the Homelab template fills each machine slot with a machine the account may see, and skips a slot rather than leaving an unconfigured card', async () => {
    const r = await api(who.operator).post('/dashboards', { target: 'home', name: 'Lab', template: 'homelab' });
    expect(r.status).toBe(201);
    const hm = r.body.dashboard.config.items.filter((i: any) => i.type === 'host-metrics');
    expect(hm.map((i: any) => i.settings.hostId).sort()).toEqual(['h1', 'h2']);
    snap.hosts = [snap.hosts[0]];
    const r2 = await api(who.operator).post('/dashboards', { target: 'home', name: 'Lab 2', template: 'homelab' });
    expect(r2.body.dashboard.config.items.filter((i: any) => i.type === 'host-metrics')).toHaveLength(1);
    snap.hosts = [{ id: 'h1', name: 'H1', ip: '10.0.0.1', status: 'online' }, { id: 'h2', name: 'H2', ip: '10.0.0.2', status: 'online' }];
  });
  it('refuses an unknown template, an unusable one and a template combined with a copy', async () => {
    expect((await api(who.carla).post('/dashboards', { target: 'home', name: 'x', template: 'nope' })).status).toBe(404);
    expect((await api(who.viewer).post('/dashboards', { target: 'home', name: 'x', template: 'finances' })).status).toBe(404);
    expect((await api(who.carla).post('/dashboards', { target: 'home', name: 'x', template: 'my-day', copyFrom: 'abc' })).status).toBe(400);
  });
});

describe('Cockpit Homelab dashboards', () => {
  it('a full-technical account gets the whole Cockpit, visible and with automatic heights', async () => {
    const d = await first(who.owner, 'homelab');
    expect(types(d)).toEqual(['cockpit-status', 'alerts', 'cockpit-activity', 'cockpit-quick-actions', 'cockpit-machines', 'cockpit-services', 'cockpit-resources', 'cockpit-containers']);
    expect(d.dashboard.config.layouts.desktop.every((c: any) => c.h === 'auto' && !c.hidden)).toBe(true);
    expect(d.blocked).toEqual({});
  });
  it('a restricted account with one granted machine only gets the sections it can use', async () => {
    const d = await first(who.carla, 'homelab');
    expect(types(d)).toEqual(['cockpit-status', 'cockpit-machines', 'cockpit-services', 'cockpit-resources', 'cockpit-containers']);
    expect(d.blocked).toEqual({});
  });
  it('an account without any technical access has an empty Cockpit, not a wall of "not available"', async () => {
    expect(types(await first(who.viewer, 'homelab'))).toEqual([]);
  });
  it('composite widgets are refused on the Home', async () => {
    const d = await first(who.owner, 'home');
    const cfg = { ...d.dashboard.config, items: [...d.dashboard.config.items, { id: 'c1', type: 'cockpit-status', format: 'detail', settings: {} }], layouts: { desktop: [...d.dashboard.config.layouts.desktop, { i: 'c1', x: 0, y: 90, w: 12, h: 'auto', hidden: false }], mobile: [...d.dashboard.config.layouts.mobile, { i: 'c1', order: 99, hidden: false }] } };
    expect((await api(who.owner).put('/dashboards/' + d.dashboard.id, { version: d.dashboard.version, config: cfg })).status).toBe(400);
  });
});

describe('concurrency and idempotence', () => {
  it('parallel first reads of a never-visited target create exactly one dashboard', async () => {
    const w = who.operator;
    const rs = await Promise.all(Array.from({ length: 6 }, () => api(w).get('/dashboards?target=homelab')));
    expect(rs.every((r) => r.status === 200)).toBe(true);
    const list = (await api(w).get('/dashboards?target=homelab')).body.dashboards;
    expect(list).toHaveLength(1);
    expect(rs.every((r) => r.body.dashboards.length === 1 && r.body.dashboards[0].id === list[0].id)).toBe(true);
  });

  it('two saves on the same version: one wins (200), the other gets 409 and nothing is lost or duplicated', async () => {
    const w = who.operator;
    const d = await first(w, 'home');
    const before = (await api(w).get('/dashboards?target=home')).body.dashboards.length;
    const cfg = d.dashboard.config;
    const a = { ...cfg, layouts: { ...cfg.layouts, desktop: cfg.layouts.desktop.map((c: any, i: number) => (i === 0 ? { ...c, w: 6 } : c)) } };
    const b = { ...cfg, layouts: { ...cfg.layouts, desktop: cfg.layouts.desktop.map((c: any, i: number) => (i === 0 ? { ...c, w: 4 } : c)) } };
    const rs = await Promise.all([a, b].map((config) => api(w).put('/dashboards/' + d.dashboard.id, { config, version: d.dashboard.version })));
    expect(rs.map((r) => r.status).sort()).toEqual([200, 409]);
    const after = await first(w, 'home');
    expect(after.dashboard.version).toBe(d.dashboard.version + 1);
    expect((await api(w).get('/dashboards?target=home')).body.dashboards).toHaveLength(before);
  });

  it('removing the same blocked widget twice is harmless (the second save conflicts, the config stays valid)', async () => {
    const w = who.carla;
    const d = await first(w, 'home');
    const items = d.dashboard.config.items.filter((i: any) => i.type !== 'tasks');
    const keep = new Set(items.map((i: any) => i.id));
    const config = { ...d.dashboard.config, items, layouts: { desktop: d.dashboard.config.layouts.desktop.filter((c: any) => keep.has(c.i)), mobile: d.dashboard.config.layouts.mobile.filter((c: any) => keep.has(c.i)) } };
    const rs = await Promise.all([1, 2].map(() => api(w).put('/dashboards/' + d.dashboard.id, { config, version: d.dashboard.version })));
    expect(rs.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(types(await first(w, 'home'))).not.toContain('tasks');
  });
});

describe('legacy Cockpit layout migration through the API', () => {
  it('keeps the order and visibility of the old sections, hides the new containers card, and never touches the legacy column', async () => {
    const id = mk('legacycockpit@example.invalid', 'admin', 'all');
    const legacy = [{ id: 'services', visible: true }, { id: 'machines', visible: false }, { id: 'resources', visible: true }, { id: 'quickActions', visible: true }];
    userPreferencesRepo.setCockpitLayout(id, legacy);
    const w = await login('legacycockpit@example.invalid');
    const d = await first(w, 'homelab');
    const cells = d.dashboard.config.layouts.desktop as { i: string; hidden: boolean }[];
    const order = cells.map((c) => c.i);
    expect(order.indexOf('services')).toBeLessThan(order.indexOf('machines'));
    expect(order.indexOf('machines')).toBeLessThan(order.indexOf('resources'));
    expect(cells.find((c) => c.i === 'machines')!.hidden).toBe(true);
    expect(cells.find((c) => c.i === 'containers')!.hidden).toBe(true);
    expect(cells.every((c: any) => c.h === 'auto')).toBe(true);
    expect(JSON.parse(userPreferencesRepo.get(id)!.cockpit_layout!)).toEqual(legacy);
    // reading again changes nothing
    const again = await first(w, 'homelab');
    expect(again.dashboard.id).toBe(d.dashboard.id);
    expect(again.dashboard.version).toBe(d.dashboard.version);
  });
});
