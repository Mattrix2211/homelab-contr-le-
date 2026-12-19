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
};
// cockpit-* composite sections have no component yet (B3-03d): the engine shows them as "pas encore disponible" and never on the Home.
