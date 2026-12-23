// Cockpit Homelab sections as widgets (B3-03d). Same data and rules as the former Cockpit page: nothing is invented — a measure
// the source does not give is shown as "—", an unreachable source says so, and the overall verdict is `overallHealth` unchanged.
import { useState } from "react";
import { Link } from "react-router-dom";
import { useAlerts, useContainers, useEvents, useHosts, useServices } from "../../api/hooks";
import { StatusBadge } from "../../components/StatusBadge";
import { HostTile, ServiceTile } from "../../components/ResourceTiles";
import { ErrorState } from "../../components/EmptyState";
import { ResourceDrawer, DrawerMetricRow } from "../../components/ResourceDrawer";
import { formatMb, formatPercent, formatRatio, formatRelativeTime, formatUptime, averageMeasured } from "../../lib/format";
import { overallHealth } from "../../lib/health";
import { tally, tallyView, stateOf, containerResource, currentContainers, type Tally } from "../../lib/tally";
import { moreText } from "../../lib/plural";
import { loadTone, useDisplaySettings } from "../../lib/displaySettings";
import { useAuth } from "../../store/auth";
import type { EventRow } from "../../api/types";
import { Gauge, Kpi, KpiGrid, ProgressBar, Timeline } from "../../ds";
import { useReportEmpty } from "../engine/WidgetState";
import { num, type WidgetProps } from "./types";

type Tone = "ok" | "warn" | "crit" | "muted";
const ratioTone = (online: number, total: number): Tone => (total === 0 ? "muted" : online === total ? "ok" : online === 0 ? "crit" : "warn");
/** « 4 / 4 » + « 1 arrêt volontaire »: what is expected to run, apart from what was stopped on purpose; "—" when nothing could be measured. */
function TallyKpi({ label, t, deliberate }: { label: string; t: Tally; deliberate?: [string, string] }) {
  const v = tallyView(t, deliberate);
  return <Kpi label={label} value={v.of === null ? "—" : <>{v.value}<small className="ds-of"> / {v.of}</small></>} sub={v.sub || undefined} tone={v.tone} />;
}
const gaugeTone = (t: "" | "warn" | "crit"): Tone | undefined => (t === "crit" ? "crit" : t === "warn" ? "warn" : undefined);
const SYSTEM_SOURCES: Record<string, string> = { monitoring: "Supervision", automation: "Automatisation", backup: "Sauvegarde" };
const eventTone = (e: EventRow): Tone => (e.severity === "critical" ? "crit" : e.severity === "warning" ? "warn" : e.category === "system" ? "muted" : "ok");

/** Global state: the verdict, then the four counters. */
export function CockpitStatus({ format }: WidgetProps) {
  const { data: h, isError: hErr } = useHosts();
  const { data: s, isError: sErr } = useServices();
  const { data: c } = useContainers();
  const { data: a } = useAlerts();
  const { user } = useAuth();
  const hosts = h?.hosts ?? [], services = s?.services ?? [], alerts = a?.alerts ?? [];
  const critical = alerts.filter((x) => x.severity === "critical").length, warnings = alerts.filter((x) => x.severity === "warning").length;
  const restricted = user?.techScope === "restricted" && user.role !== "admin";
  // a restricted account only sees alert counters when the permission was granted (server filters the data anyway)
  const showAlerts = !restricted || !!user?.alertsView;
  const overall = overallHealth({ hosts, services, criticalAlerts: critical, warnings, fetchError: hErr || sErr, restrictedScope: restricted, generatedAt: c?.generatedAt ?? null });
  const hostsT = tally(hosts), servicesT = tally(services);
  return (
    <>
      <div className="ds-hero">
        <div className="ds-hero__state"><StatusBadge status={overall.status} label={overall.label} /></div>
        <KpiGrid cols={showAlerts ? 4 : 2} compact>
          <TallyKpi label="Services opérationnels" t={servicesT} />
          <TallyKpi label="Machines opérationnelles" t={hostsT} />
          {format !== "compact" && showAlerts && <Kpi label="Alertes critiques" value={critical} tone={critical > 0 ? "crit" : "muted"} />}
          {format !== "compact" && showAlerts && <Kpi label="Avertissements" value={warnings} tone={warnings > 0 ? "warn" : "muted"} />}
        </KpiGrid>
      </div>
      {(overall.reason || overall.note) && <div role="status" className="summary__reason">{[overall.reason?.replace(/\.$/, ""), overall.note].filter(Boolean).join(" · ")}</div>}
    </>
  );
}

