import { useState } from "react";
import { Link } from "react-router-dom";
import { useHomeHousehold, useHomeStatus } from "../api/homeenergy";
import { useAuth } from "../store/auth";
import { EmptyState } from "../components/EmptyState";
import { Dashboard } from "./homeenergy/Dashboard";
import { Energy } from "./homeenergy/Energy";
import { Alerts } from "./homeenergy/Alerts";
import { Entities } from "./homeenergy/Entities";

type Tab = "home" | "energy" | "alerts" | "entities";

export function HomeEnergy() {
  const { householdId, canWrite, isLoading } = useHomeHousehold();
  const { data: status } = useHomeStatus(householdId);
  const { user } = useAuth();
  const [tab, setTab] = useState<Tab>("home");
  const tabs: [Tab, string][] = [["home", "Maison"], ["energy", "Énergie"], ["alerts", "Alertes"], ...(canWrite ? [["entities", "Entités"] as [Tab, string]] : [])];

  return (
    <div className="page">
      <div className="page__header">
        <div>
          <div className="page__title">Maison & énergie</div>
          <div className="page__subtitle">Pièces, appareils, consommation et alertes du foyer (Home Assistant)</div>
        </div>
      </div>
      {!isLoading && !householdId && (
        <div className="card"><EmptyState title="Module Maison & énergie non disponible" description="Le responsable du foyer doit l’activer et vous donner accès." /><p style={{ textAlign: "center" }}><Link to="/foyer">Ouvrir le foyer</Link></p></div>
      )}
      {householdId && status && !status.homeAssistant && (
        <div className="card">
          <EmptyState title="Home Assistant doit être connecté" description="L’intégration Home Assistant n’est pas configurée." />
          <p style={{ textAlign: "center" }}>{user?.role === "admin" ? <Link to="/administration">Configurer dans Administration › Intégrations</Link> : "Demandez à un administrateur de configurer l’intégration."}</p>
        </div>
      )}
      {householdId && status?.homeAssistant && (
        <>
          {!canWrite && <div className="text-tertiary" style={{ fontSize: 12 }}>Lecture seule : vous pouvez consulter mais pas commander ni configurer.</div>}
          <div className="seg seg--scroll" role="tablist" aria-label="Sections">
            {tabs.map(([id, label]) => <button key={id} role="tab" aria-pressed={tab === id} onClick={() => setTab(id)}>{label}</button>)}
          </div>
          {tab === "home" && <Dashboard h={householdId} canWrite={canWrite} canConfigure={canWrite} onConfigure={() => setTab("entities")} />}
          {tab === "energy" && <Energy h={householdId} canWrite={canWrite} />}
          {tab === "alerts" && <Alerts h={householdId} canWrite={canWrite} />}
          {tab === "entities" && canWrite && <Entities h={householdId} />}
        </>
      )}
    </div>
  );
}
