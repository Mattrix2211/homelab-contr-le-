import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import bcrypt from '../backend/node_modules/bcryptjs/index.js';
import { createApp } from '../backend/src/app.js';
import { runMigrations, db } from '../backend/src/db/client.js';
import { usersRepo, grantsRepo, eventsRepo } from '../backend/src/db/repo.js';
import { activeHostDefs, activeServiceDefs, addEdge, containerCandidates, createManualNode, getNode, listNodes, reconcileDiscovery, seedFromRegistry, updateNode } from '../backend/src/engines/infra.js';
import { applyStates, reconcileAlerts, refreshSnapshot } from '../backend/src/engines/monitoring.js';
import { filterSnapshot } from '../backend/src/engines/authz.js';

process.env.LEGACY_REGISTRY_SEED = "1";   // these tests exercise the migration set (historical ids); a fresh install starts empty (see topology-fresh.test.ts)
const app = createApp();
const pw = 'fictional-password';
const mk = (e: string, role: any, scope: any) => usersRepo.create(e, bcrypt.hashSync(pw, 4), role, e.split('@')[0], scope);
const ses: Record<string, { cookie: string; csrf: string }> = {};
const api = (n: string) => ({
  get: (p: string) => request(app).get('/api' + p).set('Cookie', ses[n].cookie),
  post: (p: string, b?: unknown) => request(app).post('/api' + p).set('Cookie', ses[n].cookie).set('x-csrf-token', ses[n].csrf).send(b ?? {}),
  patch: (p: string, b?: unknown) => request(app).patch('/api' + p).set('Cookie', ses[n].cookie).set('x-csrf-token', ses[n].csrf).send(b ?? {}),
  del: (p: string) => request(app).delete('/api' + p).set('Cookie', ses[n].cookie).set('x-csrf-token', ses[n].csrf),
});
let carlaId: string;
beforeAll(async () => {
  runMigrations();
  mk('admin@infra.invalid', 'admin', 'all'); mk('op@infra.invalid', 'operator', 'all'); carlaId = mk('carla@infra.invalid', 'viewer', 'restricted');
  for (const n of ['admin', 'op', 'carla']) {
    const r = await request(app).post('/api/auth/login').send({ email: `${n}@infra.invalid`, password: pw });
    ses[n] = { cookie: r.headers['set-cookie'][0].split(';')[0], csrf: r.body.csrfToken };
  }
  await refreshSnapshot();   // also seeds the topology and fills the snapshot (all integrations are disabled in tests)
});

