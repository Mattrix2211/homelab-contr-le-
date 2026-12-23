// Wording of incidents (B3-05c). A cause is a hypothesis until the suspected root was itself measured down: the sentence says which.
import type { Incident } from "../api/types";

export function duration(ms: number): string {
  const m = Math.max(0, Math.round(ms / 60_000));
  if (m < 1) return "moins d’une minute"; if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60); return h < 48 ? `${h} h ${String(m % 60).padStart(2, "0")}` : h % 24 === 0 ? `${h / 24} j` : `${Math.floor(h / 24)} j ${h % 24} h`;
}
export const KIND_LABEL: Record<Incident["kind"], string> = { outage: "Panne", "common-dependency": "Dépendance commune", "probe-disagreement": "Sondes en désaccord" };
export const STATUS_LABEL: Record<Incident["status"], string> = { open: "Ouvert", acknowledged: "Pris en compte", resolved: "Rétabli" };
export const incidentTitle = (i: Pick<Incident, "kind" | "rootName" | "members">) =>
  i.kind === "probe-disagreement" ? `Sondes en désaccord : ${i.rootName ?? "ressource"}` : i.kind === "common-dependency" ? `Dépendance commune : ${i.rootName ?? "—"}` : `${i.rootName ?? "Ressource"} en panne`;
/** "Cause confirmée" is never used: either the root was measured down ("mesure directe") or it is a hypothesis. */
export const causeBadge = (i: Pick<Incident, "rootConfirmed" | "kind">) => (i.kind === "probe-disagreement" ? "Hypothèse" : i.rootConfirmed ? "Cause probable · mesure directe" : "Hypothèse · non confirmée");
export const TIMELINE_LABEL: Record<string, string> = { opened: "Ouverture", member_added: "Ressource touchée", member_recovered: "Ressource rétablie", acknowledged: "Pris en compte", resolved: "Rétabli", notified: "Notification", cause_changed: "Cause réévaluée" };
export const VANTAGE_LABEL = { internal: "Vue interne", independent: "Vue indépendante" } as const;
export const PROBE_LABEL: Record<string, string> = { up: "En ligne", down: "En panne", pending: "En attente", maintenance: "Maintenance" };
