// Auto layout (dagre, MIT) + graph analysis for the topology. Pure functions: no infrastructure is written here, everything derives from /api/infra.
import dagre from "@dagrejs/dagre";
import type { InfraEdge, InfraNode } from "../api/types";
import { buildForest, hasProblem } from "./topology";

export const NODE = { w: 252, h: 70 };
const GAP = 20, MIN_LEAVES = 5, LANE_GAP = 48;
/** dagre on a sub-set of the shown resources; childless siblings are packed into one grid block. Positions are top-left corners, relative to the sub-graph. */
function placeGraph(list: InfraNode[], ids: Set<string>, rankdir: "LR" | "TB"): { pos: Map<string, { x: number; y: number }>; w: number; h: number } {
  const g = new dagre.graphlib.Graph();
  g.setGraph({ rankdir, nodesep: 20, ranksep: rankdir === "LR" ? 96 : 56, marginx: 12, marginy: 12 });
  g.setDefaultEdgeLabel(() => ({}));
  const blocks = leafBlocks(list, ids);
  const inBlock = new Map<string, { blk: string; i: number; cols: number }>();
  for (const [p, b] of blocks) b.leaves.forEach((l, i) => inBlock.set(l.id, { blk: p, i, cols: b.cols }));
  for (const n of list) if (!inBlock.has(n.id)) g.setNode(n.id, { width: NODE.w, height: NODE.h });
  for (const [p, b] of blocks) { g.setNode(`blk:${p}`, { width: b.w, height: b.h }); g.setEdge(p, `blk:${p}`); }
  for (const n of list) if (!inBlock.has(n.id) && n.parentId && ids.has(n.parentId) && n.parentId !== n.id) g.setEdge(n.parentId, n.id);
  dagre.layout(g);
  const pos = new Map<string, { x: number; y: number }>();
  for (const n of list) {
    const ib = inBlock.get(n.id);
    if (ib) { const bd = g.node(`blk:${ib.blk}`); pos.set(n.id, { x: bd.x - bd.width / 2 + (ib.i % ib.cols) * (NODE.w + GAP), y: bd.y - bd.height / 2 + Math.floor(ib.i / ib.cols) * (NODE.h + GAP) }); }
    else { const d = g.node(n.id); pos.set(n.id, { x: d.x - NODE.w / 2, y: d.y - NODE.h / 2 }); }
  }
  let minX = Infinity, minY = Infinity, maxX = 0, maxY = 0; for (const p of pos.values()) { minX = Math.min(minX, p.x); minY = Math.min(minY, p.y); maxX = Math.max(maxX, p.x + NODE.w); maxY = Math.max(maxY, p.y + NODE.h); }
  if (!pos.size) return { pos, w: 0, h: 0 };
  for (const p of pos.values()) { p.x -= minX; p.y -= minY; }
  return { pos, w: maxX - minX, h: maxY - minY };
}
/** parents whose shown children are ALL leaves (and at least MIN_LEAVES of them): columns grow with the count (2 → 4), never more than 4 */
function leafBlocks(shown: InfraNode[], ids: Set<string>): Map<string, { leaves: InfraNode[]; cols: number; w: number; h: number }> {
  const kids = new Map<string, InfraNode[]>(); for (const n of shown) if (n.parentId && ids.has(n.parentId) && n.parentId !== n.id) kids.set(n.parentId, [...(kids.get(n.parentId) ?? []), n]);
  const out = new Map<string, { leaves: InfraNode[]; cols: number; w: number; h: number }>();
  for (const [p, list] of kids) {
    const leaves = list.filter((c) => !kids.has(c.id) && !(c as InfraNode & { layout?: unknown }).layout);
    if (leaves.length < MIN_LEAVES || leaves.length !== list.length) continue;
    const sorted = [...leaves].sort((a, b) => a.name.localeCompare(b.name, "fr"));
    const cols = Math.min(4, Math.max(2, Math.ceil(sorted.length / 4))), rows = Math.ceil(sorted.length / cols);
    out.set(p, { leaves: sorted, cols, w: cols * NODE.w + (cols - 1) * GAP, h: rows * NODE.h + (rows - 1) * GAP });
  }
  return out;
}

