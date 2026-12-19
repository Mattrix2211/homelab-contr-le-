import { NavLink } from "react-router-dom";
import { useAuth } from "../store/auth";
import { useHouseholds } from "../api/hooks";
import { useAppearance } from "../lib/appearance";
import { visibleNav } from "../lib/nav";
import { Icon, MORE_ICON, NAV_ICONS } from "../lib/navIcons";

// Phone navigation (<= 860 px): Home + the first three business modules the user may open, then "Plus" which opens the full menu.
export function BottomNav({ onMore }: { onMore: () => void }) {
  const { user } = useAuth();
  const { data } = useHouseholds();
  const appearance = useAppearance();
  const items = visibleNav({ isAdmin: user?.role === "admin", restricted: user?.techScope === "restricted", techAccess: user?.techAccess, households: data?.households ?? [], appearance });
  const home = items.filter((i) => i.group === "home");
  const chosen = (appearance.mobileNav ?? []).map((id) => items.find((i) => i.id === id && i.group !== "home")).filter((i): i is NonNullable<typeof i> => !!i);
  // user's 3 favourites when set (and still allowed), otherwise the first available business modules
  const favourites = chosen.length > 0 ? chosen : items.filter((i) => i.group === "modules").slice(0, 3);
  // until the household modules are known the bar would grow from 2 to 5 items (layout shift): reserve it with empty slots instead
  if (!data) return <nav className="bottom-nav" aria-label="Navigation rapide" aria-busy="true" />;
  const main = [...home, ...favourites.slice(0, 3)];
  return (
    <nav className="bottom-nav" aria-label="Navigation rapide">
      {main.map((i) => (
        <NavLink key={i.id} to={i.path} end={i.path === "/"} className={({ isActive }) => `bottom-nav__item${isActive ? " active" : ""}`}>
          <Icon d={NAV_ICONS[i.id] ?? MORE_ICON} size={22} /><span>{i.label.split(" ")[0]}</span>
        </NavLink>
      ))}
      <button type="button" className="bottom-nav__item" onClick={onMore}><Icon d={MORE_ICON} size={22} /><span>Plus</span></button>
    </nav>
  );
}
