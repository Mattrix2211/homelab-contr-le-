// Dashboard templates (proposed, never imposed). Built ONLY from widget types that exist in the catalogue and that the user can
// use right now: a template that would hold fewer than two usable widgets is not offered, and no placeholder widget is ever created for a module that is not built.
// "Sport", "Objectifs", "Équipage" and "Maison" have no widget yet: they are listed in docs/B3-03-WIDGETS.md as future templates.
import { randomUUID } from "node:crypto";
import type { Principal, SnapshotLike } from "../authz.js";
import { canUseType, visibleHostIds } from "./access.js";
import { catalogEntry } from "./catalog.js";
import { flowCells } from "./migrate.js";
import { SCHEMA_VERSION, type DashboardConfig, type DashboardItem, type Format, type Target } from "./model.js";

interface Part { type: string; w: number; format?: Format; settings?: Record<string, unknown> }
export interface TemplateDef { id: string; title: string; description: string; target: Target; parts: Part[] }

export const TEMPLATES: TemplateDef[] = [
  { id: "my-day", title: "Ma journée", description: "Tâches, calendrier, échéances et alertes.", target: "home",
    parts: [{ type: "tasks", w: 6 }, { type: "calendar", w: 6 }, { type: "finance-upcoming", w: 6 }, { type: "alerts", w: 6 }] },
  { id: "finances", title: "Finances", description: "Chiffres du mois et échéances.", target: "home",
    parts: [{ type: "finance-summary", w: 6, format: "detail" }, { type: "finance-upcoming", w: 6, format: "detail" }] },
  { id: "homelab", title: "Homelab", description: "Machines, services critiques et alertes.", target: "home",
    parts: [{ type: "homelab-summary", w: 4 }, { type: "alerts", w: 4 }, { type: "critical-services", w: 4 }, { type: "host-metrics", w: 4, settings: { __host: 0 } }, { type: "host-metrics", w: 4, settings: { __host: 1 } }, { type: "quick-actions", w: 4 }] },
  { id: "household", title: "Foyer", description: "Foyer, raccourcis, tâches et calendrier.", target: "home",
    parts: [{ type: "household", w: 4 }, { type: "shortcuts", w: 8 }, { type: "tasks", w: 6 }, { type: "calendar", w: 6 }] },
];

/** A template must still make a dashboard: with fewer usable widgets than this it is not offered. */
const MIN_WIDGETS = 2;
const newId = () => "w" + randomUUID().replace(/-/g, "").slice(0, 10);

/** The templates this user can start from now (each reduced to its usable parts), without leaking anything the user cannot see. */
export function templatesFor(p: Principal, target: Target, snap: SnapshotLike) {
  const hosts = visibleHostIds(p, snap);
  return TEMPLATES.filter((t) => t.target === target).map((t) => ({ t, config: build(p, t, hosts) })).filter((x) => x.config.items.length >= MIN_WIDGETS).map((x) => ({ id: x.t.id, title: x.t.title, description: x.t.description, widgets: x.config.items.length }));
}

export function buildTemplate(p: Principal, id: string, target: Target, snap: SnapshotLike): DashboardConfig | null {
  const t = TEMPLATES.find((x) => x.id === id && x.target === target);
  if (!t) return null;
  const c = build(p, t, visibleHostIds(p, snap));
  return c.items.length >= MIN_WIDGETS ? c : null;
}

function build(p: Principal, t: TemplateDef, hosts: string[]): DashboardConfig {
  const items: DashboardItem[] = [];
  const widths: number[] = [];
  for (const part of t.parts) {
    const e = catalogEntry(part.type);
    if (!e || !canUseType(p, e)) continue;
    const settings = { ...(part.settings ?? {}) };
    if ("__host" in settings) {                                  // one machine per slot, only the ones the user may see; none left = the slot is skipped (never an unconfigured card)
      const host = hosts[settings.__host as number];
      delete settings.__host;
      if (!host) continue;
      settings.hostId = host;
    }
    items.push({ id: newId(), type: part.type, format: part.format ?? e.defaultFormat, settings });
    widths.push(part.w);
  }
  return { schema: SCHEMA_VERSION, items, layouts: { desktop: flowCells(items.map((it, i) => ({ id: it.id, w: widths[i] }))), mobile: items.map((it, order) => ({ i: it.id, order, hidden: false })) } };
}
