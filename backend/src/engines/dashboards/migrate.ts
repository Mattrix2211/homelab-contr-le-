// Lazy, idempotent migration of the legacy layouts (user_preferences.home_layout / cockpit_layout) into `dashboards`.
// The legacy columns are never modified or removed (rollback = ignore the new table).
import { randomUUID } from "node:crypto";
import { db, } from "../../db/client.js";
import { dashboardsRepo, userPreferencesRepo } from "../../db/repo.js";
import { catalogEntry, CATALOG } from "./catalog.js";
import { GRID_COLS, SCHEMA_VERSION, type DashboardConfig, type DashboardItem, type DesktopCell, type MobileCell, type Target } from "./model.js";

interface LegacyWidget { id: string; visible: boolean; size: "s" | "m" | "l"; x?: number; y?: number; w?: number; h?: number }
const WIDTH = { s: 4, m: 6, l: 12 } as const;
const DEFAULT_HEIGHT: Record<string, number> = { tasks: 8, calendar: 8, finance: 5, upcoming: 7, alerts: 5, homelab: 5, household: 5, shortcuts: 5 };
const LEGACY_HOME_ORDER = ["tasks", "calendar", "finance", "upcoming", "alerts", "homelab", "household", "shortcuts"];
const num = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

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
export function homeLayoutToConfig(layout: { widgets?: LegacyWidget[]; mobileOrder?: string[] } | null | undefined): DashboardConfig {
  const known = new Set(LEGACY_HOME_ORDER);
  const widgets: LegacyWidget[] = [];
  for (const w of layout?.widgets ?? []) if (known.has(w.id) && !widgets.some((x) => x.id === w.id)) widgets.push(w);
  for (const id of LEGACY_HOME_ORDER) if (!widgets.some((w) => w.id === id)) widgets.push({ id, visible: true, size: id === "tasks" || id === "calendar" ? "m" : "s" });
  const typeOf = (legacyId: string) => CATALOG.find((c) => c.legacyHomeId === legacyId)!.type;
  const items: DashboardItem[] = widgets.map((w) => ({ id: w.id, type: typeOf(w.id), format: catalogEntry(typeOf(w.id))!.defaultFormat, settings: {} }));
  const visible = widgets.filter((w) => w.visible);
  const pos = new Map(flow(visible).map((p) => [p.id, p]));
  // hidden widgets keep their stored geometry when they had one, otherwise they will flow in when re-shown (editor)
  const desktop: DesktopCell[] = widgets.map((w) => {
    const p = pos.get(w.id);
    if (p) return { i: w.id, x: p.x, y: p.y, w: p.w, h: p.h, hidden: false };
    const d = { w: num(w.w) ? Math.min(GRID_COLS, Math.max(2, w.w)) : WIDTH[w.size], h: num(w.h) ? Math.max(2, w.h) : DEFAULT_HEIGHT[w.id] ?? 6 };
    return { i: w.id, x: num(w.x) ? Math.min(w.x, GRID_COLS - d.w) : 0, y: num(w.y) ? w.y : 0, ...d, hidden: true };
  });
  // phone: the user's own order when saved (widgets missing from it last, in desktop reading order), else the reading order
  const reading = [...visible].sort((a, b) => { const A = pos.get(a.id)!, B = pos.get(b.id)!; return A.y - B.y || A.x - B.x; });
  const rank = (id: string) => { const i = layout?.mobileOrder?.indexOf(id) ?? -1; return i === -1 ? Number.MAX_SAFE_INTEGER : i; };
  const phone = layout?.mobileOrder?.length ? [...reading].sort((a, b) => rank(a.id) - rank(b.id) || reading.indexOf(a) - reading.indexOf(b)) : reading;
  let order = 0;
  const mobile: MobileCell[] = phone.map((w) => ({ i: w.id, order: order++, hidden: false }));
  for (const w of widgets) if (!w.visible) mobile.push({ i: w.id, order: order++, hidden: true });
  return { schema: SCHEMA_VERSION, items, layouts: { desktop, mobile } };
}

const COCKPIT_SECTIONS = ["quickActions", "machines", "services", "resources"] as const;
const COCKPIT_TYPE: Record<(typeof COCKPIT_SECTIONS)[number], string> = { quickActions: "cockpit-quick-actions", machines: "cockpit-machines", services: "cockpit-services", resources: "cockpit-resources" };
/** Legacy cockpit sections (order + visibility) -> one composite widget per section, same order/visibility. */
export function cockpitLayoutToConfig(layout: { id: string; visible: boolean }[] | null | undefined): DashboardConfig {
  const saved = (layout ?? []).filter((s, i, a) => (COCKPIT_SECTIONS as readonly string[]).includes(s.id) && a.findIndex((x) => x.id === s.id) === i);
  const all = [...saved, ...COCKPIT_SECTIONS.filter((id) => !saved.some((s) => s.id === id)).map((id) => ({ id, visible: true }))];
  let y = 0;
  const items: DashboardItem[] = all.map((s) => ({ id: s.id, type: COCKPIT_TYPE[s.id as (typeof COCKPIT_SECTIONS)[number]], format: "detail", settings: {} }));
  const desktop: DesktopCell[] = all.map((s) => { const c: DesktopCell = { i: s.id, x: 0, y, w: GRID_COLS, h: "auto", hidden: !s.visible }; y += 8; return c; });
  const mobile: MobileCell[] = all.map((s, order) => ({ i: s.id, order, hidden: !s.visible }));
  return { schema: SCHEMA_VERSION, items, layouts: { desktop, mobile } };
}

/** Creates the user's first dashboard for `target` from the legacy preferences when none exists yet. Safe to call repeatedly and concurrently. */
export function ensureMigrated(userId: string, target: Target): void {
  if (dashboardsRepo.countForTarget(userId, target) > 0) return;
  const prefs = userPreferencesRepo.get(userId);
  const parse = (s: string | null | undefined) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };   // a corrupt legacy value must not block the user
  const config = target === "home" ? homeLayoutToConfig(parse(prefs?.home_layout)) : cockpitLayoutToConfig(parse(prefs?.cockpit_layout));
  db.transaction(() => {
    if (dashboardsRepo.countForTarget(userId, target) > 0) return;
    dashboardsRepo.insert({ id: randomUUID(), userId, target, name: target === "home" ? "Accueil" : "Cockpit", position: 0, isDefault: true, config });
  })();
}