describe('dynamic topology: seeding, stable ids, discovery proposals', () => {
  it('seeds from the legacy registry once, keeping the historical ids that grants reference', () => {
    seedFromRegistry(); seedFromRegistry();                                            // idempotent
    expect(['rpi', 'm83', 'm710q'].every((id) => activeHostDefs().some((h) => h.id === id))).toBe(true);
    expect(activeServiceDefs().some((s) => s.id === 'adguard' && s.hostId === 'm83')).toBe(true);
    expect(db.prepare("SELECT COUNT(*) n FROM infra_nodes WHERE source = 'registry'").get()).toMatchObject({ n: 3 + 15 });
  });
  it('a discovered container becomes a PROPOSAL (not in the monitored topology), rediscovery never duplicates it', () => {
    const c = containerCandidates([{ name: 'jellyfin', image: 'jellyfin/jellyfin' }, { name: 'adguard', image: 'adguard/adguardhome' }], 'm83');
    expect(reconcileDiscovery(c)).toMatchObject({ proposed: 1, matched: 1 });      // adguard is already bound to a legacy service
    expect(reconcileDiscovery(c)).toMatchObject({ proposed: 0, refreshed: 1 });    // same stable id: refreshed only
    const n = getNode('discovered:docker:jellyfin')!;
    expect(n).toMatchObject({ review: 'proposed', source: 'discovered', externalRef: 'docker:jellyfin' });
    expect(activeServiceDefs().some((s) => s.id === n.id)).toBe(false);            // not supervised until validated
    expect(listNodes().some((x) => x.id === n.id)).toBe(false);
  });
  it('an unavailable resource is never deleted: absence from a discovery run changes nothing', () => {
    reconcileDiscovery(containerCandidates([], 'm83'));
    expect(getNode('discovered:docker:jellyfin')).toBeTruthy();
    expect(db.prepare("SELECT COUNT(*) n FROM infra_nodes").get()).toMatchObject({ n: 3 + 15 + 1 });
  });
  it('validation, hiding, archiving, renaming and manual devices; hidden/archived stay out of the monitored set', () => {
    updateNode('discovered:docker:jellyfin', { review: 'accepted', name: 'Médiathèque', icon: 'film', role: 'media' });
    expect(activeServiceDefs().find((s) => s.id === 'discovered:docker:jellyfin')).toMatchObject({ name: 'Médiathèque', hostId: 'm83' });
    updateNode('discovered:docker:jellyfin', { review: 'hidden' }); expect(activeServiceDefs().some((s) => s.id === 'discovered:docker:jellyfin')).toBe(false);
    updateNode('discovered:docker:jellyfin', { review: 'archived' });
    reconcileDiscovery(containerCandidates([{ name: 'jellyfin', image: 'x' }], 'm83'));          // rediscovered: stays archived, no new proposal
    expect(getNode('discovered:docker:jellyfin')!.review).toBe('archived');
    const router = createManualNode({ type: 'device', kind: 'router', name: 'Freebox', address: '192.0.2.1' });
    expect(addEdge('m83', router, 'connected_to').id).toBeTruthy(); expect(addEdge('m83', 'm83', 'connected_to').error).toBe('self_edge');
    expect(getNode(router)).toMatchObject({ source: 'manual', review: 'accepted', kind: 'router' });
  });
});

