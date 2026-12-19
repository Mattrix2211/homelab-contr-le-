import { useMemo, useState } from "react";
import type { InfraNode } from "../api/types";
import { buildForest, hasProblem, kindLabel, type TreeNode } from "../lib/topology";
import { StateBadge, StatusBadge } from "./StatusBadge";

/** Hierarchical view (phone-first): Proxmox > LXC > Docker > Stack > Container > Service, each level foldable, every row opens the resource sheet. */
export function TopologyTree({ nodes, visible, selectedId, onSelect }: { nodes: InfraNode[]; visible?: Set<string>; selectedId: string | null; onSelect: (id: string) => void }) {
  const forest = useMemo(() => buildForest(nodes), [nodes]);
  // roots are open; so is every path that leads to a resource with a problem (the phone must show what needs attention without extra taps)
  const [open, setOpen] = useState<Set<string>>(() => {
    const s = new Set<string>(forest.map((t) => t.node.id));
    const walk = (t: TreeNode): boolean => { const bad = t.children.map(walk).some(Boolean) || hasProblem(t.node); if (bad) s.add(t.node.id); return bad; };
    forest.forEach(walk);
    return s;
  });
  const toggle = (id: string) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const row = (t: TreeNode, depth: number): JSX.Element | null => {
    if (visible && !visible.has(t.node.id)) return null;
    const kids = visible ? t.children.filter((c) => visible.has(c.node.id)) : t.children;
    const expanded = visible ? true : open.has(t.node.id);
    const n = t.node;
    return (
      <li key={n.id} role="treeitem" aria-expanded={kids.length ? expanded : undefined} aria-selected={selectedId === n.id}>
        <div className={`ttree__row${selectedId === n.id ? " is-selected" : ""}`} style={{ paddingLeft: 8 + depth * 14 }}>
          {kids.length ? <button className="ttree__chev" onClick={() => toggle(n.id)} aria-label={`${expanded ? "Replier" : "Déplier"} ${n.name}`}>{expanded ? "▾" : "▸"}</button> : <span className="ttree__chev" aria-hidden="true" />}
          <button className="ttree__main" onClick={() => onSelect(n.id)}>
            <span className="ttree__name">{n.name}</span>
            <span className="ttree__kind text-tertiary">{kindLabel(n)}{kids.length ? ` · ${kids.length}` : ""}{n.review === "proposed" ? " · proposé" : ""}</span>
          </button>
          {n.review === "proposed" ? <StatusBadge status="unknown" label="À valider" /> : <StateBadge state={n.live.state} status={n.live.status} />}
        </div>
        {kids.length > 0 && expanded && <ul role="group" className="ttree__list">{kids.map((c) => row(c, depth + 1))}</ul>}
      </li>
    );
  };
  return <ul role="tree" aria-label="Hiérarchie de l’infrastructure" className="ttree ttree__list">{forest.map((t) => row(t, 0))}</ul>;
}
