import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useHosts, useServices, useContainers, useAlerts, useEvents } from "../api/hooks";
import { HostTile, ServiceTile } from "../components/ResourceTiles";
import { EmptyState, ErrorState } from "../components/EmptyState";
import { SkeletonGrid } from "../components/Skeleton";
import { ResourceDrawer, DrawerMetricRow } from "../components/ResourceDrawer";
import { formatPercent, formatUptime, averageMeasured, formatRatio, formatRelativeTime, formatMb } from "../lib/format";
import { overallHealth } from "../lib/health";
import { useAuth } from "../store/auth";
import { loadTone, useDisplaySettings, useOrderedSections, type CockpitSectionId } from "../lib/displaySettings";
import { StatusBadge } from "../components/StatusBadge";
import { QuickActionsPanel } from "../components/QuickActionsPanel";
import type { EventRow as EventRowType } from "../api/types";
import { Card, Gauge, Kpi, KpiGrid, PageHeader, ProgressBar, Timeline, WidgetFrame } from "../ds";

type Tone = "ok" | "warn" | "crit" | "muted";

// all up = green, none up = red, in between = amber
function ratioTone(online: number, total: number): Tone {
  if (total === 0) return "muted";
  return online === total ? "ok" : online === 0 ? "crit" : "warn";
}
const gaugeTone = (t: "" | "warn" | "crit"): Tone | undefined => (t === "crit" ? "crit" : t === "warn" ? "warn" : undefined);
// Human label of an event source: a known machine / service name, a system word translated, never a raw technical id.
const SYSTEM_SOURCES: Record<string, string> = { monitoring: "Supervision", automation: "Automatisation", backup: "Sauvegarde" };
const SEVERITY_RANK: Record<EventRowType["severity"], number> = { critical: 0, warning: 1, info: 2 };
const eventTone = (e: EventRowType): Tone => (e.severity === "critical" ? "crit" : e.severity === "warning" ? "warn" : e.category === "system" ? "muted" : "ok");

function AlertRow({ alert, label }: { alert: EventRowType; label?: string }) {
  const crit = alert.severity === "critical";
  return (
    <div className="ds-item ds-item--alert" role="listitem" style={{ gridTemplateColumns: "auto minmax(0,1fr) auto" }}>
      <span className={`ds-pill ${crit ? "tone-crit" : "tone-warn"}`}>{crit ? "Critique" : "Avertissement"}</span>
      <div className="ds-item__main"><span className="ds-item__title">{alert.message}</span>{label && <span className="ds-item__meta">{label}</span>}</div>
      <time className="ds-item__meta">{formatRelativeTime(alert.created_at)}</time>
    </div>
  );
}

