// Static description of every widget type (no React here: the geometry/settings contract is unit-tested in node).
// The component of each type lives in registry.tsx and is loaded lazily.
import { mdiRocketLaunchOutline, mdiDocker, mdiHistory, mdiBankOutline, mdiBellOutline, mdiCalendarClock, mdiCalendarMonthOutline, mdiCheckboxMarkedCircleOutline, mdiFlashOutline, mdiHomeAnalytics, mdiLinkVariant, mdiPulse, mdiServer, mdiViewDashboardOutline, mdiAccountGroupOutline, mdiAlertOutline, mdiDatabaseOutline, mdiBackupRestore, mdiCertificateOutline, mdiShieldCheckOutline, mdiChartLine, mdiAlertDecagramOutline, mdiStarOutline, mdiRadar } from "@mdi/js";
import type { EmptyPolicy, Format } from "./types";

export interface Geometry { w: number; h: number | "auto"; minW: number; minH: number }
export type SettingField =
  | { key: string; kind: "segment"; label: string; options: { value: string; label: string }[]; default: string }
  | { key: string; kind: "switch"; label: string; default: boolean }
  | { key: string; kind: "host"; label: string }                 // one of the hosts the user may see
  | { key: string; kind: "service"; label: string; optional?: boolean }   // one of the services the user may see
  | { key: string; kind: "count"; label: string; min: number; max: number; default: number };

export interface WidgetMeta {
  type: string; title: string; icon: string;
  category: "foyer" | "finances" | "homelab" | "organisation" | "outils";
  /** content height cannot be measured (the body fills its box, e.g. the calendar): the stored/auto height falls back to `fixedRows` */
  fixedRows?: number;
  formats: Record<Format, Geometry>;
  settings: SettingField[];
}

const g = (w: number, h: number | "auto", minW = 2, minH = 2): Geometry => ({ w, h, minW, minH });
const std = (compact: Geometry, standard: Geometry, detail: Geometry) => ({ compact, standard, detail });

