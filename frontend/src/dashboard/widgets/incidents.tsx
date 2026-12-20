// Incident widgets (B3-05c): open incidents, measurement sources (which probe saw what, from where) and favourite services.
import { Link } from "react-router-dom";
import { useIncidentOverview, useIncidents, useProbes, useServices } from "../../api/hooks";
import { StateBadge } from "../../components/StatusBadge";
import { Kpi, KpiGrid } from "../../ds";
import { formatRelativeTime } from "../../lib/format";
import { VANTAGE_LABEL, causeBadge, duration, incidentTitle } from "../../lib/incidentText";
import { stateOf } from "../../lib/tally";
import { useReportEmpty } from "../engine/WidgetState";
import { num, str, type WidgetProps } from "./types";

export function IncidentsOpen({ settings, format }: WidgetProps) {
  const { data: ov } = useIncidentOverview();
  const { data, isError, dataUpdatedAt } = useIncidents("open", 20);
  const list = data?.incidents ?? [];
  useReportEmpty(!!data && !isError && list.length === 0, "Aucun incident en cours");
  // Never confuse "not loaded yet" or "could not be checked" with "no incident": only a successful answer may say all is calm.
  if (!data) return isError ? <div className="ds-note" role="alert">Incidents indisponibles : l’état n’a pas pu être vérifié. Ce n’est pas une absence d’incident.</div> : <div className="ds-skel" aria-hidden="true" aria-label="Chargement des incidents"><i /><i /></div>;
  if (list.length === 0) return isError
    ? <div className="ds-note" role="status">Aucun incident à la dernière vérification ({formatRelativeTime(new Date(dataUpdatedAt).toISOString())}), mais l’état actuel n’a pas pu être confirmé.</div>
    : <div className="ds-calm"><span aria-hidden="true">✓</span>Aucun incident en cours{ov?.lastResolved ? ` · dernier rétabli ${formatRelativeTime(ov.lastResolved.resolvedAt)}` : ""}</div>;
  const shown = list.slice(0, format === "compact" ? 1 : num(settings.limit, format === "detail" ? 6 : 3));
  return (
    <>
      <KpiGrid cols={2} compact>
        <Kpi label="En cours" value={ov?.open ?? list.length} tone={(ov?.critical ?? 0) > 0 ? "crit" : "warn"} sub={ov?.acknowledged ? `${ov.acknowledged} pris en compte` : undefined} />
        <Kpi label="Plus ancien" value={ov?.oldestOpenAt ? duration(Date.now() - Date.parse(ov.oldestOpenAt)) : "—"} />
      </KpiGrid>
      <div className="ds-list">
        {shown.map((i) => (
          <div className="ds-item" key={i.id} style={{ gridTemplateColumns: "minmax(0,1fr) auto" }}>
            <span className="ds-item__title">{data.neutral ? `${i.members.map((m) => m.name).join(", ")} : incident en cours` : incidentTitle(i)}{!data.neutral && format !== "compact" && <small className="text-tertiary"> · {causeBadge(i)} · {i.members.filter((m) => !m.recoveredAt).length} ressource(s)</small>}</span>
            <span className={`status-badge status-badge--${i.severity === "critical" ? "offline" : "warning"}`}><span className="status-badge__dot" />{duration(i.durationMs)}</span>
          </div>
        ))}
      </div>
      {!data.neutral && <Link className="ds-more" to="/incidents">Tous les incidents</Link>}
    </>
  );
}

export function ProbeSources({ format }: WidgetProps) {
  const { data, isLoading, isError } = useProbes();
  useReportEmpty(!isLoading && !isError && (data?.configured ?? 0) === 0, "Aucune sonde configurée");
  if (isLoading) return <div className="ds-skel" aria-hidden="true"><i /><i /></div>;
  if (!data && isError) return <div className="ds-note" role="alert">Sources de mesure indisponibles : impossible de les interroger pour le moment.</div>;
  if (!data || data.configured === 0) return <div className="ds-note">Aucune instance Uptime Kuma n’est configurée.</div>;
  return (
    <>
      <div className="ds-list">
        {data.instances.map((p) => (
          <div className="ds-item" key={p.id} style={{ gridTemplateColumns: "minmax(0,1fr) auto" }}>
            <span className="ds-item__title">{p.label}<small className="text-tertiary"> · {VANTAGE_LABEL[p.vantage]}{p.available && format !== "compact" ? ` · ${p.counts.up}/${p.counts.up + p.counts.down} en ligne` : ""}</small></span>
            {p.available ? <span className={`status-badge status-badge--${p.counts.down ? "offline" : "online"}`}><span className="status-badge__dot" />{p.counts.down ? `${p.counts.down} en panne` : "OK"}</span> : <span className="status-badge status-badge--unknown"><span className="status-badge__dot" />Injoignable</span>}
          </div>
        ))}
      </div>
      {data.disagreements.length > 0 && <div className="ds-note" role="status">{data.disagreements.length} désaccord{data.disagreements.length > 1 ? "s" : ""} entre sondes : {data.disagreements.slice(0, 2).map((d) => d.name).join(", ")}</div>}
      {!data.independentConfigured && <div className="ds-note">Aucune sonde indépendante.</div>}
    </>
  );
}

/** Up to four services chosen in the settings. Each one keeps its own state; a service that is gone or not granted says so instead of vanishing. */
export function FavouriteServices({ settings }: WidgetProps) {
  const { data, isLoading, isError } = useServices();
  const ids = [1, 2, 3, 4].map((n) => str(settings[`service${n}`])).filter((x): x is string => !!x);
  useReportEmpty(ids.length === 0, "Aucun service choisi");
  if (ids.length === 0) return <div className="ds-note">Choisissez des services dans les réglages du widget.</div>;
  if (isLoading && !data) return <div className="ds-skel" aria-hidden="true" aria-label="Chargement des services"><i /><i /></div>;
  if (!data && isError) return <div className="ds-note" role="alert">États des services indisponibles pour le moment.</div>;
  const all = data?.services ?? [];
  return (
    <div className="ds-list">
      {ids.map((id) => {
        const s = all.find((x) => x.id === id);
        return s
          ? <div className="ds-item" key={id} style={{ gridTemplateColumns: "minmax(0,1fr) auto" }}><span className="ds-item__title">{s.name}</span><StateBadge state={stateOf(s)} status={s.status} confirmed={s.confirmed} expected={s.expected} /></div>
          : <div className="ds-item" key={id} style={{ gridTemplateColumns: "minmax(0,1fr) auto" }}><span className="ds-item__title text-tertiary">Service indisponible</span><span className="text-tertiary" style={{ fontSize: 12 }}>retiré ou non accordé</span></div>;
      })}
    </div>
  );
}
