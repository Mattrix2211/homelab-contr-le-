import { describe, expect, it } from 'vitest';
import { buildForest, layoutForest, matchingIds, hasProblem, nodeTone, CELL } from '../frontend/src/lib/topology';

const n = (id: string, kind: string, parentId: string | null, state = 'operational', name = id): any => ({ id, type: kind === 'container' ? 'service' : 'host', kind, name, role: '', address: '', parentId, groupName: null, live: { status: state === 'operational' ? 'online' : 'offline', state } });
const nodes = [n('pve', 'proxmox', null), n('lxc', 'lxc', 'pve'), n('dock', 'docker-host', 'lxc'), n('st', 'stack', 'dock'), n('c1', 'container', 'st'), n('c2', 'container', 'st', 'down'), n('solo', 'container', 'dock'), n('orph', 'container', 'absent')];

describe('topology layout', () => {
  it('builds Proxmox > LXC > Docker > Stack > Container, and keeps a node whose parent is not visible as a root', () => {
    const f = buildForest(nodes); expect(f.map((t) => t.node.id).sort()).toEqual(['orph', 'pve']);
    const chain = ['pve', 'lxc', 'dock', 'st', 'c1']; let t = f.find((x) => x.node.id === 'pve')!; for (const id of chain.slice(1)) { t = t.children.find((c) => c.node.id === id)!; expect(t).toBeTruthy(); }
  });
  it('cuts cycles without losing a node', () => {
    const f = buildForest([n('a', 'host', 'b'), n('b', 'host', 'a')]); const ids: string[] = []; const walk = (t: any) => { ids.push(t.node.id); t.children.forEach(walk); }; f.forEach(walk); expect(ids.sort()).toEqual(['a', 'b']);
  });
  it('places depth in columns and centres a parent over its children; collapsing folds the subtree', () => {
    const f = buildForest(nodes); const full = layoutForest(f, new Set()); const by = (id: string) => full.placed.find((p) => p.id === id)!;
    expect(by('pve').x).toBe(0); expect(by('c1').x).toBe(4 * (CELL.w + CELL.gx)); expect(by('st').y).toBe((by('c1').y + by('c2').y) / 2);
    const folded = layoutForest(f, new Set(['st'])); expect(folded.placed.find((p) => p.id === 'c1')).toBeUndefined(); expect(folded.placed.find((p) => p.id === 'st')!.collapsed).toBe(true);
    expect(folded.height).toBeLessThan(full.height);
  });
  it('filters by text and by problems, keeping ancestors reachable', () => {
    expect([...matchingIds(nodes, 'c2', false)!].sort()).toEqual(['c2', 'dock', 'lxc', 'pve', 'st']);
    expect([...matchingIds(nodes, '', true)!].sort()).toEqual(['c2', 'dock', 'lxc', 'pve', 'st']); expect(matchingIds(nodes, '', false)).toBeUndefined();
  });
  it('never presents an unknown / stopped / maintenance resource as healthy', () => {
    for (const s of ['unknown', 'stopped', 'maintenance', 'not_configured']) expect(nodeTone(n('x', 'host', null, s))).toBe('muted');
    expect(nodeTone(n('x', 'host', null, 'operational'))).toBe('ok'); expect(hasProblem(n('x', 'host', null, 'down'))).toBe(true);
  });
  it('a voluntary stop is not a problem and a proposal carries no health verdict', () => {
    const base: any = { id: 'x', name: 'x', type: 'host', kind: 'standalone', review: 'accepted', parentId: null, live: { status: 'offline', state: 'stopped' } };
    expect(hasProblem(base)).toBe(false);
    expect(hasProblem({ ...base, live: { status: 'offline', state: 'down' } })).toBe(true);
    expect(hasProblem({ ...base, review: 'proposed', live: { status: 'offline', state: 'down' } })).toBe(false);
    expect(nodeTone({ ...base, review: 'proposed', live: { status: 'online', state: 'operational' } })).toBe('muted');
  });
});

describe('V4 — many childless resources are laid out as one grid block', () => {
  it('12 leaves under one host never overlap and use more than one column', async () => {
    const { autoLayout, NODE } = await import('../frontend/src/lib/topologyLayout.js');
    const mk = (id: string, parentId: string | null): any => ({ id, name: id, type: 'service', kind: 'container', parentId, review: 'accepted', layout: null });
    const nodes = [mk('h', null), ...Array.from({ length: 12 }, (_, i) => mk(`c${i}`, 'h'))];
    const { pos, shown } = autoLayout(nodes, new Set());
    expect(shown.length).toBe(13);
    const xs = new Set(nodes.slice(1).map((n) => pos.get(n.id)!.x)); expect(xs.size).toBeGreaterThan(1);
    const r = nodes.map((n) => pos.get(n.id)!);
    for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) {
      const o = r[i].x < r[j].x + NODE.w && r[j].x < r[i].x + NODE.w && r[i].y < r[j].y + NODE.h && r[j].y < r[i].y + NODE.h; expect(o).toBe(false);
    }
  });
});
