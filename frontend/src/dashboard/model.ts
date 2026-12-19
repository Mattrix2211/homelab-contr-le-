// Pure operations on a dashboard config (no React, no network): the editor, the engine and the tests share them.
// Desktop and mobile layouts are independent: an operation names the device it acts on and never touches the other layout.
import { metaOf } from "./meta";
import { GRID_COLS, MAX_ITEMS, type DashboardConfig, type DashboardItem, type DesktopCell, type Device, type Format, type MobileCell } from "./types";

const NONE: ReadonlySet<string> = new Set();
export const ROW_H = 40, ROW_GAP = 16;
export const rowsFor = (px: number) => Math.max(1, Math.ceil((px + ROW_GAP) / (ROW_H + ROW_GAP)));

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
export const itemOf = (c: DashboardConfig, id: string) => c.items.find((i) => i.id === id);
export const formatFor = (c: DashboardConfig, id: string, device: Device): Format => {
  const it = itemOf(c, id)!;
  return device === "mobile" ? c.layouts.mobile.find((m) => m.i === id)?.format ?? it.format : it.format;
};

/** Rows used by a desktop cell now: stored height, else measured content, else the type's default. */
export function rowsOfCell(c: DashboardConfig, cell: DesktopCell, measured: Record<string, number> = {}, reduced: ReadonlySet<string> = NONE): number {
  if (reduced.has(cell.i)) return Math.max(1, measured[cell.i] ?? 1);   // empty widget reduced to one line, whatever its stored height
  if (typeof cell.h === "number") return cell.h;
  const meta = metaOf(itemOf(c, cell.i)?.type ?? "");
  const geo = meta?.formats[itemOf(c, cell.i)?.format ?? "standard"];
  if (meta?.fixedRows) return meta.fixedRows;
  // automatic height = the content's own height (no minimum): a card never keeps empty room "just in case". The type's size only stands in until the content has been measured.
  if (measured[cell.i] !== undefined) return Math.max(1, measured[cell.i]);
  return Math.max(geo?.minH ?? 2, typeof geo?.h === "number" ? geo.h : 5);
}

export const visibleDesktop = (c: DashboardConfig) => c.layouts.desktop.filter((d) => !d.hidden && itemOf(c, d.i));
export const readingOrder = (cells: DesktopCell[]) => [...cells].sort((a, b) => a.y - b.y || a.x - b.x);
export const phoneOrder = (c: DashboardConfig, includeHidden = false): MobileCell[] =>
  [...c.layouts.mobile].filter((m) => itemOf(c, m.i) && (includeHidden || !m.hidden)).sort((a, b) => a.order - b.order);

/** Left→right, wrap to the next row, in the given order (used after a keyboard move; widths are kept). */
export function flowDesktop(c: DashboardConfig, ordered: DesktopCell[], measured: Record<string, number> = {}): DesktopCell[] {
  let x = 0, y = 0, rowH = 0;
  return ordered.map((cell) => {
    const w = Math.min(GRID_COLS, cell.w), h = rowsOfCell(c, cell, measured);
    if (x + w > GRID_COLS) { x = 0; y += rowH; rowH = 0; }
    const out = { ...cell, x, y };
    x += w; rowH = Math.max(rowH, h);
    return out;
  });
}

const withDesktop = (c: DashboardConfig, desktop: DesktopCell[]): DashboardConfig => ({ ...c, layouts: { ...c.layouts, desktop } });
const withMobile = (c: DashboardConfig, mobile: MobileCell[]): DashboardConfig => ({ ...c, layouts: { ...c.layouts, mobile } });

/** Keyboard/button alternative to dragging. Desktop: swap in reading order then re-flow. Mobile: swap `order` only. */
export function moveItem(c: DashboardConfig, id: string, delta: -1 | 1, device: Device, measured: Record<string, number> = {}): DashboardConfig {
  if (device === "mobile") {
    const list = phoneOrder(c), i = list.findIndex((m) => m.i === id), j = i + delta;
    if (i < 0 || j < 0 || j >= list.length) return c;
    const a = list[i], b = list[j];
    return withMobile(c, c.layouts.mobile.map((m) => (m.i === a.i ? { ...m, order: b.order } : m.i === b.i ? { ...m, order: a.order } : m)));
  }
  const vis = readingOrder(visibleDesktop(c)), i = vis.findIndex((d) => d.i === id), j = i + delta;
  if (i < 0 || j < 0 || j >= vis.length) return c;
  [vis[i], vis[j]] = [vis[j], vis[i]];
  const placed = new Map(flowDesktop(c, vis, measured).map((d) => [d.i, d]));
  return withDesktop(c, c.layouts.desktop.map((d) => placed.get(d.i) ?? d));
}

