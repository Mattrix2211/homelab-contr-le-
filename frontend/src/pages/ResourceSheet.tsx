import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useAvailability, useEvents, useIncidents, useInfra, useInfraSeries, useProxmoxGuests } from "../api/hooks";
import type { InfraEdge, InfraNode } from "../api/types";
import { StateBadge } from "../components/StatusBadge";
import { DrawerMetricRow } from "../components/ResourceDrawer";
import { GuestRow } from "../components/GuestRow";
import { EmptyState } from "../components/EmptyState";
import { ErrorState } from "../components/ErrorState";
import { SkeletonGrid } from "../components/Skeleton";
import { InfraNodeActions } from "../components/InfraNodeActions";
import { ResourceHistory } from "../components/ResourceHistory";
import { SeriesCard } from "../components/SeriesChart";
import { ageText } from "../lib/series";
import { ContainerDeep, DockerHostDeep, ProxmoxDeep } from "../components/ResourceDeep";
import { Card, Gauge, Kpi, KpiGrid, Segmented } from "../ds";
import { formatPercent, formatRelativeTime, formatUptime } from "../lib/format";
import { kindLabel, hasProblem } from "../lib/topology";
import { impactedBy } from "../lib/topologyLayout";
import { techIcon } from "../lib/techIcons";
import { duration, incidentTitle } from "../lib/incidentText";
import { loadTone, useDisplaySettings } from "../lib/displaySettings";
import { useAuth } from "../store/auth";

const REL: Record<InfraEdge["kind"], string> = { hosted_on: "hébergé sur", depends_on: "dépend de", connected_to: "relié à" };
const gtone = (t: "" | "warn" | "crit") => (t === "crit" ? "crit" : t === "warn" ? "warn" : undefined);
type Tab = "overview" | "perf" | "storage" | "network" | "deps" | "hosted" | "incidents" | "history" | "config";

