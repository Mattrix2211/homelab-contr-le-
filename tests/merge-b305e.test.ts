import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import bcrypt from '../backend/node_modules/bcryptjs/index.js';
import { createApp } from '../backend/src/app.js';
import { runMigrations, db } from '../backend/src/db/client.js';
import { usersRepo, grantsRepo } from '../backend/src/db/repo.js';
import { addEdge, createManualNode, getNode } from '../backend/src/engines/infra.js';
import { mergePlan } from '../backend/src/engines/merge.js';

// B3-05e v2: merging two resources — impact preview, refusal when the identity is not the same, no widening of rights, protection carried, undo.
const app = createApp(); const pw = 'fictional-password';
const mk = (e: string, role: any, scope: any) => usersRepo.create(e, bcrypt.hashSync(pw, 4), role, e.split('@')[0], scope);
let admin: { cookie: string; csrf: string }, carla: { cookie: string; csrf: string }, carlaId: string, host: string;
const post = (w: typeof admin, p: string, b: unknown) => request(app).post('/api' + p).set('Cookie', w.cookie).set('x-csrf-token', w.csrf).send(b as object);
const get = (w: typeof admin, p: string) => request(app).get('/api' + p).set('Cookie', w.cookie);
const login = async (e: string) => { const r = await request(app).post('/api/auth/login').send({ email: e, password: pw }); return { cookie: r.headers['set-cookie'][0].split(';')[0], csrf: r.body.csrfToken }; };
const ctr = (name: string, over: Record<string, unknown> = {}) => createManualNode({ type: 'service', kind: 'container', name, meta: { containerNames: [name], hostId: host, composeService: 'grafana', ...over } });

beforeAll(async () => {
  delete process.env.LEGACY_REGISTRY_SEED; runMigrations(); mk('a@m.invalid', 'admin', 'all'); carlaId = mk('carla@m.invalid', 'viewer', 'restricted');
  admin = await login('a@m.invalid'); carla = await login('carla@m.invalid');
  host = createManualNode({ type: 'device', kind: 'docker-host', name: 'Hôte Docker fictif', meta: { dockerHost: true } });
});

describe('merge refuses an ambiguous identity', () => {
  it('different Compose service AND different name: refused; different Docker host: refused; different kind: refused', () => {
    const a = ctr('grafana'), b = ctr('prometheus', { composeService: 'prometheus' });
    expect(mergePlan(b, a)).toMatchObject({ ok: false }); expect(mergePlan(b, a).blockers.join(' ')).toMatch(/Identité différente/);
    const other = createManualNode({ type: 'device', kind: 'docker-host', name: 'Autre hôte', meta: { dockerHost: true } });
    expect(mergePlan(ctr('grafana', { hostId: other }), a).blockers.join(' ')).toMatch(/hôtes Docker différents/);
    const vm = createManualNode({ type: 'device', kind: 'vm', name: 'grafana' });
    expect(mergePlan(vm, a).blockers.join(' ')).toMatch(/même nature/);
  });
  it('a Compose recreation name (<12 hex>_name) is recognised as the same identity', () => {
    const real = ctr('grafana', { composeService: undefined }), tmp = ctr('24d04b3ddbec_grafana', { composeService: undefined });
    expect(mergePlan(tmp, real).ok).toBe(true);
  });
});

