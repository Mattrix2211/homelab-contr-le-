// B3-05e v3: physical storage, logical volume and file system are three different things. node_filesystem_* describes the LAST one only: a mount point,
// its file system type and the block device behind it. From those labels we say what the device is — never more than they tell, "unknown" otherwise.
export type StorageLayerKind = "physical_partition" | "logical_volume" | "pool_dataset" | "network_share" | "virtual" | "unknown";
export interface StorageLayer { kind: StorageLayerKind; label: string; device: string; fstype: string }
export const LAYER_LABEL: Record<StorageLayerKind, string> = {
  physical_partition: "Partition d’un disque physique", logical_volume: "Volume logique", pool_dataset: "Pool ou jeu de données", network_share: "Partage réseau", virtual: "Système de fichiers virtuel", unknown: "Support non identifié",
};

export function classifyFs(metric: Record<string, string>): StorageLayer {
  const device = metric.device ?? "", fstype = (metric.fstype ?? "").toLowerCase(); const mk = (kind: StorageLayerKind): StorageLayer => ({ kind, label: LAYER_LABEL[kind], device, fstype });
  if (["nfs", "nfs4", "cifs", "smb", "smbfs", "sshfs", "9p"].includes(fstype) || /^[\w.-]+:\//.test(device) || /^\/\/[^/]/.test(device)) return mk("network_share");
  if (["zfs", "btrfs"].includes(fstype) && !device.startsWith("/dev/")) return mk("pool_dataset");
  if (fstype === "zfs") return mk("pool_dataset");
  if (/^\/dev\/mapper\//.test(device) || /^\/dev\/(dm-\d+|[\w-]+\/[\w-]+)$/.test(device)) return mk("logical_volume");
  if (/^\/dev\/(sd[a-z]+\d*|vd[a-z]+\d*|xvd[a-z]+\d*|nvme\d+n\d+(p\d+)?|mmcblk\d+(p\d+)?|hd[a-z]+\d*)$/.test(device)) return mk("physical_partition");
  if (/^(overlay|tmpfs|shm|none|devtmpfs)$/.test(device) || ["overlay", "tmpfs", "fuse.lxcfs"].includes(fstype)) return mk("virtual");
  return mk("unknown");
}

/** The same device mounted several times (bind mounts, btrfs subvolumes, a Docker volume on the root disk) is ONE measure: counting it twice would double the alerts and the forecasts.
 *  The shortest mount point speaks for it; the others are listed as "also mounted at". */
export function dedupeByDevice<T extends { metric: Record<string, string> }>(series: T[]): { series: T; alsoMountedAt: string[] }[] {
  const groups = new Map<string, T[]>(); const alone: T[] = [];
  for (const s of series) { const d = s.metric.device; if (!d || d === "none") alone.push(s); else groups.set(`${d}|${s.metric.fstype ?? ""}`, [...(groups.get(`${d}|${s.metric.fstype ?? ""}`) ?? []), s]); }
  const out = [...groups.values()].map((g) => { const sorted = [...g].sort((a, b) => (a.metric.mountpoint ?? "").length - (b.metric.mountpoint ?? "").length || (a.metric.mountpoint ?? "").localeCompare(b.metric.mountpoint ?? "")); return { series: sorted[0], alsoMountedAt: sorted.slice(1).map((x) => x.metric.mountpoint ?? "?") }; });
  return [...out, ...alone.map((s) => ({ series: s, alsoMountedAt: [] as string[] }))];
}

/** Files Docker / the init system bind-mount from the host disk into a container (node_exporter then reports each one as a "disk"). They are the SAME disk as the
 *  one that holds them: an alert must name the disk, not "/etc/hosts". */
const TECHNICAL_MOUNT = /^\/(etc\/(hosts|hostname|resolv\.conf|sysctl\.d|modprobe\.d|modules-load\.d)|var\/lib\/(docker|containers)\/.*|run\/.*|snap\/.*)$/;
export const isTechnicalMount = (mountpoint: string) => TECHNICAL_MOUNT.test(mountpoint);
/** What to call a measured file system for a human: the mount point, except for technical bind mounts where the device (or "partition système") is the honest name. */
export const fsDisplayName = (mountpoint: string, layer: { device: string }) => (isTechnicalMount(mountpoint) ? (layer.device ? `partition système ${layer.device}` : "partition système") : mountpoint);

/** The same file system reached through different device labels (a bind mount seen as another block device, an overlay over the root disk) reports
 *  EXACTLY the same size and free space: a distinct disk practically never does. Merge those, keep the shortest mount point, list the others. Needs both figures. */
/** When two device labels describe one file system, the support is the most specific one (a real partition beats a label like zram or an unknown device). */
const LAYER_RANK: Record<string, number> = { physical_partition: 0, logical_volume: 1, pool_dataset: 1, network_share: 2, unknown: 3, virtual: 4 };
const rankOf = (l: { kind?: string }) => LAYER_RANK[l.kind ?? "unknown"] ?? 3;
export interface FsEntry { mountpoint: string; layer: { fstype: string; kind?: string }; sizeBytes: number | null; availBytes: number | null; alsoMountedAt: string[] }
export function mergeSameFs<T extends FsEntry>(entries: T[]): T[] {
  const out: T[] = []; const by = new Map<string, T>();
  for (const e of entries) {
    if (e.sizeBytes === null || e.availBytes === null || e.sizeBytes <= 0) { out.push(e); continue; }
    const key = `${e.layer.fstype}|${e.sizeBytes}|${e.availBytes}`; const have = by.get(key);
    if (!have) { by.set(key, e); out.push(e); continue; }
    const [keep, drop] = (e.mountpoint.length < have.mountpoint.length || (isTechnicalMount(have.mountpoint) && !isTechnicalMount(e.mountpoint))) ? [e, have] : [have, e];
    if (rankOf(drop.layer) < rankOf(keep.layer)) keep.layer = drop.layer as typeof keep.layer;   // the mount point stays the readable one, the support is the most specific label
    keep.alsoMountedAt = [...new Set([...keep.alsoMountedAt, drop.mountpoint, ...drop.alsoMountedAt])].filter((m) => m !== keep.mountpoint);
    if (keep !== have) { out[out.indexOf(have)] = keep; by.set(key, keep); }
  }
  return out;
}
