// Access rules for dashboard widgets. Deny by default; evaluated against the user's CURRENT rights (on save AND on read),
// so a right removed after the dashboard was saved makes the widget "blocked" instead of leaking data.
import { grantsRepo } from "../../db/repo.js";
import { computeScope, isFullTech, type Principal, type SnapshotLike } from "../authz.js";
import { canAccessSpace, householdsOf, spacesVisibleTo } from "../households.js";
import { catalogEntry, type WidgetCatalogEntry } from "./catalog.js";
import type { DashboardItem } from "./model.js";

/** True if the user can reach at least one space where `module` is enabled with the given level (private spaces count: owner only). */
export function hasModuleAccess(userId: string, module: string, level: "read" | "write"): boolean {
  for (const h of householdsOf(userId)) {
    for (const s of spacesVisibleTo(userId, h.id)) if (canAccessSpace(userId, s.id, module, level)) return true;
  }
  return false;
}

export function canUseType(p: Principal, e: WidgetCatalogEntry): boolean {
  if (e.needs.module && !hasModuleAccess(p.id, e.needs.module.module, e.needs.module.level)) return false;
  if (e.needs.tech === "full" && !isFullTech(p)) return false;
  if (e.needs.tech === "any" && !isFullTech(p) && grantsRepo.listForUser(p.id).length === 0) return false;
  return true;
}

/** Hosts / services whose details the user may see (a host seen only as context, name without metrics, does not count). */
function visibleResources(p: Principal, snap: SnapshotLike) {
  if (isFullTech(p)) return { hosts: new Set(snap.hosts.map((h) => h.id)), services: new Set(snap.services.map((s) => s.id)) };
  const v = computeScope(grantsRepo.listForUser(p.id), snap);
  return { hosts: new Set([...v.hosts].filter((h) => !v.contextHosts.has(h))), services: v.services };
}

export type Blocked = "type_unavailable" | "resource_unavailable";

/** Why an item cannot be shown to this user right now, or null. Never reveals whether the resource exists. */
export function blockedReason(p: Principal, it: DashboardItem, snap: SnapshotLike, vis = visibleResources(p, snap)): Blocked | null {
  const e = catalogEntry(it.type);
  if (!e || !canUseType(p, e)) return "type_unavailable";
  for (const r of e.resources) {
    const v = it.settings[r.key];
    if (typeof v !== "string") continue;
    if (!(r.kind === "host" ? vis.hosts : vis.services).has(v)) return "resource_unavailable";
  }
  return null;
}

export function blockedItems(p: Principal, items: DashboardItem[], snap: SnapshotLike): Record<string, Blocked> {
  const vis = visibleResources(p, snap);
  const out: Record<string, Blocked> = {};
  for (const it of items) { const b = blockedReason(p, it, snap, vis); if (b) out[it.id] = b; }
  return out;
}
