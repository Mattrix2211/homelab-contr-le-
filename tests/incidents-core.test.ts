import { describe, expect, it } from 'vitest';
import { computeCandidates, probesFor, type EdgeLike, type NodeLike, type ProbeReading } from '../backend/src/engines/incidentsCore';

const N = (id: string, kind: string, type: string, parentId: string | null, state = 'operational', extra: Partial<NodeLike> = {}): NodeLike => ({ id, name: id, kind, type, parentId, review: 'accepted', state, critical: false, ...extra });
// pve (host) → ct (lxc) → dock (docker-host, derived) → stack (derived) → 3 containers (services); dns is a separate service everyone declares a dependency on
const base = (over: Record<string, string> = {}): NodeLike[] => [
  N('pve', 'proxmox', 'host', null, over.pve), N('ct', 'lxc', 'device', 'pve', over.ct), N('dock', 'docker-host', 'device', 'ct', over.dock), N('stk', 'stack', 'device', 'dock', over.stk),
  N('web', 'container', 'service', 'stk', over.web), N('db', 'container', 'service', 'stk', over.db), N('grafana', 'container', 'service', 'stk', over.grafana),
  N('nas', 'truenas', 'host', null, over.nas), N('dns', 'container', 'service', 'stk', over.dns),
];
const edges: EdgeLike[] = [];

describe('incident correlation', () => {
  it('nothing failing → no incident; unavailable / stale / unknown / stopped / maintenance are never failures', () => {
    expect(computeCandidates({ nodes: base(), edges })).toEqual([]);
    for (const st of ['unavailable', 'stale', 'unknown', 'stopped', 'maintenance']) expect(computeCandidates({ nodes: base({ nas: st, web: st }), edges })).toEqual([]);
  });
  it('a confirmed outage whose dependents cannot be measured lists them as IMPACTED (never as failed, never as members)', () => {
    const c = computeCandidates({ nodes: base({ pve: 'down', ct: 'unavailable', dock: 'unavailable', stk: 'unavailable', web: 'unavailable', db: 'stale', grafana: 'unknown', dns: 'stopped' }), edges });
    expect(c).toHaveLength(1);
    expect(c[0].members.map((m) => m.id)).toEqual(['pve']);
    expect(c[0].impacted!.map((m) => m.id)).toEqual(['ct', 'db', 'grafana', 'web']);   // measured dependents with no measure; the voluntary stop (dns) and derived nodes are left out
  });
  it('a hypervisor outage that takes LXC and containers down is ONE incident rooted at the hypervisor, derived nodes are never members', () => {
    const c = computeCandidates({ nodes: base({ pve: 'down', ct: 'down', dock: 'down', stk: 'down', web: 'down', db: 'down', grafana: 'down', dns: 'down' }), edges });
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ key: 'outage:pve', rootId: 'pve', rootConfirmed: true, severity: 'critical' });
    expect(c[0].members.map((m) => m.id)).toEqual(['ct', 'db', 'dns', 'grafana', 'pve', 'web']);   // the LXC is a measured guest: a member; the Docker host and the stack only summarise
    expect(c[0].cause).toContain('cause probable');
  });
  it('one container failing under a healthy host is its own small incident, not attributed to the host', () => {
    const c = computeCandidates({ nodes: base({ web: 'down' }), edges });
    expect(c).toHaveLength(1); expect(c[0]).toMatchObject({ key: 'outage:web', rootId: 'web', rootConfirmed: true }); expect(c[0].members).toHaveLength(1);
  });
  it('children down under a host that is NOT measured: the host is a hypothesis (not confirmed), never a certainty', () => {
    const c = computeCandidates({ nodes: base({ ct: 'unknown', web: 'down', db: 'down', grafana: 'down' }), edges });
    expect(c).toHaveLength(1); expect(c[0]).toMatchObject({ key: 'outage:ct', rootId: 'ct', rootConfirmed: false }); expect(c[0].cause).toContain('non confirmée');
    expect(c[0].members.map((m) => m.id)).toEqual(['db', 'grafana', 'web']);
  });
  it('a single failing child under an unmeasured host does not accuse the host', () => {
    const c = computeCandidates({ nodes: base({ ct: 'unknown', web: 'down' }), edges });
    expect(c.map((x) => x.key)).toEqual(['outage:web']);
  });
  it('a declared dependency joins the incident of the failing target', () => {
    const c = computeCandidates({ nodes: base({ nas: 'down', web: 'down' }), edges: [{ from: 'web', to: 'nas', kind: 'depends_on' }] });
    expect(c).toHaveLength(1); expect(c[0]).toMatchObject({ key: 'outage:nas', rootId: 'nas' }); expect(c[0].members.map((m) => m.id)).toEqual(['nas', 'web']);
  });
  it('without a declared relation nothing is invented: two unrelated failures stay two incidents', () => {
    const c = computeCandidates({ nodes: base({ nas: 'down', web: 'down' }), edges: [] });
    expect(c.map((x) => x.key).sort()).toEqual(['outage:nas', 'outage:web']);
  });
  it('independent failures depending on the same healthy target → common dependency (hypothesis)', () => {
    const e: EdgeLike[] = [{ from: 'web', to: 'dns', kind: 'depends_on' }, { from: 'nas', to: 'dns', kind: 'depends_on' }];
    const c = computeCandidates({ nodes: base({ web: 'down', nas: 'down' }), edges: e });
    expect(c).toHaveLength(1); expect(c[0]).toMatchObject({ key: 'dep:dns', kind: 'common-dependency', rootConfirmed: false }); expect(c[0].cause).toContain('non confirmée');
  });
  it('proposed resources are ignored', () => { expect(computeCandidates({ nodes: base().map((n) => (n.id === 'web' ? { ...n, state: 'down', review: 'proposed' } : n)), edges })).toEqual([]); });
});

