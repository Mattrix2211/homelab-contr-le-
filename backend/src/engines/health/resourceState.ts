// Presented state of a resource. Pure and exhaustive: every combination of (status, reason, expected, freshness) maps to ONE state,
// and "operational" is only ever produced from an online status with fresh data. Missing / failing / unconfirmed data is never "fine".
import type { ReasonCode, ResourceState, Status } from "../../types.js";

export interface StateInput {
  status: Status;
  reasonCode?: ReasonCode;
  reason?: string;
  expectedStopped?: boolean;   // voluntary stop or maintenance window
  maintenance?: boolean;
  dataAgeMs?: number;          // age of the data behind an online status
  staleAfterMs?: number;
}
export interface StateOut { state: ResourceState; stateReason?: string }

export const STALE_AFTER_MS = 120_000;

export function deriveState(i: StateInput): StateOut {
  const stale = i.staleAfterMs ?? STALE_AFTER_MS;
  if (i.expectedStopped && i.status !== "online") return { state: "stopped", stateReason: i.maintenance ? "Maintenance en cours" : "Arrêt volontaire" };
  switch (i.status) {
    case "online":
      if (i.dataAgeMs !== undefined && i.dataAgeMs > stale) return { state: "stale", stateReason: `Dernière donnée il y a ${Math.round(i.dataAgeMs / 1000)} s` };
      return { state: "operational", stateReason: i.expectedStopped ? "En ligne alors qu'il est marqué arrêté" : undefined };
    case "degraded":
    case "warning":
      return { state: "degraded", stateReason: i.reason };
    case "offline":
      return { state: "down", stateReason: i.reason };
    default: // unknown
      if (i.reasonCode === "not_configured") return { state: "not_configured", stateReason: i.reason };
      if (i.reasonCode === "unreachable") return { state: "unavailable", stateReason: i.reason };
      return { state: "unknown", stateReason: i.reason };
  }
}

// Only these states may be counted as "healthy"; everything else needs attention or explanation.
export const isHealthy = (s: ResourceState | undefined) => s === "operational";
// States that must raise an incident. "stopped" (voluntary) and "not_configured" are deliberate, "unknown" needs confirmation first.
export const raisesIncident = (s: ResourceState | undefined) => s === "down" || s === "degraded";
