import { useState } from "react";
import { useFinanceForecast, useFinanceSchedules, useFinanceStats } from "../../api/hooks";
import { formatDay, formatEuro, monthKey, monthLabel, shiftMonth } from "../../lib/money";
import { EmptyState, Skeleton } from "../../components/EmptyState";
import { Card, IconButton, Kpi, KpiGrid } from "../../ds";
import { InfoButton } from "../../components/InfoButton";
import { mdiChevronLeft, mdiChevronRight } from "@mdi/js";
import { CategoryChart, ForecastChart, IncomeExpenseChart } from "./charts";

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
      <Card title="Ce mois-ci" actions={<>
        <IconButton path={mdiChevronLeft} label="Mois précédent" onClick={() => setMonth(shiftMonth(month, -1))} />
        <span style={{ minWidth: 120, textAlign: "center", textTransform: "capitalize", fontWeight: 600 }}>{monthLabel(month)}</span>
        <IconButton path={mdiChevronRight} label="Mois suivant" onClick={() => setMonth(shiftMonth(month, 1))} />
      </>}>
        {isLoading && !cur && <div style={{ minHeight: 96 }}><Skeleton rows={3} /></div>}
        {cur && (
          <KpiGrid cols={4}>
            <Kpi label="Revenus" value={formatEuro(cur.income)} tone="ok" />
            <Kpi label="Dépenses" value={formatEuro(cur.expenses)} tone="crit" sub={cur.expensesUncategorized > 0 ? `dont ${formatEuro(cur.expensesUncategorized)} non catégorisées` : undefined} />
            <Kpi label="Solde du mois" value={formatEuro(net)} tone={net < 0 ? "crit" : "ok"}
              hint={(cur.transfers > 0 || cur.startingBalances !== 0) ? <InfoButton title="Calcul du solde du mois">Ne sont comptés ni comme revenus ni comme dépenses : {cur.transfers > 0 && <>les virements entre comptes ({formatEuro(cur.transfers)})</>}{cur.transfers > 0 && cur.startingBalances !== 0 && " et "}{cur.startingBalances !== 0 && <>les soldes initiaux ({formatEuro(cur.startingBalances)})</>}.</InfoButton> : undefined} />
            <Kpi label="Épargne (virements)" value={formatEuro(cur.savings)} />
          </KpiGrid>
        )}
      </Card>

      {!stats ? (
        <Card><div style={{ minHeight: 360 }}><Skeleton rows={8} /></div></Card>
      ) : empty ? (
        <div className="card"><EmptyState title="Pas encore de mouvements" description="Ajoutez des transactions ou importez un relevé pour voir les statistiques." /></div>
      ) : (
        <div className="grid grid--two">
          <Card title="Revenus et dépenses · 6 mois">{stats && <IncomeExpenseChart months={stats.months} />}</Card>
          <Card title={`Répartition des dépenses · ${monthLabel(month)}`}>{stats && (stats.categories.length ? <CategoryChart categories={stats.categories} /> : <EmptyState title="Aucune dépense ce mois-ci" />)}</Card>
        </div>
      )}

      <div className="grid grid--two">
        <Card title="Prévision du solde · 6 mois" actions={forecast && <span className="num" style={{ fontSize: 13 }}>{formatEuro(forecast.balance)} aujourd’hui</span>}>
          {forecast && (forecast.upcoming.length > 0 ? <ForecastChart forecast={forecast} /> : <EmptyState title="Pas d’échéances récurrentes" description="Ajoutez vos abonnements, loyers et salaires dans « Récurrents » pour voir la prévision." />)}
        </Card>
        <Card title="Prochaines échéances" actions={sched && sched.monthlyCommitmentsCents > 0 ? <span className="ds-pill" title="Engagements récurrents mensuels">≈ {formatEuro(sched.monthlyCommitmentsCents)} / mois</span> : undefined}>
          {forecast && forecast.upcoming.length > 0 ? (
            <div className="ds-list">
              {forecast.upcoming.slice(0, 7).map((u, i) => (
                <div className="ds-item" key={i} style={{ gridTemplateColumns: "56px minmax(0,1fr) auto" }}>
                  <span className="ds-item__meta">{formatDay(u.date)}</span>
                  <span className="ds-item__title">{u.name}</span>
                  <span className={`num ${u.amount < 0 ? "tone-crit" : "tone-ok"}`}>{formatEuro(u.amount)}</span>
                </div>
              ))}
            </div>
          ) : <EmptyState title="Rien à venir" />}
        </Card>
      </div>
    </>
  );
}