describe('probes from several vantage points', () => {
  const reading = (internal: string, independent: string): ProbeReading[] => [
    { instanceId: 'default', label: 'Kuma LXC', vantage: 'internal', available: true, monitors: [{ name: 'web', status: internal as any }] },
    { instanceId: 'kuma2', label: 'Kuma HAOS', vantage: 'independent', available: true, monitors: [{ name: 'Web', status: independent as any }] },
  ];
  it('matches a monitor to a resource by name, from every instance, and keeps the source', () => {
    const v = probesFor(N('web', 'container', 'service', null), reading('up', 'down'));
    expect(v.map((x) => `${x.label}:${x.status}`)).toEqual(['Kuma LXC:up', 'Kuma HAOS:down']);
  });
  it('contradiction: internal down / independent up is an incident "vue interne seulement", never averaged, never a confirmed outage', () => {
    const c = computeCandidates({ nodes: base(), edges, probes: reading('down', 'up') });
    expect(c).toHaveLength(1); expect(c[0]).toMatchObject({ kind: 'probe-disagreement', severity: 'warning', rootConfirmed: false }); expect(c[0].cause).toContain('Vue interne seulement');
  });
  it('independent down / internal up says so, and agreement (both up, both down handled by the outage rule) raises no disagreement', () => {
    expect(computeCandidates({ nodes: base(), edges, probes: reading('up', 'down') })[0].cause).toContain('Vue indépendante seulement');
    expect(computeCandidates({ nodes: base(), edges, probes: reading('up', 'up') })).toEqual([]);
  });
  it('pending, maintenance and unreachable instances give no verdict', () => {
    expect(computeCandidates({ nodes: base(), edges, probes: reading('down', 'maintenance') })).toEqual([]);
    expect(computeCandidates({ nodes: base(), edges, probes: [{ ...reading('down', 'up')[0] }, { ...reading('down', 'up')[1], available: false }] })).toEqual([]);
  });
});