/** Full-page technical sheet of one resource. Sections exist only when they mean something for this kind of resource; what a source does not give is not drawn. */
export function ResourceSheet() {
  const { id = "" } = useParams();
  const nav = useNavigate();
  const { data, isLoading, error } = useInfra();
  const { user } = useAuth();
  const display = useDisplaySettings();
  const [tab, setTab] = useState<Tab>("overview");
  const all = data?.nodes ?? [], edges = data?.edges ?? [];
  const byId = useMemo(() => new Map(all.map((n) => [n.id, n])), [all]);
  const node = byId.get(id);
  const canManage = !!data?.canManage, canFull = !!user && user.techScope === "all";
  const children = node ? all.filter((n) => n.parentId === node.id && n.review === "accepted") : [];
  const rels = node ? edges.filter((e) => e.from === node.id || e.to === node.id) : [];
  const accepted = node?.review === "accepted";
  const { data: guests } = useProxmoxGuests(canManage && node?.kind === "proxmox");
  const { data: ev } = useEvents(500);
  const { data: inc } = useIncidents("all", 200); const { data: av } = useAvailability(30, canFull);
  const incs = useMemo(() => (node ? (inc?.incidents ?? []).filter((i) => i.members.some((m) => m.id === node.id)) : []), [inc, node]);
  const myAv = av?.resources?.find((r) => r.id === node?.id);
  const mine = useMemo(() => (node ? (ev?.events ?? []).filter((e) => e.source === node.id || e.source === node.name || e.message.includes(node.name) || (e.metadata ?? "").includes(node.id)).slice(0, 40) : []), [ev, node]);
  const impact = useMemo(() => (node ? [...impactedBy(all, edges, new Set([node.id]))].map((x) => byId.get(x)).filter((x): x is InfraNode => !!x) : []), [all, edges, node, byId]);
  const parents = useMemo(() => { const out: InfraNode[] = []; for (let p = node?.parentId ? byId.get(node.parentId) : undefined, g = 0; p && g < 12; p = p.parentId ? byId.get(p.parentId) : undefined, g++) out.push(p); return out; }, [node, byId]);

  if (isLoading) return <div className="page"><SkeletonGrid /></div>;
  if (error) return <div className="page"><ErrorState title="Fiche indisponible" description="Impossible de charger la ressource. Réessayez dans un instant." /></div>;
  if (!node) return <div className="page"><EmptyState title="Ressource introuvable" description="Elle n’existe pas ou n’est pas accessible avec votre profil." action={<Link className="btn btn--sm" to="/infrastructure">Retour à l’infrastructure</Link>} /></div>;

  const icon = techIcon(node), live = node.live;
  const isDockerHost = node.kind === "docker-host" || !!node.meta?.dockerHost;
  const showNetwork = !!node.address || rels.some((e) => e.kind === "connected_to");
  const tabs: { value: Tab; label: string; show: boolean }[] = [
    { value: "overview", label: "Vue d’ensemble", show: true },
    { value: "perf", label: "Performances", show: canFull && accepted },
    { value: "storage", label: "Stockage", show: canFull && accepted && (node.kind === "proxmox" || isDockerHost) },
    { value: "network", label: "Réseau", show: showNetwork },
    { value: "deps", label: "Dépendances", show: parents.length > 0 || rels.length > 0 || impact.length > 0 },
    { value: "hosted", label: children.length ? `Hébergé (${children.length})` : "Hébergé", show: children.length > 0 || (canManage && node.kind === "proxmox") },
    { value: "incidents", label: incs.length ? `Incidents (${incs.length})` : "Incidents", show: canFull && accepted && !!inc },
    { value: "history", label: "Historique", show: canFull && accepted },
    { value: "config", label: "Configuration", show: canManage || (canFull && node.kind === "container") },
  ];
  const visibleTabs = tabs.filter((t) => t.show);
  const cur = visibleTabs.some((t) => t.value === tab) ? tab : "overview";
  const inMaint = !!node.maintenanceUntil && new Date(node.maintenanceUntil).getTime() > Date.now();

  return (
    <div className="page">
      <div className="rsheet__head">
        <button className="btn btn--sm btn--ghost" onClick={() => (window.history.length > 1 ? nav(-1) : nav("/infrastructure"))}>← Retour</button>
        <svg className="rsheet__icon" viewBox="0 0 24 24" aria-hidden="true"><path d={icon.path} /></svg>
        <div className="rsheet__title">
          <h1>{node.name}</h1>
          <div className="rsheet__sub">{[kindLabel(node), icon.brand ? icon.label : "", node.role, node.address].filter((x, i, a) => x && a.indexOf(x) === i).join(" · ")}</div>
        </div>
        <StateBadge state={node.review === "proposed" ? undefined : live.state} status={live.status} />
        <Link className="btn btn--sm" to="/infrastructure" state={{ focus: node.id }}>Voir dans le graphe</Link>
      </div>
      <div className="rsheet__tabs"><Segmented mode="tabs" label="Sections de la fiche" value={cur} onChange={setTab} options={visibleTabs.map((t) => ({ value: t.value, label: t.label }))} /></div>

      {cur === "overview" && (
        <div className="rsheet__grid">
          <Card title="État">
            <KpiGrid cols={2} compact>
              <Kpi label="CPU" value={formatPercent(live.cpuPercent)} tone={live.cpuPercent === undefined ? "muted" : gtone(loadTone(live.cpuPercent, display)) ?? "ok"} />
              <Kpi label="Mémoire" value={formatPercent(live.ramPercent)} tone={live.ramPercent === undefined ? "muted" : gtone(loadTone(live.ramPercent, display)) ?? "ok"} />
              <Kpi label="Actif depuis" value={formatUptime(live.uptimeSeconds)} />
              <Kpi label="Dernière mesure" value={live.lastSeenAt ? formatRelativeTime(live.lastSeenAt) : "—"} />
            </KpiGrid>
            {(live.cpuPercent !== undefined || live.ramPercent !== undefined) && (
              <div className="ds-globals" style={{ marginTop: 12 }}>
                {live.cpuPercent !== undefined && <Gauge label="CPU" value={live.cpuPercent} tone={gtone(loadTone(live.cpuPercent, display))} size={84} />}
                {live.ramPercent !== undefined && <Gauge label="RAM" value={live.ramPercent} tone={gtone(loadTone(live.ramPercent, display))} size={84} />}
              </div>
            )}
            {live.stateReason && <div className="ds-note" role="status">{live.stateReason}</div>}
            {live.cpuPercent === undefined && live.ramPercent === undefined && canFull && accepted && <MissingLive nodeId={node.id} state={live.state ?? "unknown"} reason={live.stateReason} />}
          </Card>
          <Card title="Identité">
            <div className="rsheet__facts">
              <DrawerMetricRow label="Nature" value={kindLabel(node)} />
              {node.groupName && <DrawerMetricRow label="Groupe" value={node.groupName} />}
              {node.source && <DrawerMetricRow label="Origine" value={node.source === "discovered" ? "Découverte" : node.source === "manual" ? "Ajout manuel" : "Historique"} />}
              {node.lastSeenAt && <DrawerMetricRow label="Dernière vue" value={formatRelativeTime(node.lastSeenAt)} />}
              {node.critical && <DrawerMetricRow label="Criticité" value="Ressource critique" />}
              {node.expected === "stopped" && <DrawerMetricRow label="Statut voulu" value="Arrêt volontaire" />}
              {inMaint && <DrawerMetricRow label="Maintenance" value={node.maintenanceReason ?? "En cours"} />}
              {parents.length > 0 && <DrawerMetricRow label="Hébergé par" value={parents.map((p, i) => <span key={p.id}>{i > 0 && " › "}<Link to={`/infrastructure/${encodeURIComponent(p.id)}`}>{p.name}</Link></span>)} />}
            </div>
          </Card>
          {canFull && accepted && <OverviewTrend nodeId={node.id} onMore={() => setTab("perf")} />}
          {canFull && accepted && node.kind === "container" && <Card title="Conteneur" flush><ContainerDeep node={node} /></Card>}
        </div>
      )}
      {cur === "perf" && canFull && accepted && <ResourceHistory key={`p-${node.id}`} nodeId={node.id} name={node.name} />}
      {cur === "storage" && (
        <div className="rsheet__grid">
          {node.kind === "proxmox" && <ProxmoxDeep />}
          {isDockerHost && <DockerHostDeep />}
        </div>
      )}
      {cur === "network" && (
        <Card title="Réseau">
          {node.address && <DrawerMetricRow label="Adresse" value={node.address} />}
          {rels.filter((e) => e.kind === "connected_to").map((e) => <DrawerMetricRow key={e.id} label="Relié à" value={byId.get(e.from === node.id ? e.to : e.from)?.name ?? "—"} />)}
          <div className="ds-note">Seules les relations déclarées ou confirmées sont affichées ; aucune liaison réseau n’est déduite.</div>
        </Card>
      )}
      {cur === "deps" && (
        <div className="rsheet__grid">
          <Card title="Relations">
            {rels.length === 0 && parents.length === 0 ? <div className="ds-note">Aucune relation connue.</div> : (
              <div className="row-list">
                {parents[0] && <div className="row"><span className="row__primary">{node.name} <span className="text-tertiary">{REL.hosted_on}</span> <Link to={`/infrastructure/${encodeURIComponent(parents[0].id)}`}>{parents[0].name}</Link></span><span className="text-tertiary">physique</span></div>}
                {rels.filter((e) => e.kind !== "hosted_on").map((e) => (
                  <div className="row" key={e.id}><span className="row__primary" style={{ overflowWrap: "anywhere" }}>{byId.get(e.from)?.name} <span className="text-tertiary">{REL[e.kind]}</span> {byId.get(e.to)?.name}</span><span className="text-tertiary">{e.kind === "depends_on" ? "logique" : "réseau"}</span></div>
                ))}
              </div>
            )}
          </Card>
          <Card title={impact.length ? `Impact si indisponible (${impact.length})` : "Impact si indisponible"}>
            {impact.length === 0 ? <div className="ds-note">Aucune ressource connue n’en dépend.</div> : (
              <div className="row-list">{impact.slice(0, 30).map((n) => <Link key={n.id} className="row" to={`/infrastructure/${encodeURIComponent(n.id)}`}><span className="row__primary">{n.name} <span className="text-tertiary">{kindLabel(n)}</span></span>{hasProblem(n) ? <StateBadge state={n.live.state} status={n.live.status} /> : null}</Link>)}</div>
            )}
          </Card>
        </div>
      )}
      {cur === "hosted" && (
        <Card title="Hébergé">
          {children.length > 0 && <div className="row-list">{children.map((c) => <Link key={c.id} className="row" to={`/infrastructure/${encodeURIComponent(c.id)}`}><span className="row__primary">{c.name} <span className="text-tertiary">{kindLabel(c)}</span></span><StateBadge state={c.live.state} status={c.live.status} /></Link>)}</div>}
          {node.kind === "proxmox" && (guests?.guests?.length ? <div className="row-list" style={{ marginTop: 12 }}>{guests.guests.map((g) => <GuestRow key={`${g.type}:${g.vmid}`} guest={g} />)}</div> : children.length === 0 && <div className="ds-note">Aucun invité remonté par l’hyperviseur.</div>)}
        </Card>
      )}
      {cur === "incidents" && (
        <div className="rsheet__grid">
          <Card title="Incidents où la ressource est touchée">
            {incs.length === 0 ? <div className="ds-note">Aucun incident enregistré pour cette ressource.</div> : (
              <div className="row-list">{incs.slice(0, 20).map((i) => <Link key={i.id} className="row" to="/incidents"><span className="row__primary">{incidentTitle(i)} <span className="text-tertiary">{i.status === "resolved" ? `rétabli · ${duration(i.durationMs)}` : "en cours"}</span></span><span className="text-tertiary" style={{ fontSize: 12 }}>{formatRelativeTime(i.openedAt)}</span></Link>)}</div>
            )}
          </Card>
          <Card title="Disponibilité sur 30 jours">
            {!av?.recordedSince ? <div className="ds-note">Aucune mesure enregistrée : la disponibilité est inconnue.</div> : (
              <KpiGrid cols={2} compact><Kpi label="Disponibilité" value={myAv?.indeterminate ? "Indéterminée" : myAv && myAv.availability !== null ? `${(Math.floor(myAv.availability * 10000) / 100).toLocaleString("fr-FR", { minimumFractionDigits: 2 })} %` : "—"} sub={myAv?.indeterminate ? "arrêt volontaire : aucune durée observable" : myAv?.partialWindow ? (myAv.observationEnded ? `mesurée sur ${myAv.observedDays} j, plus suivie ensuite` : `mesurée depuis ${myAv.observedDays} j seulement`) : undefined} tone={myAv && myAv.outages > 0 ? "warn" : "ok"} /><Kpi label="Pannes" value={myAv?.outages ?? 0} sub={myAv?.downMs ? duration(myAv.downMs) : undefined} /></KpiGrid>
            )}
          </Card>
        </div>
      )}
      {cur === "history" && (
        <Card title="Événements liés à cette ressource">
          {mine.length === 0 ? <div className="ds-note">Aucun événement récent ne mentionne cette ressource.</div> : (
            <div className="row-list">{mine.map((e) => <div className="row" key={e.id}><span className="row__primary" style={{ overflowWrap: "anywhere" }}>{e.message}</span><span className="text-tertiary" style={{ fontSize: 12 }}>{formatRelativeTime(e.created_at)}</span></div>)}</div>
          )}
        </Card>
      )}
      {cur === "config" && (
        <div className="rsheet__grid">
          {canFull && accepted && node.kind === "container" && <Card title="Configuration du conteneur" flush><ContainerDeep node={node} /></Card>}
          {canManage && <Card title="Administration" flush><InfraNodeActions node={node} all={all} onDone={() => nav("/infrastructure")} /></Card>}
        </div>
      )}
    </div>
  );
}

