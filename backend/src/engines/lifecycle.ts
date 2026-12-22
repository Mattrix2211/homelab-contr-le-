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

/** A STOPPED container that a running one has taken over (docker rename + run, Compose recreation, image update): its old incarnation.
 *  It is shown and kept, but it is not a failure and not an "expected to run" resource — otherwise every update flips the counters to 15/16
 *  and raises a false alert until somebody removes the leftover. Identity comes from the engine’s own facts, NEVER from a name suffix alone:
 *   1. same Compose project + service (stable labels), except between two numbered replicas (`-1` / `-2`), where a stopped replica IS a failure;
 *   2. same image reference, created BEFORE the running one, whose name is the running name plus a rename suffix (`adguardhome` ← `adguardhome-old`).
 *  A running "frigate-old-old" with no sibling is therefore untouched, and a stopped "frigate-old" is only a predecessor if "frigate" runs. */
export interface PredInput { name: string; image: string; state: string; stack?: string; composeService?: string; createdAt: string }
const RENAME_SUFFIX = /[-_.](old|bak|backup|prev|previous|ancien|\d{6,})$/i;
const REPLICA = /-\d+$/;
export function predecessorsOf<T extends PredInput>(cs: T[]): Map<string, string> {
  const out = new Map<string, string>();
  const running = cs.filter((c) => c.state === "running");
  for (const c of cs) {
    if (c.state === "running" || c.state === "restarting" || c.state === "paused") continue;
    const t = Date.parse(c.createdAt);
    let by: T | undefined;
    if (c.stack && c.composeService) by = running.find((r) => r.stack === c.stack && r.composeService === c.composeService && r.name !== c.name && !(REPLICA.test(c.name) && REPLICA.test(r.name)) && Date.parse(r.createdAt) > t);
    if (!by && RENAME_SUFFIX.test(c.name)) { const base = c.name.replace(RENAME_SUFFIX, "").toLowerCase(); by = running.find((r) => r.name.toLowerCase() === base && r.image === c.image && Date.parse(r.createdAt) > t); }
    if (by) out.set(c.name, by.name);
  }
  return out;
}

/** ONE rule to say "this container is the one a resource is configured with": exact name, or the configured fragment contained in the container name
 *  (Compose and renamed containers: "frigate" ↔ "frigate-old-old"). Used by the live monitoring AND by discovery, so that a resource is never "absent" in the
 *  inventory while its service answers "online" on the Cockpit. */
export const containerMatches = (containerName: string, configured: string): boolean => {
  const c = (recreationBase(containerName) ?? containerName).toLowerCase(), n = configured.toLowerCase().replace(/^[0-9a-f]{12}_/, "");
  return !!n && (c === n || c.includes(n));
};
