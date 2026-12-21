import { useGroupedEvents } from "../api/hooks";
import { Card } from "../ds/layout";
import { InfoButton } from "./InfoButton";

// B3-05e lot 6: repeated events shown once — count, first and last occurrence, still active or not. Nothing is merged in the database.
const day = (iso: string) => new Date(iso.endsWith("Z") || iso.includes("+") ? iso : `${iso}Z`).toLocaleString("fr-FR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
const SEV = { critical: "status-badge--offline", warning: "status-badge--warning", info: "status-badge--neutral" } as const;
export function EventGroupsPanel() {
  const { data, isError } = useGroupedEvents();
  if (isError || !data || data.groups.length === 0) return null;
  return (
    <Card title="Alertes regroupées" actions={<InfoButton title="Regroupement">Les occurrences répétées d’une même alerte (seuls les nombres et identifiants changent) sont affichées une fois, avec leur nombre et leurs première et dernière apparitions. « Active » signifie qu’au moins une occurrence est toujours en cours. Le détail reste dans la liste ci-dessous.</InfoButton>}>
      <div className="row-list">
        {data.groups.slice(0, 20).map((g) => (
          <div className="row" key={g.key} data-testid="event-group">
            <span className="row__primary">{g.message}<div className="row__secondary">{g.source} · première {day(g.firstAt)} · dernière {day(g.lastAt)}</div></span>
            <span className="mono">×{g.count}</span>
            <span className={`status-badge ${g.status === "active" ? SEV[g.severity] : "status-badge--neutral"}`}><span className="status-badge__dot" />{g.status === "active" ? "Active" : "Résolue"}</span>
          </div>
        ))}
      </div>
    </Card>
  );
}