export const META: WidgetMeta[] = [
  { type: "alerts", title: "Alertes", icon: mdiBellOutline, category: "homelab", formats: std(g(4, "auto", 3, 3), g(4, "auto", 3, 3), g(6, "auto", 4, 4)), settings: [{ key: "limit", kind: "count", label: "Nombre d’alertes", min: 1, max: 20, default: 5 }] },
  { type: "tasks", title: "Tâches", icon: mdiCheckboxMarkedCircleOutline, category: "organisation", formats: std(g(4, "auto", 3, 3), g(6, "auto", 4, 4), g(6, "auto", 4, 6)), settings: [{ key: "limit", kind: "count", label: "Tâches listées", min: 1, max: 20, default: 4 }] },
  { type: "calendar", title: "Calendrier", icon: mdiCalendarMonthOutline, category: "organisation", fixedRows: 8, formats: std(g(4, 6, 3, 5), g(6, 8, 4, 6), g(12, 10, 6, 6)), settings: [] },
  { type: "finance-summary", title: "Finances", icon: mdiBankOutline, category: "finances", formats: std(g(4, "auto", 3, 3), g(4, "auto", 3, 4), g(6, "auto", 4, 5)), settings: [{ key: "variant", kind: "segment", label: "Affichage", options: [{ value: "number", label: "Chiffres" }, { value: "gauge", label: "Jauge" }, { value: "bars", label: "Barres" }], default: "number" }] },
  { type: "finance-upcoming", title: "Échéances à venir", icon: mdiCalendarClock, category: "finances", formats: std(g(4, "auto", 3, 3), g(4, "auto", 3, 4), g(6, "auto", 4, 5)), settings: [{ key: "limit", kind: "count", label: "Échéances listées", min: 1, max: 20, default: 5 }] },
  { type: "host-metrics", title: "Machine", icon: mdiServer, category: "homelab", formats: std(g(4, "auto", 3, 3), g(4, "auto", 3, 4), g(6, "auto", 4, 5)), settings: [{ key: "hostId", kind: "host", label: "Machine" }, { key: "variant", kind: "segment", label: "Affichage", options: [{ value: "gauge", label: "Jauges" }, { value: "bars", label: "Barres" }], default: "bars" }] },
  { type: "critical-services", title: "Services critiques", icon: mdiPulse, category: "homelab", formats: std(g(4, "auto", 3, 3), g(4, "auto", 3, 4), g(6, "auto", 4, 5)), settings: [{ key: "onlyProblems", kind: "switch", label: "Seulement les services en difficulté", default: false }] },
  { type: "quick-actions", title: "Actions rapides", icon: mdiFlashOutline, category: "outils", formats: std(g(4, "auto", 3, 3), g(6, "auto", 4, 3), g(12, "auto", 6, 4)), settings: [] },
  { type: "homelab-summary", title: "Homelab", icon: mdiHomeAnalytics, category: "homelab", formats: std(g(4, "auto", 3, 3), g(4, "auto", 3, 3), g(6, "auto", 4, 4)), settings: [] },
  { type: "household", title: "Foyer", icon: mdiAccountGroupOutline, category: "foyer", formats: std(g(4, "auto", 3, 3), g(4, "auto", 3, 3), g(6, "auto", 4, 4)), settings: [] },
  { type: "shortcuts", title: "Raccourcis", icon: mdiLinkVariant, category: "outils", formats: std(g(4, "auto", 3, 2), g(6, "auto", 3, 3), g(12, "auto", 6, 3)), settings: [] },
  { type: "setup-checklist", title: "Premiers pas", icon: mdiRocketLaunchOutline, category: "outils", formats: std(g(12, "auto", 4, 1), g(12, "auto", 4, 1), g(12, "auto", 4, 1)), settings: [] },
  // Cockpit Homelab (B3-03d)
  { type: "cockpit-status", title: "État global", icon: mdiHomeAnalytics, category: "homelab", formats: std(g(12, "auto", 6, 2), g(12, "auto", 6, 2), g(12, "auto", 6, 2)), settings: [] },
  { type: "cockpit-machines", title: "Machines", icon: mdiServer, category: "homelab", formats: std(g(12, "auto", 4, 2), g(12, "auto", 4, 2), g(12, "auto", 4, 2)), settings: [] },
  { type: "cockpit-containers", title: "Conteneurs Docker", icon: mdiDocker, category: "homelab", formats: std(g(6, "auto", 3, 2), g(6, "auto", 4, 2), g(12, "auto", 6, 2)), settings: [{ key: "onlyProblems", kind: "switch", label: "Seulement les conteneurs en difficulté", default: false }, { key: "limit", kind: "count", label: "Conteneurs listés", min: 1, max: 30, default: 5 }] },
  { type: "cockpit-services", title: "Services critiques", icon: mdiPulse, category: "homelab", formats: std(g(6, "auto", 3, 2), g(6, "auto", 4, 2), g(12, "auto", 6, 2)), settings: [] },
  { type: "cockpit-resources", title: "Ressources globales", icon: mdiViewDashboardOutline, category: "homelab", formats: std(g(6, "auto", 3, 2), g(6, "auto", 4, 2), g(12, "auto", 6, 2)), settings: [] },
  { type: "cockpit-activity", title: "Activité récente", icon: mdiHistory, category: "homelab", formats: std(g(6, "auto", 3, 2), g(6, "auto", 4, 2), g(12, "auto", 6, 2)), settings: [{ key: "limit", kind: "count", label: "Événements listés", min: 1, max: 20, default: 6 }] },
  { type: "docker-summary", title: "Docker", icon: mdiDocker, category: "homelab", formats: std(g(4, "auto", 3, 2), g(4, "auto", 3, 3), g(6, "auto", 4, 3)), settings: [] },
  { type: "containers-anomalies", title: "Conteneurs en anomalie", icon: mdiAlertOutline, category: "homelab", formats: std(g(4, "auto", 3, 2), g(6, "auto", 3, 3), g(6, "auto", 4, 4)), settings: [{ key: "limit", kind: "count", label: "Conteneurs listés", min: 1, max: 20, default: 5 }] },
  { type: "docker-disk", title: "Espace Docker récupérable", icon: mdiDatabaseOutline, category: "homelab", formats: std(g(4, "auto", 3, 2), g(4, "auto", 3, 3), g(6, "auto", 4, 3)), settings: [] },
  { type: "proxmox-summary", title: "Proxmox", icon: mdiServer, category: "homelab", formats: std(g(4, "auto", 3, 2), g(6, "auto", 3, 3), g(6, "auto", 4, 3)), settings: [] },
  { type: "backups", title: "Sauvegardes", icon: mdiBackupRestore, category: "homelab", formats: std(g(4, "auto", 3, 2), g(4, "auto", 3, 3), g(6, "auto", 4, 4)), settings: [{ key: "limit", kind: "count", label: "Ressources listées", min: 1, max: 20, default: 4 }] },
  { type: "certificates", title: "Certificats à renouveler", icon: mdiCertificateOutline, category: "homelab", formats: std(g(4, "auto", 3, 2), g(4, "auto", 3, 3), g(6, "auto", 4, 3)), settings: [{ key: "withinDays", kind: "count", label: "Expire dans (jours)", min: 7, max: 90, default: 30 }] },
  { type: "adguard-summary", title: "AdGuard Home", icon: mdiShieldCheckOutline, category: "homelab", formats: std(g(4, "auto", 3, 2), g(4, "auto", 3, 2), g(6, "auto", 4, 3)), settings: [] },
  { type: "uptime-kuma-summary", title: "Uptime Kuma", icon: mdiPulse, category: "homelab", formats: std(g(4, "auto", 3, 2), g(4, "auto", 3, 3), g(6, "auto", 4, 4)), settings: [] },
  { type: "incidents-open", title: "Incidents", icon: mdiAlertDecagramOutline, category: "homelab", formats: std(g(4, "auto", 3, 2), g(4, "auto", 3, 3), g(6, "auto", 4, 4)), settings: [{ key: "limit", kind: "count", label: "Incidents listés", min: 1, max: 10, default: 3 }] },
  { type: "probe-sources", title: "Sources de mesure", icon: mdiRadar, category: "homelab", formats: std(g(4, "auto", 3, 2), g(4, "auto", 3, 3), g(6, "auto", 4, 4)), settings: [] },
  { type: "favourite-services", title: "Services favoris", icon: mdiStarOutline, category: "homelab", formats: std(g(4, "auto", 3, 2), g(4, "auto", 3, 3), g(6, "auto", 4, 4)), settings: [1, 2, 3, 4].map((n) => ({ key: `service${n}`, kind: "service" as const, label: `Service ${n}`, optional: n > 1 })) },
  { type: "host-history", title: "Mesure d’une machine", icon: mdiChartLine, category: "homelab", formats: std(g(4, "auto", 3, 2), g(6, "auto", 4, 4), g(12, "auto", 6, 5)), settings: [{ key: "hostId", kind: "host", label: "Machine" }, { key: "metric", kind: "segment", label: "Mesure", options: [{ value: "cpu", label: "CPU" }, { value: "ram", label: "RAM" }, { value: "temp", label: "Temp." }, { value: "disk", label: "Disque" }, { value: "net", label: "Réseau" }, { value: "availability", label: "Dispo." }], default: "cpu" }, { key: "period", kind: "segment", label: "Période", options: [{ value: "1h", label: "1 h" }, { value: "6h", label: "6 h" }, { value: "24h", label: "24 h" }, { value: "7d", label: "7 j" }, { value: "30d", label: "30 j" }], default: "24h" }] },
  { type: "cockpit-quick-actions", title: "Actions rapides", icon: mdiFlashOutline, category: "homelab", formats: std(g(12, "auto", 4, 1), g(12, "auto", 4, 1), g(12, "auto", 4, 1)), settings: [] },
];