export function CockpitMachines(_p: WidgetProps) {
  const { data, isLoading, isError, refetch } = useHosts();
  const display = useDisplaySettings();
  const { user } = useAuth();
  const [openId, setOpenId] = useState<string | null>(null);
  const hosts = (data?.hosts ?? []).filter((h) => !display.hiddenHostIds.includes(h.id));
  useReportEmpty(!isLoading && !isError && hosts.length === 0, "Aucune machine remontée");
  if (isError) return <ErrorState title="Machines indisponibles" onRetry={() => refetch()} />;
  if (isLoading) return <div className="ds-skel" aria-hidden="true"><i /><i /></div>;
  if (hosts.length === 0) return <div className="ds-note">{user?.techScope === "restricted" && user.role !== "admin" ? "Aucune machine accordée à votre profil." : "Aucune machine remontée."}</div>;
  const open = hosts.find((h) => h.id === openId);
  const isParked = (h: (typeof hosts)[number]) => ["stopped", "maintenance"].includes(stateOf(h));
  const active = hosts.filter((h) => !isParked(h)), parked = hosts.filter(isParked);
  return (
    <>
      <div className="ds-res-grid ds-res-grid--fit" style={{ "--cols": active.length <= 4 ? Math.max(1, active.length) : active.length <= 6 ? 3 : 4 } as React.CSSProperties}>{active.map((h) => <HostTile key={h.id} host={h} onClick={() => setOpenId(h.id)} />)}</div>
      {parked.length > 0 && (
        <div className="ds-parked" role="group" aria-label="Machines arrêtées volontairement">
          <span className="ds-kpi__label">{parked.length > 1 ? "Arrêts volontaires" : "Arrêt volontaire"}</span>
          {parked.map((h) => <button key={h.id} type="button" className="ds-parked__chip" onClick={() => setOpenId(h.id)}><span>{h.name}</span><small>{stateOf(h) === "maintenance" ? "maintenance" : "arrêtée"}</small></button>)}
        </div>
      )}
      {open && (
        <ResourceDrawer title={open.name} subtitle={`${open.role}${open.ip ? ` · ${open.ip}` : ""}`} status={open.status} onClose={() => setOpenId(null)}>
          <div className="drawer__section">
            <DrawerMetricRow label="CPU" value={formatPercent(open.cpuPercent)} />
            <DrawerMetricRow label="RAM" value={formatPercent(open.ramPercent)} />
            {open.tempC !== undefined && <DrawerMetricRow label="Température" value={`${Math.round(open.tempC)}°C`} />}
            <DrawerMetricRow label="Actif depuis" value={formatUptime(open.uptimeSeconds)} />
          </div>
          {/* the panel is a summary: the full sheet (hosted resources, history, relations, planning) lives in Infrastructure */}
          <div className="drawer__section"><Link className="btn btn--sm btn--primary" to="/infrastructure" state={{ focus: open.id }} data-testid="open-in-infra">Ouvrir dans l’infrastructure</Link></div>
        </ResourceDrawer>
      )}
    </>
  );
}

/** Docker containers, problems first. Only what the Docker API reports; a missing measure is "—". */
export function CockpitContainers({ settings, format }: WidgetProps) {
  const { data, isLoading, isError, refetch } = useContainers();
  const all = data?.containers ?? [];
  const list = (settings.onlyProblems ? currentContainers(all).filter((c) => c.state !== "running" || c.health === "unhealthy") : all)
    .slice().sort((a, b) => Number(a.state === "running" && a.health !== "unhealthy") - Number(b.state === "running" && b.health !== "unhealthy") || a.name.localeCompare(b.name));
  const limit = num(settings.limit, format === "detail" ? 10 : 5);
  const shown = list.slice(0, limit);
  const ct = tally(currentContainers(all).map(containerResource)), ctv = tallyView(ct);
  const noData = all.length === 0;   // nothing reported at all: Docker unavailable, or nothing authorised for this account — never a reassuring "all good"
  useReportEmpty(!isLoading && !isError && list.length === 0, noData ? "Aucun conteneur remonté" : settings.onlyProblems ? "Aucun conteneur en difficulté" : "Aucun conteneur remonté");
  if (isError) return <ErrorState title="Conteneurs indisponibles" onRetry={() => refetch()} />;
  if (isLoading) return <div className="ds-skel" aria-hidden="true"><i /><i /></div>;
  if (noData) return <div className="ds-note" data-testid="containers-no-data">Aucun conteneur remonté : la source Docker est indisponible, ou aucun conteneur n’est autorisé pour ce compte. Ce n’est pas une confirmation que tout va bien.</div>;
  if (list.length === 0) return <div className="ds-calm"><span aria-hidden="true">✓</span>{settings.onlyProblems ? "Aucun conteneur en difficulté" : "Aucun conteneur ne demande d’attention"}</div>;
  return (
    <>
      <div className="ds-note">{ctv.of === null ? "État inconnu" : `${ctv.value} / ${ctv.of} en cours d’exécution`}{ctv.sub ? ` · ${ctv.sub}` : ""}</div>
      <div className="ds-list">
        {shown.map((c) => (
          <div className="ds-item" key={c.id} style={{ gridTemplateColumns: format === "compact" ? "minmax(0,1fr) auto" : "minmax(0,1fr) auto auto" }}>
            <span className="ds-item__main"><span className="ds-item__title">{c.name}</span>{format === "detail" && <span className="ds-item__meta">{c.image}</span>}</span>
            {format !== "compact" && <span className="ds-item__meta num">{formatPercent(c.cpuPercent)} · {formatMb(c.ramMb)}</span>}
            <StatusBadge status={c.status} />
          </div>
        ))}
      </div>
      {list.length > shown.length && <div className="ds-note">{moreText(list.length - shown.length)}</div>}
      <Link className="ds-more" to="/services">Tout voir</Link>
    </>
  );
}

