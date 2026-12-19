import { Link } from "react-router-dom";
import { useSpacesInActiveHousehold } from "../../lib/activeHousehold";
import { useFinanceAccounts, useFinanceForecast, useFinanceSpaces, useFinanceStats } from "../../api/hooks";
import { formatDay, formatEuro, monthKey } from "../../lib/money";
import { Kpi, KpiGrid, ProgressBar, MetricBar, Gauge } from "../../ds";
import { useReportEmpty } from "../engine/WidgetState";
import { num, type WidgetProps } from "./types";

// Finance widgets read the user's personal finance space (the first usable one), exactly like the former Home.
function useFinanceSpace() {
  const { data, isLoading } = useFinanceSpaces();
  const spaces = useSpacesInActiveHousehold(data?.spaces ?? []);
  return { space: spaces.find((s) => s.kind === "private") ?? spaces[0], isLoading };
}
const More = ({ to, children }: { to: string; children: string }) => <Link className="ds-more" to={to}>{children}</Link>;
const FinanceCta = () => <div className="ds-note">Module Finances non activé. <Link to="/foyer">Ouvrir le foyer</Link></div>;

export function FinanceSummary({ settings, format }: WidgetProps) {
  const { space, isLoading } = useFinanceSpace();
  const id = space?.spaceId;
  const { data: acc } = useFinanceAccounts(id);
  const { data: st } = useFinanceStats(id, 1, monthKey(new Date()));
  useReportEmpty(!space && !isLoading, "Finances non activées");
  if (!space) return isLoading ? null : <FinanceCta />;
  const total = (acc?.accounts ?? []).filter((a) => !a.offbudget).reduce((s, a) => s + a.balance, 0);
  const cur = st?.months[0];
  const variant = typeof settings.variant === "string" ? settings.variant : "number";
  const balance = cur ? cur.income - cur.expenses : undefined;
  return (
    <>
      <KpiGrid cols={format === "compact" ? undefined : 2}>
        <Kpi label="Solde des comptes" value={formatEuro(total)} />
        {cur && format !== "compact" && <Kpi label="Solde du mois" value={formatEuro(balance!)} tone={balance! < 0 ? "crit" : "ok"} />}
      </KpiGrid>
      {cur && format !== "compact" && variant === "bars" && (
        <div style={{ display: "grid", gap: 6 }}>
          <MetricBar label="Dépenses / revenus" value={cur.income > 0 ? (cur.expenses / cur.income) * 100 : null} tone={cur.expenses > cur.income ? "crit" : "accent"} detail={`${formatEuro(cur.expenses)} sur ${formatEuro(cur.income)}`} />
        </div>
      )}
      {cur && format !== "compact" && variant === "gauge" && (
        <div style={{ display: "flex", justifyContent: "center" }}><Gauge label="Dépenses / revenus" value={cur.income > 0 ? (cur.expenses / cur.income) * 100 : null} tone={cur.expenses > cur.income ? "crit" : "accent"} /></div>
      )}
      {cur && format === "detail" && variant === "number" && <ProgressBar label="Dépenses du mois" value={cur.expenses} max={Math.max(cur.income, 1)} tone={cur.expenses > cur.income ? "crit" : "accent"} />}
      {cur && format !== "compact" && <div className="ds-note">Revenus {formatEuro(cur.income)} · dépenses {formatEuro(cur.expenses)}</div>}
      <More to="/finances">Ouvrir les finances</More>
    </>
  );
}

export function FinanceUpcoming({ settings, format }: WidgetProps) {
  const { space, isLoading } = useFinanceSpace();
  const { data } = useFinanceForecast(space?.spaceId, 2);
  const limit = format === "compact" ? 3 : num(settings.limit, format === "detail" ? 8 : 5);
  const up = (data?.upcoming ?? []).slice(0, limit);
  useReportEmpty(!!space && up.length === 0, "Aucune échéance");
  if (!space) return isLoading ? null : <FinanceCta />;
  if (up.length === 0) return <div className="ds-note">Aucune échéance à venir. <Link to="/finances">Ajouter des récurrents</Link></div>;
  return (
    <div className="ds-list">
      {up.map((u, i) => (
        <div className="ds-item" key={i} style={{ gridTemplateColumns: "56px minmax(0,1fr) auto" }}>
          <span className="ds-item__meta">{formatDay(u.date)}</span>
          <span className="ds-item__title">{u.name}</span>
          <span className={`num ${u.amount < 0 ? "tone-crit" : "tone-ok"}`}>{formatEuro(u.amount)}</span>
        </div>
      ))}
    </div>
  );
}
