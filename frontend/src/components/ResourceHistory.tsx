import { useState } from "react";
import { useInfraSeries } from "../api/hooks";
import { SeriesCard } from "./SeriesChart";
import { EmptyState } from "./EmptyState";
import { PERIODS, PERIOD_LABEL, type Period } from "../lib/series";

/** History of one resource, from Prometheus through the server (one shared, cached call per metric and period). Full-tech accounts only. */
export function ResourceHistory({ nodeId, name }: { nodeId: string; name: string }) {
  const [period, setPeriod] = useState<Period>("24h");
  const [compare, setCompare] = useState(false);
  const { data, isLoading, isError, error } = useInfraSeries(nodeId, period, compare, true);
  const msg = isError ? (error instanceof Error && /no_series|Aucun historique/.test(error.message) ? null : "Historique indisponible") : null;
  if (isError && msg === null) return null;   // this kind of resource has no history: no empty block
  return (
    <div className="drawer__section" aria-label={`Historique de ${name}`}>
      <div className="section-title" style={{ marginBottom: 8 }}>Historique</div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", marginBottom: 8 }} role="group" aria-label="Période">
        {PERIODS.map((p) => <button key={p} className={`btn btn--sm ${period === p ? "btn--primary" : "btn--ghost"}`} aria-pressed={period === p} onClick={() => setPeriod(p)}>{PERIOD_LABEL[p]}</button>)}
        <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12.5, marginLeft: "auto" }}><input type="checkbox" checked={compare} onChange={(e) => setCompare(e.target.checked)} />Comparer à la période précédente</label>
      </div>
      {isLoading ? <div className="ds-skel" aria-hidden="true"><i /><i /></div>
        : msg ? <EmptyState title={msg} description="Réessayez dans un instant." />
        : !data?.available ? <EmptyState title="Historique indisponible" description={data?.reason ?? "Prometheus n’est pas configuré."} />
        : data.series.every((s) => s.points.length === 0) ? <EmptyState title="Aucune donnée" description={data.reason ?? "Aucune mesure sur cette période."} />
        : (
          <div className="schart-grid">
            {data.series.filter((s) => s.points.length > 0).map((s) => (
              <SeriesCard key={s.key} s={s} period={period} />
            ))}
            {data.series.some((s) => s.points.length === 0) && <div className="ds-note">Sans donnée sur la période : {data.series.filter((s) => s.points.length === 0).map((s) => s.label.toLowerCase()).join(", ")}.</div>}
          </div>
        )}
    </div>
  );
}
