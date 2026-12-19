import { Link } from "react-router-dom";
import { useHouseholds } from "../../api/hooks";
import { useAuth } from "../../store/auth";
import { NAV_ITEMS } from "../../lib/nav";
import { EmptyState } from "../../components/EmptyState";
import { Kpi } from "../../ds";
import { plural } from "../../lib/plural";
import type { WidgetProps } from "./types";

export function Shortcuts({ format }: WidgetProps) {
  const { user } = useAuth();
  const { data } = useHouseholds();
  const enabled = new Set((data?.households ?? []).flatMap((h) => h.modules.filter((m) => m.implemented && m.enabled && m.level !== "none").map((m) => m.id)));
  const links = NAV_ITEMS.filter((i) => i.id !== "home" && (!i.module || enabled.has(i.module)) && (!i.admin || user?.role === "admin") && i.group !== "homelab");
  const shown = format === "compact" ? links.slice(0, 6) : links;
  return (
    <div className="ds-chips">
      {shown.map((l) => <Link key={l.id} className="ds-chip" to={l.path}>{l.label}</Link>)}
      <Link className="ds-chip" to="/homelab">Homelab</Link>
    </div>
  );
}

export function Household({ format }: WidgetProps) {
  const { data } = useHouseholds();
  const hh = data?.households ?? [];
  if (hh.length === 0) return <EmptyState title="Aucun foyer" description="Créez votre foyer pour partager des espaces et activer des modules." />;
  const enabled = hh[0].modules.filter((m) => m.enabled);
  return (
    <>
      <Kpi label="Nom du foyer" value={hh[0].name} sub={plural(hh[0].spaces.length, "espace", "espaces")} />
      {format !== "compact" && (enabled.length === 0 ? (
        <div className="ds-note">Aucun module activé. <Link to="/foyer">Choisir les modules du foyer</Link></div>
      ) : (
        <div className="ds-chips" style={{ marginTop: 10 }}>{enabled.map((m) => <span key={m.id} className="ds-pill">{m.label}</span>)}</div>
      ))}
    </>
  );
}
