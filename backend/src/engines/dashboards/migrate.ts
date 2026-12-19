// Lazy, idempotent migration of the legacy layouts (user_preferences.home_layout / cockpit_layout) into `dashboards`.
// The legacy columns are never modified or removed (rollback = ignore the new table).
import { randomUUID } from "node:crypto";
import { db, } from "../../db/client.js";
import { dashboardsRepo, userPreferencesRepo } from "../../db/repo.js";
import { catalogEntry, CATALOG } from "./catalog.js";
import type { Principal } from "../authz.js";
import { canUseType } from "./access.js";
import { setupPending } from "../setupChecklist.js";
import { GRID_COLS, SCHEMA_VERSION, type DashboardConfig, type DashboardItem, type DesktopCell, type MobileCell, type Target } from "./model.js";

interface LegacyWidget { id: string; visible: boolean; size: "s" | "m" | "l"; x?: number; y?: number; w?: number; h?: number }
const WIDTH = { s: 4, m: 6, l: 12 } as const;
const DEFAULT_HEIGHT: Record<string, number> = { tasks: 8, calendar: 8, finance: 5, upcoming: 7, alerts: 5, homelab: 5, household: 5, shortcuts: 5 };
const LEGACY_HOME_ORDER = ["tasks", "calendar", "finance", "upcoming", "alerts", "homelab", "household", "shortcuts"];
const num = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

/** `h` only when the legacy layout stored one (the user's own size); otherwise the card follows its content. */
const heightOf = (w: LegacyWidget): number | "auto" => (num(w.h) ? Math.max(2, w.h) : "auto");

/** Same flow placement as frontend/src/lib/homeGrid.ts#toLayout (checked equal by tests/dashboards-migrate.test.ts). */
function flow(vis: LegacyWidget[]) {
  const dims = (w: LegacyWidget) => ({ w: num(w.w) ? Math.min(GRID_COLS, Math.max(2, w.w)) : WIDTH[w.size], h: num(w.h) ? Math.max(2, w.h) : DEFAULT_HEIGHT[w.id] ?? 6 });
  const placed = new Map<string, { x: number; y: number; w: number; h: number }>();
  let bottom = 0;
  for (const w of vis) {
    if (!(num(w.x) && num(w.y))) continue;
    const d = dims(w);
    const it = { x: Math.min(w.x, GRID_COLS - d.w), y: w.y, ...d };
    placed.set(w.id, it); bottom = Math.max(bottom, it.y + it.h);
  }
  let x = 0, y = bottom, rowH = 0;
  return vis.map((w) => {
    const done = placed.get(w.id);
    if (done) return { id: w.id, ...done };
    const d = dims(w);
    if (x + d.w > GRID_COLS) { x = 0; y += rowH; rowH = 0; }
    const it = { id: w.id, x, y, ...d };
    x += d.w; rowH = Math.max(rowH, d.h);
    return it;
  });
}

