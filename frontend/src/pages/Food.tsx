import { useState } from "react";
import { Link } from "react-router-dom";
import { useFoodHousehold, useFoodStatus } from "../api/hooks";
import { useAuth } from "../store/auth";
import { EmptyState } from "../components/EmptyState";
import { Stock } from "./food/Stock";
import { Shopping } from "./food/Shopping";
import { Recipes } from "./food/Recipes";
import { Plan } from "./food/Plan";
import { Scanner } from "./food/Scanner";
import { Batch } from "./food/Batch";

type Tab = "stock" | "shopping" | "recipes" | "plan" | "batch" | "scan";
const TABS: [Tab, string][] = [["stock", "Stock"], ["shopping", "Courses"], ["recipes", "Recettes"], ["plan", "Planning"], ["batch", "Batch cooking"], ["scan", "Scanner"]];

export function Food() {
  const { householdId, canWrite, isLoading } = useFoodHousehold();
  const { data: status } = useFoodStatus(householdId);
  const { user } = useAuth();
  const [tab, setTab] = useState<Tab>("stock");

  return (
    <div className="page">
      <div className="page__header">
        <div>
          <div className="page__title">Alimentation</div>
          <div className="page__subtitle">Stocks, courses, recettes et planning des repas du foyer</div>
        </div>
      </div>
      {!isLoading && !householdId && (
        <div className="card"><EmptyState title="Module Alimentation non disponible" description="Le responsable du foyer doit l’activer et vous donner accès." /><p style={{ textAlign: "center" }}><Link to="/foyer">Ouvrir le foyer</Link></p></div>
      )}
      {householdId && status && (!status.grocy || !status.mealie) && (
        <div className="card">
          <EmptyState title="Grocy et Mealie doivent être connectés" description={`${!status.grocy ? "Grocy (stock et courses)" : ""}${!status.grocy && !status.mealie ? " et " : ""}${!status.mealie ? "Mealie (recettes et planning)" : ""} n’est pas configuré.`} />
          <p style={{ textAlign: "center" }}>{user?.role === "admin" ? <Link to="/administration">Configurer dans Administration › Intégrations</Link> : "Demandez à un administrateur de configurer l’intégration."}</p>
        </div>
      )}
      {householdId && status?.grocy && status?.mealie && (
        <>
          {!canWrite && <div className="text-tertiary" style={{ fontSize: 12 }}>Lecture seule.</div>}
          <div className="seg seg--scroll" role="tablist" aria-label="Sections">
            {TABS.map(([id, label]) => <button key={id} role="tab" aria-pressed={tab === id} onClick={() => setTab(id)}>{label}</button>)}
          </div>
          {tab === "stock" && <Stock h={householdId} canWrite={canWrite} />}
          {tab === "shopping" && <Shopping h={householdId} canWrite={canWrite} />}
          {tab === "recipes" && <Recipes h={householdId} canWrite={canWrite} />}
          {tab === "plan" && <Plan h={householdId} canWrite={canWrite} />}
          {tab === "batch" && <Batch h={householdId} canWrite={canWrite} />}
          {tab === "scan" && <Scanner h={householdId} canWrite={canWrite} />}
        </>
      )}
    </div>
  );
}
