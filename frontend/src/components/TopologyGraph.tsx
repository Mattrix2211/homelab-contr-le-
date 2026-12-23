import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Background, BackgroundVariant, Handle, MarkerType, MiniMap, Position, ReactFlow, ReactFlowProvider, useReactFlow, useViewport, type Edge, type Node, type NodeProps } from "@xyflow/react";
import "@xyflow/react/dist/base.css";
import type { InfraEdge, InfraNode } from "../api/types";
import { kindLabel, nodeTone, hasProblem } from "../lib/topology";
import { LAYOUT_LABEL, NODE, autoLayout, dormancy, impactedBy, initialFolds, matchesState, rootProblems, scopeIds, type LayoutMode, type StateFilter } from "../lib/topologyLayout";
import { techIcon, techName } from "../lib/techIcons";
import { stateLabel } from "./StatusBadge";

interface TopoData extends Record<string, unknown> { dir: "LR" | "TB"; sources: boolean; n: InfraNode; tone: "ok" | "warn" | "crit" | "muted"; folded: number; hasKids: boolean; dim: boolean; impacted: boolean; root: boolean; selected: boolean; level: 0 | 1 | 2; onToggle: (id: string) => void; onOpen: (id: string) => void }
type TopoNode = Node<TopoData, "topo">;

const zoomLevel = (zoom: number) => (zoom < 0.45 ? 0 : zoom < 0.85 ? 1 : 2);

/** One resource: logo or equipment icon, name, nature and state; at higher zoom its measured CPU / RAM. The detail follows the zoom, never invents a value. */
const TopoCard = memo(function TopoCard({ data }: NodeProps<TopoNode>) {
  const { dir, n, tone, folded, hasKids, dim, impacted, root, selected, level, onToggle, onOpen } = data; const sourcesOn = data.sources === true;
  const icon = techIcon(n);
  const live = n.live;
  const metrics = level >= 2 && live.state === "operational" ? [live.cpuPercent !== undefined ? `CPU ${Math.round(live.cpuPercent)} %` : "", live.ramPercent !== undefined ? `RAM ${Math.round(live.ramPercent)} %` : ""].filter(Boolean).join(" · ") : "";
  return (
    <div className={`topo-card topo-card--${tone}${selected ? " is-selected" : ""}${dim ? " is-dim" : ""}${impacted ? " is-impacted" : ""}${root ? " is-root" : ""}${n.review === "proposed" ? " is-proposed" : ""}`}
      data-node-id={n.id} data-tone={tone}>
      <Handle type="target" position={dir === "TB" ? Position.Top : Position.Left} isConnectable={false} className="topo-card__h" />
      <div className="topo-card__main" role="button" tabIndex={0}
      aria-label={`${n.name}, ${kindLabel(n)}, ${live.state ? stateLabel(live.state) : "état inconnu"}${hasKids ? (folded ? ", replié" : "") : ""}`}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpen(n.id); } else if (hasKids && (e.key === "ArrowLeft" || e.key === "ArrowRight")) { e.preventDefault(); onToggle(n.id); } }}>
      <svg className={`topo-card__icon${icon.brand ? " is-brand" : ""}`} viewBox="0 0 24 24" aria-hidden="true"><path d={icon.path} /></svg>
      <span className="topo-card__text">
        <span className="topo-card__name">{n.name}</span>
        {level >= 1 && <span className="topo-card__kind">{kindLabel(n)}{n.review === "proposed" ? " · proposé" : ""}</span>}
        {metrics && <span className="topo-card__metrics">{metrics}</span>}
      </span>
      {sourcesOn && (n.sources ?? []).length > 0 && <span className="topo-card__sources" title={(n.sources ?? []).map((s) => s.label).join(", ")}>{(n.sources ?? []).map((s) => s.label[0]).join("")}</span>}
      <span className="topo-card__dot" aria-hidden="true" />
      </div>
      {hasKids && (
        <button type="button" className={`topo-card__fold nodrag nopan${dir === "TB" ? " is-below" : ""}`} aria-label={`${folded ? "Déplier" : "Replier"} ${n.name}`} aria-expanded={!folded}
          onClick={(e) => { e.stopPropagation(); onToggle(n.id); }}>{folded ? `+${folded}` : "−"}</button>
      )}
      <Handle type="source" position={dir === "TB" ? Position.Bottom : Position.Right} isConnectable={false} className="topo-card__h" />
    </div>
  );
});
const nodeTypes = { topo: TopoCard };

