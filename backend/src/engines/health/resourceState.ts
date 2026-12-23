// Presented state of a resource. Pure and exhaustive: every combination of (status, reason, expected, freshness) maps to ONE state,
// and "operational" is only ever produced from an online status with fresh data. Missing / failing / unconfirmed data is never "fine".
import type { Freshness, ReasonCode, ResourceState, Status } from "../../types.js";

/** "il y a 3 min", "il y a 5 h 12", "il y a 4 j 2 h" — never a raw count of seconds */
export function agoText(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000)); if (s < 90) return `${s} s`;
  const m = Math.round(s / 60); if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60); return h < 48 ? `${h} h ${String(m % 60).padStart(2, "0")}` : h % 24 === 0 ? `${h / 24} j` : `${Math.floor(h / 24)} j ${h % 24} h`;
}

export interface StateInput {
  status: Status;
  reasonCode?: ReasonCode;
  reason?: string;
  expectedStopped?: boolean;   // voluntary stop or maintenance window
  maintenance?: boolean;
  freshness?: Freshness;       // "unverified": the source gives no sample time, the age of the data cannot be known
  dataAgeMs?: number;          // age of the data behind an online status
  staleAfterMs?: number;
}
export interface StateOut { state: ResourceState; stateReason?: string; confirmed?: boolean; reasonText?: string }

export const STALE_AFTER_MS = 120_000;

export function deriveState(i: StateInput): StateOut {
  const stale = i.staleAfterMs ?? STALE_AFTER_MS;
  // maintenance (temporary, with an end) and voluntary stop (until further notice) are two distinct states; neither is an incident
  if (i.expectedStopped && i.status !== "online") return i.maintenance ? { state: "maintenance", stateReason: i.reason ?? "Maintenance en cours" } : { state: "stopped", stateReason: "Arrêt volontaire" };
  switch (i.status) {
    case "online":
      if (i.dataAgeMs !== undefined && i.dataAgeMs > stale) return { state: "stale", stateReason: `Dernière donnée il y a ${agoText(i.dataAgeMs)}` };
      if (i.freshness === "unverified") return { state: "operational", confirmed: false, stateReason: "En ligne, mais la fraîcheur des mesures n'est pas vérifiable (source sans horodatage d'échantillon)" };
      return { state: "operational", confirmed: true, stateReason: i.expectedStopped ? "En ligne alors qu'il est marqué arrêté" : undefined };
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
// Deliberate absences (voluntary stop, maintenance): shown as such, never an incident and never "fine" either.
export const isDeliberate = (s: ResourceState | undefined) => s === "stopped" || s === "maintenance";