/** Legacy home layout -> dashboard config. Unknown legacy ids are dropped (as the legacy reconcile did); new ids are appended visible. */
export function homeLayoutToConfig(layout: { widgets?: LegacyWidget[]; mobileOrder?: string[] } | null | undefined, opts: { usable?: (type: string) => boolean; setup?: boolean } = {}): DashboardConfig {
  const known = new Set(LEGACY_HOME_ORDER);
  const widgets: LegacyWidget[] = [];
  for (const w of layout?.widgets ?? []) if (known.has(w.id) && !widgets.some((x) => x.id === w.id)) widgets.push(w);
  for (const id of LEGACY_HOME_ORDER) if (!widgets.some((w) => w.id === id)) widgets.push({ id, visible: true, size: id === "tasks" || id === "calendar" ? "m" : "s" });
  const typeOf = (legacyId: string) => CATALOG.find((c) => c.legacyHomeId === legacyId)!.type;
  // Only what this account can actually use: a card that can only say "not available" is noise. Nothing else changes (positions of the kept widgets are the legacy ones).
  if (opts.usable) for (let i = widgets.length - 1; i >= 0; i--) if (!opts.usable(typeOf(widgets[i].id))) widgets.splice(i, 1);
  const items: DashboardItem[] = widgets.map((w) => ({ id: w.id, type: typeOf(w.id), format: catalogEntry(typeOf(w.id))!.defaultFormat, settings: {} }));
  const visible = widgets.filter((w) => w.visible);
  const pos = new Map(flow(visible).map((p) => [p.id, p]));
  // hidden widgets keep their stored geometry when they had one, otherwise they will flow in when re-shown (editor)
  const desktop: DesktopCell[] = widgets.map((w) => {
    const p = pos.get(w.id);
    if (p) return { i: w.id, x: p.x, y: p.y, w: p.w, h: heightOf(w), hidden: false };
    const d = { w: num(w.w) ? Math.min(GRID_COLS, Math.max(2, w.w)) : WIDTH[w.size], h: heightOf(w) };
    return { i: w.id, x: num(w.x) ? Math.min(w.x, GRID_COLS - d.w) : 0, y: num(w.y) ? w.y : 0, ...d, hidden: true };
  });
  // phone: the user's own order when saved (widgets missing from it last, in desktop reading order), else the reading order
  const reading = [...visible].sort((a, b) => { const A = pos.get(a.id)!, B = pos.get(b.id)!; return A.y - B.y || A.x - B.x; });
  const rank = (id: string) => { const i = layout?.mobileOrder?.indexOf(id) ?? -1; return i === -1 ? Number.MAX_SAFE_INTEGER : i; };
  const phone = layout?.mobileOrder?.length ? [...reading].sort((a, b) => rank(a.id) - rank(b.id) || reading.indexOf(a) - reading.indexOf(b)) : reading;
  let order = 0;
  const mobile: MobileCell[] = phone.map((w) => ({ i: w.id, order: order++, hidden: false }));
  for (const w of widgets) if (!w.visible) mobile.push({ i: w.id, order: order++, hidden: true });
  const config: DashboardConfig = { schema: SCHEMA_VERSION, items, layouts: { desktop, mobile } };
  return opts.setup ? withSetupCard(config) : config;
}

/** Puts the "Premiers pas" card first (full width, height follows its content); everything else moves down by the card's place only. */
export function withSetupCard(c: DashboardConfig): DashboardConfig {
  if (c.items.some((i) => i.type === "setup-checklist")) return c;
  const id = "setup";
  const SHIFT = 3;
  return {
    ...c,
    items: [{ id, type: "setup-checklist", format: "standard", settings: {} }, ...c.items],
    layouts: {
      desktop: [{ i: id, x: 0, y: 0, w: GRID_COLS, h: "auto", hidden: false }, ...c.layouts.desktop.map((d) => (d.hidden ? d : { ...d, y: d.y + SHIFT }))],
      mobile: [{ i: id, order: 0, hidden: false }, ...c.layouts.mobile.map((m) => ({ ...m, order: m.order + 1 }))],
    },
  };
}

const COCKPIT_SECTIONS = ["quickActions", "machines", "services", "resources"] as const;
const COCKPIT_TYPE: Record<string, { type: string; w: number }> = {
  status: { type: "cockpit-status", w: 7 }, alerts: { type: "alerts", w: 5 }, activity: { type: "cockpit-activity", w: 6 },
  quickActions: { type: "cockpit-quick-actions", w: 12 }, machines: { type: "cockpit-machines", w: 12 },
  services: { type: "cockpit-services", w: 6 }, resources: { type: "cockpit-resources", w: 6 }, containers: { type: "cockpit-containers", w: 6 },
};
// Problems come first in both lists; these limits make the two cards that share the last row about as tall as each other.
const DEFAULT_SETTINGS: Record<string, Record<string, unknown>> = { activity: { limit: 6 }, containers: { limit: 5 } };
const FORMAT_OF: Record<string, "standard" | "detail"> = { status: "detail", quickActions: "detail", machines: "detail", services: "detail" };

/** Left→right, wrapping at 12 columns. y is an order key only (heights follow the content, the grid compacts upwards). */
export function flowCells(list: { id: string; w: number; hidden?: boolean }[]): DesktopCell[] {
  let x = 0, y = 0, rowH = 0;
  return list.map((it) => {
    const w = Math.min(GRID_COLS, it.w);
    if (it.hidden) return { i: it.id, x: 0, y: 0, w, h: "auto" as const, hidden: true };
    if (x + w > GRID_COLS) { x = 0; y += rowH; rowH = 0; }
    const c: DesktopCell = { i: it.id, x, y, w, h: "auto", hidden: false };
    x += w; rowH = Math.max(rowH, 6);
    return c;
  });
}

