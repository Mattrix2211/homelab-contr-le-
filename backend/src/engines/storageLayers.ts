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
