import { Agent, fetch as undiciFetch } from "undici";
import { env } from "../config/env.js";

let lastError: string | null = null;

export function proxmoxAvailable(): boolean {
  return env.proxmox.enabled && !!env.proxmox.baseUrl && !!env.proxmox.tokenId;
}

export function proxmoxLastError(): string | null {
  return lastError;
}

// Built lazily and rebuilt when the (GUI-editable) TLS setting changes.
let agentCache: { insecure: boolean; agent: Agent } | null = null;
function getAgent(): Agent {
  const insecure = env.proxmox.insecureTls;
  if (!agentCache || agentCache.insecure !== insecure) {
    agentCache = { insecure, agent: new Agent({ connect: { rejectUnauthorized: !insecure } }) };
  }
  return agentCache.agent;
}

async function pve<T = any>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const url = new URL(path, env.proxmox.baseUrl);
  const res = await undiciFetch(url, {
    method: init?.method ?? "GET",
    dispatcher: getAgent(),
    headers: {
      Authorization: `PVEAPIToken=${env.proxmox.tokenId}=${env.proxmox.tokenSecret}`,
      "Content-Type": "application/json",
    },
    body: init?.body ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) {
    throw new Error(`proxmox http ${res.status}`);
  }
  const json = (await res.json()) as any;
  return json.data as T;
}

// The node name comes from PROXMOX_NODE when set; otherwise it is read from the cluster (the only node, or the first one listed): no node name is assumed.
let nodeCache: { base: string; name: string } | null = null;
export async function pveNode(): Promise<string> {
  if (env.proxmox.node) return env.proxmox.node;
  if (nodeCache && nodeCache.base === env.proxmox.baseUrl) return nodeCache.name;
  const nodes = await pve<{ node: string }[]>("/api2/json/nodes");
  const name = nodes?.[0]?.node;
  if (!name) throw new Error("proxmox: aucun nœud remonté");
  nodeCache = { base: env.proxmox.baseUrl, name };
  return name;
}

export interface ProxmoxNodeStatus {
  status: string;
  uptime: number;
  cpu: number;
  memory: { used: number; total: number };
  rootfs: { used: number; total: number };
}

export async function getNodeStatus(): Promise<ProxmoxNodeStatus | null> {
  if (!proxmoxAvailable()) return null;
  try {
    const data = await pve<any>(`/api2/json/nodes/${await pveNode()}/status`);
    lastError = null;
    return {
      status: "online",
      uptime: data.uptime,
      cpu: data.cpu * 100,
      memory: { used: data.memory.used, total: data.memory.total },
      rootfs: { used: data.rootfs.used, total: data.rootfs.total },
    };
  } catch (err) {
    lastError = err instanceof Error ? err.message : String(err);
    return null;
  }
}

export interface ProxmoxGuest {
  vmid: number;
  name: string;
  type: "qemu" | "lxc";
  status: "running" | "stopped" | "paused" | "unknown";
  cpu: number;
  mem: number;
  maxmem: number;
  disk: number;
  maxdisk: number;
  uptime: number;
  lock?: string;
}

export async function listGuests(): Promise<ProxmoxGuest[]> {
  if (!proxmoxAvailable()) return [];
  try {
    const [vms, lxcs] = await Promise.all([
      pve<any[]>(`/api2/json/nodes/${await pveNode()}/qemu`),
      pve<any[]>(`/api2/json/nodes/${await pveNode()}/lxc`),
    ]);
    lastError = null;
    const map = (items: any[], type: "qemu" | "lxc"): ProxmoxGuest[] =>
      items.map((g) => ({
        vmid: g.vmid,
        name: g.name,
        type,
        status: g.status,
        cpu: (g.cpu ?? 0) * 100,
        mem: g.mem ?? 0,
        maxmem: g.maxmem ?? 0,
        disk: g.disk ?? 0,
        maxdisk: g.maxdisk ?? 0,
        uptime: g.uptime ?? 0,
        lock: g.lock || undefined,
      }));
    return [...map(vms, "qemu"), ...map(lxcs, "lxc")];
  } catch (err) {
    lastError = err instanceof Error ? err.message : String(err);
    return [];
  }
}

export type GuestAction = "start" | "shutdown" | "stop" | "reboot";

