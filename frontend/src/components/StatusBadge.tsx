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
  operational: "En ligne", degraded: "Dégradé", down: "Hors ligne", stopped: "Arrêt volontaire", maintenance: "Maintenance",
  unavailable: "Indisponible", unknown: "Inconnu", not_configured: "Non configuré", stale: "Données anciennes",
};
const STATE_TONE: Record<ResourceState, Status> = {
  operational: "online", degraded: "degraded", down: "offline", stopped: "unknown", maintenance: "unknown", unavailable: "warning", unknown: "unknown", not_configured: "unknown", stale: "warning",
};
export const stateLabel = (s: ResourceState) => STATE_LABELS[s];
// `confirmed === false`: online, but the freshness of the measures cannot be verified. An expected-running resource that is down or
// unavailable is flagged "inattendu", to tell it from a planned stop or a maintenance.
export function StateBadge({ state, status, confirmed, expected }: { state?: ResourceState; status: Status; confirmed?: boolean; expected?: "running" | "stopped" }) {
  if (!state) return <StatusBadge status={status} />;
  let label = STATE_LABELS[state];
  if (state === "operational" && confirmed === false) label = "En ligne · non confirmé";
  if ((state === "down" || state === "unavailable") && expected === "running") label += " · inattendu";
  return <StatusBadge status={state === "operational" && confirmed === false ? "warning" : STATE_TONE[state]} label={label} />;
}
