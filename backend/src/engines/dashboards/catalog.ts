// Widget catalogue (server side): which types exist, their settings schema and the access they require.
// The frontend registry (frontend/src/dashboard/registry.ts) mirrors the ids; unknown ids are rejected at save time.
import { z } from "zod";
import type { Target } from "./model.js";

export type ModuleNeed = { module: string; level: "read" | "write" };
export type TechNeed = "none" | "any" | "alerts" | "full";   // 'any' = full scope OR at least one granted resource; 'alerts' = full scope OR a granted resource + the "alerts of my granted resources" permission; 'full' = full technical scope only

export interface WidgetCatalogEntry {
  type: string;
  title: string;
  category: "foyer" | "finances" | "homelab" | "organisation" | "outils";
  targets: Target[];
  needs: { module?: ModuleNeed; tech: TechNeed };
  /** settings keys that hold resource ids: each id is re-checked against the user's CURRENT access on save and on read */
  resources: { key: string; kind: "host" | "service" }[];
  settings: z.ZodType<Record<string, unknown>>;
  defaultFormat: "compact" | "standard" | "detail";
  empty: "show" | "reduce" | "hide";
  /** legacy ids (user_preferences.home_layout) mapped to this type by the lazy migration */
  legacyHomeId?: string;
}

const none = z.object({}).strict();
const variant = z.enum(["number", "gauge", "bars", "sparkline", "list", "table", "chart"]);
const rid = z.string().min(1).max(64);

