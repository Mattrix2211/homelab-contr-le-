import type { Status } from "../api/types";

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
  | "unauthorized"   // restricted technical scope with nothing granted
  | "empty";         // nothing configured / reported

export interface OverallHealth {
  kind: OverallKind;
  status: Status;
  label: string;
  reason: string | null; // always visible when not healthy
}

export interface HealthInput {
  hosts: { status: Status }[];
  services: { status: Status }[];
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
      return { kind: "stale", status: "unknown", label: "DONNÉES ANCIENNES", reason: `Dernière collecte il y a ${Math.round(age / 1000)} s.` };
    }
  }
  const down = all.filter((r) => r.status === "offline").length;
  if (i.criticalAlerts > 0 || down > 0) {
    return { kind: "attention", status: "offline", label: "ATTENTION REQUISE", reason: down > 0 ? `${down} élément(s) en panne.` : `${i.criticalAlerts} alerte(s) critique(s).` };
  }
  const degraded = all.filter((r) => r.status === "degraded" || r.status === "warning").length;
  if (i.warnings > 0 || degraded > 0) {
    return { kind: "degraded", status: "warning", label: "DÉGRADÉ", reason: degraded > 0 ? `${degraded} élément(s) dégradé(s).` : `${i.warnings} avertissement(s).` };
  }
  const unknown = all.filter((r) => r.status === "unknown").length;
  if (unknown > 0) {
    return { kind: "incomplete", status: "unknown", label: "DONNÉES INCOMPLÈTES", reason: `${unknown} sur ${all.length} sans état connu (intégration non configurée, indisponible ou non remontée).` };
  }
  return { kind: "healthy", status: "online", label: "TOUT VA BIEN", reason: null };
}
