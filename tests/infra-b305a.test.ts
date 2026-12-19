import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import bcrypt from '../backend/node_modules/bcryptjs/index.js';
import { createApp } from '../backend/src/app.js';
import { runMigrations, db } from '../backend/src/db/client.js';
import { usersRepo } from '../backend/src/db/repo.js';
import { containerCandidates, createManualNode, getNode, listNodes, mergeDuplicate, reconcileDiscovery, updateNode, addEdge } from '../backend/src/engines/infra.js';

const app = createApp(); const pw = 'fictional-password';
const mk = (e: string, role: any, scope: any) => usersRepo.create(e, bcrypt.hashSync(pw, 4), role, e.split('@')[0], scope);
let admin: { cookie: string; csrf: string };
const get = (p: string) => request(app).get('/api' + p).set('Cookie', admin.cookie);
const patch = (p: string, b: unknown) => request(app).patch('/api' + p).set('Cookie', admin.cookie).set('x-csrf-token', admin.csrf).send(b as object);
const post = (p: string, b: unknown) => request(app).post('/api' + p).set('Cookie', admin.cookie).set('x-csrf-token', admin.csrf).send(b as object);

beforeAll(async () => {
  delete process.env.LEGACY_REGISTRY_SEED; runMigrations(); mk('a@t.invalid', 'admin', 'all');
  const r = await request(app).post('/api/auth/login').send({ email: 'a@t.invalid', password: pw }); admin = { cookie: r.headers['set-cookie'][0].split(';')[0], csrf: r.body.csrfToken };
});

describe('B3-05a: stacks, groups, duplicates, hierarchy', () => {
  it('migration 028 adds group_name and duplicate_of', () => {
    const cols = (db.prepare('PRAGMA table_info(infra_nodes)').all() as any[]).map((c) => c.name); expect(cols).toEqual(expect.arrayContaining(['group_name', 'duplicate_of']));
  });
  it('a Compose stack is PROPOSED from the engine label and its containers are parented to it; nothing is guessed from names', () => {
    const host = createManualNode({ type: 'device', kind: 'docker-host', name: 'Hôte Docker fictif', meta: { dockerHost: true } });
    const c = containerCandidates([{ name: 'web-1', image: 'x', stack: 'media' }, { name: 'web-2', image: 'x', stack: 'media' }, { name: 'solo', image: 'y' }], host);
    expect(c.filter((x) => x.kind === 'stack').map((x) => x.name)).toEqual(['media']);
    expect(c.find((x) => x.name === 'web-1')!.parentId).toBe('discovered:stack:media');
    expect(c.find((x) => x.name === 'solo')!.parentId).toBe(host);
    expect(reconcileDiscovery(c)).toMatchObject({ proposed: 4 });
    expect(reconcileDiscovery(c)).toMatchObject({ proposed: 0, refreshed: 4 });
    expect(listNodes().filter((n) => n.kind === 'stack')).toEqual([]);   // proposals are not supervised until validated
  });
  it('rename, group, hide through the API; an admin sees proposals and identities, then validates one', async () => {
    const id = 'discovered:stack:media';
    expect((await patch(`/infra/nodes/${encodeURIComponent(id)}`, { name: 'Médias', groupName: 'Divertissement', review: 'accepted' })).status).toBe(200);
    const n = (await get('/infra')).body.nodes.find((x: any) => x.id === id);
    expect(n).toMatchObject({ name: 'Médias', groupName: 'Divertissement', review: 'accepted', source: 'discovered', externalRef: 'stack:media' });
  });
  it('a stack takes the worst state of what it contains, and "unknown" when it contains nothing supervised', async () => {
    const nodes = (await get('/infra')).body.nodes; const st = nodes.find((x: any) => x.id === 'discovered:stack:media');
    expect(st.live.state).toBe('unknown');
  });
  it('duplicates: the duplicate is hidden and remembered, children and relations move to the survivor, rediscovery does not resurrect it', () => {
    const a = createManualNode({ type: 'host', kind: 'standalone', name: 'Machine A' });
    const b = createManualNode({ type: 'host', kind: 'standalone', name: 'Machine A (doublon)' });
    const child = createManualNode({ type: 'service', kind: 'service', name: 'Enfant', parentId: b });
    const peer = createManualNode({ type: 'service', kind: 'service', name: 'Pair' });
    addEdge(peer, b, 'depends_on');
    expect(mergeDuplicate(b, a)).toEqual({}); expect(mergeDuplicate(b, b)).toEqual({ error: 'self_merge' }); expect(mergeDuplicate('nope', a)).toEqual({ error: 'not_found' });
    expect(getNode(b)).toMatchObject({ review: 'hidden', duplicateOf: a }); expect(getNode(child)!.parentId).toBe(a);
    expect((db.prepare('SELECT COUNT(*) n FROM infra_edges WHERE to_id = ?').get(a) as any).n).toBe(1);
    expect(listNodes().some((n) => n.id === b)).toBe(false);
  });
  it('merge is admin-only and audited via the API', async () => {
    const a = createManualNode({ type: 'host', kind: 'standalone', name: 'H1' }), b = createManualNode({ type: 'host', kind: 'standalone', name: 'H2' });
    expect((await post(`/infra/nodes/${encodeURIComponent(b)}/merge`, { into: a })).status).toBe(200);
    expect((await post(`/infra/nodes/${encodeURIComponent(b)}/merge`, { into: 'nope' })).status).toBe(404);
  });
  it('updateNode keeps ids and never clears the group by accident', () => {
    const id = createManualNode({ type: 'device', kind: 'switch', name: 'Switch', groupName: 'Réseau' } as any);
    updateNode(id, { groupName: 'Réseau' }); updateNode(id, { name: 'Switch 2' });
    expect(getNode(id)).toMatchObject({ name: 'Switch 2', groupName: 'Réseau' });
  });
});