export const CATALOG: WidgetCatalogEntry[] = [
  { type: "alerts", title: "Alertes", category: "homelab", targets: ["home", "homelab"], needs: { tech: "alerts" }, resources: [], settings: z.object({ limit: z.number().int().min(1).max(20).optional() }).strict(), defaultFormat: "standard", empty: "reduce", legacyHomeId: "alerts" },
  { type: "tasks", title: "Tâches", category: "organisation", targets: ["home"], needs: { module: { module: "organization", level: "read" }, tech: "none" }, resources: [], settings: z.object({ limit: z.number().int().min(1).max(20).optional() }).strict(), defaultFormat: "standard", empty: "show", legacyHomeId: "tasks" },
  { type: "calendar", title: "Calendrier", category: "organisation", targets: ["home"], needs: { module: { module: "organization", level: "read" }, tech: "none" }, resources: [], settings: none, defaultFormat: "standard", empty: "show", legacyHomeId: "calendar" },
  { type: "finance-summary", title: "Finances", category: "finances", targets: ["home"], needs: { module: { module: "finance", level: "read" }, tech: "none" }, resources: [], settings: z.object({ variant: z.enum(["number", "gauge", "bars"]).optional() }).strict(), defaultFormat: "standard", empty: "show", legacyHomeId: "finance" },
  { type: "finance-upcoming", title: "Échéances à venir", category: "finances", targets: ["home"], needs: { module: { module: "finance", level: "read" }, tech: "none" }, resources: [], settings: z.object({ limit: z.number().int().min(1).max(20).optional() }).strict(), defaultFormat: "standard", empty: "reduce", legacyHomeId: "upcoming" },
  { type: "host-metrics", title: "Machine", category: "homelab", targets: ["home", "homelab"], needs: { tech: "any" }, resources: [{ key: "hostId", kind: "host" }], settings: z.object({ hostId: rid.optional(), variant: variant.optional() }).strict(), defaultFormat: "standard", empty: "show" },
  { type: "critical-services", title: "Services critiques", category: "homelab", targets: ["home", "homelab"], needs: { tech: "any" }, resources: [], settings: z.object({ onlyProblems: z.boolean().optional() }).strict(), defaultFormat: "standard", empty: "reduce" },
  { type: "quick-actions", title: "Actions rapides", category: "outils", targets: ["home", "homelab"], needs: { tech: "full" }, resources: [], settings: none, defaultFormat: "standard", empty: "hide" },
  { type: "homelab-summary", title: "Homelab", category: "homelab", targets: ["home"], needs: { tech: "any" }, resources: [], settings: none, defaultFormat: "compact", empty: "show", legacyHomeId: "homelab" },
  { type: "household", title: "Foyer", category: "foyer", targets: ["home"], needs: { tech: "none" }, resources: [], settings: none, defaultFormat: "compact", empty: "show", legacyHomeId: "household" },
  { type: "shortcuts", title: "Raccourcis", category: "outils", targets: ["home"], needs: { tech: "none" }, resources: [], settings: none, defaultFormat: "compact", empty: "show", legacyHomeId: "shortcuts" },
  // "Premiers pas": a card like the others (movable, removable); hides itself once everything is done or dismissed
  { type: "setup-checklist", title: "Premiers pas", category: "outils", targets: ["home"], needs: { tech: "none" }, resources: [], settings: none, defaultFormat: "standard", empty: "hide" },
  // Cockpit Homelab (B3-03d): sections of the legacy Cockpit as widgets; never offered on the Home
  { type: "cockpit-status", title: "État global", category: "homelab", targets: ["homelab"], needs: { tech: "any" }, resources: [], settings: none, defaultFormat: "detail", empty: "show" },
  { type: "cockpit-machines", title: "Machines", category: "homelab", targets: ["homelab"], needs: { tech: "any" }, resources: [], settings: none, defaultFormat: "detail", empty: "show" },
  { type: "cockpit-containers", title: "Conteneurs Docker", category: "homelab", targets: ["homelab"], needs: { tech: "any" }, resources: [], settings: z.object({ onlyProblems: z.boolean().optional(), limit: z.number().int().min(1).max(30).optional() }).strict(), defaultFormat: "standard", empty: "show" },
  { type: "cockpit-services", title: "Services critiques", category: "homelab", targets: ["homelab"], needs: { tech: "any" }, resources: [], settings: none, defaultFormat: "detail", empty: "show" },
  { type: "cockpit-resources", title: "Ressources globales", category: "homelab", targets: ["homelab"], needs: { tech: "any" }, resources: [], settings: none, defaultFormat: "standard", empty: "show" },
  { type: "cockpit-activity", title: "Activité récente", category: "homelab", targets: ["homelab"], needs: { tech: "full" }, resources: [], settings: z.object({ limit: z.number().int().min(1).max(20).optional() }).strict(), defaultFormat: "standard", empty: "reduce" },
  { type: "cockpit-quick-actions", title: "Actions rapides", category: "homelab", targets: ["homelab"], needs: { tech: "full" }, resources: [], settings: none, defaultFormat: "detail", empty: "hide" },
  // Supervision (B3-05b): common catalogue (Home and Cockpit). Counters computed server-side from what the account may see; the rest is full-technical only.
  { type: "docker-summary", title: "Docker", category: "homelab", targets: ["home", "homelab"], needs: { tech: "any" }, resources: [], settings: none, defaultFormat: "standard", empty: "show" },
  { type: "containers-anomalies", title: "Conteneurs en anomalie", category: "homelab", targets: ["home", "homelab"], needs: { tech: "any" }, resources: [], settings: z.object({ limit: z.number().int().min(1).max(20).optional() }).strict(), defaultFormat: "standard", empty: "reduce" },
  { type: "docker-disk", title: "Espace Docker récupérable", category: "homelab", targets: ["home", "homelab"], needs: { tech: "full" }, resources: [], settings: none, defaultFormat: "standard", empty: "reduce" },
  { type: "proxmox-summary", title: "Proxmox", category: "homelab", targets: ["home", "homelab"], needs: { tech: "full" }, resources: [], settings: none, defaultFormat: "standard", empty: "reduce" },
  { type: "backups", title: "Sauvegardes", category: "homelab", targets: ["home", "homelab"], needs: { tech: "full" }, resources: [], settings: z.object({ limit: z.number().int().min(1).max(20).optional() }).strict(), defaultFormat: "standard", empty: "reduce" },
  { type: "certificates", title: "Certificats à renouveler", category: "homelab", targets: ["home", "homelab"], needs: { tech: "full" }, resources: [], settings: z.object({ withinDays: z.number().int().min(7).max(90).optional() }).strict(), defaultFormat: "standard", empty: "reduce" },
  { type: "adguard-summary", title: "AdGuard Home", category: "homelab", targets: ["home", "homelab"], needs: { tech: "full" }, resources: [], settings: none, defaultFormat: "standard", empty: "reduce" },
  { type: "uptime-kuma-summary", title: "Uptime Kuma", category: "homelab", targets: ["home", "homelab"], needs: { tech: "full" }, resources: [], settings: none, defaultFormat: "standard", empty: "reduce" },
  // Incidents (B3-05c)
  { type: "incidents-open", title: "Incidents", category: "homelab", targets: ["home", "homelab"], needs: { tech: "alerts" }, resources: [], settings: z.object({ limit: z.number().int().min(1).max(10).optional() }).strict(), defaultFormat: "standard", empty: "reduce" },
  { type: "probe-sources", title: "Sources de mesure", category: "homelab", targets: ["home", "homelab"], needs: { tech: "full" }, resources: [], settings: none, defaultFormat: "standard", empty: "reduce" },
  { type: "favourite-services", title: "Services favoris", category: "homelab", targets: ["home", "homelab"], needs: { tech: "any" }, resources: [1, 2, 3, 4].map((n) => ({ key: `service${n}`, kind: "service" as const })), settings: z.object({ service1: rid.optional(), service2: rid.optional(), service3: rid.optional(), service4: rid.optional() }).strict(), defaultFormat: "standard", empty: "show" },
  { type: "host-history", title: "Mesure d’une machine", category: "homelab", targets: ["home", "homelab"], needs: { tech: "full" }, resources: [{ key: "hostId", kind: "host" }], settings: z.object({ hostId: rid.optional(), metric: z.enum(["cpu", "ram", "temp", "disk", "net", "availability"]).optional(), period: z.enum(["1h", "6h", "24h", "7d", "30d"]).optional() }).strict(), defaultFormat: "standard", empty: "show" },
];

export const catalogEntry = (type: string) => CATALOG.find((c) => c.type === type);