export function Cockpit() {
  const { data: hostsData, isLoading: hostsLoading, isError: hostsError, refetch: refetchHosts } = useHosts();
  const { data: servicesData, isLoading: servicesLoading, isError: servicesError, refetch: refetchServices } = useServices();
  const { data: containersData } = useContainers();
  const { data: alertsData } = useAlerts();
  const { data: eventsData } = useEvents(12);
  const [openHostId, setOpenHostId] = useState<string | null>(null);
  const sections = useOrderedSections();
  const display = useDisplaySettings();

  const hosts = hostsData?.hosts ?? [];
  const services = servicesData?.services ?? [];
  const containers = containersData?.containers ?? [];
  const alerts = [...(alertsData?.alerts ?? [])].sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || b.created_at.localeCompare(a.created_at));   // incidents before warnings
  const events = eventsData?.events ?? [];

  const hostsOnline = hosts.filter((h) => h.status === "online").length;
  const servicesOnline = services.filter((s) => s.status === "online").length;
  const criticalAlerts = alerts.filter((a) => a.severity === "critical").length;
  const warnings = alerts.filter((a) => a.severity === "warning").length;

  const { user } = useAuth();
  const overall = overallHealth({
    hosts, services, criticalAlerts, warnings, fetchError: hostsError || servicesError,
    restrictedScope: user?.techScope === "restricted" && user.role !== "admin",
    generatedAt: containersData?.generatedAt ?? null,
  });

  const criticalServices = services.filter((s) => (display.criticalServiceIds ? display.criticalServiceIds.includes(s.id) : s.critical));
  const visibleHosts = hosts.filter((h) => !display.hiddenHostIds.includes(h.id));

  const runningContainers = containers.filter((c) => c.state === "running").length;
  const avgCpu = averageMeasured(hosts.map((h) => h.cpuPercent));
  const avgRam = averageMeasured(hosts.map((h) => h.ramPercent));

  const topContainers = [...containers].filter((c) => c.ramMb !== undefined).sort((a, b) => (b.ramMb ?? 0) - (a.ramMb ?? 0)).slice(0, 4);
  const topMax = Math.max(1, ...topContainers.map((c) => c.ramMb ?? 0));
  const names = new Map<string, string>([...hosts.map((h) => [h.id, h.name] as const), ...services.map((x) => [x.id, x.name] as const)]);
  const sourceLabel = (src: string) => names.get(src) ?? SYSTEM_SOURCES[src];
  const openHost = hosts.find((h) => h.id === openHostId);
  const isVisible = (id: CockpitSectionId) => sections.find((s) => s.id === id)?.visible !== false;

  const sectionElements: Record<CockpitSectionId, ReactNode> = {
    quickActions: <QuickActionsPanel />,
    machines: (
      <Card title="Machines">
        {hostsError ? (
          <ErrorState title="Machines indisponibles" onRetry={() => refetchHosts()} />
        ) : hostsLoading ? (
          <SkeletonGrid />
        ) : visibleHosts.length === 0 ? (
          <EmptyState title={user?.techScope === "restricted" && user.role !== "admin" ? "Aucune machine accordée à votre profil" : "Aucune machine remontée"} />
        ) : (
          <div className="ds-res-grid">{visibleHosts.map((h) => <HostTile key={h.id} host={h} onClick={() => setOpenHostId(h.id)} />)}</div>
        )}
      </Card>
    ),
    services: (
      <Card title="Services critiques">
        {servicesError ? (
          <ErrorState title="Services indisponibles" onRetry={() => refetchServices()} />
        ) : servicesLoading ? (
          <SkeletonGrid count={4} height={130} />
        ) : criticalServices.length === 0 ? (
          <EmptyState title="Aucun service critique" />
        ) : (
          <div className="ds-res-grid ds-res-grid--compact">{criticalServices.map((s) => <ServiceTile key={s.id} service={s} />)}</div>
        )}
      </Card>
    ),
    resources: (
      <div className="ds-grid">
        <WidgetFrame title="Ressources globales" size="m">
          <div className="ds-globals">
            <Gauge label="CPU moyen" value={avgCpu} tone={gaugeTone(loadTone(avgCpu, display))} size={84} />
            <Gauge label="RAM moyenne" value={avgRam} tone={gaugeTone(loadTone(avgRam, display))} size={84} />
            <KpiGrid cols={2}>
              <Kpi label="Conteneurs" value={formatRatio(runningContainers, containers.length)} tone={containers.length ? ratioTone(runningContainers, containers.length) : "muted"} />
              <Kpi label="Services" value={formatRatio(servicesOnline, services.length)} tone={services.length ? ratioTone(servicesOnline, services.length) : "muted"} />
            </KpiGrid>
          </div>
          {topContainers.length > 0 && (
            <div className="ds-top">
              <div className="ds-kpi__label">Conteneurs les plus gourmands en mémoire</div>
              {topContainers.map((c) => (
                <div key={c.id} className="ds-top__row"><span>{c.name}</span><ProgressBar value={c.ramMb ?? 0} max={topMax} label={`Mémoire de ${c.name}`} tone={c.status === "online" ? "accent" : "warn"} /><span className="num">{formatMb(c.ramMb)}</span></div>
              ))}
            </div>
          )}
        </WidgetFrame>
        <WidgetFrame title="Activité récente" size="m" state={events.length === 0 ? "empty" : "ready"} empty="Aucune activité pour l’instant">
          <Timeline items={events.slice(0, 6).map((e) => ({ id: e.id, tone: eventTone(e), title: e.message, meta: sourceLabel(e.source), when: formatRelativeTime(e.created_at) }))} />
        </WidgetFrame>
      </div>
    ),
  };

  return (
    <div className="page">
      <PageHeader title="Cockpit" actions={<Link className="btn btn--sm btn--ghost" to="/parametres">Personnaliser</Link>} />

      <Card>
        <div className="ds-hero">
          <div className="ds-hero__state"><StatusBadge status={overall.status} label={overall.label} /></div>
          <KpiGrid cols={4} compact>
            <Kpi label="Services en ligne" value={<>{servicesOnline}<small className="ds-of"> / {services.length}</small></>} tone={ratioTone(servicesOnline, services.length)} />
            <Kpi label="Machines en ligne" value={<>{hostsOnline}<small className="ds-of"> / {hosts.length}</small></>} tone={ratioTone(hostsOnline, hosts.length)} />
            <Kpi label="Alertes critiques" value={criticalAlerts} tone={criticalAlerts > 0 ? "crit" : "muted"} />
            <Kpi label="Avertissements" value={warnings} tone={warnings > 0 ? "warn" : "muted"} />
          </KpiGrid>
        </div>
        {overall.reason && <div role="status" className="summary__reason">{overall.reason}</div>}
        {overall.note && <div className="summary__reason" style={{ borderTop: overall.reason ? "none" : undefined, marginTop: overall.reason ? 4 : undefined }}>{overall.note}</div>}
      </Card>

      {alerts.length > 0 && (
        <Card title={`Alertes · ${alerts.length}`} className="ds-card--tight">
          <div className="ds-list" role="list">
            {alerts.slice(0, 5).map((a) => <AlertRow key={a.id} alert={a} label={sourceLabel(a.source)} />)}
          </div>
          {alerts.length > 5 && (
            <details className="ds-more-alerts"><summary>{alerts.length - 5} autre(s) alerte(s)</summary>
              <div className="ds-list" role="list">{alerts.slice(5).map((a) => <AlertRow key={a.id} alert={a} label={sourceLabel(a.source)} />)}</div>
            </details>
          )}
        </Card>
      )}

      {sections.filter((s) => isVisible(s.id)).map((s) => <div key={s.id}>{sectionElements[s.id]}</div>)}

      {openHost && (
        <ResourceDrawer title={openHost.name} subtitle={`${openHost.role}${openHost.ip ? ` · ${openHost.ip}` : ""}`} status={openHost.status} onClose={() => setOpenHostId(null)}>
          <div className="drawer__section">
            <DrawerMetricRow label="CPU" value={formatPercent(openHost.cpuPercent)} />
            <DrawerMetricRow label="RAM" value={formatPercent(openHost.ramPercent)} />
            {openHost.tempC !== undefined && <DrawerMetricRow label="Température" value={`${Math.round(openHost.tempC)}°C`} />}
            <DrawerMetricRow label="Actif depuis" value={formatUptime(openHost.uptimeSeconds)} />
          </div>
        </ResourceDrawer>
      )}
    </div>
  );
}