/** Hosting hierarchy is the layout skeleton (parent → child). Manual positions (node.layout) always win over the computed ones. */
export type LayoutMode = "tree" | "vertical" | "lanes";
export const LAYOUT_LABEL: Record<LayoutMode, string> = { tree: "Arbre", vertical: "Vertical", lanes: "Par machine" };
export function autoLayout(nodes: InfraNode[], collapsedIds: Set<string>, visible?: Set<string>, opts: { mode?: LayoutMode; width?: number } = {}): { pos: Map<string, { x: number; y: number }>; shown: InfraNode[]; hiddenKids: Map<string, number>; gridTail: Set<string> } {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const hiddenKids = new Map<string, number>();
  const shown: InfraNode[] = [];
  const hide = new Set<string>();
  const walk = (t: ReturnType<typeof buildForest>[number], folded: boolean) => {
    const keep = !visible || visible.has(t.node.id);
    if (folded || !keep) hide.add(t.node.id); else shown.push(t.node);
    const kids = t.children.filter((c) => !visible || visible.has(c.node.id) || folded);
    if (!folded && keep && collapsedIds.has(t.node.id) && kids.length) hiddenKids.set(t.node.id, countAll(t));
    for (const c of t.children) walk(c, folded || (keep && collapsedIds.has(t.node.id)));
  };
  const countAll = (t: ReturnType<typeof buildForest>[number]): number => t.children.reduce((s, c) => s + 1 + countAll(c), 0);
  for (const t of buildForest(nodes)) walk(t, false);
  const ids = new Set(shown.map((n) => n.id));
  const local = new Map<string, { x: number; y: number }>();
  const manualOf = (n: InfraNode) => (n as InfraNode & { layout?: { x: number; y: number } | null }).layout;
  const rootOf = (n: InfraNode): string => { let c = n; for (let g = 0; g < 20 && c.parentId && ids.has(c.parentId); g++) c = shown.find((x) => x.id === c.parentId) ?? c; return c.id; };
  if (opts.mode === "lanes") {
    // one lane per root machine, each laid out top-down; lanes are packed in rows so the whole canvas width is used (a wide screen shows several machines side by side)
    const groups = new Map<string, InfraNode[]>(); for (const n of shown) groups.set(rootOf(n), [...(groups.get(rootOf(n)) ?? []), n]);
    const lanes = [...groups.values()].map((list) => placeGraph(list, new Set(list.map((n) => n.id)), "TB"));
    const area = lanes.reduce((t, l) => t + (l.w + LANE_GAP) * (l.h + LANE_GAP), 0);
    const target = Math.max(opts.width ?? 0, Math.max(...lanes.map((l) => l.w)), Math.sqrt(area * 1.9));
    let x = 0, y = 0, rowH = 0;
    for (const l of lanes) { if (x > 0 && x + l.w > target) { x = 0; y += rowH + LANE_GAP; rowH = 0; } for (const [id, p] of l.pos) local.set(id, { x: p.x + x, y: p.y + y }); x += l.w + LANE_GAP; rowH = Math.max(rowH, l.h); }
  } else {
    for (const [id, p] of placeGraph(shown, ids, opts.mode === "vertical" ? "TB" : "LR").pos) local.set(id, p);
  }
  const pos = new Map<string, { x: number; y: number }>();
  for (const n of shown) { const m = manualOf(n); pos.set(n.id, m && Number.isFinite(m.x) && Number.isFinite(m.y) ? { x: m.x, y: m.y } : local.get(n.id)!); }
  // inside a grid block only the first card keeps its hosting line: the others share it (the block sits right next to its host)
  const gridTail = new Set<string>(); for (const b of leafBlocks(shown, ids).values()) b.leaves.slice(1).forEach((l) => gridTail.add(l.id));
  void byId;
  return { pos, shown, hiddenKids, gridTail };
}

