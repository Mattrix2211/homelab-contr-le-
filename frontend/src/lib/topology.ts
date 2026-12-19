// Pure helpers for the topology views (graph + hierarchy). No infrastructure is written here: everything derives from what /api/infra returns.
import type { InfraEdge, InfraNode, ResourceState } from "../api/types";

export const KIND_LABEL: Record<string, string> = {
  proxmox: "Hyperviseur", truenas: "NAS", standalone: "Machine", host: "Machine", vm: "Machine virtuelle", lxc: "Conteneur LXC", "docker-host": "Hôte Docker",
  stack: "Pile Compose", container: "Conteneur", service: "Service", storage: "Stockage", router: "Routeur", switch: "Commutateur", nas: "NAS", network: "Équipement réseau", device: "Équipement",
};
export const kindLabel = (n: Pick<InfraNode, "kind" | "type">) => KIND_LABEL[n.kind] ?? KIND_LABEL[n.type] ?? n.kind;

export interface TreeNode { node: InfraNode; children: TreeNode[] }

/** Forest by parentId. A node whose parent is not visible (restricted account, archived parent…) becomes a root: it is never hidden. Cycles are cut. */
export function buildForest(nodes: InfraNode[]): TreeNode[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const kids = new Map<string, InfraNode[]>();
  const roots: InfraNode[] = [];
  for (const n of nodes) {
    if (n.parentId && byId.has(n.parentId) && n.parentId !== n.id) kids.set(n.parentId, [...(kids.get(n.parentId) ?? []), n]);
    else roots.push(n);
  }
  const seen = new Set<string>();
  const order = (a: InfraNode, b: InfraNode) => rank(a) - rank(b) || a.name.localeCompare(b.name, "fr");
  const walk = (n: InfraNode): TreeNode => { seen.add(n.id); return { node: n, children: (kids.get(n.id) ?? []).filter((c) => !seen.has(c.id)).sort(order).map(walk) }; };
  const forest = roots.sort(order).map(walk);
  // a cycle has no root: attach whatever was not reached as extra roots so nothing disappears
  for (const n of nodes) if (!seen.has(n.id)) forest.push(walk(n));
  return forest;
}
const KIND_RANK: Record<string, number> = { proxmox: 0, truenas: 1, standalone: 2, host: 2, vm: 3, lxc: 3, "docker-host": 4, stack: 5, container: 6 };
const rank = (n: InfraNode) => KIND_RANK[n.kind] ?? (n.type === "host" ? 2 : n.type === "device" ? 4 : 7);

export const PROBLEM_STATES: ResourceState[] = ["down", "unavailable", "degraded", "stale"];
export const hasProblem = (n: InfraNode) => n.review !== "proposed" && (PROBLEM_STATES.includes(n.live.state as ResourceState) || (n.live.status === "offline" && n.live.state !== "stopped" && n.live.state !== "maintenance") || n.live.status === "degraded");
const toneOf = (n: InfraNode): "ok" | "warn" | "crit" | "muted" => {
  if (n.review === "proposed") return "muted";   // a proposal is not validated yet: it carries no health verdict
  const s = n.live.state;
  if (s === "down") return "crit";
  if (s === "degraded" || s === "unavailable" || s === "stale") return "warn";
  if (s === "operational") return "ok";
  return "muted";   // unknown, stopped, maintenance, not_configured: never presented as healthy
};
export const nodeTone = toneOf;

export interface Placed { id: string; x: number; y: number; depth: number; node: InfraNode; hasChildren: boolean; collapsed: boolean }
export const CELL = { w: 188, h: 46, gx: 64, gy: 14 };

/** Layered left-to-right tree layout; collapsed subtrees are folded. `visible` (optional) keeps a node and its ancestors only. */
export function layoutForest(forest: TreeNode[], collapsed: Set<string>, visible?: Set<string>): { placed: Placed[]; width: number; height: number } {
  const placed: Placed[] = [];
  let row = 0, maxDepth = 0;
  const place = (t: TreeNode, depth: number): number => {
    const kids = visible ? t.children.filter((c) => visible.has(c.node.id)) : t.children;
    const fold = collapsed.has(t.node.id) && kids.length > 0;
    maxDepth = Math.max(maxDepth, depth);
    const idx = placed.length; placed.push({ id: t.node.id, x: depth * (CELL.w + CELL.gx), y: 0, depth, node: t.node, hasChildren: kids.length > 0, collapsed: fold });
    if (fold || kids.length === 0) { placed[idx].y = row++ * (CELL.h + CELL.gy); return placed[idx].y; }
    const ys = kids.map((c) => place(c, depth + 1));
    placed[idx].y = (ys[0] + ys[ys.length - 1]) / 2;
    return placed[idx].y;
  };
  for (const t of forest) if (!visible || visible.has(t.node.id)) place(t, 0);
  return { placed, width: (maxDepth + 1) * (CELL.w + CELL.gx) - CELL.gx, height: Math.max(row, 1) * (CELL.h + CELL.gy) - CELL.gy };
}

/** Ids matching a text filter, plus their ancestors (so a match is always reachable). */
export function matchingIds(nodes: InfraNode[], q: string, onlyProblems: boolean): Set<string> | undefined {
  const text = q.trim().toLowerCase();
  if (!text && !onlyProblems) return undefined;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const out = new Set<string>();
  for (const n of nodes) {
    if (text && ![n.name, n.role, n.address, n.groupName ?? "", kindLabel(n)].some((v) => v.toLowerCase().includes(text))) continue;
    if (onlyProblems && !hasProblem(n)) continue;
    for (let c: InfraNode | undefined = n, g = 0; c && !out.has(c.id) && g < 12; c = c.parentId ? byId.get(c.parentId) : undefined, g++) out.add(c.id);
    out.add(n.id);
  }
  return out;
}

export const relationEdges = (edges: InfraEdge[], placedIds: Set<string>) => edges.filter((e) => e.kind !== "hosted_on" && placedIds.has(e.from) && placedIds.has(e.to));