/**
 * Legacy cockpit sections (order + visibility) -> the Cockpit dashboard. The four legacy sections keep their order and visibility;
 * the global state and the alerts (always shown on the legacy page) come first, "Activité récente" follows the "resources" section's
 * visibility (it was part of it). "Conteneurs Docker" is new: visible by default, hidden when the user had customised the old layout.
 */
export function cockpitLayoutToConfig(layout: { id: string; visible: boolean }[] | null | undefined, opts: { usable?: (type: string) => boolean } = {}): DashboardConfig {
  const customised = !!layout?.length;
  const saved = (layout ?? []).filter((s, i, a) => (COCKPIT_SECTIONS as readonly string[]).includes(s.id) && a.findIndex((x) => x.id === s.id) === i);
  const sections = [...saved, ...COCKPIT_SECTIONS.filter((id) => !saved.some((s) => s.id === id)).map((id) => ({ id, visible: true }))];
  const resVisible = sections.find((s) => s.id === "resources")?.visible ?? true;
  const order: { id: string; hidden: boolean }[] = [
    { id: "status", hidden: false }, { id: "alerts", hidden: false },
    ...sections.map((s) => ({ id: s.id, hidden: !s.visible })),
    { id: "containers", hidden: customised }, { id: "activity", hidden: !resVisible },
  ];
  const kept = order.filter((o) => !opts.usable || opts.usable(COCKPIT_TYPE[o.id].type));
  const items: DashboardItem[] = kept.map((o) => ({ id: o.id, type: COCKPIT_TYPE[o.id].type, format: FORMAT_OF[o.id] ?? "standard", settings: DEFAULT_SETTINGS[o.id] ?? {} }));
  // Pairs share a row only when both halves exist: status | alerts, services | resources, containers | activity. A card whose partner is not there takes the full width.
  const shown = (id: string) => kept.some((o) => o.id === id && !o.hidden);
  const width = (id: string) => {
    const partner: Record<string, string> = { status: "alerts", alerts: "status", activity: "containers", containers: "activity", services: "resources", resources: "services" };
    return partner[id] && !shown(partner[id]) ? GRID_COLS : COCKPIT_TYPE[id].w;
  };
  const desktop = flowCells(kept.map((o) => ({ id: o.id, w: width(o.id), hidden: o.hidden })));
  const mobile: MobileCell[] = kept.map((o, order) => ({ i: o.id, order, hidden: o.hidden }));
  return { schema: SCHEMA_VERSION, items, layouts: { desktop, mobile } };
}

/** Creates the user's first dashboard for `target` from the legacy preferences when none exists yet. Safe to call repeatedly and concurrently.
 *  With a principal, the default layout only holds widgets this account can use (and the "Premiers pas" card while it still has something to say). */
export function ensureMigrated(userId: string, target: Target, principal?: Principal): void {
  if (dashboardsRepo.countForTarget(userId, target) > 0) return;
  const prefs = userPreferencesRepo.get(userId);
  const parse = (s: string | null | undefined) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };   // a corrupt legacy value must not block the user
  const usable = principal ? (type: string) => { const e = catalogEntry(type); return !!e && canUseType(principal, e); } : undefined;
  const legacyHome = parse(prefs?.home_layout);
  // the "Premiers pas" widget is added to a never-customised Home only: a customised layout keeps every stored coordinate (it gets the same card above it instead)
  const config = target === "home"
    ? homeLayoutToConfig(legacyHome, { usable, setup: !!principal && !legacyHome && setupPending(principal) })
    : cockpitLayoutToConfig(parse(prefs?.cockpit_layout), { usable });
  db.transaction(() => {
    if (dashboardsRepo.countForTarget(userId, target) > 0) return;
    dashboardsRepo.insert({ id: randomUUID(), userId, target, name: target === "home" ? "Accueil" : "Cockpit", position: 0, isDefault: true, config });
  })();
}
