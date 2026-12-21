// B3-05e v2: merging two resources, with a preview of every consequence, refusal when the identity is ambiguous, a journal and an undo.
// Doctrine: a merge never widens anyone's rights (grants stay on the hidden duplicate and are not copied) and never removes a protection (it is carried to the survivor).
import { randomUUID } from "node:crypto";
import { db } from "../db/client.js";
import { getNode } from "./infra.js";
import { recreationBase } from "./lifecycle.js";

export interface ImpactLine { key: "histories" | "dependencies" | "children" | "permissions" | "protections" | "prometheus" | "probes" | "incidents" | "widgets"; label: string; count: number | null; detail: string }
export interface MergePlan { ok: boolean; blockers: string[]; risks: string[]; impact: ImpactLine[] }

const namesOf = (n: { meta: Record<string, any>; name: string }): string[] => [...new Set([n.name, ...((n.meta.containerNames as string[] | undefined) ?? [])])];
const baseName = (s: string) => (recreationBase(s) ?? s).toLowerCase();

export function mergePlan(dupId: string, intoId: string): MergePlan {
  const dup = getNode(dupId), into = getNode(intoId); const blockers: string[] = [], risks: string[] = [];
  if (!dup || !into) return { ok: false, blockers: ["Ressource introuvable."], risks, impact: [] };
  if (dupId === intoId) blockers.push("Une ressource ne peut pas être fusionnée avec elle-même.");
  if (dup.review === "hidden" && dup.duplicateOf) blockers.push("Cette ressource est déjà fusionnée dans une autre.");
  if (into.review === "hidden" || into.review === "archived") blockers.push("La ressource à conserver est masquée ou archivée.");
  if (dup.type !== into.type || dup.kind !== into.kind) blockers.push("Les deux ressources ne sont pas de même nature : fusion refusée.");
  if (dup.kind === "container") {
    const h1 = dup.meta.hostId, h2 = into.meta.hostId;
    if (h1 && h2 && h1 !== h2) blockers.push("Les deux conteneurs sont sur des hôtes Docker différents.");
    const sameSvc = !!dup.meta.composeService && dup.meta.composeService === into.meta.composeService;
    const sameName = baseName(dup.name) === baseName(into.name);
    if (!sameSvc && !sameName) blockers.push("Identité différente : ni même service Compose, ni même nom (hors préfixe de recréation). Aucune fusion sur une simple ressemblance.");
    if (dup.meta.stack && into.meta.stack && dup.meta.stack !== into.meta.stack) blockers.push("Les deux conteneurs appartiennent à des projets Compose différents.");
    if (!dup.absentSince && !into.absentSince && dup.review !== "proposed" && into.review !== "proposed") risks.push("Les deux conteneurs sont présents et confirmés : ce peuvent être deux instances distinctes.");
  }
  if (!dup.absentSince && !into.absentSince && dup.source === "discovered" && into.source === "discovered" && dup.kind === "container") risks.push("Les deux conteneurs figurent dans la dernière collecte : vérifier qu’il ne s’agit pas de deux instances réelles.");
  const grants = db.prepare("SELECT COUNT(*) n FROM resource_grants WHERE resource_id = ?").get(dupId) as { n: number };
  const edges = db.prepare("SELECT COUNT(*) n FROM infra_edges WHERE from_id = ? OR to_id = ?").get(dupId, dupId) as { n: number };
  const kids = db.prepare("SELECT COUNT(*) n FROM infra_nodes WHERE parent_id = ?").get(dupId) as { n: number };
  const prom = db.prepare("SELECT instance FROM prom_target_map WHERE resource_id = ?").get(dupId) as { instance: string } | undefined;
  const promInto = db.prepare("SELECT instance FROM prom_target_map WHERE resource_id = ?").get(intoId) as { instance: string } | undefined;
  const incidents = (db.prepare("SELECT COUNT(*) n FROM incidents WHERE root_node_id = ? AND status != 'resolved'").get(dupId) as { n: number }).n;
  const prot = db.prepare(`SELECT COUNT(*) n FROM protected_resources WHERE kind = 'container' AND lower(ref) IN (${namesOf(dup).map(() => "lower(?)").join(",") || "''"})`).get(...namesOf(dup)) as { n: number };
  if (grants.n > 0) risks.push(`${grants.n} accès accordé(s) sur la ressource fusionnée ne sont pas transférés : aucun droit n’est élargi.`);
  const impact: ImpactLine[] = [
    { key: "histories", label: "Historiques", count: null, detail: "Les mesures restent dans Prometheus ; la ressource conservée garde sa propre courbe, celle de l’ancienne reste consultable dans l’historique des événements." },
    { key: "dependencies", label: "Dépendances", count: edges.n, detail: edges.n ? `${edges.n} relation(s) reportée(s) sur la ressource conservée (les doublons de relation sont ignorés).` : "Aucune relation." },
    { key: "children", label: "Éléments hébergés", count: kids.n, detail: kids.n ? `${kids.n} élément(s) rattaché(s) à la ressource conservée.` : "Aucun élément hébergé." },
    { key: "permissions", label: "Permissions", count: grants.n, detail: grants.n ? "Les accès restent sur la fiche masquée et ne sont PAS copiés : personne n’obtient de droit supplémentaire." : "Aucun accès individuel concerné." },
    { key: "protections", label: "Protections", count: prot.n, detail: prot.n ? "La protection est reportée sur la ressource conservée ; aucune protection n’est retirée." : "Les protections obligatoires sont recalculées d’après l’identité (image, service, nom) et ne dépendent pas de la fiche." },
    { key: "prometheus", label: "Association Prometheus", count: prom ? 1 : 0, detail: prom ? (promInto ? "La ressource conservée a déjà une association : celle de la fiche fusionnée est mise de côté." : `L’association (${prom.instance}) est reportée sur la ressource conservée.`) : "Aucune association confirmée sur la fiche fusionnée." },
    { key: "probes", label: "Sondes Uptime Kuma", count: null, detail: "Les sondes sont reliées par leur nom : elles ne sont pas modifiées par la fusion." },
    { key: "incidents", label: "Incidents ouverts", count: incidents, detail: incidents ? `${incidents} incident(s) ouvert(s) passent sur la ressource conservée.` : "Aucun incident ouvert concerné." },
    { key: "widgets", label: "Widgets", count: 0, detail: "Aucun widget n’est rattaché à une ressource précise." },
  ];
  return { ok: blockers.length === 0, blockers, risks, impact };
}

