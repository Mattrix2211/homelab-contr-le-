import { useMemo, useState } from "react";
import type { InfraEdge, InfraNode } from "../api/types";
import { buildForest, hasProblem, kindLabel } from "../lib/topology";
import { techIcon } from "../lib/techIcons";
import { StateBadge, StatusBadge } from "./StatusBadge";

/** Drill-down navigation (phone-first, also useful on a desktop): one resource in focus, its path up, what it hosts, what it needs and what needs it.
 *  Every line moves the focus; "Détails" opens the usual sheet. Nothing is invented: it is only /api/infra (nodes + edges) read through the hosting tree. */
export function TopologyNavigator({ nodes, edges, visible, selectedId, onSelect }: { nodes: InfraNode[]; edges: InfraEdge[]; visible?: Set<string>; selectedId: string | null; onSelect: (id: string) => void }) {
  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const shown = (n: InfraNode) => !visible || visible.has(n.id);
  const roots = useMemo(() => buildForest(nodes).map((t) => t.node).filter(shown), [nodes, visible]); // eslint-disable-line react-hooks/exhaustive-deps
  const [focusId, setFocusId] = useState<string | null>(null);
  const focus = focusId ? byId.get(focusId) ?? null : null;
  const path = useMemo(() => { const out: InfraNode[] = []; for (let c = focus, g = 0; c && g < 20; c = c.parentId ? byId.get(c.parentId) ?? null : null, g++) out.unshift(c); return out; }, [focus, byId]);
  const kids = focus ? nodes.filter((n) => n.parentId === focus.id && shown(n)).sort((a, b) => a.name.localeCompare(b.name, "fr")) : roots;
  const needs = focus ? edges.filter((e) => e.kind === "depends_on" && e.from === focus.id).map((e) => byId.get(e.to)).filter((n): n is InfraNode => !!n && shown(n)) : [];
  const usedBy = focus ? edges.filter((e) => e.kind === "depends_on" && e.to === focus.id).map((e) => byId.get(e.from)).filter((n): n is InfraNode => !!n && shown(n)) : [];
  const linked = focus ? edges.filter((e) => e.kind === "connected_to" && (e.from === focus.id || e.to === focus.id)).map((e) => byId.get(e.from === focus.id ? e.to : e.from)).filter((n): n is InfraNode => !!n && shown(n)) : [];
  const line = (n: InfraNode) => {
    const icon = techIcon(n); const sub = nodes.filter((c) => c.parentId === n.id && shown(c)).length;
    return (
      <li key={n.id}>
        <button type="button" className="tnav__row" data-node-id={n.id} onClick={() => setFocusId(n.id)}>
          <svg className={`tnav__icon${icon.brand ? " is-brand" : ""}`} viewBox="0 0 24 24" aria-hidden="true"><path d={icon.path} /></svg>
          <span className="tnav__text"><span className="tnav__name">{n.name}</span><span className="tnav__kind">{kindLabel(n)}{sub ? ` · ${sub} dedans` : ""}</span></span>
          {n.review === "proposed" ? <StatusBadge status="unknown" label="À valider" /> : <StateBadge state={n.live.state} status={n.live.status} />}
          {sub > 0 && <span className="tnav__chev" aria-hidden="true">›</span>}
        </button>
      </li>
    );
  };
  const group = (title: string, list: InfraNode[]) => list.length > 0 && <section className="tnav__group" aria-label={title}><h3 className="section-title">{title} ({list.length})</h3><ul className="tnav__list">{list.map(line)}</ul></section>;
  return (
    <div className="card tnav" role="region" aria-label="Navigation dans l’infrastructure">
      <nav className="tnav__crumbs" aria-label="Chemin">
        <button type="button" className="tnav__crumb" onClick={() => setFocusId(null)} aria-current={!focus ? "page" : undefined}>Infrastructure</button>
        {path.map((p, i) => <span key={p.id}><span className="text-tertiary" aria-hidden="true"> › </span><button type="button" className="tnav__crumb" aria-current={i === path.length - 1 ? "page" : undefined} onClick={() => setFocusId(p.id)}>{p.name}</button></span>)}
      </nav>
      {focus && (
        <div className="tnav__focus">
          <div className="tnav__focus-main"><strong>{focus.name}</strong><span className="text-tertiary">{[kindLabel(focus), focus.address].filter(Boolean).join(" · ")}</span></div>
          {focus.review === "proposed" ? <StatusBadge status="unknown" label="À valider" /> : <StateBadge state={focus.live.state} status={focus.live.status} />}
          <button type="button" className={`btn btn--sm${selectedId === focus.id ? " btn--primary" : ""}`} onClick={() => onSelect(focus.id)}>Détails</button>
          {hasProblem(focus) && <span className="sr-only">Cette ressource a un problème</span>}
        </div>
      )}
      {group(focus ? "Héberge" : "Machines", kids)}
      {group("Dépend de", needs)}
      {group("Utilisé par", usedBy)}
      {group("Lié à", linked)}
      {focus && kids.length + needs.length + usedBy.length + linked.length === 0 && <div className="ds-note">Aucune ressource liée visible.</div>}
    </div>
  );
}