export const metaOf = (type: string): WidgetMeta | undefined => META.find((m) => m.type === type);
export const FORMAT_LABEL: Record<Format, string> = { compact: "Compact", standard: "Standard", detail: "Détaillé" };
export const EMPTY_LABEL: Record<EmptyPolicy, string> = { show: "Afficher", reduce: "Réduire", hide: "Masquer" };
export const CATEGORY_LABEL: Record<WidgetMeta["category"], string> = { foyer: "Foyer", finances: "Finances", homelab: "Homelab", organisation: "Organisation", outils: "Outils" };

/** Default "if empty" policy per type (an item can override it). Mirrors backend/src/engines/dashboards/catalog.ts. */
export const DEFAULT_EMPTY: Record<string, EmptyPolicy> = {
  alerts: "reduce", tasks: "show", calendar: "show", "finance-summary": "show", "finance-upcoming": "reduce", "host-metrics": "show", "critical-services": "reduce",
  "quick-actions": "hide", "homelab-summary": "show", household: "show", shortcuts: "show",
  "setup-checklist": "hide", "cockpit-status": "show", "cockpit-machines": "show", "cockpit-containers": "show", "cockpit-services": "show",
  "cockpit-resources": "show", "cockpit-activity": "reduce", "cockpit-quick-actions": "hide",
  "docker-summary": "show", "containers-anomalies": "reduce", "docker-disk": "reduce", "proxmox-summary": "reduce", backups: "reduce", certificates: "reduce", "adguard-summary": "reduce", "uptime-kuma-summary": "reduce", "host-history": "show", "incidents-open": "reduce", "probe-sources": "reduce", "favourite-services": "show",
};
