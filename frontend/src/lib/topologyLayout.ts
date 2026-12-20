// Auto layout (dagre, MIT) + graph analysis for the topology. Pure functions: no infrastructure is written here, everything derives from /api/infra.
import dagre from "@dagrejs/dagre";
import type { InfraEdge, InfraNode } from "../api/types";
import { buildForest, hasProblem } from "./topology";

export const NODE = { w: 200, h: 52 };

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
  g.setGraph({ rankdir: "LR", nodesep: 14, ranksep: 70, marginx: 10, marginy: 10 });
  g.setDefaultEdgeLabel(() => ({}));
  const ids = new Set(shown.map((n) => n.id));
  for (const n of shown) g.setNode(n.id, { width: NODE.w, height: NODE.h });
  for (const n of shown) if (n.parentId && ids.has(n.parentId) && n.parentId !== n.id) g.setEdge(n.parentId, n.id);
  dagre.layout(g);
  const pos = new Map<string, { x: number; y: number }>();
  for (const n of shown) {
    const d = g.node(n.id); const manual = (n as InfraNode & { layout?: { x: number; y: number } | null }).layout;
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

/** Groups folded when the map first opens. Up to 24 resources: nothing. Above: Compose stacks. Above 150: also every machine that hosts something and has NO problem below it,
 *  so a very large infrastructure opens on a handful of readable cards while a failing branch stays open (nothing is hidden where something is wrong). */
export function initialFolds(nodes: InfraNode[]): Set<string> {
  if (nodes.length <= 24) return new Set();
  const out = new Set(nodes.filter((n) => n.kind === "stack").map((n) => n.id));
  if (nodes.length > 150) {
    const kids = new Map<string, InfraNode[]>(); for (const n of nodes) if (n.parentId) kids.set(n.parentId, [...(kids.get(n.parentId) ?? []), n]);
    const troubled = (id: string, g = 0): boolean => g < 12 && (kids.get(id) ?? []).some((c) => hasProblem(c) || troubled(c.id, g + 1));
    for (const n of nodes) if (n.parentId && n.type === "host" && kids.has(n.id) && !hasProblem(n) && !troubled(n.id)) out.add(n.id);
  }
  return out;
}