describe('voluntary stop and maintenance are not incidents', () => {
  const offline = (id: string) => ({ id, name: id, role: '', ip: '', kind: 'truenas', status: 'offline', unavailableReason: 'injoignable' }) as any;
  it('a host marked stopped (and its services) is "stopped"; otherwise the same data is "down"', () => {
    const svc = { id: 'truenas', hostId: 'm710q', status: 'offline', unavailableReason: 'x' } as any;
    let hosts = applyStates([offline('m710q')]); let services = applyStates([svc], { hostOf: (x: any) => x.hostId, hostState: new Map(hosts.map((h) => [h.id, h.state])) });
    expect(hosts[0].state).toBe('down'); expect(services[0].state).toBe('down');
    updateNode('m710q', { expected: 'stopped' });
    hosts = applyStates([offline('m710q')]); services = applyStates([svc], { hostOf: (x: any) => x.hostId, hostState: new Map(hosts.map((h) => [h.id, h.state])) });
    expect(hosts[0]).toMatchObject({ state: 'stopped', expected: 'stopped' }); expect(services[0].state).toBe('stopped');
    updateNode('m710q', { expected: 'running' });
  });
  it('maintenance carries a reason and an end, is its own state, is logged in the history when it suppresses an alert, and ends by itself', async () => {
    updateNode('m710q', { maintenanceUntil: new Date(Date.now() + 3600_000).toISOString(), maintenanceReason: 'Remplacement du disque' });
    const r = applyStates([offline('m710q')])[0];
    expect(r).toMatchObject({ state: 'maintenance' }); expect(r.stateReason).toMatch(/Remplacement du disque/); expect(r.timestamps.lastChangeAt).toBeTruthy();
    reconcileAlerts([{ ...offline('m710q'), state: 'maintenance', stateReason: r.stateReason }] as any, []);
    const ev = db.prepare("SELECT message, metadata FROM events WHERE source = 'suppressed:host:m710q' ORDER BY created_at DESC LIMIT 1").get() as any;
    expect(ev.message).toMatch(/Alerte non levée pour .* Remplacement du disque/); expect(JSON.parse(ev.metadata).state).toBe('maintenance');
    reconcileAlerts([{ ...offline('m710q'), state: 'maintenance', stateReason: r.stateReason }] as any, []);   // same episode: no duplicate history line
    expect((db.prepare("SELECT COUNT(*) n FROM events WHERE source = 'suppressed:host:m710q'").get() as any).n).toBe(1);
    updateNode('m710q', { maintenanceUntil: new Date(Date.now() - 1000).toISOString() });
    expect(applyStates([offline('m710q')])[0].state).toBe('down'); updateNode('m710q', { maintenanceUntil: null });
  });
  it('the five dates are kept apart: collection cycle, last success, last sample (unknown), last change, last confirmed up', () => {
    const a = applyStates([{ id: 'ts1', status: 'online', freshness: 'unverified' } as any], { now: 1_000_000 })[0];
    expect(a.confirmed).toBe(false); expect(a.timestamps).toMatchObject({ lastSampleAt: null }); expect(a.timestamps.lastConfirmedUpAt).toBe(new Date(1_000_000).toISOString());
    const b = applyStates([{ id: 'ts1', status: 'unknown', reasonCode: 'unreachable' } as any], { now: 2_000_000 })[0];
    expect(b.timestamps.collectedAt).toBe(new Date(2_000_000).toISOString());        // the cycle moved on...
    expect(b.timestamps.lastSuccessAt).toBe(new Date(1_000_000).toISOString());      // ...the last success did not
    expect(b.timestamps.lastChangeAt).toBe(new Date(2_000_000).toISOString());       // the state changed at this cycle
  });
  it('maintenance windows end by themselves', () => {
    updateNode('m710q', { maintenanceUntil: new Date(Date.now() + 3600_000).toISOString() });
    expect(applyStates([offline('m710q')])[0].state).toBe('maintenance');
    updateNode('m710q', { maintenanceUntil: new Date(Date.now() - 1000).toISOString() });
    expect(applyStates([offline('m710q')])[0].state).toBe('down'); updateNode('m710q', { maintenanceUntil: null });
  });
  it('no alert is raised for a stopped critical host, and an existing alert is resolved; a down one raises it', () => {
    const open = () => eventsRepo.activeAlerts().filter((a: any) => a.source === 'host:m710q').length;
    reconcileAlerts([{ ...offline('m710q'), state: 'down' }] as any, []); expect(open()).toBe(1);
    reconcileAlerts([{ ...offline('m710q'), state: 'stopped' }] as any, []); expect(open()).toBe(0);
  });
  it('lastSeenAt remembers the last time a resource was online', () => {
    applyStates([{ id: 'seen1', status: 'online' } as any]);
    const r = applyStates([{ id: 'seen1', status: 'unknown', reasonCode: 'unreachable' } as any])[0];
    expect(r.state).toBe('unavailable'); expect(r.lastSeenAt).toBeTruthy();
    expect(applyStates([{ id: 'never', status: 'unknown' } as any])[0].lastSeenAt).toBeNull();
  });
});

