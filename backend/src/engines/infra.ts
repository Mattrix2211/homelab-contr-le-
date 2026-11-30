// Dynamic topology: nodes (hosts, services, devices) and relations, with stable ids, discovery proposals that need validation,
// manual creation, rename / icon / role / layout, hide / archive, voluntary stop and maintenance. The static registry only SEEDS it.
import { randomUUID } from "node:crypto";
import { db } from "../db/client.js";
import { HOSTS, SERVICES, DOCKER_HOST_ID, type HostDef, type ServiceDef } from "../config/registry.js";

export type NodeType = "host" | "service" | "device";
export type Review = "proposed" | "accepted" | "hidden" | "archived";
export interface InfraNode {
  id: string; type: NodeType; kind: string; name: string; icon: string | null; role: string; address: string;
  source: "registry" | "discovered" | "manual"; externalRef: string | null; review: Review; expected: "running" | "stopped";
  maintenanceUntil: string | null; maintenanceReason: string | null; parentId: string | null; critical: boolean; meta: Record<string, any>; layout: { x: number; y: number } | null;
  firstSeenAt: string; lastSeenAt: string | null;
}
export interface InfraEdge { id: string; from: string; to: string; kind: "depends_on" | "hosted_on" | "connected_to" }

const rowToNode = (r: any): InfraNode => ({
  id: r.id, type: r.type, kind: r.kind, name: r.name, icon: r.icon, role: r.role, address: r.address, source: r.source, externalRef: r.external_ref,
  review: r.review, expected: r.expected, maintenanceUntil: r.maintenance_until, maintenanceReason: r.maintenance_reason ?? null, parentId: r.parent_id, critical: !!r.critical,
  meta: JSON.parse(r.meta || "{}"), layout: r.layout ? JSON.parse(r.layout) : null, firstSeenAt: r.first_seen_at, lastSeenAt: r.last_seen_at,
});

// One-time seeding from the legacy registry: historical ids are kept so existing grants keep working. Idempotent.
export function seedFromRegistry(): void {
  const ins = db.prepare(`INSERT OR IGNORE INTO infra_nodes (id, type, kind, name, role, address, source, review, critical, parent_id, meta)
    VALUES (?, ?, ?, ?, ?, ?, 'registry', 'accepted', ?, ?, ?)`);
  db.transaction(() => {
    for (const h of HOSTS) ins.run(h.id, "host", h.kind, h.name, h.role, h.ip, h.critical ? 1 : 0, null, JSON.stringify({ dockerHost: h.id === DOCKER_HOST_ID }));
    for (const s of SERVICES) ins.run(s.id, "service", "service", s.name, s.category, "", s.critical ? 1 : 0, s.hostId,
      JSON.stringify({ category: s.category, hostId: s.hostId, containerNames: s.containerNames, dependsOn: s.dependsOn }));
    const edge = db.prepare("INSERT OR IGNORE INTO infra_edges (id, from_id, to_id, kind) VALUES (?, ?, ?, ?)");
    for (const s of SERVICES) {
      edge.run(`${s.id}->hosted_on->${s.hostId}`, s.id, s.hostId, "hosted_on");
      for (const d of s.dependsOn ?? []) if (d !== "docker") edge.run(`${s.id}->depends_on->${d}`, s.id, d, "depends_on");
    }
  })();
}

export function listNodes(opts: { includeInactive?: boolean } = {}): InfraNode[] {
  const rows = db.prepare(opts.includeInactive ? "SELECT * FROM infra_nodes ORDER BY type, name" : "SELECT * FROM infra_nodes WHERE review = 'accepted' ORDER BY type, name").all();
  return rows.map(rowToNode);
}
export const getNode = (id: string): InfraNode | undefined => { const r = db.prepare("SELECT * FROM infra_nodes WHERE id = ?").get(id); return r ? rowToNode(r) : undefined; };
export function listEdges(): InfraEdge[] {
  return (db.prepare("SELECT id, from_id, to_id, kind FROM infra_edges").all() as any[]).map((r) => ({ id: r.id, from: r.from_id, to: r.to_id, kind: r.kind }));
}

