import { describe, it, expect } from 'vitest';
import { classifyFs, dedupeByDevice } from '../backend/src/engines/storageLayers.js';

// B3-05e v3: physical partition / logical volume / pool / share are named from the labels, never guessed; one device mounted twice is one measure.
describe('storage layers', () => {
  it('names the layer behind a file system from its device and type', () => {
    expect(classifyFs({ device: '/dev/mapper/pve-root', fstype: 'ext4' }).kind).toBe('logical_volume');
    expect(classifyFs({ device: '/dev/nvme0n1p2', fstype: 'ext4' }).kind).toBe('physical_partition');
    expect(classifyFs({ device: '/dev/sda1', fstype: 'xfs' }).kind).toBe('physical_partition');
    expect(classifyFs({ device: 'tank/media', fstype: 'zfs' }).kind).toBe('pool_dataset');
    expect(classifyFs({ device: '192.0.2.22:/mnt/tank', fstype: 'nfs4' }).kind).toBe('network_share');
    expect(classifyFs({ device: 'overlay', fstype: 'overlay' }).kind).toBe('virtual');
    expect(classifyFs({ device: 'weird', fstype: 'foo' }).kind).toBe('unknown');           // never more than the labels say
    expect(classifyFs({}).kind).toBe('unknown');
  });
  it('counts a device mounted several times once, under its shortest mount point', () => {
    const s = (mountpoint: string, device: string) => ({ metric: { mountpoint, device, fstype: 'ext4' } });
    const r = dedupeByDevice([s('/var/lib/docker/volumes/x/_data', '/dev/sda1'), s('/', '/dev/sda1'), s('/mnt/data', '/dev/sdb1'), { metric: { mountpoint: '/solo' } }]);
    expect(r).toHaveLength(3);
    const root = r.find((x) => x.series.metric.device === '/dev/sda1')!; expect(root.series.metric.mountpoint).toBe('/'); expect(root.alsoMountedAt).toEqual(['/var/lib/docker/volumes/x/_data']);
  });
});
