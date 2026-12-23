// Technical authorization (L1-B). Two independent axes:
//  - role (viewer/operator/admin): what *kind* of thing the user may do;
//  - tech_scope + resource_grants: *which* technical resources it applies to.
// A 'restricted' user is deny-by-default: they see and act only on resources
// explicitly granted. Grants cascade down the topology: a host grant covers
// that host's services and their containers; a service grant covers its
// container. 'operate' includes 'view'. Roles still cap actions (a viewer
// with an 'operate' grant cannot act: runAction enforces minRole).
//
// Limit (documented in docs/v2/13-Menaces.md): 'admin' is a technical
// administrator and can always change scopes/grants; this axis does NOT
// protect future business modules (finance etc.), which get their own
// per-user spaces and never inherit from the technical role.

import type { Request } from "express";
import { ACTIONS } from "./actions.js";
import { grantsRepo, type GrantLevel, type ResourceGrantRow, type Role, type TechScope } from "../db/repo.js";
import type { ContainerInfo, HostStatus, ServiceStatus } from "../types.js";

export interface Principal {
  id: string;
  role: Role;
  tech_scope: TechScope;
  alerts_view?: number;
}

export interface SnapshotLike {
  hosts: HostStatus[];
  services: ServiceStatus[];
  containers: ContainerInfo[];
  generatedAt: string;
}

const ROLE_RANK: Record<Role, number> = { viewer: 1, operator: 2, admin: 3 };

export function isFullTech(p: Principal): boolean {
  return p.tech_scope === "all";
}

/** Technical access at all: full scope, or at least one explicit grant. A restricted account with nothing granted has no Homelab. */
export function hasTechAccess(p: Principal): boolean {
  return isFullTech(p) || grantsRepo.listForUser(p.id).length > 0;
}

/** May see the alerts of the resources explicitly granted to them (permission off by default). Never the global stream. */
export function canViewResourceAlerts(p: Principal): boolean {
  return !isFullTech(p) && p.alerts_view === 1 && grantsRepo.listForUser(p.id).length > 0;
}

function levelRank(l: GrantLevel) {
  return l === "operate" ? 2 : 1;
}

export interface VisibleSet {
  hosts: Set<string>;
  contextHosts: Set<string>; // hosts visible only to show where a granted service runs: name yes, address / internals no
  services: Set<string>;
  containers: Set<string>; // container names
  operable: { hosts: Set<string>; services: Set<string>; containers: Set<string> };
}

export function computeScope(grants: ResourceGrantRow[], snap: SnapshotLike): VisibleSet {
  const v: VisibleSet = {
    hosts: new Set(), contextHosts: new Set(), services: new Set(), containers: new Set(),
    operable: { hosts: new Set(), services: new Set(), containers: new Set() },
  };
  const add = (kind: "hosts" | "services" | "containers", id: string, level: GrantLevel) => {
    v[kind].add(id);
    if (levelRank(level) >= 2) v.operable[kind].add(id);
  };
  const svcContainer = (s: ServiceStatus) => s.containerName;
  for (const g of grants) {
    if (g.resource_type === "host") {
      add("hosts", g.resource_id, g.level);
      for (const s of snap.services.filter((x) => x.hostId === g.resource_id)) {
        add("services", s.id, g.level);
        if (svcContainer(s)) add("containers", svcContainer(s)!, g.level);
      }
    } else if (g.resource_type === "service") {
      add("services", g.resource_id, g.level);
      const s = snap.services.find((x) => x.id === g.resource_id);
      if (s?.containerName) add("containers", s.containerName, g.level);
      if (s) { add("hosts", s.hostId, "view"); v.contextHosts.add(s.hostId); } // see where it runs, never operate it
    } else {
      add("containers", g.resource_id, g.level);
    }
  }
  // a host that is ALSO granted directly is not "context only"
  for (const g of grants) if (g.resource_type === "host") v.contextHosts.delete(g.resource_id);
  return v;
}

// A host visible ONLY to show where a granted service runs keeps its name and presented state, nothing else: no address, role, type
// (which would reveal "Proxmox", "TrueNAS"...), measures, last-seen date, nor reason text (reasons name the integrations behind it).
function contextHost(h: HostStatus): HostStatus {
  return { id: h.id, name: h.name, role: "", ip: "", kind: "standalone", status: h.status, state: h.state } as HostStatus;
}

export function filterSnapshot<T extends SnapshotLike>(p: Principal, snap: T): T {
  if (isFullTech(p)) return snap;
  return filterSnapshotWith(grantsRepo.listForUser(p.id), snap);
}