// Definitions consumed by the monitoring engine (accepted, not hidden/archived). Falls back to the registry if the table is empty.
const ensureSeeded = () => { if (!(db.prepare("SELECT COUNT(*) n FROM infra_nodes").get() as { n: number }).n) seedFromRegistry(); };
export function activeHostDefs(): HostDef[] {
  ensureSeeded();
  const nodes = listNodes().filter((n) => n.type === "host");
  return nodes.map((n) => ({ id: n.id, name: n.name, role: n.role, ip: n.address || "unknown", kind: (["proxmox", "truenas"].includes(n.kind) ? n.kind : "standalone") as HostDef["kind"], critical: n.critical }));
}
export function activeServiceDefs(): ServiceDef[] {
  ensureSeeded();
  const nodes = listNodes().filter((n) => n.type === "service");
  const activeHosts = new Set(listNodes().filter((n) => n.type === "host").map((n) => n.id));
  return nodes.filter((n) => !n.meta.hostId || activeHosts.has(n.meta.hostId)).map((n) => ({
    id: n.id, name: n.name, category: (n.meta.category ?? "platform") as ServiceDef["category"], hostId: (n.meta.hostId ?? "") as ServiceDef["hostId"],
    containerNames: n.meta.containerNames, critical: n.critical, dependsOn: n.meta.dependsOn,
  }));
}
export function dockerHostId(): string { ensureSeeded(); return listNodes().find((n) => n.type === "host" && n.meta.dockerHost)?.id ?? DOCKER_HOST_ID; }

// Voluntary stop / maintenance: such a resource is not an incident (no alert, no automation).
export function isExpectedStopped(id: string, now = Date.now()): boolean {
  const n = db.prepare("SELECT expected, maintenance_until FROM infra_nodes WHERE id = ?").get(id) as { expected: string; maintenance_until: string | null } | undefined;
  if (!n) return false;
  return n.expected === "stopped" || (!!n.maintenance_until && new Date(n.maintenance_until).getTime() > now);
}

export interface NodeInput { type?: NodeType; kind?: string; name?: string; icon?: string | null; role?: string; address?: string; parentId?: string | null; critical?: boolean;
  expected?: "running" | "stopped"; maintenanceUntil?: string | null; maintenanceReason?: string | null; layout?: { x: number; y: number } | null; review?: Review; meta?: Record<string, any> }

export function createManualNode(i: Required<Pick<NodeInput, "type" | "kind" | "name">> & NodeInput): string {
  const id = `manual:${randomUUID()}`;
  db.prepare(`INSERT INTO infra_nodes (id, type, kind, name, icon, role, address, source, review, expected, parent_id, critical, meta, layout)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'manual', 'accepted', ?, ?, ?, ?, ?)`)
    .run(id, i.type, i.kind, i.name.trim(), i.icon ?? null, i.role ?? "", i.address ?? "", i.expected ?? "running", i.parentId ?? null, i.critical ? 1 : 0, JSON.stringify(i.meta ?? {}), i.layout ? JSON.stringify(i.layout) : null);
  return id;
}
export function updateNode(id: string, i: NodeInput): boolean {
  const cur = getNode(id); if (!cur) return false;
  db.prepare(`UPDATE infra_nodes SET name = ?, icon = ?, role = ?, address = ?, kind = ?, parent_id = ?, critical = ?, expected = ?, maintenance_until = ?, maintenance_reason = ?, layout = ?, review = ?, meta = ?, updated_at = datetime('now') WHERE id = ?`)
    .run((i.name ?? cur.name).trim(), i.icon === undefined ? cur.icon : i.icon, i.role ?? cur.role, i.address ?? cur.address, i.kind ?? cur.kind,
      i.parentId === undefined ? cur.parentId : i.parentId, (i.critical ?? cur.critical) ? 1 : 0, i.expected ?? cur.expected,
      i.maintenanceUntil === undefined ? cur.maintenanceUntil : i.maintenanceUntil, i.maintenanceUntil === null ? null : (i.maintenanceReason === undefined ? cur.maintenanceReason : i.maintenanceReason), i.layout === undefined ? (cur.layout ? JSON.stringify(cur.layout) : null) : (i.layout ? JSON.stringify(i.layout) : null),
      i.review ?? cur.review, JSON.stringify({ ...cur.meta, ...(i.meta ?? {}) }), id);
  return true;
}
export function addEdge(from: string, to: string, kind: InfraEdge["kind"]): { error?: string; id?: string } {
  if (from === to) return { error: "self_edge" };
  if (!getNode(from) || !getNode(to)) return { error: "not_found" };
  const id = `${from}->${kind}->${to}`;
  db.prepare("INSERT OR IGNORE INTO infra_edges (id, from_id, to_id, kind) VALUES (?, ?, ?, ?)").run(id, from, to, kind);
  return { id };
}
export const removeEdge = (id: string) => db.prepare("DELETE FROM infra_edges WHERE id = ?").run(id).changes > 0;

