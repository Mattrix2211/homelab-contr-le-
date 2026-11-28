import { useState } from "react";
import { useFinanceForecast, useFinanceSchedules, useFinanceStats } from "../../api/hooks";
import { formatDay, formatEuro, monthKey, monthLabel, shiftMonth } from "../../lib/money";
import { EmptyState, Skeleton } from "../../components/EmptyState";
import { CategoryChart, ForecastChart, IncomeExpenseChart } from "./charts";

function Kpi({ label, value, tone, hint }: { label: string; value: string; tone?: string; hint?: string }) {
  return (
    <div>
      <div className="stat" style={{ color: tone }}>{value}</div>
      <div className="stat__label">{label}</div>
      {hint && <div className="stat__label">{hint}</div>}
    </div>
  );
}

export function Overview({ spaceId }: { spaceId: string }) {
  const [month, setMonth] = useState(monthKey(new Date()));
  const { data: stats, isLoading } = useFinanceStats(spaceId, 6, month);
  const { data: forecast } = useFinanceForecast(spaceId, 6);
  const { data: sched } = useFinanceSchedules(spaceId);
  const cur = stats?.months[stats.months.length - 1];
  const net = cur ? cur.income - cur.expenses : 0;
  const empty = stats && stats.months.every((m) => m.income === 0 && m.expenses === 0);

  return (
    <>
      <div className="card">
        <div className="page__header" style={{ marginBottom: 12 }}>
          <div className="section-title">Ce mois-ci</div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <button className="btn btn--sm btn--ghost" aria-label="Mois précédent" onClick={() => setMonth(shiftMonth(month, -1))}>‹</button>
            <span style={{ minWidth: 130, textAlign: "center", textTransform: "capitalize" }}>{monthLabel(month)}</span>
            <button className="btn btn--sm btn--ghost" aria-label="Mois suivant" onClick={() => setMonth(shiftMonth(month, 1))}>›</button>
          </div>
        </div>
        {isLoading && !cur && <div style={{ minHeight: 96 }}><Skeleton rows={3} /></div>}
        {cur && (
          <div className="stat-row">
            <Kpi label="Revenus" value={formatEuro(cur.income)} tone="var(--color-green-tech)" />
            <Kpi label="Dépenses" value={formatEuro(cur.expenses)} tone="var(--color-red)" hint={cur.expensesUncategorized > 0 ? `dont ${formatEuro(cur.expensesUncategorized)} non catégorisées` : undefined} />
            <Kpi label="Solde du mois" value={formatEuro(net)} tone={net < 0 ? "var(--color-red)" : "var(--color-green-tech)"} />
            <Kpi label="Épargne (virements)" value={formatEuro(cur.savings)} />
          </div>
        )}
        {cur && (cur.transfers > 0 || cur.startingBalances !== 0) && (
          <p className="text-tertiary" style={{ fontSize: 12, marginTop: 10 }}>
            Non comptés comme revenus ni dépenses : {cur.transfers > 0 && <>virements entre comptes ({formatEuro(cur.transfers)})</>}
            {cur.transfers > 0 && cur.startingBalances !== 0 && " · "}
            {cur.startingBalances !== 0 && <>soldes initiaux ({formatEuro(cur.startingBalances)})</>}.
          </p>
        )}
      </div>

      {!stats ? (
        <div className="card" style={{ minHeight: 360 }}><Skeleton rows={8} /></div>
      ) : empty ? (
        <div className="card"><EmptyState title="Pas encore de mouvements" description="Ajoutez des transactions ou importez un relevé pour voir les statistiques." /></div>
      ) : (
        <div className="grid grid--two">
          <div className="card"><div className="section-title" style={{ marginBottom: 8 }}>Revenus et dépenses · 6 mois</div>{stats && <IncomeExpenseChart months={stats.months} />}</div>
          <div className="card"><div className="section-title" style={{ marginBottom: 8 }}>Répartition des dépenses · {monthLabel(month)}</div>{stats && (stats.categories.length ? <CategoryChart categories={stats.categories} /> : <EmptyState title="Aucune dépense ce mois-ci" />)}</div>
        </div>
      )}

      <div className="grid grid--two">
        <div className="card">
          <div className="page__header" style={{ marginBottom: 8 }}>
            <div className="section-title">Prévision du solde · 6 mois</div>
            {forecast && <span className="num" style={{ fontSize: 13 }}>{formatEuro(forecast.balance)} aujourd’hui</span>}
          </div>
          {forecast && (forecast.upcoming.length > 0 ? <ForecastChart forecast={forecast} /> : <EmptyState title="Pas d’échéances récurrentes" description="Ajoutez vos abonnements, loyers et salaires dans « Récurrents » pour obtenir une prévision." />)}
        </div>
        <div className="card">
          <div className="section-title" style={{ marginBottom: 8 }}>Prochaines échéances</div>
          {forecast && forecast.upcoming.length > 0 ? (
            <div className="row-list">
              {forecast.upcoming.slice(0, 7).map((u, i) => (
                <div className="row" key={i}>
                  <span className="num" style={{ width: 64, fontSize: 12 }}>{formatDay(u.date)}</span>
                  <span className="row__primary">{u.name}</span>
                  <span className="num" style={{ color: u.amount < 0 ? "var(--color-red)" : "var(--color-green-tech)" }}>{formatEuro(u.amount)}</span>
                </div>
              ))}
            </div>
          ) : <EmptyState title="Rien à venir" />}
          {sched && sched.monthlyCommitmentsCents > 0 && <p className="text-tertiary" style={{ fontSize: 12, marginTop: 10 }}>Engagements récurrents : environ <strong>{formatEuro(sched.monthlyCommitmentsCents)}</strong> par mois.</p>}
        </div>
      </div>
    </>
  );
}