// Same filtering with an explicit grant list (used by the diagnostic to SIMULATE profiles without touching any account).
export function filterSnapshotWith<T extends SnapshotLike>(grants: ResourceGrantRow[], snap: T): T {
  const v = computeScope(grants, snap);
  return {
    ...snap,
    // Metadata is protected like metrics: a host visible only as context loses its address and Prometheus instance.
    hosts: snap.hosts.filter((h) => v.hosts.has(h.id)).map((h) => (v.contextHosts.has(h.id) ? contextHost(h) : h)),
    services: snap.services.filter((s) => v.services.has(s.id)),
    // stack / networks / volumes describe the layout of the Docker host: full-tech only
    // `replacedBy` names ANOTHER container: it is kept only when the successor is visible to this account too (a name is information)
    containers: snap.containers.filter((c) => v.containers.has(c.name) || v.containers.has(c.id)).map(({ stack: _s, networks: _n, volumes: _v, ...c }) => (c.replacedBy && !v.containers.has(c.replacedBy) ? { ...c, replacedBy: undefined } : c)),
  };
}

// Resolves a container reference (id or name) to its name using the snapshot.
function containerName(snap: SnapshotLike, ref: string): string | undefined {
  return snap.containers.find((c) => c.id === ref || c.name === ref)?.name;
}

export function canViewContainer(p: Principal, snap: SnapshotLike, ref: string): boolean {
  if (isFullTech(p)) return true;
  const name = containerName(snap, ref);
  if (!name) return false;
  return computeScope(grantsRepo.listForUser(p.id), snap).containers.has(name);
}

export function canOperateContainer(p: Principal, snap: SnapshotLike, ref: string): boolean {
  if (ROLE_RANK[p.role] < ROLE_RANK.operator) return false;
  if (isFullTech(p)) return true;
  const name = containerName(snap, ref);
  if (!name) return false;
  return computeScope(grantsRepo.listForUser(p.id), snap).operable.containers.has(name);
}

// Used by routers that have no per-resource model yet (Proxmox, TrueNAS,
// Home Assistant, backups...): only full-scope users reach them.
export function requireFullTech(req: Request, res: any, next: () => void) {
  if (!req.auth) return res.status(401).json({ error: "unauthenticated" });
  if (!isFullTech(req.auth.user)) return res.status(403).json({ error: "scope_restricted" });
  next();
}

// Can this principal run `actionKey` against `target` right now? Used by
// automations (identity = author) so a rule never outlives its author's rights.
// container.* targets are checked per resource; every other action family has
// no per-resource model yet and requires full technical scope.
export function canActOnTarget(p: Principal, actionKey: string, target: string, snap: SnapshotLike): boolean {
  const def = ACTIONS[actionKey];
  if (!def || ROLE_RANK[p.role] < ROLE_RANK[def.minRole]) return false;
  if (actionKey.startsWith("container.")) return canOperateContainer(p, snap, target);
  return isFullTech(p);
}

// Topology nodes/edges for a principal: full technical users see everything (including proposals, hidden and archived nodes, with
// their review state); restricted users only see granted hosts/services, with names and relations between VISIBLE nodes only.
// Devices (routers, switches, VMs...) have no per-resource grant model yet: they are denied by default for restricted users.
export function filterTopologyWith<N extends { id: string; type: string; kind: string; role: string; icon: string | null; parentId: string | null; address: string; meta: Record<string, any>; layout: any; review: string }, E extends { from: string; to: string }>(
  grants: ResourceGrantRow[], nodes: N[], edges: E[], snap: SnapshotLike
): { nodes: (N & { contextOnly?: boolean })[]; edges: E[] } {
  const v = computeScope(grants, snap);
  const out = nodes.filter((n) => n.review === "accepted" && ((n.type === "host" && v.hosts.has(n.id)) || (n.type === "service" && v.services.has(n.id))))
    .map((n) => (n.type === "host" && v.contextHosts.has(n.id)
      ? { ...n, address: "", role: "", kind: "host", icon: null, meta: {}, layout: null, parentId: null, contextOnly: true }
      : { ...n, meta: {}, layout: null }));
  const ids = new Set(out.map((n) => n.id));
  return { nodes: out, edges: edges.filter((e) => ids.has(e.from) && ids.has(e.to)) };
}
export function filterTopology<N extends { id: string; type: string; kind: string; role: string; icon: string | null; parentId: string | null; address: string; meta: Record<string, any>; layout: any; review: string }, E extends { from: string; to: string }>(
  p: Principal, nodes: N[], edges: E[], snap: SnapshotLike
): { nodes: (N & { contextOnly?: boolean })[]; edges: E[] } {
  if (isFullTech(p)) return { nodes, edges };
  return filterTopologyWith(grantsRepo.listForUser(p.id), nodes, edges, snap);
}