describe('authorization applies to names, addresses, relations and metadata, not only metrics', () => {
  it('only an admin writes; operators and viewers cannot', async () => {
    expect((await api('op').post('/infra/nodes', { type: 'device', kind: 'switch', name: 'x' })).status).toBe(403);
    expect((await api('carla').patch('/infra/nodes/m83', { name: 'x' })).status).toBe(403);
    expect((await api('admin').post('/infra/nodes', { type: 'device', kind: 'switch', name: 'Switch salon', address: '192.0.2.5' })).status).toBe(201);
    expect((await api('admin').patch('/infra/nodes/nope', { name: 'x' })).status).toBe(404);
  });
  it('maintenance via the API: an end date in the future and a reason are required; it is audited; voluntary stop is a separate action', async () => {
    const soon = new Date(Date.now() + 3600_000).toISOString();
    expect((await api('admin').patch('/infra/nodes/m710q', { maintenanceUntil: soon })).body.error).toBe('maintenance_reason_required');
    expect((await api('admin').patch('/infra/nodes/m710q', { maintenanceUntil: new Date(Date.now() - 1000).toISOString(), maintenanceReason: 'x' })).body.error).toBe('maintenance_end_in_past');
    expect((await api('admin').patch('/infra/nodes/m710q', { maintenanceUntil: soon, maintenanceReason: 'Changement de disque' })).status).toBe(200);
    expect(getNode('m710q')).toMatchObject({ maintenanceReason: 'Changement de disque' });
    const a = db.prepare("SELECT params FROM audit_log WHERE action = 'infra.node.update' ORDER BY rowid DESC LIMIT 1").get() as { params: string };
    expect(JSON.parse(a.params)).toMatchObject({ maintenanceReason: 'Changement de disque' });
    expect((await api('admin').patch('/infra/nodes/m710q', { maintenanceUntil: null })).status).toBe(200);
    expect(getNode('m710q')!.maintenanceReason).toBeNull();
  });
  it('a restricted viewer with nothing granted sees an empty topology (no name, no address, no edge)', async () => {
    const r = await api('carla').get('/infra');
    expect(r.status).toBe(200); expect(r.body.nodes).toEqual([]); expect(r.body.edges).toEqual([]); expect(r.body.canManage).toBe(false);
  });
  it('a granted service shows its host as context only: name yes, address / role / metadata / layout no; no proposal, hidden node or device', async () => {
    grantsRepo.replaceForUser(carlaId, [{ resourceType: 'service', resourceId: 'adguard', level: 'view' }]);
    const r = (await api('carla').get('/infra')).body;
    const ids = r.nodes.map((n: any) => n.id).sort(); expect(ids).toEqual(['adguard', 'm83']);
    const host = r.nodes.find((n: any) => n.id === 'm83');
    expect(host).toMatchObject({ contextOnly: true, address: '', meta: {} }); expect(host.name).toBeTruthy();
    expect(JSON.stringify(r)).not.toMatch(/192\.168|192\.0\.2|Freebox|jellyfin|Switch salon/i);
    expect(r.edges.every((e: any) => ids.includes(e.from) && ids.includes(e.to))).toBe(true);
    // the same rule on the monitoring snapshot: a context host loses its ip
    const f = filterSnapshot({ id: carlaId, role: 'viewer', tech_scope: 'restricted' } as any, { hosts: [{ id: 'm83', ip: '192.168.1.23', role: 'Proxmox' }], services: [{ id: 'adguard', hostId: 'm83' }], containers: [], generatedAt: '' } as any);
    expect(f.hosts[0]).toMatchObject({ ip: '', role: '' });
    // a direct host grant keeps the address
    grantsRepo.replaceForUser(carlaId, [{ resourceType: 'host', resourceId: 'm83', level: 'view' }]);
    expect(filterSnapshot({ id: carlaId, role: 'viewer', tech_scope: 'restricted' } as any, { hosts: [{ id: 'm83', ip: '192.168.1.23', role: 'Proxmox' }], services: [], containers: [], generatedAt: '' } as any).hosts[0].ip).toBe('192.168.1.23');
    grantsRepo.replaceForUser(carlaId, []);
  });
  it('full technical users see proposals, hidden and archived nodes with their review state, and live state per node', async () => {
    const r = (await api('op').get('/infra')).body;
    expect(r.nodes.some((n: any) => n.review === 'archived')).toBe(true);
    const m83 = r.nodes.find((n: any) => n.id === 'm83'); expect(m83.live.state).toBeTruthy();
    const dev = r.nodes.find((n: any) => n.name === 'Switch salon'); expect(dev.live).toMatchObject({ state: 'unknown' });   // no source: stated, never "fine"
    expect(r.canManage).toBe(false);
  });
});