/** Live figures absent while the history is still readable: say why they are absent and where the last known values are (never a silent dash). */
function MissingLive({ nodeId, state, reason }: { nodeId: string; state: string; reason?: string }) {
  const { data } = useInfraSeries(nodeId, "24h", false, true);
  const withData = (data?.available ? data.series : []).filter((x) => x.points.length > 1);
  if (withData.length === 0) return null;
  const age = Math.min(...withData.map((x) => x.ageSeconds ?? Infinity));
  const why = state === "stopped" ? "la ressource est arrêtée volontairement" : state === "stale" ? "la dernière mesure est trop ancienne pour être présentée comme actuelle" : state === "unavailable" ? "la source de mesure ne répond pas actuellement" : state === "maintenance" ? "la ressource est en maintenance" : state === "down" ? "la ressource ne répond plus" : "aucune mesure instantanée n’est remontée";
  return <div className="ds-note" role="status" data-testid="missing-live">Valeurs instantanées absentes : {why}{reason ? "" : "."} L’historique reste consultable{Number.isFinite(age) ? ` (dernière mesure enregistrée ${ageText(age)})` : ""} dans l’onglet Performances.</div>;
}

/** The last 24 h at a glance (the two first measured series); the Performances tab has every period, comparison and the rest. Nothing is drawn without a measure. */
function OverviewTrend({ nodeId, onMore }: { nodeId: string; onMore: () => void }) {
  const { data } = useInfraSeries(nodeId, "24h", false, true);
  const shown = (data?.available ? data.series : []).filter((x) => x.points.length > 1).slice(0, 2);
  if (shown.length === 0) return null;
  return (
    <Card title="Dernières 24 h" className="rsheet__wide" actions={<button className="btn btn--sm btn--ghost" onClick={onMore}>Toutes les périodes</button>}>
      <div className="rsheet__trend">{shown.map((x) => <SeriesCard key={x.key} s={x} period="24h" withStats={false} />)}</div>
    </Card>
  );
}