export function CockpitServices(_p: WidgetProps) {
  const { data, isLoading, isError, refetch } = useServices();
  const display = useDisplaySettings();
  const list = (data?.services ?? []).filter((s) => (display.criticalServiceIds ? display.criticalServiceIds.includes(s.id) : s.critical));
  useReportEmpty(!isLoading && !isError && list.length === 0, "Aucun service critique");
  if (isError) return <ErrorState title="Services indisponibles" onRetry={() => refetch()} />;
  if (isLoading) return <div className="ds-skel" aria-hidden="true"><i /><i /></div>;
  if (list.length === 0) return <div className="ds-note">Aucun service critique.</div>;
  return <div className="ds-res-grid ds-res-grid--compact">{list.map((s) => <ServiceTile key={s.id} service={s} />)}</div>;
}

/** Averages over the machines that actually report a value (never a 0 for a missing one) + the memory-hungriest containers. */
export function CockpitResources({ format }: WidgetProps) {
  const { data: h } = useHosts();
  const { data: s } = useServices();
  const { data: c } = useContainers();
  const display = useDisplaySettings();
  const hosts = h?.hosts ?? [], services = s?.services ?? [], containers = c?.containers ?? [];
  useReportEmpty(!!h && !!c && hosts.length === 0 && containers.length === 0, "Aucune ressource remontée");
  const avgCpu = averageMeasured(hosts.map((x) => x.cpuPercent)), avgRam = averageMeasured(hosts.map((x) => x.ramPercent));
  const containersT = tally(currentContainers(containers).map(containerResource)), servicesT = tally(services);
  const top = [...containers].filter((x) => x.ramMb !== undefined).sort((a, b) => (b.ramMb ?? 0) - (a.ramMb ?? 0)).slice(0, format === "compact" ? 0 : format === "detail" ? 6 : 4);
  const max = Math.max(1, ...top.map((x) => x.ramMb ?? 0));
  return (
    <>
      <div className="ds-globals">
        <Gauge label="CPU moyen" value={avgCpu} tone={gaugeTone(loadTone(avgCpu, display))} size={84} />
        <Gauge label="RAM moyenne" value={avgRam} tone={gaugeTone(loadTone(avgRam, display))} size={84} />
        <KpiGrid cols={2}>
          {containers.length > 0 ? <TallyKpi label="Conteneurs" t={containersT} /> : <Kpi label="Conteneurs" value="—" tone="muted" />}
          {services.length > 0 ? <TallyKpi label="Services" t={servicesT} /> : <Kpi label="Services" value="—" tone="muted" />}
        </KpiGrid>
      </div>
      {top.length > 0 && (
        <div className="ds-top">
          <div className="ds-kpi__label">Conteneurs les plus gourmands en mémoire</div>
          {top.map((x) => <div key={x.id} className="ds-top__row"><span>{x.name}</span><ProgressBar value={x.ramMb ?? 0} max={max} label={`Mémoire de ${x.name}`} tone={x.status === "online" ? "accent" : "warn"} /><span className="num">{formatMb(x.ramMb)}</span></div>)}
        </div>
      )}
    </>
  );
}

export function CockpitActivity({ settings, format }: WidgetProps) {
  const { data, isLoading } = useEvents(30);
  const { data: h } = useHosts();
  const { data: s } = useServices();
  const events = data?.events ?? [];
  useReportEmpty(!isLoading && events.length === 0, "Aucune activité pour l’instant");
  if (isLoading) return <div className="ds-skel" aria-hidden="true"><i /><i /></div>;
  if (events.length === 0) return <div className="ds-note">Aucune activité pour l’instant.</div>;
  const names = new Map<string, string>([...(h?.hosts ?? []).map((x) => [x.id, x.name] as const), ...(s?.services ?? []).map((x) => [x.id, x.name] as const)]);
  const limit = num(settings.limit, format === "compact" ? 4 : format === "detail" ? 10 : 6);
  return (
    <>
      <Timeline items={events.slice(0, limit).map((e) => ({ id: e.id, tone: eventTone(e), title: e.message, meta: names.get(e.source) ?? SYSTEM_SOURCES[e.source], when: formatRelativeTime(e.created_at) }))} />
      <Link className="ds-more" to="/events">Tout voir</Link>
    </>
  );
}
