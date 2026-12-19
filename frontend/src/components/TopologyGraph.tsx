import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as RPointerEvent } from "react";
import type { InfraEdge, InfraNode } from "../api/types";
import { CELL, buildForest, kindLabel, layoutForest, nodeTone, relationEdges } from "../lib/topology";
import { stateLabel } from "./StatusBadge";

/** Interactive topology: hierarchy left-to-right (hosting links), dashed curves for other relations. Pan (drag), zoom (wheel / buttons), fold, keyboard. */
export function TopologyGraph({ nodes, edges, visible, selectedId, onSelect }: { nodes: InfraNode[]; edges: InfraEdge[]; visible?: Set<string>; selectedId: string | null; onSelect: (id: string) => void }) {
  const [collapsed, setCollapsed] = useState<Set<string>>(() => (nodes.length > 24 ? new Set(nodes.filter((n) => n.kind === "stack").map((n) => n.id)) : new Set()));   // a large infrastructure opens with its Compose stacks folded: readable first, details on demand
  const [view, setView] = useState({ k: 1, x: 12, y: 12 });
  const drag = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null);
  const forest = useMemo(() => buildForest(nodes), [nodes]);
  const { placed, width, height } = useMemo(() => layoutForest(forest, collapsed, visible), [forest, collapsed, visible]);
  const pos = useMemo(() => new Map(placed.map((p) => [p.id, p])), [placed]);
  const links = useMemo(() => {
    const out: { id: string; a: string; b: string; kind: "tree" | InfraEdge["kind"] }[] = [];
    for (const p of placed) if (p.node.parentId && pos.has(p.node.parentId) && p.depth > 0) out.push({ id: `t:${p.id}`, a: p.node.parentId, b: p.id, kind: "tree" });
    for (const e of relationEdges(edges, new Set(pos.keys()))) out.push({ id: e.id, a: e.from, b: e.to, kind: e.kind });
    return out;
  }, [placed, pos, edges]);

  const svgRef = useRef<SVGSVGElement>(null);
  // Fit the whole graph in the frame (never above 100 %), on first display and whenever its size changes (fold, filter).
  const fit = useCallback(() => {
    const el = svgRef.current; if (!el || !el.clientWidth) return;
    const k = Math.min(1, (el.clientWidth - 28) / (width + 20), (el.clientHeight - 28) / (height + 20));
    setView({ k: Math.max(0.55, k), x: 14, y: 14 });   // never below a readable size: the rest is reached by panning
  }, [width, height]);
  useEffect(() => { fit(); }, [fit]);
  const zoom = (f: number) => setView((v) => ({ ...v, k: Math.min(2.5, Math.max(0.2, v.k * f)) }));
  const onDown = (e: RPointerEvent<SVGSVGElement>) => { if ((e.target as Element).closest("[data-node]")) return; drag.current = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y }; (e.currentTarget as Element).setPointerCapture(e.pointerId); };
  const onMove = (e: RPointerEvent<SVGSVGElement>) => { const d = drag.current; if (d) setView((v) => ({ ...v, x: d.vx + e.clientX - d.x, y: d.vy + e.clientY - d.y })); };
  const toggle = (id: string) => setCollapsed((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const key = (e: KeyboardEvent, id: string, hasKids: boolean) => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelect(id); }
    else if (hasKids && (e.key === "ArrowLeft" || e.key === "ArrowRight")) { e.preventDefault(); toggle(id); }
  };
  const pt = (id: string, side: "l" | "r") => { const p = pos.get(id)!; return { x: p.x + (side === "r" ? CELL.w : 0), y: p.y + CELL.h / 2 }; };

  return (
    <div className="topo" role="group" aria-label="Graphe de l’infrastructure">
      <div className="topo__tools">
        <button className="btn btn--sm btn--ghost" onClick={() => zoom(1.2)} aria-label="Agrandir">+</button>
        <button className="btn btn--sm btn--ghost" onClick={() => zoom(1 / 1.2)} aria-label="Réduire">−</button>
        <button className="btn btn--sm btn--ghost" onClick={fit}>Ajuster</button>
        <button className="btn btn--sm btn--ghost" onClick={() => setCollapsed(new Set(placed.filter((p) => p.hasChildren && p.depth >= 1).map((p) => p.id)))}>Replier</button>
        <button className="btn btn--sm btn--ghost" onClick={() => setCollapsed(new Set())}>Tout déplier</button>
      </div>
      <svg ref={svgRef} className="topo__svg" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={() => (drag.current = null)} onWheel={(e) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoom(e.deltaY < 0 ? 1.1 : 0.9); } }} role="presentation">
        <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
          {links.map((l) => {
            const a = pt(l.a, "r"), b = pt(l.b, "l"); const mx = (a.x + b.x) / 2;
            return <path key={l.id} className={`topo__link topo__link--${l.kind}`} d={`M${a.x},${a.y} C${mx},${a.y} ${mx},${b.y} ${b.x},${b.y}`} />;
          })}
          {placed.map((p) => {
            const t = nodeTone(p.node), n = p.node;
            return (
              <g key={p.id} data-node transform={`translate(${p.x} ${p.y})`} className={`topo__node topo__node--${t}${selectedId === p.id ? " is-selected" : ""}`} tabIndex={0} role="button"
                aria-label={`${n.name}, ${kindLabel(n)}, ${n.live.state ? stateLabel(n.live.state) : "état inconnu"}${p.hasChildren ? (p.collapsed ? ", replié" : "") : ""}`}
                onClick={() => onSelect(p.id)} onKeyDown={(e) => key(e, p.id, p.hasChildren)}>
                <rect width={CELL.w} height={CELL.h} rx={8} />
                <circle className="topo__dot" cx={14} cy={CELL.h / 2} r={5} />
                <text x={28} y={19} className="topo__name">{n.name.length > 22 ? `${n.name.slice(0, 21)}…` : n.name}</text>
                <text x={28} y={34} className="topo__kind">{kindLabel(n)}{n.review === "proposed" ? " · proposé" : ""}</text>
                {p.hasChildren && (
                  <g className="topo__fold" onClick={(e) => { e.stopPropagation(); toggle(p.id); }}>
                    <circle cx={CELL.w} cy={CELL.h / 2} r={9} /><text x={CELL.w} y={CELL.h / 2 + 4} textAnchor="middle">{p.collapsed ? "+" : "−"}</text>
                  </g>
                )}
              </g>
            );
          })}
        </g>
      </svg>
      <div className="topo__legend" aria-hidden="true">
        <span className="topo__swatch topo__swatch--ok" /> En ligne <span className="topo__swatch topo__swatch--warn" /> Dégradé <span className="topo__swatch topo__swatch--crit" /> Hors ligne <span className="topo__swatch topo__swatch--muted" /> Inconnu / arrêt volontaire
        <span className="text-tertiary"> · Trait plein : hébergement · pointillé : dépendance</span>
      </div>
    </div>
  );
}
