// Dynamic topology: nodes (hosts, services, devices) and relations, with stable ids, discovery proposals that need validation,
// manual creation, rename / icon / role / layout, hide / archive, voluntary stop and maintenance. The static registry only SEEDS it.
import { randomUUID } from "node:crypto";
import { db } from "../db/client.js";
import { closeStop, openStop } from "./statePeriods.js";
import { scheduledOffNow } from "./schedules.js";
import { recreationBase, containerMatches } from "./lifecycle.js";
import { HOSTS, SERVICES, DOCKER_HOST_ID, type HostDef, type ServiceDef } from "../config/registry.js";

export type NodeType = "host" | "service" | "device";
export type Review = "proposed" | "accepted" | "hidden" | "archived";
export interface InfraNode {
  id: string; type: NodeType; kind: string; name: string; icon: string | null; role: string; address: string;
  source: "registry" | "discovered" | "manual"; externalRef: string | null; review: Review; expected: "running" | "stopped";
  groupName: string | null; duplicateOf: string | null;
  maintenanceUntil: string | null; maintenanceReason: string | null; parentId: string | null; critical: boolean; meta: Record<string, any>; layout: { x: number; y: number } | null;
  firstSeenAt: string; lastSeenAt: string | null; absentSince: string | null;
}
export interface InfraEdge { id: string; from: string; to: string; kind: "depends_on" | "hosted_on" | "connected_to" }

