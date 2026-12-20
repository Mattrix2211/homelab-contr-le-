import { useMemo, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useCreateInfraNode, useInfra, useInfraDiscover, usePatchInfraNode, useProxmoxGuests } from "../api/hooks";
import { StateBadge } from "../components/StatusBadge";
import { ResourceDrawer, DrawerMetricRow } from "../components/ResourceDrawer";
import { GuestRow } from "../components/GuestRow";
import { EmptyState } from "../components/EmptyState";
import { ErrorState } from "../components/ErrorState";
import { SkeletonGrid } from "../components/Skeleton";
import { TopologyGraph } from "../components/TopologyGraph";
import { TopologyTree } from "../components/TopologyTree";
import { InfraNodeActions } from "../components/InfraNodeActions";
import { ResourceHistory } from "../components/ResourceHistory";
import { ContainerDeep, DockerHostDeep, ProxmoxDeep } from "../components/ResourceDeep";
import { formatPercent, formatRelativeTime, formatUptime } from "../lib/format";
import { hasProblem, kindLabel, matchingIds } from "../lib/topology";
import { useToast } from "../store/toast";
import { useAuth } from "../store/auth";
import type { InfraEdge } from "../api/types";

const RELATION_LABEL: Record<InfraEdge["kind"], string> = { hosted_on: "hébergé sur", depends_on: "dépend de", connected_to: "relié à" };
type View = "graph" | "tree" | "relations";
const inputStyle = { background: "var(--color-background)", border: "1px solid var(--color-border)", borderRadius: "var(--radius-sm)", padding: "6px 10px", color: "var(--color-text-primary)" } as const;
const ADD_KINDS: { label: string; type: "host" | "service" | "device"; kind: string }[] = [
  { label: "Machine physique", type: "host", kind: "standalone" }, { label: "Hyperviseur", type: "host", kind: "proxmox" }, { label: "Machine virtuelle", type: "device", kind: "vm" },
  { label: "Conteneur LXC", type: "device", kind: "lxc" }, { label: "Hôte Docker", type: "device", kind: "docker-host" }, { label: "Pile Compose", type: "device", kind: "stack" },
  { label: "Service", type: "service", kind: "service" }, { label: "Stockage", type: "device", kind: "storage" }, { label: "Équipement réseau", type: "device", kind: "network" },
];