/** A drag/resize result from the grid. Cells that were "auto" and whose height did not change by hand stay "auto". */
export function applyGrid(c: DashboardConfig, grid: readonly { i: string; x: number; y: number; w: number; h: number }[], measured: Record<string, number> = {}, reduced: ReadonlySet<string> = NONE): DashboardConfig {
  const by = new Map(grid.map((g) => [g.i, g]));
  return withDesktop(c, c.layouts.desktop.map((d) => {
    const g = by.get(d.i);
    if (!g) return d;
    const keepAuto = d.h === "auto" && g.h === rowsOfCell(c, d, measured, reduced);
    // a reduced (empty) widget keeps its stored height: its one-line size is temporary
    if (reduced.has(d.i)) return { ...d, x: g.x, y: g.y, w: g.w };
    return { ...d, x: g.x, y: g.y, w: g.w, h: keepAuto ? "auto" : g.h };
  }));
}

const newId = () => "w" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-3);

export function addItem(c: DashboardConfig, type: string, format: Format, settings: Record<string, unknown> = {}): DashboardConfig {
  const meta = metaOf(type);
  if (!meta || c.items.length >= MAX_ITEMS) return c;
  const id = newId(), geo = meta.formats[format];
  const bottom = c.layouts.desktop.filter((d) => !d.hidden).reduce((m, d) => Math.max(m, d.y + rowsOfCell(c, d)), 0);
  const order = c.layouts.mobile.reduce((m, d) => Math.max(m, d.order + 1), 0);
  const item: DashboardItem = { id, type, format, settings };
  return {
    ...c, items: [...c.items, item],
    layouts: { desktop: [...c.layouts.desktop, { i: id, x: 0, y: bottom, w: geo.w, h: geo.h, hidden: false }], mobile: [...c.layouts.mobile, { i: id, order, hidden: false }] },
  };
}
export function removeItem(c: DashboardConfig, id: string): DashboardConfig {
  return { ...c, items: c.items.filter((i) => i.id !== id), layouts: { desktop: c.layouts.desktop.filter((d) => d.i !== id), mobile: c.layouts.mobile.filter((m) => m.i !== id) } };
}
export function duplicateItem(c: DashboardConfig, id: string): DashboardConfig {
  const it = itemOf(c, id);
  if (!it || c.items.length >= MAX_ITEMS) return c;
  const nid = newId(), d = c.layouts.desktop.find((x) => x.i === id), m = c.layouts.mobile.find((x) => x.i === id);
  const bottom = c.layouts.desktop.filter((x) => !x.hidden).reduce((mx, x) => Math.max(mx, x.y + rowsOfCell(c, x)), 0);
  const order = c.layouts.mobile.reduce((mx, x) => Math.max(mx, x.order + 1), 0);
  return {
    ...c, items: [...c.items, { ...clone(it), id: nid }],
    layouts: {
      desktop: [...c.layouts.desktop, { ...(d ?? { w: 4, h: "auto" as const }), i: nid, x: 0, y: bottom, hidden: false }],
      mobile: [...c.layouts.mobile, { ...(m ?? {}), i: nid, order, hidden: false }],
    },
  };
}
/** Hide/show on ONE device (the item and the other device's layout are untouched). Showing a widget on desktop re-places it below the others. */
export function setHidden(c: DashboardConfig, id: string, device: Device, hidden: boolean, measured: Record<string, number> = {}): DashboardConfig {
  if (device === "mobile") {
    const order = c.layouts.mobile.reduce((m, d) => Math.max(m, d.order + 1), 0);
    return withMobile(c, c.layouts.mobile.map((m) => (m.i === id ? { ...m, hidden, ...(hidden ? {} : { order }) } : m)));
  }
  const bottom = c.layouts.desktop.filter((d) => !d.hidden && d.i !== id).reduce((m, d) => Math.max(m, d.y + rowsOfCell(c, d, measured)), 0);
  return withDesktop(c, c.layouts.desktop.map((d) => (d.i === id ? { ...d, hidden, ...(hidden ? {} : { x: 0, y: bottom }) } : d)));
}
export function setFormat(c: DashboardConfig, id: string, format: Format, device: Device): DashboardConfig {
  const meta = metaOf(itemOf(c, id)?.type ?? "");
  if (!meta) return c;
  if (device === "mobile") return withMobile(c, c.layouts.mobile.map((m) => (m.i === id ? { ...m, format } : m)));
  const geo = meta.formats[format];
  return { ...c, items: c.items.map((i) => (i.id === id ? { ...i, format } : i)), layouts: { ...c.layouts, desktop: c.layouts.desktop.map((d) => (d.i === id ? { ...d, w: Math.max(geo.minW, geo.w), h: geo.h } : d)) } };
}
/** Back to "height follows the content" for one widget (its place and width are kept). */
export const setAutoHeight = (c: DashboardConfig, id: string): DashboardConfig => withDesktop(c, c.layouts.desktop.map((d) => (d.i === id ? { ...d, h: "auto" } : d)));
/** Same for every widget: nothing else moves. */
export const fitAllHeights = (c: DashboardConfig): DashboardConfig => withDesktop(c, c.layouts.desktop.map((d) => ({ ...d, h: "auto" as const })));
export const setSettings = (c: DashboardConfig, id: string, settings: Record<string, unknown>): DashboardConfig => ({ ...c, items: c.items.map((i) => (i.id === id ? { ...i, settings } : i)) });
export const setEmpty = (c: DashboardConfig, id: string, empty: DashboardItem["empty"]): DashboardConfig => ({ ...c, items: c.items.map((i) => (i.id === id ? { ...i, empty } : i)) });

