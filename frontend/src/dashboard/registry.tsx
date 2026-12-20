import { lazy, type ComponentType, type LazyExoticComponent } from "react";
import type { WidgetProps } from "./widgets/types";

// Every widget type is loaded on demand (one chunk per family): a dashboard only downloads the code of the widgets it shows.
const L = <K extends string>(load: () => Promise<Record<K, ComponentType<WidgetProps>>>, name: K) => lazy(() => load().then((m) => ({ default: m[name] })));

export const COMPONENTS: Record<string, LazyExoticComponent<ComponentType<WidgetProps>>> = {
  alerts: L(() => import("./widgets/homelab"), "Alerts"),
  "homelab-summary": L(() => import("./widgets/homelab"), "HomelabSummary"),
  "host-metrics": L(() => import("./widgets/homelab"), "HostMetrics"),
  "critical-services": L(() => import("./widgets/homelab"), "CriticalServices"),
  "quick-actions": L(() => import("./widgets/homelab"), "QuickActionsWidget"),
  tasks: L(() => import("./widgets/organisation"), "Tasks"),
  calendar: L(() => import("./widgets/organisation"), "CalendarWidget"),
  "finance-summary": L(() => import("./widgets/finance"), "FinanceSummary"),
  "finance-upcoming": L(() => import("./widgets/finance"), "FinanceUpcoming"),
  household: L(() => import("./widgets/foyer"), "Household"),
  shortcuts: L(() => import("./widgets/foyer"), "Shortcuts"),
  "setup-checklist": L(() => import("./widgets/setup"), "SetupChecklistWidget"),
  "cockpit-status": L(() => import("./widgets/cockpit"), "CockpitStatus"),
  "cockpit-machines": L(() => import("./widgets/cockpit"), "CockpitMachines"),
  "cockpit-containers": L(() => import("./widgets/cockpit"), "CockpitContainers"),
  "cockpit-services": L(() => import("./widgets/cockpit"), "CockpitServices"),
  "cockpit-resources": L(() => import("./widgets/cockpit"), "CockpitResources"),
  "cockpit-activity": L(() => import("./widgets/cockpit"), "CockpitActivity"),
  "docker-summary": L(() => import("./widgets/infra"), "DockerSummary"),
  "containers-anomalies": L(() => import("./widgets/infra"), "ContainersAnomalies"),
  "docker-disk": L(() => import("./widgets/infra"), "DockerDisk"),
  "proxmox-summary": L(() => import("./widgets/infra"), "ProxmoxSummary"),
  backups: L(() => import("./widgets/infra"), "Backups"),
  certificates: L(() => import("./widgets/infra"), "Certificates"),
  "adguard-summary": L(() => import("./widgets/infra"), "AdguardSummary"),
  "uptime-kuma-summary": L(() => import("./widgets/infra"), "UptimeKumaSummary"),
  "incidents-open": L(() => import("./widgets/incidents"), "IncidentsOpen"),
  "probe-sources": L(() => import("./widgets/incidents"), "ProbeSources"),
  "favourite-services": L(() => import("./widgets/incidents"), "FavouriteServices"),
  "host-history": L(() => import("./widgets/infra"), "HostHistory"),
  "cockpit-quick-actions": L(() => import("./widgets/homelab"), "QuickActionsWidget"),
};
