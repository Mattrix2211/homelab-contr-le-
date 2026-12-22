import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import bcrypt from '../backend/node_modules/bcryptjs/index.js';
import { createApp } from '../backend/src/app.js';
import { db, runMigrations } from '../backend/src/db/client.js';
import { usersRepo } from '../backend/src/db/repo.js';
import { containerCandidates, createManualNode, getNode, reconcileDiscovery, updateNode } from '../backend/src/engines/infra.js';
import { duplicateGroups, lifecycleOf, recreationBase } from '../backend/src/engines/lifecycle.js';

const H = 3_600_000, NOW = Date.parse('2026-12-21T12:00:00Z'), ago = (h: number) => new Date(NOW - h * H).toISOString();
const base = { review: 'accepted', source: 'discovered', expected: 'running', absentSince: null, firstSeenAt: ago(500), lastSeenAt: ago(1) };
describe('lot 3: life cycle (pure)', () => {
  it('derives every state without deleting anything', () => {
    expect(lifecycleOf({ ...base, review: 'proposed', firstSeenAt: ago(2) }, NOW)).toBe('discovered');
    expect(lifecycleOf({ ...base, review: 'proposed' }, NOW)).toBe('proposed');
    expect(lifecycleOf(base, NOW)).toBe('active');
    expect(lifecycleOf({ ...base, lastSeenAt: null }, NOW)).toBe('confirmed');
    expect(lifecycleOf({ ...base, expected: 'stopped' }, NOW)).toBe('voluntary_stop');
    expect(lifecycleOf({ ...base, absentSince: ago(5) }, NOW)).toBe('temporarily_absent');
    expect(lifecycleOf({ ...base, absentSince: ago(100) }, NOW)).toBe('obsolete');
    expect(lifecycleOf({ ...base, review: 'archived', absentSince: ago(100) }, NOW)).toBe('archived');
  });
  it('recreation names and duplicate suspects', () => {
    expect(recreationBase('24d04b3ddbec_cadvisor')).toBe('cadvisor'); expect(recreationBase('cadvisor')).toBeNull();
    const g = duplicateGroups([{ id: 'a', name: 'cadvisor', parentId: 'h', kind: 'container', review: 'accepted' }, { id: 'b', name: '24d04b3ddbec_cadvisor', parentId: 'h', kind: 'container', review: 'proposed' }, { id: 'c', name: 'other', parentId: 'h', kind: 'container', review: 'proposed' }]);
    expect(g).toHaveLength(1); expect(g[0].ids.sort()).toEqual(['a', 'b']);
  });
});

const app = createApp(); const pw = 'fictional-password'; let admin: { cookie: string; csrf: string }, viewer: { cookie: string; csrf: string };
const login = async (e: string) => { const r = await request(app).post('/api/auth/login').send({ email: e, password: pw }); return { cookie: r.headers['set-cookie'][0].split(';')[0] as string, csrf: r.body.csrfToken as string }; };
const post = (p: string, b: unknown, u = admin) => request(app).post('/api' + p).set('Cookie', u.cookie).set('x-csrf-token', u.csrf).send(b as object);
const ct = (name: string, extra: Record<string, unknown> = {}) => ({ name, image: 'x/y:1', ...extra });
let host = '';
beforeAll(async () => {
  runMigrations(); usersRepo.create('a@l.invalid', bcrypt.hashSync(pw, 4), 'admin', 'a', 'all'); usersRepo.create('v@l.invalid', bcrypt.hashSync(pw, 4), 'viewer', 'v', 'all');
  admin = await login('a@l.invalid'); viewer = await login('v@l.invalid');
  host = createManualNode({ type: 'device', kind: 'docker-host', name: 'Hôte fictif', meta: { dockerHost: true } });
}, 60000);
const absent = (ref: string) => (db.prepare('SELECT absent_since a FROM infra_nodes WHERE external_ref = ?').get(ref) as any)?.a as string | null;
const S = ['docker:', 'stack:'];

describe('lot 3: discovery marks absence only from a healthy collection', () => {
  it('a resource missing from a non-empty inventory becomes absent; seen again, it returns; nothing is deleted', () => {
    // seeded with the REAL clock: the API derives "discovered" (first seen < 24 h ago) from Date.now(), so a fixed date turned this into a time bomb
    reconcileDiscovery(containerCandidates([ct('keep'), ct('ghost')], host), new Date().toISOString(), S);
    expect(absent('docker:ghost')).toBeNull();
    reconcileDiscovery(containerCandidates([ct('keep')], host), new Date().toISOString(), S);
    expect(absent('docker:ghost')).not.toBeNull(); expect(absent('docker:keep')).toBeNull();
    expect(db.prepare("SELECT COUNT(*) n FROM infra_nodes WHERE external_ref = 'docker:ghost'").get()).toEqual({ n: 1 });
    reconcileDiscovery(containerCandidates([ct('keep'), ct('ghost')], host), new Date().toISOString(), S);
    expect(absent('docker:ghost')).toBeNull();
  });
  it('an EMPTY or unscoped collection (collector outage) never marks anything absent', () => {
    reconcileDiscovery([], new Date().toISOString(), S); reconcileDiscovery(containerCandidates([ct('keep')], host), new Date().toISOString());
    expect(absent('docker:ghost')).toBeNull();
  });
  it('a Compose recreation transient is not proposed as a new resource', () => {
    const r = reconcileDiscovery(containerCandidates([ct('keep'), ct('ghost'), ct('24d04b3ddbec_keep')], host), new Date().toISOString(), S);
    expect(r.proposed).toBe(0); expect(db.prepare("SELECT COUNT(*) n FROM infra_nodes WHERE external_ref = 'docker:24d04b3ddbec_keep'").get()).toEqual({ n: 0 });
  });
});