/** Re-flow one device from scratch (reset). Desktop: reading order kept, standard widths; mobile: current order renumbered. */
export function resetDevice(c: DashboardConfig, device: Device): DashboardConfig {
  if (device === "mobile") return withMobile(c, phoneOrder(c, true).map((m, order) => ({ i: m.i, order, hidden: m.hidden })));
  const cells = readingOrder(c.layouts.desktop.filter((d) => itemOf(c, d.i))).map((d) => { const it = itemOf(c, d.i)!, geo = metaOf(it.type)?.formats[it.format]; return { ...d, w: geo?.w ?? d.w, h: geo?.h ?? d.h }; });
  const flowed = new Map(flowDesktop(c, cells.filter((d) => !d.hidden)).map((d) => [d.i, d]));
  return withDesktop(c, cells.map((d) => flowed.get(d.i) ?? d));
}

/** Grid items for react-grid-layout: heights in rows, with the minimums of the type/format. */
export function toGrid(c: DashboardConfig, measured: Record<string, number> = {}, reduced: ReadonlySet<string> = NONE) {
  return visibleDesktop(c).map((d) => {
    const it = itemOf(c, d.i)!, geo = metaOf(it.type)?.formats[it.format];
    const h = rowsOfCell(c, d, measured, reduced);
    // an automatic card can never be shrunk below what it shows; a manual one by the type's own minimum
    return { i: d.i, x: Math.min(d.x, GRID_COLS - Math.max(1, d.w)), y: d.y, w: d.w, h, minW: geo?.minW ?? 2, minH: reduced.has(d.i) ? 1 : d.h === "auto" ? Math.min(geo?.minH ?? 2, h) : geo?.minH ?? 2 };
  });
}

/**
 * Pulls every card up as far as the cards above it allow. The grid compacts on its own when it is first laid out, but it does not
 * when a card LEAVES (an empty "hide" widget): the ones below would keep the room it had. Pure and display-only.
 */
export function compactRows<T extends { i: string; x: number; y: number; w: number; h: number }>(cells: T[]): T[] {
  const placed: T[] = [];
  for (const c of [...cells].sort((a, b) => a.y - b.y || a.x - b.x)) {
    let y = 0;
    for (const p of placed) if (p.x < c.x + c.w && c.x < p.x + p.w) y = Math.max(y, p.y + p.h);
    placed.push({ ...c, y: Math.min(c.y, y) });
  }
  return cells.map((c) => placed.find((p) => p.i === c.i)!);
}

// ---- undo / redo (bounded) ----
export interface History<T> { past: T[]; present: T; future: T[] }
export const newHistory = <T,>(present: T): History<T> => ({ past: [], present, future: [] });
export function push<T>(h: History<T>, next: T, limit = 50): History<T> {
  if (JSON.stringify(next) === JSON.stringify(h.present)) return h;
  return { past: [...h.past, h.present].slice(-limit), present: next, future: [] };
}
export const undo = <T,>(h: History<T>): History<T> => (h.past.length ? { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] } : h);
export const redo = <T,>(h: History<T>): History<T> => (h.future.length ? { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) } : h);