describe('merge: impact preview, no widening of rights, protection carried, undo', () => {
  it('the preview lists every consequence; the merge changes nothing until it is confirmed', async () => {
    const survivor = ctr('grafana'), dup = ctr('24d04b3ddbec_grafana'); const child = createManualNode({ type: 'service', kind: 'container', name: 'enfant', parentId: dup });
    const dependent = createManualNode({ type: 'service', kind: 'container', name: 'dépendant' }); addEdge(dependent, dup, 'depends_on');
    grantsRepo.replaceForUser(carlaId, [{ resourceType: 'service', resourceId: dup, level: 'view' }]);
    const pre = (await post(admin, `/infra/nodes/${encodeURIComponent(dup)}/merge/preview`, { into: survivor })).body;
    expect(pre.ok).toBe(true); expect(pre.impact.map((i: any) => i.key)).toEqual(['histories', 'dependencies', 'children', 'permissions', 'protections', 'prometheus', 'probes', 'incidents', 'widgets']);
    expect(pre.impact.find((i: any) => i.key === 'dependencies').count).toBe(1); expect(pre.impact.find((i: any) => i.key === 'children').count).toBe(1);
    expect(pre.impact.find((i: any) => i.key === 'permissions')).toMatchObject({ count: 1 }); expect(pre.risks.join(' ')).toMatch(/aucun droit n’est élargi/);
    expect(getNode(dup)!.review).not.toBe('hidden');
    // a risk must be acknowledged
    const refused = await post(admin, `/infra/nodes/${encodeURIComponent(dup)}/merge`, { into: survivor }); expect(refused.status).toBe(409); expect(refused.body.error).toBe('acknowledge_required');
    const ok = await post(admin, `/infra/nodes/${encodeURIComponent(dup)}/merge`, { into: survivor, acknowledge: true }); expect(ok.status).toBe(200);
    expect(getNode(dup)).toMatchObject({ review: 'hidden', duplicateOf: survivor }); expect(getNode(child)!.parentId).toBe(survivor);
    // Carla's grant stays on the hidden duplicate and is NOT copied to the survivor
    const grants = db.prepare('SELECT resource_id FROM resource_grants WHERE user_id = ?').all(carlaId) as { resource_id: string }[];
    expect(grants.map((g) => g.resource_id)).toEqual([dup]);
    // undo restores everything
    const undo = await post(admin, `/infra/merges/${ok.body.mergeId}/undo`, {}); expect(undo.status).toBe(200);
    expect(getNode(dup)).toMatchObject({ review: expect.not.stringMatching(/hidden/) }); expect(getNode(child)!.parentId).toBe(dup);
    expect((db.prepare('SELECT COUNT(*) n FROM infra_edges WHERE from_id = ? AND to_id = ?').get(dependent, dup) as any).n).toBe(1);
    expect((db.prepare('SELECT COUNT(*) n FROM infra_edges WHERE to_id = ?').get(survivor) as any).n).toBe(0);
    expect((await post(admin, `/infra/merges/${ok.body.mergeId}/undo`, {})).status).toBe(409);
  });
  it('a stored protection of the duplicate is carried to the survivor; undo removes only what the merge added', async () => {
    const survivor = ctr('loki'), dup = ctr('aa11bb22cc33_loki');
    db.prepare("INSERT INTO protected_resources (id, kind, ref, reason, created_by, signature) VALUES ('p-1', 'container', 'aa11bb22cc33_loki', 'critique', 'a', '')").run();
    const m = await post(admin, `/infra/nodes/${encodeURIComponent(dup)}/merge`, { into: survivor, acknowledge: true });
    expect(m.status).toBe(200); expect(db.prepare("SELECT ref FROM protected_resources WHERE lower(ref) = 'loki'").all()).toHaveLength(1);
    expect(db.prepare("SELECT id FROM protected_resources WHERE id = 'p-1'").get()).toBeTruthy();   // never removed
    await post(admin, `/infra/merges/${m.body.mergeId}/undo`, {}); expect(db.prepare("SELECT ref FROM protected_resources WHERE lower(ref) = 'loki'").all()).toHaveLength(0);
    expect(db.prepare("SELECT id FROM protected_resources WHERE id = 'p-1'").get()).toBeTruthy();
  });
  it('merge, preview, journal and undo are administrator-only (Carla gets 403)', async () => {
    const a = ctr('x1'), b = ctr('x1');
    for (const [m, p, body] of [['post', `/infra/nodes/${encodeURIComponent(a)}/merge/preview`, { into: b }], ['post', `/infra/nodes/${encodeURIComponent(a)}/merge`, { into: b }], ['get', '/infra/merges', undefined]] as const) {
      const r = m === 'get' ? await get(carla, p) : await post(carla, p, body); expect(r.status).toBe(403);
    }
  });
});