const rowToNode = (r: any): InfraNode => ({
  id: r.id, type: r.type, kind: r.kind, name: r.name, icon: r.icon, role: r.role, address: r.address, source: r.source, externalRef: r.external_ref,
  groupName: r.group_name ?? null, duplicateOf: r.duplicate_of ?? null, review: r.review, expected: r.expected, maintenanceUntil: r.maintenance_until, maintenanceReason: r.maintenance_reason ?? null, parentId: r.parent_id, critical: !!r.critical,
  meta: JSON.parse(r.meta || "{}"), layout: r.layout ? JSON.parse(r.layout) : null, firstSeenAt: r.first_seen_at, lastSeenAt: r.last_seen_at, absentSince: r.absent_since ?? null,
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
// The registry is a MIGRATION set, not a default topology: it is only injected into an empty topology when something already references its
// historical ids (access grants, alert history). A fresh install starts empty and lives on validated discovery — it never shows machines
// that do not exist. LEGACY_REGISTRY_SEED=1 forces the old behaviour (tests, upgrades from before the dynamic topology).
const legacyIds = () => [...HOSTS.map((h) => h.id), ...SERVICES.map((x) => x.id)];
export function legacyReferenced(): boolean {
  if (process.env.LEGACY_REGISTRY_SEED === "1") return true;
  const ids = legacyIds(), q = ids.map(() => "?").join(",");
  const g = db.prepare(`SELECT COUNT(*) n FROM resource_grants WHERE resource_id IN (${q})`).get(...ids) as { n: number };
  if (g.n) return true;
  const sources = ids.flatMap((i) => [`host:${i}`, `service:${i}`]);
  return !!(db.prepare(`SELECT COUNT(*) n FROM events WHERE source IN (${sources.map(() => "?").join(",")})`).get(...sources) as { n: number }).n;
}
const ensureSeeded = () => { if (!(db.prepare("SELECT COUNT(*) n FROM infra_nodes").get() as { n: number }).n && legacyReferenced()) seedFromRegistry(); };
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
export function dockerHostId(): string { ensureSeeded(); return listNodes().find((n) => n.meta.dockerHost)?.id ?? ""; }

// Voluntary stop / maintenance: such a resource is not an incident (no alert, no automation).
export function isExpectedStopped(id: string, now = Date.now()): boolean {
  const n = db.prepare("SELECT expected, maintenance_until FROM infra_nodes WHERE id = ?").get(id) as { expected: string; maintenance_until: string | null } | undefined;
  if (!n) return false;
  return n.expected === "stopped" || (!!n.maintenance_until && new Date(n.maintenance_until).getTime() > now) || scheduledOffNow(id, now);
}

export interface NodeInput { groupName?: string | null; type?: NodeType; kind?: string; name?: string; icon?: string | null; role?: string; address?: string; parentId?: string | null; critical?: boolean;
  expected?: "running" | "stopped"; maintenanceUntil?: string | null; maintenanceReason?: string | null; layout?: { x: number; y: number } | null; review?: Review; meta?: Record<string, any> }

export function createManualNode(i: Required<Pick<NodeInput, "type" | "kind" | "name">> & NodeInput): string {
  const id = `manual:${randomUUID()}`;
  if (i.expected === "stopped") openStop(id, "Déclaré arrêté à la création");
  db.prepare(`INSERT INTO infra_nodes (id, type, kind, name, icon, role, address, source, review, expected, parent_id, critical, meta, layout, group_name)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'manual', 'accepted', ?, ?, ?, ?, ?, ?)`)
    .run(id, i.type, i.kind, i.name.trim(), i.icon ?? null, i.role ?? "", i.address ?? "", i.expected ?? "running", i.parentId ?? null, i.critical ? 1 : 0, JSON.stringify(i.meta ?? {}), i.layout ? JSON.stringify(i.layout) : null, i.groupName?.trim() || null);
  return id;
}
export function updateNode(id: string, i: NodeInput): boolean {
  const cur = getNode(id); if (!cur) return false;
  db.prepare(`UPDATE infra_nodes SET name = ?, icon = ?, role = ?, address = ?, kind = ?, parent_id = ?, critical = ?, expected = ?, maintenance_until = ?, maintenance_reason = ?, layout = ?, review = ?, meta = ?, group_name = ?, updated_at = datetime('now') WHERE id = ?`)
    .run((i.name ?? cur.name).trim(), i.icon === undefined ? cur.icon : i.icon, i.role ?? cur.role, i.address ?? cur.address, i.kind ?? cur.kind,
      i.parentId === undefined ? cur.parentId : i.parentId, (i.critical ?? cur.critical) ? 1 : 0, i.expected ?? cur.expected,
      i.maintenanceUntil === undefined ? cur.maintenanceUntil : i.maintenanceUntil, i.maintenanceUntil === null ? null : (i.maintenanceReason === undefined ? cur.maintenanceReason : i.maintenanceReason), i.layout === undefined ? (cur.layout ? JSON.stringify(cur.layout) : null) : (i.layout ? JSON.stringify(i.layout) : null),
      i.review ?? cur.review, JSON.stringify({ ...cur.meta, ...(i.meta ?? {}) }), i.groupName === undefined ? cur.groupName : (i.groupName?.trim() || null), id);
  // B3-05e lot 5: remember voluntary-stop periods (excluded from availability) and apply the configurable resume rule when the resource is powered on again
  if (i.expected && i.expected !== cur.expected) {
    if (i.expected === "stopped") openStop(id, i.maintenanceReason ?? "");
    else { const end = closeStop(id); if (end && i.maintenanceUntil === undefined) db.prepare("UPDATE infra_nodes SET maintenance_until = ?, maintenance_reason = 'Reprise de supervision après arrêt volontaire' WHERE id = ?").run(new Date(end).toISOString(), id); }
  }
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
/** scope: prefixes of the external references this collection is authoritative for. Absence is only recorded from a healthy, NON-EMPTY collection. */
export function reconcileDiscovery(cands: Candidate[], now = new Date().toISOString(), scope: string[] = []): { proposed: number; refreshed: number; matched: number; absent: number; returned: number } {
  let proposed = 0, refreshed = 0, matched = 0, absent = 0, returned = 0;
  const bound = new Set<string>(); const boundGuests = new Set<number>();
  for (const n of listNodes({ includeInactive: true })) {
    for (const c of (n.meta.containerNames ?? []) as string[]) bound.add(`docker:${c}`);
    // a Proxmox guest already represented by a resource that carries its id (added by hand, or by an older discovery): never proposed a second time under another name
    if (typeof n.meta.vmid === "number" && !String(n.externalRef ?? "").startsWith("pve:")) boundGuests.add(n.meta.vmid);
  }
  const sel = db.prepare("SELECT id FROM infra_nodes WHERE source = 'discovered' AND external_ref = ?");
  const touch = db.prepare("UPDATE infra_nodes SET last_seen_at = ?, absent_since = NULL WHERE id = ?");
  const ins = db.prepare(`INSERT INTO infra_nodes (id, type, kind, name, address, source, external_ref, review, parent_id, meta, first_seen_at, last_seen_at)
    VALUES (?, ?, ?, ?, ?, 'discovered', ?, 'proposed', ?, ?, ?, ?)`);
  // a resource first seen BEFORE its host was known (a Proxmox guest discovered while the node was still unreachable) is left unattached: attach it once the host is known, never override an existing parent
  const fillParent = db.prepare("UPDATE infra_nodes SET parent_id = ? WHERE id = ? AND parent_id IS NULL AND source = 'discovered' AND review IN ('proposed', 'accepted')");
  const refs = new Set(cands.map((c) => c.externalRef));
  db.transaction(() => {
    for (const c of cands) {
      const have = sel.get(c.externalRef) as { id: string } | undefined;
      if (have) { touch.run(now, have.id); if (c.parentId) fillParent.run(c.parentId, have.id); refreshed++; continue; }
      if (bound.has(c.externalRef)) { matched++; continue; }                 // already represented (legacy service bound to this container)
      if (c.externalRef.startsWith("pve:") && typeof c.meta?.vmid === "number" && boundGuests.has(c.meta.vmid)) { matched++; continue; }
      // a Compose recreation in progress ("<12 hex>_name") is the same resource as "name", not a new one
      const base = c.externalRef.startsWith("docker:") ? recreationBase(c.externalRef.slice(7)) : null;
      if (base && (refs.has(`docker:${base}`) || bound.has(`docker:${base}`) || sel.get(`docker:${base}`))) { const o = sel.get(`docker:${base}`) as { id: string } | undefined; if (o) touch.run(now, o.id); matched++; continue; }
      ins.run(`discovered:${c.externalRef}`, c.type, c.kind, c.name, c.address ?? "", c.externalRef, c.parentId || null, JSON.stringify(c.meta ?? {}), now, now);
      proposed++;
    }
    if (scope.length && cands.length) {
      const seenNames = new Set(cands.filter((c) => c.externalRef.startsWith("docker:")).map((c) => c.externalRef.slice(7).toLowerCase().replace(/^[0-9a-f]{12}_/, "")));
      const rows = db.prepare("SELECT id, source, external_ref, meta, absent_since FROM infra_nodes WHERE review != 'archived'").all() as { id: string; source: string; external_ref: string | null; meta: string; absent_since: string | null }[];
      for (const r of rows) {
        let present: boolean | null = null;                                  // null = this collection says nothing about it
        if (r.source === "discovered" && r.external_ref && scope.some((p) => r.external_ref!.startsWith(p))) present = refs.has(r.external_ref) || (r.external_ref.startsWith("docker:") && seenNames.has(r.external_ref.slice(7).toLowerCase()));
        else if (scope.includes("docker:")) { const names = ((JSON.parse(r.meta || "{}").containerNames ?? []) as string[]); if (names.length) present = names.some((x) => [...seenNames].some((seen) => containerMatches(seen, x))); }
        if (present === false && !r.absent_since) { db.prepare("UPDATE infra_nodes SET absent_since = ? WHERE id = ?").run(now, r.id); absent++; }
        else if (present === true && r.absent_since) { db.prepare("UPDATE infra_nodes SET absent_since = NULL, last_seen_at = ? WHERE id = ?").run(now, r.id); returned++; }
      }
    }
  })();
  return { proposed, refreshed, matched, absent, returned };
}

// Candidates from what the collectors actually see (stable references, never display names that can change).
export function containerCandidates(containers: { name: string; image: string; stack?: string; composeService?: string }[], dockerHost: string): Candidate[] {
  // Compose stacks are proposed from the engine's own label (never guessed from names); a container is parented to its stack when it has one.
  const stacks = [...new Set(containers.map((c) => c.stack).filter((x): x is string => !!x))];
  const stackCands = stacks.map((st) => ({ source: "discovered" as const, externalRef: `stack:${st}`, type: "device" as const, kind: "stack", name: st, parentId: dockerHost || null, meta: { stack: st } }));
  const ctrs = containers.map((c) => ({ source: "discovered" as const, externalRef: `docker:${c.name}`, type: "service" as const, kind: "container", name: c.name,
    parentId: c.stack ? `discovered:stack:${c.stack}` : dockerHost, meta: { image: c.image, containerNames: [c.name], hostId: dockerHost, category: "platform", stack: c.stack, ...(c.composeService ? { composeService: c.composeService } : {}) } }));
  return [...stackCands, ...ctrs];
}

// Cross-source duplicates: the same machine seen by two systems. The duplicate is hidden and remembered (never proposed again);
// its children and relations move to the surviving node; access grants on the duplicate are NOT widened to the survivor.
export function mergeDuplicate(dupId: string, intoId: string): { error?: string } {
  const dup = getNode(dupId), into = getNode(intoId);
  if (!dup || !into) return { error: "not_found" };
  if (dupId === intoId) return { error: "self_merge" };
  db.transaction(() => {
    db.prepare("UPDATE infra_nodes SET parent_id = ? WHERE parent_id = ?").run(intoId, dupId);
    db.prepare("UPDATE OR IGNORE infra_edges SET from_id = ? WHERE from_id = ?").run(intoId, dupId);
    db.prepare("UPDATE OR IGNORE infra_edges SET to_id = ? WHERE to_id = ?").run(intoId, dupId);
    db.prepare("DELETE FROM infra_edges WHERE from_id = ? OR to_id = ? OR from_id = to_id").run(dupId, dupId);
    db.prepare("UPDATE infra_nodes SET review = 'hidden', duplicate_of = ?, updated_at = datetime('now') WHERE id = ?").run(intoId, dupId);
  })();
  return {};
}
export function guestCandidates(guests: { vmid: number; name: string; type: "qemu" | "lxc" }[], pveNode: string, hostId: string | null): Candidate[] {
  return guests.map((g) => ({ source: "discovered" as const, externalRef: `pve:${pveNode}:${g.vmid}`, type: "device" as const, kind: g.type === "lxc" ? "lxc" : "vm", name: g.name || `${g.type} ${g.vmid}`, parentId: hostId, meta: { vmid: g.vmid, pveNode } }));
}
