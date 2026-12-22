import { plural } from "./plural";
import { duration } from "./incidentText";
const ago = (ms: number) => (ms < 90_000 ? `${Math.round(ms / 1000)} s` : duration(ms));
import type { ResourceState, Status } from "../api/types";

// Overall technical health shown by the Cockpit. Hard rule: "all good" is only ever returned when there is at least one
// resource, every one of them is online, nothing is stale and there is no alert. Missing, unauthorised or unknown data is
// never rendered as a normal state.
export type OverallKind =
  | "healthy"        // all resources online, no alert, fresh data
  | "attention"      // critical alert or a resource down
  | "degraded"       // warning / degraded resource
  | "incomplete"     // some resources have unknown / unavailable state
  | "stale"          // data older than the freshness window
  | "error"          // the collection API itself failed: unknown, never "empty"
  | "unverified"     // everything is online but the freshness of some measures cannot be verified: never "fully confirmed"
  | "unauthorized"   // restricted technical scope with nothing granted
  | "empty";         // nothing configured / reported

export interface OverallHealth {
  kind: OverallKind;
  status: Status;
  label: string;
  reason: string | null; // always visible when not healthy
  note?: string;         // information that does not change the verdict (e.g. voluntarily stopped resources)
}

export interface HealthInput {
  hosts: { status: Status; state?: ResourceState; confirmed?: boolean }[];
  services: { status: Status; state?: ResourceState; confirmed?: boolean }[];
  criticalAlerts: number;
  warnings: number;
  fetchError?: boolean;          // hosts/services/containers request failed
  restrictedScope: boolean;      // user.techScope === "restricted" (not a full technical user)
  generatedAt?: string | null;   // when the snapshot was collected
  now?: number;
  staleAfterMs?: number;
}

export function overallHealth(i: HealthInput): OverallHealth {
  if (i.fetchError) {
    return { kind: "error", status: "unknown", label: "COLLECTE EN ERREUR", reason: "Les données n’ont pas pu être récupérées auprès du serveur : l’état réel est inconnu." };
  }
  const all = [...i.hosts, ...i.services];
  const now = i.now ?? Date.now();
  const staleAfter = i.staleAfterMs ?? 90_000;
  if (all.length === 0) {
    return i.restrictedScope
      ? { kind: "unauthorized", status: "unknown", label: "ACCÈS NON ACCORDÉ", reason: "Aucune machine ni aucun service ne vous est accordé : demandez un accès à un administrateur." }
      : { kind: "empty", status: "unknown", label: "AUCUNE DONNÉE", reason: "Aucune machine ni aucun service n'est remonté : vérifiez les intégrations dans Administration." };
  }
  if (i.generatedAt) {
    const age = now - new Date(i.generatedAt).getTime();
    if (Number.isFinite(age) && age > staleAfter) {
      return { kind: "stale", status: "unknown", label: "DONNÉES ANCIENNES", reason: `Dernière collecte il y a ${ago(age)}.` };
    }
  }
  // Effective state: the server's presented state when available, else derived from the status (older servers).
  const st = (r: { status: Status; state?: ResourceState }): ResourceState =>
    r.state ?? (r.status === "online" ? "operational" : r.status === "offline" ? "down" : r.status === "unknown" ? "unknown" : "degraded");
  const stopped = all.filter((r) => st(r) === "stopped").length;
  const maint = all.filter((r) => st(r) === "maintenance").length;
  const active = all.filter((r) => st(r) !== "stopped" && st(r) !== "maintenance");
  const note = [stopped > 0 ? plural(stopped, "élément arrêté volontairement", "éléments arrêtés volontairement") : "", maint > 0 ? `${maint} en maintenance` : ""].filter(Boolean).join(" · ") || undefined;
  if (active.length === 0) {
    return { kind: "incomplete", status: "unknown", label: "DONNÉES INCOMPLÈTES", reason: "Tous les éléments sont arrêtés volontairement : aucun état en direct.", note };
  }
  const down = active.filter((r) => st(r) === "down").length;
  if (i.criticalAlerts > 0 || down > 0) {
    return { kind: "attention", status: "offline", label: "ATTENTION REQUISE", reason: down > 0 ? `${plural(down, "élément en panne", "éléments en panne")}.` : `${plural(i.criticalAlerts, "alerte critique", "alertes critiques")}.`, note };
  }
  const degraded = active.filter((r) => st(r) === "degraded").length;
  if (i.warnings > 0 || degraded > 0) {
    return { kind: "degraded", status: "warning", label: "DÉGRADÉ", reason: degraded > 0 ? `${plural(degraded, "élément dégradé", "éléments dégradés")}.` : `${plural(i.warnings, "avertissement", "avertissements")}.`, note };
  }
  const unknown = active.filter((r) => ["unknown", "unavailable", "not_configured", "stale"].includes(st(r))).length;
  if (unknown > 0) {
    return { kind: "incomplete", status: "unknown", label: "DONNÉES INCOMPLÈTES", reason: `${unknown} sur ${active.length} sans état fiable (non configuré, indisponible, inconnu ou ancien).`, note };
  }
  const unconfirmed = active.filter((r) => (r as { confirmed?: boolean }).confirmed === false).length;
  if (unconfirmed > 0) {
    return { kind: "unverified", status: "warning", label: "EN LIGNE · NON CONFIRMÉ", reason: `${plural(unconfirmed, "élément en ligne dont", "éléments en ligne dont")} la fraîcheur des mesures n'est pas vérifiable (la source ne donne pas l'heure de l'échantillon).`, note };
  }
  return { kind: "healthy", status: "online", label: "TOUT VA BIEN", reason: null, note };
}
