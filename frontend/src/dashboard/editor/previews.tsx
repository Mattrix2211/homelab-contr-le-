import type { ReactNode } from "react";
import { Gauge, Kpi, KpiGrid, MetricBar } from "../../ds";

// Catalogue previews use FIXED, obviously fictional numbers (the card says "Exemple"): never a user's real data.
const pill = (t: string, tone = "") => <span className={`ds-pill ${tone}`}>{t}</span>;
const rows = (a: string[]) => <div className="ds-list">{a.map((t) => <div key={t} className="ds-item" style={{ gridTemplateColumns: "minmax(0,1fr) auto" }}><span className="ds-item__title">{t}</span>{pill("—")}</div>)}</div>;

export const PREVIEWS: Record<string, () => ReactNode> = {
  alerts: () => <div className="ds-list"><div className="ds-item" style={{ gridTemplateColumns: "minmax(0,1fr) auto" }}><span className="ds-item__title">Service exemple lent</span><span className="status-badge status-badge--warning"><span className="status-badge__dot" />Alerte</span></div></div>,
  tasks: () => <KpiGrid cols={3} compact><Kpi label="En retard" value={1} tone="crit" /><Kpi label="Aujourd’hui" value={3} tone="warn" /><Kpi label="7 jours" value={8} /></KpiGrid>,
  calendar: () => rows(["Rendez-vous exemple", "Anniversaire exemple"]),
  "finance-summary": () => <KpiGrid cols={2} compact><Kpi label="Solde des comptes" value="1 234,00 €" /><Kpi label="Solde du mois" value="+120,00 €" tone="ok" /></KpiGrid>,
  "finance-upcoming": () => rows(["Loyer exemple", "Assurance exemple"]),
  "host-metrics": () => <div className="ds-res__bars"><MetricBar label="CPU" value={32} /><MetricBar label="RAM" value={58} /></div>,
  "critical-services": () => rows(["Service A", "Service B"]),
  "quick-actions": () => <div style={{ display: "flex", gap: 8 }}><span className="btn btn--sm">Action A</span><span className="btn btn--sm">Action B</span></div>,
  "homelab-summary": () => <KpiGrid cols={2} compact><Kpi label="Machines opérationnelles" value="3 / 3" tone="ok" /><Kpi label="Services en difficulté" value={0} tone="ok" /></KpiGrid>,
  household: () => <Kpi label="Nom du foyer" value="Foyer exemple" sub="2 espaces" />,
  "setup-checklist": () => <div className="ds-note">Premiers pas · 2/5 — prochaine étape : exemple</div>,
  "cockpit-status": () => <KpiGrid cols={2} compact><Kpi label="Services opérationnels" value="12 / 12" tone="ok" /><Kpi label="Machines opérationnelles" value="3 / 3" tone="ok" /></KpiGrid>,
  "cockpit-machines": () => <div className="ds-res__bars"><MetricBar label="CPU" value={32} /><MetricBar label="RAM" value={58} /></div>,
  "cockpit-containers": () => rows(["Conteneur A", "Conteneur B"]),
  "cockpit-services": () => rows(["Service A", "Service B"]),
  "cockpit-resources": () => <div className="ds-globals"><Gauge label="CPU moyen" value={34} size={56} /><Gauge label="RAM moyenne" value={61} size={56} /></div>,
  "cockpit-activity": () => rows(["Événement exemple"]),
  "cockpit-quick-actions": () => <div style={{ display: "flex", gap: 8 }}><span className="btn btn--sm">Action A</span><span className="btn btn--sm">Action B</span></div>,
  "docker-summary": () => <KpiGrid cols={3} compact><Kpi label="Actifs" value="10 / 11" tone="ok" /><Kpi label="Arrêtés" value={1} tone="muted" /><Kpi label="En difficulté" value={0} tone="ok" /></KpiGrid>,
  "containers-anomalies": () => rows(["Conteneur exemple"]),
  "docker-disk": () => <KpiGrid cols={2} compact><Kpi label="Récupérable (estimation)" value="1,2 Go" tone="muted" /></KpiGrid>,
  "proxmox-summary": () => <KpiGrid cols={3} compact><Kpi label="Invités actifs" value="4 / 5" tone="muted" /><Kpi label="Verrouillés" value={0} tone="ok" /><Kpi label="Tâches en échec" value={0} tone="ok" /></KpiGrid>,
  backups: () => rows(["Invité exemple"]),
  certificates: () => rows(["exemple.invalid"]),
  "adguard-summary": () => <KpiGrid cols={3} compact><Kpi label="Requêtes DNS" value="12 345" /><Kpi label="Bloquées" value="21 %" /><Kpi label="Protection" value="Active" tone="ok" /></KpiGrid>,
  "uptime-kuma-summary": () => <KpiGrid cols={2} compact><Kpi label="Sondes en ligne" value="8 / 8" tone="ok" /><Kpi label="En panne" value={0} tone="ok" /></KpiGrid>,
  "incidents-open": () => <div className="ds-calm"><span aria-hidden="true">✓</span>Aucun incident en cours</div>,
  "probe-sources": () => rows(["Sonde interne", "Sonde indépendante"]),
  "favourite-services": () => rows(["Service exemple"]),
  "host-history": () => <div className="ds-res__bars"><MetricBar label="CPU · 24 h" value={32} /></div>,
  shortcuts: () => <div className="ds-chips"><span className="ds-chip">Finances</span><span className="ds-chip">Calendrier</span></div>,
};
export { Gauge };
