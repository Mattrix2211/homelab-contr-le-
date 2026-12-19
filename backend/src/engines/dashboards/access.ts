// Access rules for dashboard widgets. Deny by default; evaluated against the user's CURRENT rights (on save AND on read),
// so a right removed after the dashboard was saved makes the widget "blocked" instead of leaking data.
import { grantsRepo } from "../../db/repo.js";
import { canViewResourceAlerts, computeScope, isFullTech, type Principal, type SnapshotLike } from "../authz.js";
import { canAccessSpace, householdsOf, moduleEnabled, spacesVisibleTo } from "../households.js";
import { catalogEntry, type WidgetCatalogEntry } from "./catalog.js";
import type { DashboardItem } from "./model.js";

/** True if the user can reach at least one space where `module` is enabled with the given level (private spaces count: owner only). */
export function hasModuleAccess(userId: string, module: string, level: "read" | "write"): boolean {
  for (const h of householdsOf(userId)) {
    for (const s of spacesVisibleTo(userId, h.id)) if (canAccessSpace(userId, s.id, module, level)) return true;
  }
  return false;
}

/** Why a module is out of reach: switched off in every household of the user (visible to them in "Foyer"), or simply not granted. */
export function moduleStatus(userId: string, module: string, level: "read" | "write"): "ok" | "disabled" | "denied" {
  if (hasModuleAccess(userId, module, level)) return "ok";
  const hh = householdsOf(userId);
  return hh.length > 0 && hh.every((h) => !moduleEnabled(h.id, module)) ? "disabled" : "denied";
}

const techOk = (p: Principal, e: WidgetCatalogEntry) =>
  e.needs.tech === "none" || isFullTech(p) || (e.needs.tech === "any" && grantsRepo.listForUser(p.id).length > 0) || (e.needs.tech === "alerts" && canViewResourceAlerts(p));

export function canUseType(p: Principal, e: WidgetCatalogEntry): boolean {
  if (e.needs.module && !hasModuleAccess(p.id, e.needs.module.module, e.needs.module.level)) return false;
  return techOk(p, e);
}

/** Hosts / services whose details the user may see (a host seen only as context, name without metrics, does not count). */
function visibleResources(p: Principal, snap: SnapshotLike) {
  if (isFullTech(p)) return { hosts: new Set(snap.hosts.map((h) => h.id)), services: new Set(snap.services.map((s) => s.id)) };
  const v = computeScope(grantsRepo.listForUser(p.id), snap);
  return { hosts: new Set([...v.hosts].filter((h) => !v.contextHosts.has(h))), services: v.services };
}

/** type_unavailable: not granted (or no technical access); module_disabled: the module is switched off for the user's households; resource_unavailable: host/service not reachable for them (removed or not granted: deliberately not told apart). */
/** Ids of the hosts whose details this user may see (for templates). */
export const visibleHostIds = (p: Principal, snap: SnapshotLike): string[] => [...visibleResources(p, snap).hosts];

export type Blocked = "type_unavailable" | "module_disabled" | "resource_unavailable";

/** Why an item cannot be shown to this user right now, or null. Never reveals whether the resource exists. */
export function blockedReason(p: Principal, it: DashboardItem, snap: SnapshotLike, vis = visibleResources(p, snap), onRead = false): Blocked | null {
  const e = catalogEntry(it.type);
  if (!e) return "type_unavailable";
  if (e.needs.module) {
    const m = moduleStatus(p.id, e.needs.module.module, e.needs.module.level);
    if (m === "disabled") return "module_disabled";
    if (m === "denied") return "type_unavailable";
  }
  if (!techOk(p, e)) return "type_unavailable";
  for (const r of e.resources) {
    const v = it.settings[r.key];
    if (typeof v !== "string") continue;
    // A full-technical account is allowed to see every machine: when one is missing from the snapshot at READ time it is gone or unreachable, not "forbidden".
    // The widget says so itself and the configuration is kept (nothing is ever deleted because a source is down). A NEW or changed id is still checked at save time.
    if (onRead && isFullTech(p)) continue;
    if (!(r.kind === "host" ? vis.hosts : vis.services).has(v)) return "resource_unavailable";
  }
  return null;
}

export function blockedItems(p: Principal, items: DashboardItem[], snap: SnapshotLike): Record<string, Blocked> {
  const vis = visibleResources(p, snap);
  const out: Record<string, Blocked> = {};
  for (const it of items) { const b = blockedReason(p, it, snap, vis, true); if (b) out[it.id] = b; }
  return out;
}
