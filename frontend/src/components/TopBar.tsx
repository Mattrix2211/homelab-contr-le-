import { useAlerts } from "../api/hooks";
import { NotificationCenter } from "./NotificationCenter";

export function TopBar({
  onOpenPalette,
  onToggleSidebar,
}: {
  onOpenPalette: () => void;
  onToggleSidebar: () => void;
}) {
  const { data } = useAlerts();
  const alertCount = data?.alerts.length ?? 0;
  const critical = data?.alerts.filter((a) => a.severity === "critical").length ?? 0;

  return (
    <header className="topbar">
      <div className="topbar__left">
        <button className="btn btn--ghost btn--sm" onClick={onToggleSidebar} aria-label="Afficher/masquer la navigation">
          ☰
        </button>
        <button className="topbar__search" onClick={onOpenPalette}>
          <span>Rechercher…</span>
          <kbd>Ctrl K</kbd>
        </button>
      </div>
      <div className="topbar__actions">
        {alertCount > 0 && (
          <span className={`status-badge ${critical > 0 ? "status-badge--offline" : "status-badge--warning"}`} aria-label={`${alertCount} alerte${alertCount > 1 ? "s" : ""}${critical > 0 ? `, dont ${critical} critique${critical > 1 ? "s" : ""}` : ""}`}>
            <span className="status-badge__dot" />
            {alertCount} alerte{alertCount > 1 ? "s" : ""}
          </span>
        )}
        <NotificationCenter />
      </div>
    </header>
  );
}