// Everything shown here (names, addresses, relations, states) comes from /api/infra, already filtered server-side for the signed-in user.
// Nothing about the home lab is written in the frontend: a restricted account only ever receives what it is granted.
export function Infrastructure() {
  const { data, isLoading, error } = useInfra();
  const { user } = useAuth();
  const discover = useInfraDiscover(), patch = usePatchInfraNode(), create = useCreateInfraNode();
  const { push } = useToast();
  const [openId, setOpenId] = useState<string | null>(() => ((useLocation().state as { focus?: string } | null)?.focus ?? null));
  const [view, setView] = useState<View>(() => (typeof window !== "undefined" && window.innerWidth < 760 ? "tree" : "graph"));
  const [q, setQ] = useState("");
  const [onlyProblems, setOnlyProblems] = useState(false);
  const [adding, setAdding] = useState(false);
  const [allProposals, setAllProposals] = useState(false);
  const [draft, setDraft] = useState({ kind: 0, name: "", address: "", parentId: "" });

  const canManage = !!data?.canManage;
  const all = data?.nodes ?? [];
  const edges = data?.edges ?? [];
  const proposals = all.filter((n) => n.review === "proposed");
  const hiddenCount = all.filter((n) => n.review === "hidden" || n.review === "archived").length;
  const [showInactive, setShowInactive] = useState(false);
  const nodes = useMemo(() => all.filter((n) => n.review === "accepted" || (showInactive && (n.review === "hidden" || n.review === "archived")) || n.review === "proposed"), [all, showInactive]);
  const byId = useMemo(() => new Map(all.map((n) => [n.id, n])), [all]);
  const visible = useMemo(() => (view === "graph" ? undefined : matchingIds(nodes, q, onlyProblems)), [nodes, q, onlyProblems, view]);
  const open = openId ? byId.get(openId) : undefined;
  const children = open ? all.filter((n) => n.parentId === open.id && n.review === "accepted") : [];
  const canGuests = canManage && open?.kind === "proxmox";
  const canFull = !!user && user.techScope === "all";   // history is reserved to full-technical accounts (the server refuses the rest)
  const { data: guestsData } = useProxmoxGuests(canGuests);
  const openRelations = open ? edges.filter((e) => e.from === open.id || e.to === open.id) : [];
  const problems = nodes.filter((n) => n.review === "accepted" && hasProblem(n)).length;

  async function runDiscover() {
    try { const r = await discover.mutateAsync(); push("success", r.proposed ? `${r.proposed} ressource${r.proposed > 1 ? "s" : ""} proposée${r.proposed > 1 ? "s" : ""}` : "Aucune nouvelle ressource"); }
    catch (e) { push("error", e instanceof Error ? e.message : "Découverte impossible"); }
  }
  async function submitAdd() {
    const k = ADD_KINDS[draft.kind];
    try { await create.mutateAsync({ type: k.type, kind: k.kind, name: draft.name.trim(), address: draft.address.trim() || undefined, parentId: draft.parentId || null }); push("success", "Ressource ajoutée"); setAdding(false); setDraft({ kind: 0, name: "", address: "", parentId: "" }); }
    catch (e) { push("error", e instanceof Error ? e.message : "Ajout impossible"); }
  }

  return (
    <div className="page">
      <div className="page__header">
        <div className="page__title">Infrastructure</div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }} role="group" aria-label="Affichage">
          <button className={`btn btn--sm ${view === "graph" ? "btn--primary" : "btn--ghost"}`} aria-pressed={view === "graph"} onClick={() => setView("graph")}>Graphe</button>
          <button className={`btn btn--sm ${view === "tree" ? "btn--primary" : "btn--ghost"}`} aria-pressed={view === "tree"} onClick={() => setView("tree")}>Hiérarchie</button>
          <button className={`btn btn--sm ${view === "relations" ? "btn--primary" : "btn--ghost"}`} aria-pressed={view === "relations"} onClick={() => setView("relations")}>Relations</button>
        </div>
      </div>

      {all.length > 0 && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 12 }}>
          {/* The graph brings its own search ("Centrer sur…") and state filters: showing these two as well would duplicate them. */}
          {view !== "graph" && <><input type="search" aria-label="Rechercher une ressource" placeholder="Rechercher" value={q} onChange={(e) => setQ(e.target.value)} style={{ ...inputStyle, flex: "1 1 180px", minWidth: 0 }} />
          <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13 }}><input type="checkbox" checked={onlyProblems} onChange={(e) => setOnlyProblems(e.target.checked)} />Problèmes seulement{problems > 0 ? ` (${problems})` : ""}</label></>}
          {canManage && hiddenCount > 0 && <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13 }}><input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />Masquées ({hiddenCount})</label>}
          {canManage && <><button className="btn btn--sm" onClick={runDiscover} disabled={discover.isPending}>Découvrir</button><button className="btn btn--sm" onClick={() => setAdding(true)}>Ajouter</button></>}
        </div>
      )}

      {canManage && proposals.length > 0 && (
        <div className="card" style={{ marginBottom: 12, padding: "8px 14px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <span className="section-title" style={{ margin: 0, flex: 1 }}>{proposals.length} ressource{proposals.length > 1 ? "s" : ""} à valider</span>
            <button className="btn btn--sm btn--ghost" aria-expanded={allProposals} onClick={() => setAllProposals((v) => !v)}>{allProposals ? "Réduire" : `Examiner (${proposals.length})`}</button>
          </div>
          {allProposals && (
            <div className="row-list" style={{ marginTop: 8 }}>
              {proposals.slice(0, 30).map((p) => (
                <div className="row" key={p.id}>
                  <span className="row__primary" style={{ overflowWrap: "anywhere" }}>{p.name} <span className="text-tertiary">{kindLabel(p)}</span></span>
                  <button className="btn btn--sm btn--primary" onClick={() => patch.mutate({ id: p.id, patch: { review: "accepted" } })}>Valider</button>
                  <button className="btn btn--sm btn--ghost" onClick={() => patch.mutate({ id: p.id, patch: { review: "hidden" } })}>Masquer</button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {isLoading ? (
        <SkeletonGrid />
      ) : error ? (
        <ErrorState title="Topologie indisponible" description="Impossible de charger la topologie. Réessayez dans un instant." />
      ) : nodes.length === 0 ? (
        <EmptyState
          title={canManage ? "Aucune ressource dans la topologie" : "Aucune ressource accordée à votre profil"}
          description={canManage ? "Lancez la découverte pour obtenir des propositions à valider, ou ajoutez une ressource à la main." : "Demandez à un administrateur de vous accorder l’accès aux ressources utiles."}
          action={canManage ? <div style={{ display: "flex", gap: 8 }}><button className="btn btn--sm btn--primary" onClick={runDiscover} disabled={discover.isPending}>Découvrir</button><button className="btn btn--sm" onClick={() => setAdding(true)}>Ajouter</button></div> : undefined}
        />
      ) : visible && visible.size === 0 ? (
        <EmptyState title="Aucun résultat" description="Aucune ressource ne correspond à ce filtre." />
      ) : view === "graph" ? (
        <TopologyGraph nodes={nodes} edges={edges} visible={visible} selectedId={openId} onSelect={setOpenId} canManage={canManage} onMove={(id, layout) => patch.mutate({ id, patch: { layout } })} />
      ) : view === "tree" ? (
        <div className="card" style={{ padding: 0 }}><TopologyTree nodes={nodes} visible={visible} selectedId={openId} onSelect={setOpenId} /></div>
      ) : edges.length === 0 ? (
        <EmptyState title="Aucune relation" description="Aucune relation n’est visible avec vos accès." />
      ) : (
        <div className="card">
          <div className="row-list">
            {edges.map((e) => (
              <div className="row" key={e.id}>
                <span className="row__primary" style={{ overflowWrap: "anywhere" }}>
                  {byId.get(e.from)?.name} <span className="text-tertiary">{RELATION_LABEL[e.kind]}</span> {byId.get(e.to)?.name}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {adding && (
        <ResourceDrawer title="Ajouter une ressource" onClose={() => setAdding(false)}>
          <div className="drawer__section" style={{ display: "grid", gap: 8 }}>
            <label>Type<select style={{ ...inputStyle, width: "100%" }} value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: Number(e.target.value) })}>{ADD_KINDS.map((k, i) => <option key={k.label} value={i}>{k.label}</option>)}</select></label>
            <label>Nom<input style={{ ...inputStyle, width: "100%" }} value={draft.name} maxLength={80} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
            <label>Adresse (facultatif)<input style={{ ...inputStyle, width: "100%" }} value={draft.address} maxLength={120} onChange={(e) => setDraft({ ...draft, address: e.target.value })} /></label>
            <label>Hébergé par<select style={{ ...inputStyle, width: "100%" }} value={draft.parentId} onChange={(e) => setDraft({ ...draft, parentId: e.target.value })}><option value="">Aucun</option>{all.filter((n) => n.review === "accepted").map((n) => <option key={n.id} value={n.id}>{n.name} · {kindLabel(n)}</option>)}</select></label>
            <div><button className="btn btn--sm btn--primary" disabled={!draft.name.trim() || create.isPending} onClick={submitAdd}>Ajouter</button></div>
          </div>
        </ResourceDrawer>
      )}

      {open && (
        <ResourceDrawer title={open.name} subtitle={[kindLabel(open), open.role, open.address].filter(Boolean).join(" · ")} status={open.live.status} state={open.review === "proposed" ? undefined : open.live.state} onClose={() => setOpenId(null)}>
          <div className="drawer__section">
            <Link className="btn btn--sm btn--primary" to={`/infrastructure/${encodeURIComponent(open.id)}`}>Ouvrir la fiche complète</Link>
          </div>
          <div className="drawer__section">
            <DrawerMetricRow label="État" value={<StateBadge state={open.live.state} status={open.live.status} />} />
            {open.live.stateReason && <DrawerMetricRow label="Détail" value={open.live.stateReason} />}
            <DrawerMetricRow label="CPU" value={formatPercent(open.live.cpuPercent)} />
            <DrawerMetricRow label="RAM" value={formatPercent(open.live.ramPercent)} />
            <DrawerMetricRow label="Actif depuis" value={formatUptime(open.live.uptimeSeconds)} />
            {open.groupName && <DrawerMetricRow label="Groupe" value={open.groupName} />}
            {open.source && <DrawerMetricRow label="Origine" value={open.source === "discovered" ? "Découverte" : open.source === "manual" ? "Ajout manuel" : "Historique"} />}
            {open.lastSeenAt && <DrawerMetricRow label="Dernière vue" value={formatRelativeTime(open.lastSeenAt)} />}
            {open.expected === "stopped" && <DrawerMetricRow label="Statut voulu" value="Arrêt volontaire" />}
            {open.maintenanceUntil && new Date(open.maintenanceUntil).getTime() > Date.now() && <DrawerMetricRow label="Maintenance" value={open.maintenanceReason ?? "En cours"} />}
          </div>
          {children.length > 0 && (
            <div className="drawer__section">
              <div className="section-title" style={{ marginBottom: 8 }}>Hébergé ({children.length})</div>
              <div className="row-list">
                {children.map((c) => (
                  <button key={c.id} className="row" style={{ textAlign: "left", width: "100%", background: "none", border: 0, color: "inherit", cursor: "pointer" }} onClick={() => setOpenId(c.id)}>
                    <span className="row__primary">{c.name} <span className="text-tertiary">{kindLabel(c)}</span></span><StateBadge state={c.live.state} status={c.live.status} />
                  </button>
                ))}
              </div>
            </div>
          )}
          {openRelations.length > 0 && (
            <div className="drawer__section">
              <div className="section-title" style={{ marginBottom: 8 }}>Relations</div>
              <div className="row-list">
                {openRelations.map((e) => (
                  <div className="row" key={e.id}><span className="row__primary" style={{ overflowWrap: "anywhere" }}>{byId.get(e.from)?.name} <span className="text-tertiary">{RELATION_LABEL[e.kind]}</span> {byId.get(e.to)?.name}</span></div>
                ))}
              </div>
            </div>
          )}
          {canGuests && (
            <div className="drawer__section">
              <div className="section-title" style={{ marginBottom: 8 }}>Machines virtuelles et LXC</div>
              {(guestsData?.guests ?? []).length === 0 ? <EmptyState title="Aucune donnée VM/LXC" description="Aucun invité remonté par l’hyperviseur." /> : <div className="row-list">{guestsData!.guests.map((g) => <GuestRow key={`${g.type}:${g.vmid}`} guest={g} />)}</div>}
            </div>
          )}
          {canFull && open.review === "accepted" && open.kind === "proxmox" && <ProxmoxDeep />}
          {canFull && open.review === "accepted" && (open.kind === "docker-host" || !!open.meta?.dockerHost) && <DockerHostDeep />}
          {canFull && open.review === "accepted" && open.kind === "container" && <ContainerDeep node={open} />}
          {canFull && open.review === "accepted" && <ResourceHistory key={`h-${open.id}`} nodeId={open.id} name={open.name} />}
          {canManage && <InfraNodeActions key={open.id} node={open} all={all} onDone={() => setOpenId(null)} />}
        </ResourceDrawer>
      )}
    </div>
  );
}
