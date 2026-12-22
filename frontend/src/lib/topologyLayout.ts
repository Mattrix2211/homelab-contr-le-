// Auto layout (dagre, MIT) + graph analysis for the topology. Pure functions: no infrastructure is written here, everything derives from /api/infra.
import dagre from "@dagrejs/dagre";
import type { InfraEdge, InfraNode } from "../api/types";
import { buildForest, hasProblem } from "./topology";

export const NODE = { w: 252, h: 70 };
const GAP = 20, MIN_LEAVES = 5;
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
export function autoLayout(nodes: InfraNode[], collapsedIds: Set<string>, visible?: Set<string>): { pos: Map<string, { x: number; y: number }>; shown: InfraNode[]; hiddenKids: Map<string, number> } {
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
  const g = new dagre.graphlib.Graph();
  g.setGraph({ rankdir: "LR", nodesep: 20, ranksep: 96, marginx: 12, marginy: 12 });
  g.setDefaultEdgeLabel(() => ({}));
  const ids = new Set(shown.map((n) => n.id));
  // A host with many childless resources would give a tall, one-card-wide column and leave the width unused. Those leaves are laid out as ONE block (a grid whose
  // column count follows their number) that dagre treats as a single node, so neighbouring blocks can never overlap; each leaf is then placed inside its block.
  const blocks = leafBlocks(shown, ids);
  const inBlock = new Map<string, { blk: string; i: number; cols: number }>();
  for (const [p, b] of blocks) b.leaves.forEach((l, i) => inBlock.set(l.id, { blk: p, i, cols: b.cols }));
  for (const n of shown) if (!inBlock.has(n.id)) g.setNode(n.id, { width: NODE.w, height: NODE.h });
  for (const [p, b] of blocks) { g.setNode(`blk:${p}`, { width: b.w, height: b.h }); g.setEdge(p, `blk:${p}`); }
  for (const n of shown) if (!inBlock.has(n.id) && n.parentId && ids.has(n.parentId) && n.parentId !== n.id) g.setEdge(n.parentId, n.id);
  dagre.layout(g);
  const pos = new Map<string, { x: number; y: number }>();
  for (const n of shown) {
    const ib = inBlock.get(n.id);
    const d = ib ? (() => { const bd = g.node(`blk:${ib.blk}`); return { x: bd.x - bd.width / 2 + (ib.i % ib.cols) * (NODE.w + GAP) + NODE.w / 2, y: bd.y - bd.height / 2 + Math.floor(ib.i / ib.cols) * (NODE.h + GAP) + NODE.h / 2 }; })() : g.node(n.id);
    const manual = (n as InfraNode & { layout?: { x: number; y: number } | null }).layout;
    pos.set(n.id, manual && Number.isFinite(manual.x) && Number.isFinite(manual.y) ? { x: manual.x, y: manual.y } : { x: d.x - NODE.w / 2, y: d.y - NODE.h / 2 });
  }
  void byId;
  return { pos, shown, hiddenKids };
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