/** Everything that depends on, or is hosted by, a failing resource (transitively) — the incident's visible blast radius. Only relations that actually exist are followed. */
export function impactedBy(nodes: InfraNode[], edges: InfraEdge[], sources: Set<string>): Set<string> {
  const down = new Map<string, string[]>();
  const add = (a: string, b: string) => down.set(a, [...(down.get(a) ?? []), b]);
  for (const n of nodes) if (n.parentId) add(n.parentId, n.id);                               // hosted by
  for (const e of edges) if (e.kind === "depends_on") add(e.to, e.from);                      // from depends on to
  const out = new Set<string>(); const stack = [...sources];
  while (stack.length) { const id = stack.pop()!; for (const k of down.get(id) ?? []) if (!out.has(k) && !sources.has(k)) { out.add(k); stack.push(k); } }
  return out;
}
/** Failing resources whose own cause is not itself a failing resource: the roots to look at first. */
export function rootProblems(nodes: InfraNode[]): Set<string> {
  const byId = new Map(nodes.map((n) => [n.id, n])); const bad = new Set(nodes.filter(hasProblem).map((n) => n.id)); const roots = new Set<string>();
  for (const id of bad) { let p = byId.get(id)?.parentId, covered = false; for (let g = 0; p && g < 12; g++) { if (bad.has(p)) { covered = true; break; } p = byId.get(p)?.parentId ?? null; } if (!covered) roots.add(id); }
  return roots;
}
export type StateFilter = "all" | "problems" | "stopped" | "unknown" | "operational";
export const matchesState = (n: InfraNode, f: StateFilter): boolean => {
  if (f === "all") return true;
  const s = n.live.state;
  if (f === "problems") return hasProblem(n);
  if (f === "stopped") return s === "stopped" || s === "maintenance";
  if (f === "unknown") return s === "unknown" || s === "not_configured" || s === undefined;
  return s === "operational";
};

/** What the daily map leaves out: a proposal nobody validated, an archived / hidden resource, an obsolete one (absent for long). A voluntary stop is NOT dormant: it is part of the installation. */
export type Dormancy = "active" | "proposed" | "old";
export const dormancy = (n: InfraNode): Dormancy => (n.review === "hidden" || n.review === "archived" || n.lifecycle === "obsolete" || n.lifecycle === "archived" ? "old" : n.review === "proposed" ? "proposed" : "active");
/** Ids shown given the two switches; a resource whose parent is left out is left out too (never an orphan card floating without its host). */
export function scopeIds(nodes: InfraNode[], showProposed: boolean, showOld: boolean): Set<string> {
  const byId = new Map(nodes.map((n) => [n.id, n])); const memo = new Map<string, boolean>();
  const ok = (n: InfraNode, g = 0): boolean => {
    const hit = memo.get(n.id); if (hit !== undefined) return hit;
    const d = dormancy(n); let r = d === "active" || (d === "proposed" && showProposed) || (d === "old" && showOld);
    const p = n.parentId ? byId.get(n.parentId) : undefined; if (r && p && g < 16) r = ok(p, g + 1);
    memo.set(n.id, r); return r;
  };
  return new Set(nodes.filter((n) => ok(n)).map((n) => n.id));
}

/** Groups folded when the map first opens. Up to 24 resources: nothing. Above: Compose stacks. Above 150: also every machine that hosts something and has NO problem below it,
 *  so a very large infrastructure opens on a handful of readable cards while a failing branch stays open (nothing is hidden where something is wrong). */
export function initialFolds(nodes: InfraNode[]): Set<string> {
  const kidsOf = new Map<string, InfraNode[]>(); for (const n of nodes) if (n.parentId) kidsOf.set(n.parentId, [...(kidsOf.get(n.parentId) ?? []), n]);
  const bad = (id: string, g = 0): boolean => g < 12 && (kidsOf.get(id) ?? []).some((c) => hasProblem(c) || bad(c.id, g + 1));
  // a Compose stack of more than three healthy services opens folded (the cards stay large and readable); a stack with a problem below it opens
  const big = nodes.filter((n) => n.kind === "stack" && (kidsOf.get(n.id) ?? []).length > 3 && !hasProblem(n) && !bad(n.id)).map((n) => n.id);
  if (nodes.length <= 24) return new Set(big);
  const out = new Set(nodes.filter((n) => n.kind === "stack").map((n) => n.id));
  if (nodes.length > 150) {
    const kids = new Map<string, InfraNode[]>(); for (const n of nodes) if (n.parentId) kids.set(n.parentId, [...(kids.get(n.parentId) ?? []), n]);
    const troubled = (id: string, g = 0): boolean => g < 12 && (kids.get(id) ?? []).some((c) => hasProblem(c) || troubled(c.id, g + 1));
    for (const n of nodes) if (n.parentId && n.type === "host" && kids.has(n.id) && !hasProblem(n) && !troubled(n.id)) out.add(n.id);
  }
  return out;
}
