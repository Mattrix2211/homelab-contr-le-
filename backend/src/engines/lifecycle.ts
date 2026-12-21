// B3-05e lot 3 — life cycle of an inventory resource. Derived, never destructive: nothing here deletes or edits business data.
export type Lifecycle = "discovered" | "proposed" | "confirmed" | "active" | "voluntary_stop" | "temporarily_absent" | "obsolete" | "archived";
export const LIFECYCLE_LABEL: Record<Lifecycle, string> = { discovered: "Découverte", proposed: "Proposée", confirmed: "Confirmée", active: "Active", voluntary_stop: "Arrêt volontaire", temporarily_absent: "Absente temporairement", obsolete: "Obsolète", archived: "Archivée" };
export interface LifeInput { review: string; source: string; expected: string; absentSince: string | null; firstSeenAt: string; lastSeenAt: string | null }
export const DEFAULT_OBSOLETE_AFTER_HOURS = 72, NEW_WINDOW_MS = 24 * 3_600_000;

export function lifecycleOf(n: LifeInput, now = Date.now(), obsoleteAfterMs = DEFAULT_OBSOLETE_AFTER_HOURS * 3_600_000): Lifecycle {
  if (n.review === "archived" || n.review === "hidden") return "archived";
  if (n.absentSince) { const age = now - Date.parse(n.absentSince); if (Number.isFinite(age)) return age >= obsoleteAfterMs ? "obsolete" : "temporarily_absent"; }
  if (n.review === "proposed") return now - Date.parse(n.firstSeenAt) < NEW_WINDOW_MS ? "discovered" : "proposed";
  if (n.expected === "stopped") return "voluntary_stop";
  return n.source === "discovered" && !n.lastSeenAt ? "confirmed" : "active";
}

/** "24d04b3ddbec_name" is how Docker Compose names a container while it is being recreated: it is the SAME resource as "name" */
export const recreationBase = (name: string): string | null => { const m = /^[0-9a-f]{12}_(.+)$/i.exec(name); return m ? m[1] : null; };

/** duplicate suspects among live resources: same Compose service (or same canonical name) on the same parent. Only a SUGGESTION: nothing is merged here. */
export interface DupInput { id: string; name: string; parentId: string | null; kind: string; composeService?: string; image?: string; review: string }
export function duplicateGroups(nodes: DupInput[]): { reason: string; ids: string[] }[] {
  const groups = new Map<string, { reason: string; ids: string[] }>();
  const add = (key: string, reason: string, id: string) => { const g = groups.get(key) ?? { reason, ids: [] }; g.ids.push(id); groups.set(key, g); };
  for (const n of nodes) {
    if (n.review === "archived" || n.review === "hidden" || n.kind !== "container") continue;
    const base = (recreationBase(n.name) ?? n.name).toLowerCase();
    add(`name\u0000${n.parentId}\u0000${base}`, "Même nom (recréation Compose)", n.id);
    if (n.composeService) add(`svc\u0000${n.parentId}\u0000${n.composeService.toLowerCase()}`, "Même service Compose", n.id);
  }
  return [...groups.values()].filter((g) => g.ids.length > 1).map((g) => ({ ...g, ids: [...new Set(g.ids)] })).filter((g) => g.ids.length > 1);
}