// ---- discovery ----
export interface Candidate { source: "discovered"; externalRef: string; type: NodeType; kind: string; name: string; address?: string; parentId?: string | null; meta?: Record<string, any> }
// Reconcile what was seen with the stored topology. Never deletes. A candidate matching an existing node (same stable ref, or a container
// already bound to a service/host) only refreshes last_seen_at; otherwise it becomes a PROPOSAL that an operator must validate.
export function reconcileDiscovery(cands: Candidate[], now = new Date().toISOString()): { proposed: number; refreshed: number; matched: number } {
  let proposed = 0, refreshed = 0, matched = 0;
  const bound = new Set<string>();
  for (const n of listNodes({ includeInactive: true })) for (const c of (n.meta.containerNames ?? []) as string[]) bound.add(`docker:${c}`);
  const sel = db.prepare("SELECT id FROM infra_nodes WHERE source = 'discovered' AND external_ref = ?");
  const touch = db.prepare("UPDATE infra_nodes SET last_seen_at = ? WHERE id = ?");
  const ins = db.prepare(`INSERT INTO infra_nodes (id, type, kind, name, address, source, external_ref, review, parent_id, meta, first_seen_at, last_seen_at)
    VALUES (?, ?, ?, ?, ?, 'discovered', ?, 'proposed', ?, ?, ?, ?)`);
  db.transaction(() => {
    for (const c of cands) {
      const have = sel.get(c.externalRef) as { id: string } | undefined;
      if (have) { touch.run(now, have.id); refreshed++; continue; }
      if (bound.has(c.externalRef)) { matched++; continue; }                 // already represented (legacy service bound to this container)
      ins.run(`discovered:${c.externalRef}`, c.type, c.kind, c.name, c.address ?? "", c.externalRef, c.parentId ?? null, JSON.stringify(c.meta ?? {}), now, now);
      proposed++;
    }
  })();
  return { proposed, refreshed, matched };
}

// Candidates from what the collectors actually see (stable references, never display names that can change).
export function containerCandidates(containers: { name: string; image: string }[], dockerHost: string): Candidate[] {
  return containers.map((c) => ({ source: "discovered" as const, externalRef: `docker:${c.name}`, type: "service" as const, kind: "container", name: c.name, parentId: dockerHost, meta: { image: c.image, containerNames: [c.name], hostId: dockerHost, category: "platform" } }));
}
export function guestCandidates(guests: { vmid: number; name: string; type: "qemu" | "lxc" }[], pveNode: string, hostId: string | null): Candidate[] {
  return guests.map((g) => ({ source: "discovered" as const, externalRef: `pve:${pveNode}:${g.vmid}`, type: "device" as const, kind: g.type === "lxc" ? "lxc" : "vm", name: g.name || `${g.type} ${g.vmid}`, parentId: hostId, meta: { vmid: g.vmid, pveNode } }));
}
