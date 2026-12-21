import { beforeAll, describe, expect, it } from 'vitest';
import { runMigrations, db } from '../backend/src/db/client.js';
import { createManualNode, getNode, guestCandidates, reconcileDiscovery, listNodes } from '../backend/src/engines/infra.js';

// B3-05e v3: a Proxmox guest that is already represented (by hand, under another name) is not proposed a second time.
beforeAll(() => { delete process.env.LEGACY_REGISTRY_SEED; runMigrations(); });

describe('discovery of Proxmox guests', () => {
  it('matches an existing resource by vmid instead of proposing "docker" next to "Docker (LXC 100)"', () => {
    const pve = createManualNode({ type: 'host', kind: 'proxmox', name: 'Hyperviseur' });
    createManualNode({ type: 'host', kind: 'lxc', name: 'Docker (LXC 100)', parentId: pve, meta: { vmid: 100, dockerHost: true } });
    const r = reconcileDiscovery(guestCandidates([{ vmid: 100, name: 'docker', type: 'lxc' } as never, { vmid: 101, name: 'autre', type: 'lxc' } as never], 'pve', pve));
    expect(r.proposed).toBe(1); expect(r.matched).toBe(1);
    const proposed = listNodes({ includeInactive: true }).filter((n) => n.review === 'proposed').map((n) => n.name);
    expect(proposed).toEqual(['autre']);
  });
  it('a second collection does not duplicate either', () => {
    const before = (db.prepare("SELECT COUNT(*) n FROM infra_nodes").get() as { n: number }).n; const pve = listNodes({ includeInactive: true }).find((n) => n.kind === 'proxmox')!.id;
    reconcileDiscovery(guestCandidates([{ vmid: 100, name: 'docker', type: 'lxc' } as never, { vmid: 101, name: 'autre', type: 'lxc' } as never], 'pve', pve));
    expect((db.prepare("SELECT COUNT(*) n FROM infra_nodes").get() as { n: number }).n).toBe(before); expect(getNode).toBeTypeOf('function');
  });
});