export async function performGuestAction(
  type: "qemu" | "lxc",
  vmid: number,
  action: GuestAction
): Promise<void> {
  if (!proxmoxAvailable()) throw new Error("proxmox_unavailable");
  await pve(`/api2/json/nodes/${await pveNode()}/${type}/${vmid}/status/${action}`, {
    method: "POST",
  });
}

export async function recentTasks(limit = 20) {
  if (!proxmoxAvailable()) return [];
  try {
    const data = await pve<any[]>(
      `/api2/json/nodes/${await pveNode()}/tasks?limit=${limit}`
    );
    lastError = null;
    return data;
  } catch (err) {
    lastError = err instanceof Error ? err.message : String(err);
    return [];
  }
}

// ---- read-only inventory for the hypervisor sheet (B3-05b). Every section is independent: one failing call never hides the others. ----
export interface PveStorage { id: string; type: string; content: string[]; usedBytes: number | null; totalBytes: number | null; active: boolean; shared: boolean }
export interface PveBackup { storage: string; vmid: number | null; volid: string; sizeBytes: number | null; createdAt: string | null }
export interface PveTask { upid: string; type: string; id: string; user: string; status: string | null; startedAt: string | null; endedAt: string | null; failed: boolean }
export type Section<T> = { ok: true; items: T[] } | { ok: false; error: string };
async function section<T>(f: () => Promise<T[]>): Promise<Section<T>> { try { return { ok: true, items: await f() }; } catch (e) { return { ok: false, error: e instanceof Error ? e.message : String(e) }; } }

export async function listStorages(): Promise<Section<PveStorage>> {
  return section(async () => (await pve<any[]>(`/api2/json/nodes/${await pveNode()}/storage`)).map((x) => ({
    id: String(x.storage), type: String(x.type ?? ""), content: String(x.content ?? "").split(",").filter(Boolean), usedBytes: Number.isFinite(x.used) ? x.used : null, totalBytes: Number.isFinite(x.total) ? x.total : null, active: x.active === 1 || x.active === true, shared: !!x.shared })));
}
export async function listBackups(storages: PveStorage[], perStorageCap = 200): Promise<Section<PveBackup>> {
  return section(async () => {
    const node = await pveNode(); const out: PveBackup[] = [];
    for (const st of storages.filter((s) => s.active && s.content.includes("backup"))) {
      const rows = await pve<any[]>(`/api2/json/nodes/${node}/storage/${encodeURIComponent(st.id)}/content?content=backup`);
      for (const r of rows.slice(0, perStorageCap)) out.push({ storage: st.id, vmid: Number.isFinite(Number(r.vmid)) ? Number(r.vmid) : null, volid: String(r.volid), sizeBytes: Number.isFinite(r.size) ? r.size : null, createdAt: r.ctime ? new Date(r.ctime * 1000).toISOString() : null });
    }
    return out;
  });
}
/** Snapshot counts per guest (the pseudo-snapshot "current" is not one). Capped: a large cluster never triggers hundreds of calls. */
export async function snapshotCounts(guests: ProxmoxGuest[], cap = 40): Promise<Map<number, number | null>> {
  const node = await pveNode(); const m = new Map<number, number | null>();
  await Promise.all(guests.slice(0, cap).map(async (g) => { try { m.set(g.vmid, (await pve<any[]>(`/api2/json/nodes/${node}/${g.type}/${g.vmid}/snapshot`)).filter((x) => x.name !== "current").length); } catch { m.set(g.vmid, null); } }));
  return m;
}
export async function listTasks(limit = 30): Promise<Section<PveTask>> {
  return section(async () => (await pve<any[]>(`/api2/json/nodes/${await pveNode()}/tasks?limit=${limit}`)).map((t) => ({
    upid: String(t.upid), type: String(t.type ?? ""), id: String(t.id ?? ""), user: String(t.user ?? ""), status: t.status ?? null,
    startedAt: t.starttime ? new Date(t.starttime * 1000).toISOString() : null, endedAt: t.endtime ? new Date(t.endtime * 1000).toISOString() : null,
    failed: !!t.status && t.status !== "OK" && !String(t.status).startsWith("WARNINGS") })));
}