export function mergeNodes(dupId: string, intoId: string, by: string, acknowledge = false): { error?: string; mergeId?: string; plan?: MergePlan } {
  const plan = mergePlan(dupId, intoId);
  if (!getNode(dupId) || !getNode(intoId)) return { error: "not_found", plan };
  if (dupId === intoId) return { error: "self_merge", plan };
  if (!plan.ok) return { error: "merge_refused", plan };
  if (plan.risks.length && !acknowledge) return { error: "acknowledge_required", plan };
  const dup = getNode(dupId)!, into = getNode(intoId)!; const mergeId = randomUUID();
  db.transaction(() => {
    const dupEdges = db.prepare("SELECT * FROM infra_edges WHERE from_id = ? OR to_id = ?").all(dupId, dupId) as { id: string; from_id: string; to_id: string; kind: string }[];
    const kids = (db.prepare("SELECT id FROM infra_nodes WHERE parent_id = ?").all(dupId) as { id: string }[]).map((r) => r.id);
    const createdEdges: string[] = [];
    for (const e of dupEdges) {
      const from = e.from_id === dupId ? intoId : e.from_id, to = e.to_id === dupId ? intoId : e.to_id; if (from === to) continue;
      const id = randomUUID(); if (db.prepare("INSERT OR IGNORE INTO infra_edges (id, from_id, to_id, kind) VALUES (?, ?, ?, ?)").run(id, from, to, e.kind).changes) createdEdges.push(id);
    }
    db.prepare("DELETE FROM infra_edges WHERE from_id = ? OR to_id = ?").run(dupId, dupId);
    db.prepare("UPDATE infra_nodes SET parent_id = ? WHERE parent_id = ?").run(intoId, dupId);
    const prom = db.prepare("SELECT * FROM prom_target_map WHERE resource_id = ?").get(dupId) as { resource_id: string; instance: string; created_by: string } | undefined;
    let promMoved = false;
    if (prom && !db.prepare("SELECT 1 FROM prom_target_map WHERE resource_id = ?").get(intoId)) { db.prepare("UPDATE prom_target_map SET resource_id = ? WHERE resource_id = ?").run(intoId, dupId); promMoved = true; }
    const incidents = (db.prepare("SELECT id FROM incidents WHERE root_node_id = ? AND status != 'resolved'").all(dupId) as { id: string }[]).map((r) => r.id);
    for (const i of incidents) db.prepare("UPDATE incidents SET root_node_id = ?, root_name = ? WHERE id = ?").run(intoId, into.name, i);
    // protections are carried, never dropped: a stored protection of the duplicate's container is also stored for the survivor's container
    const carried: string[] = [];
    const survivorName = (into.meta.containerNames as string[] | undefined)?.[0] ?? into.name;
    for (const n of namesOf(dup)) {
      const row = db.prepare("SELECT * FROM protected_resources WHERE kind = 'container' AND lower(ref) = lower(?)").get(n) as { reason: string; signature: string } | undefined;
      if (row && !db.prepare("SELECT 1 FROM protected_resources WHERE kind = 'container' AND lower(ref) = lower(?)").get(survivorName)) {
        const id = randomUUID(); db.prepare("INSERT INTO protected_resources (id, kind, ref, reason, created_by, signature) VALUES (?, 'container', ?, ?, ?, ?)").run(id, survivorName, `${row.reason} (reportée par fusion)`.trim(), by, row.signature); carried.push(id);
      }
    }
    db.prepare("UPDATE infra_nodes SET review = 'hidden', duplicate_of = ?, updated_at = datetime('now') WHERE id = ?").run(intoId, dupId);
    const snapshot = { dup: { review: dup.review, duplicateOf: dup.duplicateOf ?? null, parentId: dup.parentId ?? null }, kids, dupEdges, createdEdges, prom: promMoved ? prom : null, incidents: incidents.map((id) => ({ id, rootNodeId: dupId, rootName: dup.name })), carriedProtections: carried };
    db.prepare("INSERT INTO node_merges (id, dup_id, into_id, snapshot, created_by) VALUES (?, ?, ?, ?, ?)").run(mergeId, dupId, intoId, JSON.stringify(snapshot), by);
  })();
  return { mergeId, plan };
}

