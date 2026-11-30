import type { ResourceState, Status } from "../api/types";

const LABELS: Record<Status, string> = {
  online: "En ligne",
  degraded: "Dégradé",
  warning: "Alerte",
  offline: "Hors ligne",
  unknown: "Inconnu",
};

export function StatusBadge({ status, label }: { status: Status; label?: string }) {
  return (
    <span className={`status-badge status-badge--${status}`}>
      <span className="status-badge__dot" />
      {label ?? LABELS[status]}
    </span>
  );
}

// Presented state of a resource (server-computed): one label and one tone per state. Only "operational" is green.
const STATE_LABELS: Record<ResourceState, string> = {
  operational: "En ligne", degraded: "Dégradé", down: "Hors ligne", stopped: "Arrêt volontaire",
  unavailable: "Indisponible", unknown: "Inconnu", not_configured: "Non configuré", stale: "Données anciennes",
};
const STATE_TONE: Record<ResourceState, Status> = {
  operational: "online", degraded: "degraded", down: "offline", stopped: "unknown", unavailable: "warning", unknown: "unknown", not_configured: "unknown", stale: "warning",
};
export const stateLabel = (s: ResourceState) => STATE_LABELS[s];
export function StateBadge({ state, status }: { state?: ResourceState; status: Status }) {
  if (!state) return <StatusBadge status={status} />;
  return <StatusBadge status={STATE_TONE[state]} label={STATE_LABELS[state]} />;
}
