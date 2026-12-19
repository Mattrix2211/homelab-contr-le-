import { NavLink } from "react-router-dom";
import { useAuth } from "../store/auth";
import { useHouseholds } from "../api/hooks";
import { useAppearance } from "../lib/appearance";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api/client";
import { HouseholdSwitch } from "./HouseholdSwitch";
import { Icon, NAV_ICONS } from "../lib/navIcons";
import { GROUP_LABELS, visibleNav, type NavGroup } from "../lib/nav";

const GROUP_ORDER: NavGroup[] = ["home", "modules", "homelab", "system"];

export function Sidebar({ open, onNavigate }: { open: boolean; onNavigate?: () => void }) {
  const { user, logout } = useAuth();
  const { data } = useHouseholds();
  const appearance = useAppearance();
  const items = visibleNav({
    isAdmin: user?.role === "admin",
    restricted: user?.techScope === "restricted",
    techAccess: user?.techAccess,
    households: data?.households ?? [],
    appearance,
  });

  const { data: health } = useQuery({ queryKey: ["health"], queryFn: () => api.get<{ version?: string }>("/health"), staleTime: 3_600_000 });
  return (
    <aside className={`sidebar ${open ? "open" : ""}`}>
      <div className="sidebar__brand">
        <img className="sidebar__brand-mark" src="/icons/icon-192.png" alt="" width={28} height={28} />
        <span>Squale</span>
      </div>
      <HouseholdSwitch />
      <nav className="sidebar__nav" aria-label="Navigation principale">
        {GROUP_ORDER.map((group) => {
          const groupItems = items.filter((i) => i.group === group);
          if (groupItems.length === 0) return null;
          return (
            <div key={group} className="sidebar__group">
              {GROUP_LABELS[group] && <div className="sidebar__group-title">{GROUP_LABELS[group]}</div>}
              {groupItems.map((item) => (
                <NavLink
                  key={item.id}
                  to={item.path}
                  end={item.path === "/"}
                  onClick={onNavigate}
                  className={({ isActive }) => `sidebar__link${isActive ? " active" : ""}`}
                >
                  {NAV_ICONS[item.id] && <Icon d={NAV_ICONS[item.id]} size={18} />}{item.label}
                </NavLink>
              ))}
            </div>
          );
        })}
      </nav>
      <div className="sidebar__footer">
        <div className="text-secondary" style={{ fontSize: 12 }}>
          {user?.displayName} · <span className="mono">{user?.role}</span>
        </div>
        {health?.version && <div className="text-tertiary" style={{ fontSize: 11 }}>v{health.version}</div>}
        <button className="btn btn--ghost btn--sm" onClick={() => logout()}>
          Déconnexion
        </button>
      </div>
    </aside>
  );
}