export interface TopologyGraphProps { nodes: InfraNode[]; edges: InfraEdge[]; visible?: Set<string>; selectedId: string | null; onSelect: (id: string) => void; canManage?: boolean; onMove?: (id: string, pos: { x: number; y: number } | null) => void }

function Inner({ nodes, edges, visible: searchVisible, selectedId, onSelect, canManage, onMove }: TopologyGraphProps) {
  const rf = useReactFlow();
  const level = zoomLevel(useViewport().zoom) as 0 | 1 | 2;
  const box = useRef<HTMLDivElement>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => initialFolds(nodes.filter((n) => dormancy(n) === "active")));   // a large infrastructure opens with its Compose stacks folded (and, above 150 resources, its healthy machines)
  const [moved, setMoved] = useState<Map<string, { x: number; y: number }>>(new Map());
  // the daily map: active and voluntarily stopped resources with confirmed relations. Proposals and old resources have their own switches.
  const [showProposed, setShowProposed] = useState(false); const [showOld, setShowOld] = useState(false);
  const nProposed = useMemo(() => nodes.filter((n) => dormancy(n) === "proposed").length, [nodes]); const nOld = useMemo(() => nodes.filter((n) => dormancy(n) === "old").length, [nodes]);
  const visible = useMemo(() => { const s = scopeIds(nodes, showProposed, showOld); if (searchVisible) for (const id of [...s]) if (!searchVisible.has(id)) s.delete(id); return s.size === nodes.length ? searchVisible : s; }, [nodes, showProposed, showOld, searchVisible]);
  const [stateFilter, setStateFilter] = useState<StateFilter>("all");
  const [tech, setTech] = useState("");
  const [highlight, setHighlight] = useState(false);
  const [find, setFind] = useState("");
  const [full, setFull] = useState(false);
  const [mode, setMode] = useState<LayoutMode>(() => { try { const v = localStorage.getItem("squale.topo.layout"); return v === "vertical" || v === "lanes" || v === "tree" ? v : "tree"; } catch { return "tree"; } });
  const pickMode = (m: LayoutMode) => { setMode(m); try { localStorage.setItem("squale.topo.layout", m); } catch { /* private mode */ } };
  const [canvasW, setCanvasW] = useState(0);
  const [map, setMap] = useState(false);
  // relation layers: hosting (physical / virtual), application dependency, network link, and the supervision sources shown on each card
  const [layers, setLayers] = useState({ hosting: true, dependency: true, network: true, sources: false });
  const flip = (k: keyof typeof layers) => setLayers((l) => ({ ...l, [k]: !l[k] }));

  const toggle = useCallback((id: string) => setCollapsed((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; }), []);
  const { pos, shown, hiddenKids, gridTail } = useMemo(() => autoLayout(nodes, collapsed, visible, { mode, width: canvasW }), [nodes, collapsed, visible, mode, canvasW]);
  const techs = useMemo(() => [...new Set(nodes.map(techName))].sort((a, b) => a.localeCompare(b, "fr")), [nodes]);
  const problems = useMemo(() => new Set(nodes.filter(hasProblem).map((n) => n.id)), [nodes]);
  const roots = useMemo(() => rootProblems(nodes), [nodes]);
  const impacted = useMemo(() => (highlight ? impactedBy(nodes, edges, roots) : new Set<string>()), [highlight, nodes, edges, roots]);
  const keep = useCallback((n: InfraNode) => matchesState(n, stateFilter) && (!tech || techName(n) === tech), [stateFilter, tech]);
  const filtering = stateFilter !== "all" || !!tech;

  const rfNodes = useMemo<TopoNode[]>(() => shown.map((n) => {
    const p = moved.get(n.id) ?? pos.get(n.id)!;
    const dim = (filtering && !keep(n)) || (highlight && problems.size > 0 && !problems.has(n.id) && !impacted.has(n.id));
    return { id: n.id, type: "topo", position: p, width: NODE.w, height: NODE.h, draggable: true, selectable: false, focusable: false,
      data: { dir: mode === "tree" ? "LR" : "TB", sources: layers.sources, n, tone: nodeTone(n), folded: hiddenKids.get(n.id) ?? 0, hasKids: collapsed.has(n.id) || nodes.some((c) => c.parentId === n.id && (!visible || visible.has(c.id))), dim, impacted: impacted.has(n.id), root: highlight && roots.has(n.id), selected: selectedId === n.id, level, onToggle: toggle, onOpen: onSelect } };
  }), [mode, shown, pos, moved, hiddenKids, collapsed, nodes, visible, selectedId, filtering, keep, highlight, problems, impacted, roots, toggle, level, onSelect, layers.sources]);

  const rfEdges = useMemo<Edge[]>(() => {
    const ids = new Set(shown.map((n) => n.id));
    const out: Edge[] = [];
    const proposed = new Map(nodes.map((n) => [n.id, n.review === "proposed"]));
    if (layers.hosting) for (const n of shown) if (n.parentId && ids.has(n.parentId) && !gridTail.has(n.id)) out.push({ id: `h:${n.id}`, source: n.parentId, target: n.id, type: "smoothstep", className: `topo-edge topo-edge--hosted${proposed.get(n.id) || proposed.get(n.parentId) ? " topo-edge--proposed" : ""}`, data: { rel: "hosted_on" } });
    for (const e of edges) {
      if (e.kind === "hosted_on" || !ids.has(e.from) || !ids.has(e.to)) continue;
      if ((e.kind === "depends_on" && !layers.dependency) || (e.kind === "connected_to" && !layers.network)) continue;
      const hot = highlight && (impacted.has(e.from) || problems.has(e.to));
      out.push({ id: e.id, source: e.to, target: e.from, type: "smoothstep", className: `topo-edge topo-edge--${e.kind}${hot ? " is-hot" : ""}`, markerEnd: { type: MarkerType.ArrowClosed, width: 14, height: 14 }, data: { rel: e.kind } });
    }
    return out;
  }, [shown, nodes, edges, highlight, impacted, problems, layers, gridTail]);

  // fit when the set of displayed resources changes (fold, filter, new resource), never below a readable size
  const sig = shown.map((n) => n.id).join("|");
  // never below a readable size (0.5); when the map is taller than the canvas it opens on its TOP (roots visible), not cut in the middle
  const fitReadable = useCallback((duration: number) => {
    const el = document.querySelector<HTMLElement>(".topo__canvas .react-flow"); const ns = rf.getNodes().filter((n) => !n.hidden);
    if (!el || !ns.length) { void rf.fitView({ padding: 0.12, minZoom: 0.5, maxZoom: 1, duration }); return; }
    const b = rf.getNodesBounds(ns), W = el.clientWidth, H = el.clientHeight, pad = 24;
    const z = Math.min(1, Math.max(0.5, Math.min((W - 2 * pad) / b.width, (H - 2 * pad) / b.height)));
    const x = (W - b.width * z) / 2 - b.x * z, y = b.height * z + 2 * pad > H ? pad - b.y * z : (H - b.height * z) / 2 - b.y * z;
    void rf.setViewport({ x, y, zoom: z }, { duration });
  }, [rf]);
  useEffect(() => { const t = setTimeout(() => fitReadable(0), 30); return () => clearTimeout(t); }, [sig, fitReadable, full, mode]);
  useEffect(() => { const el = box.current?.querySelector<HTMLElement>(".topo__canvas"); if (!el) return; const ro = new ResizeObserver(() => setCanvasW(Math.round(el.clientWidth / 0.8 / 100) * 100)); ro.observe(el); return () => ro.disconnect(); }, []);
  useEffect(() => {
    const on = () => setFull(document.fullscreenElement === box.current);
    document.addEventListener("fullscreenchange", on); return () => document.removeEventListener("fullscreenchange", on);
  }, []);

  const centre = (id: string) => { const p = moved.get(id) ?? pos.get(id); if (p) rf.setCenter(p.x + NODE.w / 2, p.y + NODE.h / 2, { zoom: Math.max(rf.getZoom(), 1), duration: 250 }); };
  const submitFind = () => {
    const q = find.trim().toLowerCase(); if (!q) return;
    const hit = nodes.find((n) => n.name.toLowerCase() === q) ?? nodes.find((n) => n.name.toLowerCase().includes(q) || n.address.toLowerCase().includes(q));
    if (!hit) return;
    { const d = dormancy(hit); if (d === "proposed") setShowProposed(true); else if (d === "old") setShowOld(true); }   // a search never fails silently on a resource the daily map leaves out
    // a match inside a folded group unfolds the path to it, then centres
    setCollapsed((s) => { const n = new Set(s); for (let c: InfraNode | undefined = hit, g = 0; c && g < 12; c = nodes.find((x) => x.id === c!.parentId), g++) n.delete(c.id); return n; });
    onSelect(hit.id); setTimeout(() => centre(hit.id), 120);
  };
  const toggleFull = () => { if (document.fullscreenElement) void document.exitFullscreen(); else void box.current?.requestFullscreen?.(); };
  const reset = () => { for (const id of moved.keys()) onMove?.(id, null); setMoved(new Map()); };

  return (
    <div className="topo" role="group" aria-label="Graphe de l’infrastructure" ref={box}>
      <div className="topo__tools">
        <input type="search" className="topo__find" aria-label="Chercher et centrer" placeholder="Centrer sur…" list="topo-names" value={find} onChange={(e) => setFind(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") submitFind(); }} />
        <datalist id="topo-names">{nodes.slice(0, 300).map((n) => <option key={n.id} value={n.name} />)}</datalist>
        <div className="seg" role="group" aria-label="Disposition">
          {(Object.keys(LAYOUT_LABEL) as LayoutMode[]).map((k) => <button key={k} type="button" aria-pressed={mode === k} className={`seg__b${mode === k ? " is-on" : ""}`} onClick={() => pickMode(k)}>{LAYOUT_LABEL[k]}</button>)}
        </div>
        <div className="seg" role="group" aria-label="Filtrer par état">
          {([["all", "Tout"], ["problems", "Problèmes"], ["operational", "Opérationnel"], ["stopped", "Arrêts"], ["unknown", "Inconnu"]] as [StateFilter, string][]).map(([k, l]) => <button key={k} type="button" className={`seg__b${stateFilter === k ? " is-on" : ""}`} aria-pressed={stateFilter === k} onClick={() => setStateFilter(k)}>{l}</button>)}
        </div>
        <select className="topo__select" aria-label="Filtrer par technologie" value={tech} onChange={(e) => setTech(e.target.value)}>
          <option value="">Toutes technologies</option>{techs.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <button type="button" className={`btn btn--sm ${highlight ? "btn--primary" : "btn--ghost"}`} aria-pressed={highlight} onClick={() => setHighlight((v) => !v)}>Propagation{problems.size ? ` (${problems.size})` : ""}</button>
        {nProposed > 0 && <button type="button" className={`btn btn--sm ${showProposed ? "btn--primary" : "btn--ghost"}`} aria-pressed={showProposed} onClick={() => setShowProposed((v) => !v)}>Propositions ({nProposed})</button>}
        {nOld > 0 && <button type="button" className={`btn btn--sm ${showOld ? "btn--primary" : "btn--ghost"}`} aria-pressed={showOld} onClick={() => setShowOld((v) => !v)}>Anciennes ressources ({nOld})</button>}
      </div>
      <div className="topo__tools">
        <button type="button" className="btn btn--sm btn--ghost" onClick={() => rf.zoomIn({ duration: 150 })} aria-label="Agrandir">+</button>
        <button type="button" className="btn btn--sm btn--ghost" onClick={() => rf.zoomOut({ duration: 150 })} aria-label="Réduire">−</button>
        <button type="button" className="btn btn--sm btn--ghost" onClick={() => fitReadable(200)}>Ajuster</button>
        <button type="button" className="btn btn--sm btn--ghost" disabled={!selectedId || !pos.has(selectedId)} onClick={() => selectedId && centre(selectedId)}>Recentrer</button>
        <button type="button" className="btn btn--sm btn--ghost" onClick={() => setCollapsed(new Set(nodes.filter((n) => nodes.some((c) => c.parentId === n.id) && n.parentId).map((n) => n.id)))}>Replier</button>
        <button type="button" className="btn btn--sm btn--ghost" onClick={() => setCollapsed(new Set())}>Tout déplier</button>
        <button type="button" className={`btn btn--sm ${map ? "btn--primary" : "btn--ghost"}`} aria-pressed={map} onClick={() => setMap((v) => !v)}>Aperçu</button>
        {(moved.size > 0 || nodes.some((n) => n.layout)) && <button type="button" className="btn btn--sm btn--ghost" onClick={() => { for (const n of nodes) if (n.layout) onMove?.(n.id, null); reset(); }}>Disposition automatique</button>}
        <div className="seg" role="group" aria-label="Couches de relations">
          {([["hosting", "Hébergement"], ["dependency", "Dépendances"], ["network", "Réseau"], ["sources", "Sources"]] as const).map(([k, l]) => <button key={k} type="button" aria-pressed={layers[k]} className={`seg__b${layers[k] ? " is-on" : ""}`} onClick={() => flip(k)}>{l}</button>)}
        </div>
        <button type="button" className="btn btn--sm btn--ghost" onClick={toggleFull} aria-pressed={full}>{full ? "Quitter le plein écran" : "Plein écran"}</button>
      </div>
      <div className="topo__canvas">
        <ReactFlow nodes={rfNodes} edges={rfEdges} nodeTypes={nodeTypes} minZoom={0.1} maxZoom={2} proOptions={{ hideAttribution: true }} nodesConnectable={false} elementsSelectable={false}
          onlyRenderVisibleElements nodesFocusable={false} edgesFocusable={false} zoomOnDoubleClick={false} fitView fitViewOptions={{ padding: 0.12, minZoom: 0.5, maxZoom: 1 }}
          onNodeClick={(_, n) => onSelect(n.id)}
          onNodeDragStop={(_, n) => { setMoved((m) => new Map(m).set(n.id, n.position)); if (canManage) onMove?.(n.id, { x: Math.round(n.position.x), y: Math.round(n.position.y) }); }}>
          <Background variant={BackgroundVariant.Dots} gap={22} size={1} color="var(--color-border)" />
          {map && <MiniMap pannable zoomable ariaLabel="Aperçu de la topologie" nodeColor={(n) => `var(--status-${({ ok: "online", warn: "degraded", crit: "offline", muted: "unknown" } as const)[(n.data as TopoData).tone]})`} />}
        </ReactFlow>
      </div>
      <div className="topo__legend" aria-hidden="true">
        <span className="topo__swatch topo__swatch--ok" /> Opérationnel <span className="topo__swatch topo__swatch--warn" /> Dégradé / mesure douteuse <span className="topo__swatch topo__swatch--crit" /> En panne <span className="topo__swatch topo__swatch--muted" /> Inconnu / arrêt volontaire
        <span className="text-tertiary"> · Trait plein : hébergement · tirets : dépendance applicative · points : lien réseau · trait clair : relation non confirmée (proposée) · pastilles : sources de supervision</span>
      </div>
    </div>
  );
}

export function TopologyGraph(p: TopologyGraphProps) { return <ReactFlowProvider><Inner {...p} /></ReactFlowProvider>; }
