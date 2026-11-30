// Pure layout logic for the customizable Home (react-grid-layout, 12 columns).
// Preferences stored before the grid existed only have {id, visible, size}: positions are derived from order + size,
// so nothing has to be migrated server-side.
export const COLS = 12;
export interface GridPref { id: string; visible: boolean; size: "s" | "m" | "l"; x?: number; y?: number; w?: number; h?: number }
export interface Item { i: string; x: number; y: number; w: number; h: number; minW: number; minH: number }

const WIDTH = { s: 4, m: 6, l: 12 } as const;
export const DEFAULT_HEIGHT: Record<string, number> = { tasks: 8, calendar: 8, finance: 5, upcoming: 7, alerts: 5, homelab: 5, household: 5, shortcuts: 5 };
const heightOf = (id: string) => DEFAULT_HEIGHT[id] ?? 6;
export const sizeFromWidth = (w: number): "s" | "m" | "l" => (w >= 9 ? "l" : w >= 5 ? "m" : "s");
const valid = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

/** Flow placement (left→right, then next row) for items without stored coordinates. */
export function toLayout(widgets: GridPref[]): Item[] {
  const vis = widgets.filter((p) => p.visible);
  const dims = (w: GridPref) => ({ w: valid(w.w) ? Math.min(COLS, Math.max(2, w.w)) : WIDTH[w.size], h: valid(w.h) ? Math.max(2, w.h) : heightOf(w.id) });
  const placed = new Map<string, Item>();
  let bottom = 0;
  for (const w of vis) {
    if (!(valid(w.x) && valid(w.y))) continue;
    const d = dims(w);
    const it = { i: w.id, x: Math.min(w.x, COLS - d.w), y: w.y, ...d, minW: 2, minH: 2 };
    placed.set(w.id, it); bottom = Math.max(bottom, it.y + it.h);
  }
  // widgets without coordinates (legacy layouts, newly added ones) flow below what is already placed
  let x = 0, y = bottom, rowH = 0;
  return vis.map((w) => {
    const done = placed.get(w.id);
    if (done) return done;
    const d = dims(w);
    if (x + d.w > COLS) { x = 0; y += rowH; rowH = 0; }
    const it = { i: w.id, x, y, ...d, minW: 2, minH: 2 };
    x += d.w; rowH = Math.max(rowH, d.h);
    return it;
  });
}

/** Merge a layout coming from the grid back into the preferences (size follows the width). */
export function applyLayout(widgets: GridPref[], layout: readonly { i: string; x: number; y: number; w: number; h: number }[]): GridPref[] {
  const by = new Map(layout.map((l) => [l.i, l]));
  return widgets.map((p) => { const l = by.get(p.id); return l ? { ...p, x: l.x, y: l.y, w: l.w, h: l.h, size: sizeFromWidth(l.w) } : p; });
}

/** Reading order (what a phone shows as a single column). */
export function readingOrder(widgets: GridPref[]): GridPref[] {
  const pos = new Map(toLayout(widgets).map((l) => [l.i, l]));
  return [...widgets].sort((a, b) => { const A = pos.get(a.id), B = pos.get(b.id); return !A || !B ? 0 : A.y - B.y || A.x - B.x; });
}

/** Keyboard/button alternative to dragging: swap with the previous/next visible widget in reading order, then re-flow. */
export function moveInOrder(widgets: GridPref[], id: string, delta: -1 | 1): GridPref[] {
  const ordered = readingOrder(widgets);
  const vis = ordered.filter((p) => p.visible);
  const i = vis.findIndex((p) => p.id === id), j = i + delta;
  if (i < 0 || j < 0 || j >= vis.length) return widgets;
  [vis[i], vis[j]] = [vis[j], vis[i]];
  let k = 0;
  const reordered = ordered.map((p) => (p.visible ? vis[k++] : p));
  return reordered.map(({ x: _x, y: _y, ...rest }) => rest); // drop coordinates: the flow recomputes them from the new order
}

export function resetLayout(widgets: GridPref[]): GridPref[] {
  return widgets.map(({ x: _x, y: _y, w: _w, h: _h, ...rest }) => rest);
}

/** Phone order: the user's own order when saved (new widgets last), otherwise the desktop reading order. Never touches desktop coordinates. */
export function phoneOrder(widgets: GridPref[], mobileOrder?: string[]): GridPref[] {
  const vis = widgets.filter((w) => w.visible);
  if (!mobileOrder?.length) return readingOrder(vis);
  const rank = (id: string) => { const i = mobileOrder.indexOf(id); return i === -1 ? Number.MAX_SAFE_INTEGER : i; };
  const base = readingOrder(vis);
  return [...base].sort((a, b) => rank(a.id) - rank(b.id) || base.indexOf(a) - base.indexOf(b));
}

/** Move one widget in the phone order; returns the new full id list. */
export function movePhone(order: string[], id: string, delta: -1 | 1): string[] {
  const i = order.indexOf(id), j = i + delta;
  if (i < 0 || j < 0 || j >= order.length) return order;
  const next = [...order]; [next[i], next[j]] = [next[j], next[i]];
  return next;
}