describe('lot 3: cleanup through the API (preview, bulk archive, restore)', () => {
  it('lists states and duplicate suspects (read access for full-tech accounts)', async () => {
    const r = await request(app).get('/api/infra/lifecycle').set('Cookie', admin.cookie);
    expect(r.status).toBe(200); expect(r.body.items.some((i: any) => i.name === 'ghost' && i.lifecycle === 'discovered')).toBe(true);
  });
  it('only administrators preview or apply; active resources are refused, ghosts are archived and can be restored', async () => {
    const ghost = 'discovered:docker:ghost', active = createManualNode({ type: 'device', kind: 'standalone', name: 'Active fictive' });
    expect((await post('/infra/lifecycle/apply', { action: 'archive', ids: [ghost] }, viewer)).status).toBe(403);
    const pre = await post('/infra/lifecycle/preview', { action: 'archive', ids: [ghost, active, 'nope'] });
    expect(pre.body.items.map((i: any) => i.ok)).toEqual([true, false, false]);
    expect(getNode(ghost)!.review).toBe('proposed');                                     // a preview changes nothing
    const ap = await post('/infra/lifecycle/apply', { action: 'archive', ids: [ghost, active] });
    expect(ap.body).toMatchObject({ applied: 1, refused: 1 }); expect(getNode(ghost)!.review).toBe('archived'); expect(getNode(active)!.review).toBe('accepted');
    expect((await post('/infra/lifecycle/apply', { action: 'restore', ids: [ghost] })).body.applied).toBe(1); expect(getNode(ghost)!.review).toBe('accepted');
    expect((db.prepare("SELECT COUNT(*) n FROM audit_log WHERE action LIKE 'infra.lifecycle.%'").get() as any).n).toBe(2);
    updateNode(active, { expected: 'stopped' }); expect((await post('/infra/lifecycle/preview', { action: 'archive', ids: [active] })).body.items[0].ok).toBe(false);
  });
});

describe('lot 4: Proxmox guests are proposed like containers, never validated automatically', () => {
  it('a guest that hosts Docker gets a PROPOSED node; a failed (empty) reading marks nothing absent; a vanished guest is only marked absent', async () => {
    const { guestCandidates } = await import('../backend/src/engines/infra.js');
    const g = [{ vmid: 100, name: 'lxc-a', type: 'lxc' as const }, { vmid: 101, name: 'vm-b', type: 'qemu' as const }];
    expect(reconcileDiscovery(guestCandidates(g, 'pve', null), new Date().toISOString(), ['pve:'])).toMatchObject({ proposed: 2 });
    const n = getNode('discovered:pve:pve:100')!; expect(n).toMatchObject({ review: 'proposed', kind: 'lxc', meta: { vmid: 100 } });
    reconcileDiscovery([], new Date().toISOString(), ['pve:']); expect(getNode('discovered:pve:pve:101')!.absentSince).toBeNull();
    reconcileDiscovery(guestCandidates([g[0]], 'pve', null), new Date().toISOString(), ['pve:']);
    expect(getNode('discovered:pve:pve:101')!.absentSince).not.toBeNull(); expect(getNode('discovered:pve:pve:101')!.review).toBe('proposed');   // still there, never deleted
  });
});

import { guestCandidates } from '../backend/src/engines/infra.js';
import { containerMatches } from '../backend/src/engines/lifecycle.js';
describe('V4: Frigate "absent" while online, and a guest discovered before its host', () => {
  it('a resource configured with "frigate" stays present when the live container is "frigate-old-old" (same rule as the monitoring)', () => {
    const svc = createManualNode({ type: 'service', kind: 'container', name: 'Frigate fictif', meta: { containerNames: ['frigate'] } });
    reconcileDiscovery(containerCandidates([ct('frigate-old-old'), ct('keep')], host), new Date().toISOString(), S);
    expect(getNode(svc)!.absentSince ?? null).toBeNull();
    expect(containerMatches('frigate-old-old', 'frigate')).toBe(true);
    expect(containerMatches('24d04b3ddbec_frigate', 'frigate')).toBe(true);
    expect(containerMatches('grafana', 'frigate')).toBe(false);
  });
  it('a resource whose container really vanished is still marked absent', () => {
    const svc = createManualNode({ type: 'service', kind: 'container', name: 'Glances fictif', meta: { containerNames: ['glances'] } });
    reconcileDiscovery(containerCandidates([ct('keep')], host), new Date().toISOString(), S);
    expect(getNode(svc)!.absentSince).not.toBeNull();
  });
  it('a Proxmox guest first seen with no known host gets its parent once the host is known, and a parent already set is never overridden', () => {
    const g = [{ vmid: 777, name: 'docker fictif', type: 'lxc' as const }];
    reconcileDiscovery(guestCandidates(g, 'pve', null), new Date().toISOString(), ['pve:']);
    const id = 'discovered:pve:pve:777';
    expect(getNode(id)!.parentId).toBeNull();
    reconcileDiscovery(guestCandidates(g, 'pve', host), new Date().toISOString(), ['pve:']);
    expect(getNode(id)!.parentId).toBe(host);
    const other = createManualNode({ type: 'device', kind: 'standalone', name: 'Autre hôte' });
    reconcileDiscovery(guestCandidates(g, 'pve', other), new Date().toISOString(), ['pve:']);
    expect(getNode(id)!.parentId).toBe(host);
  });
});
