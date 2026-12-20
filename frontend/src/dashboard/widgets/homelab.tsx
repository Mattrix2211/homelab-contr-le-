import { Link } from "react-router-dom";
import { useAlerts, useHosts, useQuickActionsList, useRunQuickAction, useServices } from "../../api/hooks";
import { useDisplaySettings } from "../../lib/displaySettings";
import { formatPercent, formatUptime } from "../../lib/format";
import { ActionButton } from "../../components/ActionButton";
import { StatusBadge } from "../../components/StatusBadge";
import { Gauge, Kpi, KpiGrid, MetricBar, type Tone } from "../../ds";
import { moreText } from "../../lib/plural";
import { tally, tallyView, stateOf } from "../../lib/tally";
import { useReportEmpty } from "../engine/WidgetState";
import { num, str, type WidgetProps } from "./types";

const loadTone = (v: number | undefined, warn: number, crit: number): Tone | undefined => (v === undefined ? undefined : v >= crit ? "crit" : v >= warn ? "warn" : undefined);

export function Alerts({ settings, format }: WidgetProps) {
  const { data } = useAlerts();
  const alerts = data?.alerts ?? [];
  useReportEmpty(alerts.length === 0, "Aucune alerte active");
  if (alerts.length === 0) return <div className="ds-calm"><span aria-hidden="true">✓</span>Aucune alerte active</div>;
  const shown = alerts.slice(0, format === "compact" ? 2 : num(settings.limit, format === "detail" ? 10 : 5));
  return (
    <div className="ds-list">
      {shown.map((a) => (
        <div className="ds-item" key={a.id} style={{ gridTemplateColumns: "minmax(0,1fr) auto" }}>
          <span className="ds-item__title">{a.message}</span>
          <span className={`status-badge status-badge--${a.severity === "critical" ? "offline" : "warning"}`}><span className="status-badge__dot" />{a.severity === "critical" ? "Critique" : "Alerte"}</span>
        </div>
      ))}
      {alerts.length > shown.length && <div className="ds-note">{moreText(alerts.length - shown.length)}</div>}
      <Link className="ds-more" to="/events">Tout voir</Link>
    </div>
  );
}

export function HomelabSummary(_p: WidgetProps) {
  const { data: hosts } = useHosts();
  const { data: services } = useServices();
  const h = hosts?.hosts ?? [], s = services?.services ?? [];
  useReportEmpty(h.length === 0 && s.length === 0, "Aucune machine visible");
  if (h.length === 0 && s.length === 0) return <div className="ds-note">Aucune machine visible pour ce compte.</div>;
  const ht = tally(h), hv = tallyView(ht);
  const problems = s.filter((x) => x.status === "offline" || x.status === "degraded" || x.status === "warning").length;
  return (
    <>
      <KpiGrid cols={2}>
        <Kpi label="Machines opérationnelles" value={hv.of === null ? "—" : <>{hv.value}<small className="ds-of"> / {hv.of}</small></>} sub={hv.sub || undefined} tone={hv.tone} />
        <Kpi label="Services en difficulté" value={problems} tone={problems ? "warn" : "ok"} />
      </KpiGrid>
      <Link className="ds-more" to="/homelab">Ouvrir le cockpit</Link>
    </>
  );
}

/** One machine, as gauges or bars. Missing measures show "—" with their unit, never an invented 0. */
export function HostMetrics({ settings, format }: WidgetProps) {
  const { data } = useHosts();
  const display = useDisplaySettings();
  const id = str(settings.hostId);
  const host = (data?.hosts ?? []).find((h) => h.id === id);
  useReportEmpty(!id, "Machine non choisie");
  if (!id) return <div className="ds-note">Choisissez une machine dans les réglages du widget.</div>;
  if (!host) return <div className="ds-note">Machine indisponible pour le moment (retirée ou injoignable).</div>;
  const rows = [
    { label: "CPU", value: host.cpuPercent, unit: "%" as const, tone: loadTone(host.cpuPercent, display.loadWarn, display.loadCrit) },
    { label: "RAM", value: host.ramPercent, unit: "%" as const, tone: loadTone(host.ramPercent, display.loadWarn, display.loadCrit) },
    ...(host.tempC !== undefined ? [{ label: "Température", value: host.tempC, unit: "°C" as const, tone: undefined }] : []),
  ];
  const useGauge = settings.variant === "gauge" && format !== "compact";
  return (
    <>
      <div className="ds-res__head"><div className="ds-res__id"><strong>{host.name}</strong>{format !== "compact" && <span>{host.role}</span>}</div><StatusBadge status={host.status} /></div>
      {useGauge
        ? <div className="ds-res__gauges">{rows.map((r) => <Gauge key={r.label} {...r} max={r.unit === "°C" ? 100 : 100} />)}</div>
        : <div className="ds-res__bars">{rows.slice(0, format === "compact" ? 2 : 3).map((r) => <MetricBar key={r.label} {...r} max={100} />)}</div>}
      {format !== "compact" && <div className="ds-note">Actif depuis {formatUptime(host.uptimeSeconds)}{host.cpuPercent === undefined && host.unavailableReason ? ` · ${host.unavailableReason}` : ""}</div>}
      {format === "detail" && host.ramPercent !== undefined && <div className="ds-note">RAM {formatPercent(host.ramPercent)}</div>}
    </>
  );
}

export function CriticalServices({ settings, format }: WidgetProps) {
  const { data } = useServices();
  const display = useDisplaySettings();
  const all = (data?.services ?? []).filter((s) => (display.criticalServiceIds ? display.criticalServiceIds.includes(s.id) : s.critical));
  const list = settings.onlyProblems ? all.filter((s) => s.status !== "online") : all;
  useReportEmpty(list.length === 0, settings.onlyProblems ? "Aucun service en difficulté" : "Aucun service critique");
  if (list.length === 0) return <div className="ds-calm"><span aria-hidden="true">✓</span>{settings.onlyProblems ? "Aucun service en difficulté" : "Aucun service critique visible"}</div>;
  const shown = list.slice(0, format === "compact" ? 3 : format === "detail" ? 12 : 6);
  return (
    <div className="ds-list">
      {shown.map((s) => <div className="ds-item" key={s.id} style={{ gridTemplateColumns: "minmax(0,1fr) auto" }}><span className="ds-item__title">{s.name}</span><StatusBadge status={s.status} /></div>)}
      {list.length > shown.length && <div className="ds-note">{moreText(list.length - shown.length)}</div>}
    </div>
  );
}

export function QuickActionsWidget(_p: WidgetProps) {
  const { data } = useQuickActionsList();
  const run = useRunQuickAction();
  const list = data?.quickActions ?? [];
  useReportEmpty(data !== undefined && list.length === 0, "Aucune action rapide épinglée");
  if (data === undefined) return null;
  if (list.length === 0) return <div className="ds-calm"><span aria-hidden="true">✓</span>Aucune action rapide épinglée. Épinglez-en depuis Administration.</div>;
  return (
    <div className="ds-actions">
      {list.map((qa) => <ActionButton key={qa.id} label={qa.label} level={qa.level} confirmBody={`Exécuter « ${qa.label} » (${qa.action_key} sur ${qa.target}).`} onRun={() => run.mutateAsync(qa.id)} />)}
    </div>
  );
}
