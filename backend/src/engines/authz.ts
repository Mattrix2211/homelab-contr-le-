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

function levelRank(l: GrantLevel) {
  return l === "operate" ? 2 : 1;
}

export interface VisibleSet {
  hosts: Set<string>;
  services: Set<string>;
  containers: Set<string>; // container names
  operable: { hosts: Set<string>; services: Set<string>; containers: Set<string> };
}

export function computeScope(grants: ResourceGrantRow[], snap: SnapshotLike): VisibleSet {
  const v: VisibleSet = {
    hosts: new Set(), services: new Set(), containers: new Set(),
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
      if (s) add("hosts", s.hostId, "view"); // see where it runs, never operate it
    } else {
      add("containers", g.resource_id, g.level);
    }
  }
  return v;
}

export function filterSnapshot<T extends SnapshotLike>(p: Principal, snap: T): T {
  if (isFullTech(p)) return snap;
  const v = computeScope(grantsRepo.listForUser(p.id), snap);
  return {
    ...snap,
    hosts: snap.hosts.filter((h) => v.hosts.has(h.id)),
    services: snap.services.filter((s) => v.services.has(s.id)),
    containers: snap.containers.filter((c) => v.containers.has(c.name) || v.containers.has(c.id)),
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
