import type { HouseholdInfo } from "../api/types";
import type { Appearance } from "./appearance";

export type NavGroup = "home" | "modules" | "homelab" | "system";
export interface NavItem {
  id: string;
  label: string;
  path: string;
  group: NavGroup;
  /** business module id: shown only when enabled in one of my households with a level above "none" */
  module?: string;
  admin?: boolean;
  /** cannot be hidden from the navigation */
  pinned?: boolean;
}

export const NAV_ITEMS: NavItem[] = [
  { id: "home", label: "Accueil", path: "/", group: "home", pinned: true },
  { id: "finance", label: "Finances", path: "/finances", group: "modules", module: "finance" },
  { id: "food", label: "Alimentation", path: "/alimentation", group: "modules", module: "food" },
  { id: "home-energy", label: "Maison & énergie", path: "/maison", group: "modules", module: "home" },
  { id: "organization", label: "Organisation", path: "/organisation", group: "modules", module: "organization" },
  { id: "calendar", label: "Calendrier", path: "/calendrier", group: "modules", module: "organization" },
  { id: "vehicles", label: "Véhicules", path: "/vehicules", group: "modules", module: "vehicles" },
  { id: "pets", label: "Animaux", path: "/animaux", group: "modules", module: "pets" },
  { id: "property", label: "Immobilier", path: "/immobilier", group: "modules", module: "property" },
  { id: "homelab", label: "Cockpit", path: "/homelab", group: "homelab" },
  { id: "infrastructure", label: "Infrastructure", path: "/infrastructure", group: "homelab" },
  { id: "incidents", label: "Incidents", path: "/incidents", group: "homelab" },
  { id: "services", label: "Services", path: "/services", group: "homelab" },
  { id: "storage", label: "Stockage", path: "/storage", group: "homelab" },
  { id: "network", label: "Réseau", path: "/network", group: "homelab" },
  { id: "home-assistant", label: "Home Assistant", path: "/home-assistant", group: "homelab" },
  { id: "monitoring", label: "Supervision", path: "/monitoring", group: "homelab" },
  { id: "events", label: "Événements", path: "/events", group: "homelab" },
  { id: "admin-center", label: "Administration Homelab", path: "/administration/centre", group: "homelab", admin: true },
  { id: "household", label: "Foyer", path: "/foyer", group: "system", pinned: true },
  { id: "automations", label: "Automatisations", path: "/automatisations", group: "system" },
  { id: "administration", label: "Administration", path: "/administration", group: "system", admin: true },
  { id: "settings", label: "Paramètres", path: "/parametres", group: "system", pinned: true },
];

export const GROUP_LABELS: Record<NavGroup, string> = {
  home: "",
  modules: "Foyer",
  homelab: "Homelab",
  system: "Compte",
};

// Pages a technically restricted account can use (everything else is closed server-side).
const RESTRICTED_TECH_PAGES = new Set(["homelab", "infrastructure", "services"]);

export function visibleNav(opts: {
  isAdmin: boolean;
  restricted: boolean;
  /** false: no technical right at all -> no Homelab group */
  techAccess?: boolean;
  households: HouseholdInfo[];
  appearance: Appearance;
}): NavItem[] {
  const modulesOn = new Set(
    opts.households.flatMap((h) => h.modules.filter((m) => m.implemented && m.enabled && m.level !== "none").map((m) => m.id))
  );
  const items = NAV_ITEMS.filter((i) => {
    if (i.admin && !opts.isAdmin) return false;
    if (i.module && !modulesOn.has(i.module)) return false;
    if (i.group === "homelab" && opts.techAccess === false) return false;
    if (i.group === "homelab" && opts.restricted && !RESTRICTED_TECH_PAGES.has(i.id)) return false;
    if (!i.pinned && opts.appearance.navHidden.includes(i.id)) return false;
    return true;
  });
  // user order inside each group; unknown/new items keep their default place
  const rank = (id: string) => {
    const i = opts.appearance.navOrder.indexOf(id);
    return i === -1 ? Number.MAX_SAFE_INTEGER : i;
  };
  return [...items].sort((a, b) => (a.group === b.group ? rank(a.id) - rank(b.id) : 0));
}