export function listMerges(limit = 50) {
  return (db.prepare("SELECT id, dup_id, into_id, created_by, created_at, undone_at FROM node_merges ORDER BY created_at DESC LIMIT ?").all(limit) as any[]).map((r) => ({
    id: r.id, dupId: r.dup_id, dupName: getNode(r.dup_id)?.name ?? r.dup_id, intoId: r.into_id, intoName: getNode(r.into_id)?.name ?? r.into_id, createdBy: r.created_by, createdAt: r.created_at, undoneAt: r.undone_at }));
}

export function undoMerge(mergeId: string, by: string): { error?: string } {
  const row = db.prepare("SELECT * FROM node_merges WHERE id = ?").get(mergeId) as { dup_id: string; into_id: string; snapshot: string; undone_at: string | null } | undefined;
  if (!row) return { error: "not_found" }; if (row.undone_at) return { error: "already_undone" };
  const s = JSON.parse(row.snapshot) as any;
  db.transaction(() => {
    for (const id of s.createdEdges as string[]) db.prepare("DELETE FROM infra_edges WHERE id = ?").run(id);
    for (const e of s.dupEdges as { id: string; from_id: string; to_id: string; kind: string }[]) db.prepare("INSERT OR IGNORE INTO infra_edges (id, from_id, to_id, kind) VALUES (?, ?, ?, ?)").run(e.id, e.from_id, e.to_id, e.kind);
    for (const k of s.kids as string[]) db.prepare("UPDATE infra_nodes SET parent_id = ? WHERE id = ? AND parent_id = ?").run(row.dup_id, k, row.into_id);
    if (s.prom) db.prepare("UPDATE prom_target_map SET resource_id = ? WHERE resource_id = ?").run(row.dup_id, row.into_id);
    for (const i of s.incidents as { id: string; rootNodeId: string; rootName: string }[]) db.prepare("UPDATE incidents SET root_node_id = ?, root_name = ? WHERE id = ?").run(i.rootNodeId, i.rootName, i.id);
    for (const p of s.carriedProtections as string[]) db.prepare("DELETE FROM protected_resources WHERE id = ?").run(p);
    db.prepare("UPDATE infra_nodes SET review = ?, duplicate_of = ?, updated_at = datetime('now') WHERE id = ?").run(s.dup.review, s.dup.duplicateOf, row.dup_id);
    db.prepare("UPDATE node_merges SET undone_at = datetime('now'), undone_by = ? WHERE id = ?").run(by, mergeId);
  })();
  return {};
}
