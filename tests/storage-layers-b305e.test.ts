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

import { mergeSameFs, isTechnicalMount, fsDisplayName } from '../backend/src/engines/storageLayers.js';
describe('V4: same file system under two device labels, technical mounts', () => {
  const e = (mountpoint: string, device: string, size: number | null, avail: number | null, fstype = 'ext4') => ({ mountpoint, layer: { fstype, device }, sizeBytes: size, availBytes: avail, alsoMountedAt: [] as string[] });
  it('identical type, size and free space = one file system: shortest mount point speaks, the other is listed', () => {
    const r = mergeSameFs([e('/etc/hosts', '/dev/mmcblk0p7', 1e10, 1.26e9), e('/tmp', '/dev/zram2', 1e10, 1.26e9)]);
    expect(r).toHaveLength(1); expect(r[0].mountpoint).toBe('/tmp'); expect(r[0].alsoMountedAt).toEqual(['/etc/hosts']);
  });
  it('different sizes stay two disks (a real saturation is never hidden), and unknown sizes are never merged', () => {
    expect(mergeSameFs([e('/etc/hosts', 'a', 1e10, 1.2e9), e('/tmp', 'b', 2e9, 2.6e8)])).toHaveLength(2);
    expect(mergeSameFs([e('/a', 'a', null, null), e('/b', 'b', null, null)])).toHaveLength(2);
  });
  it('a technical bind mount never represents the disk when a real mount point carries the same file system', () => {
    const r = mergeSameFs([e('/etc/hosts', 'd', 5e9, 1e9), e('/data', 'd2', 5e9, 1e9)]);
    expect(r).toHaveLength(1); expect(r[0].mountpoint).toBe('/data');
  });
  it('technical mounts are named after their partition', () => {
    expect(isTechnicalMount('/etc/hosts')).toBe(true); expect(isTechnicalMount('/tmp')).toBe(false); expect(isTechnicalMount('/')).toBe(false);
    expect(fsDisplayName('/etc/hosts', { device: '/dev/mmcblk0p7' })).toBe('partition système /dev/mmcblk0p7');
    expect(fsDisplayName('/data', { device: 'x' })).toBe('/data');
  });
});
