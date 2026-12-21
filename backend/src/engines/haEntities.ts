// B3-05e lot 7 — what "1 435 entities unavailable" really means. Pure classification + grouping; nothing is deleted or changed in Home Assistant.
//
// Definitions (the API only shows what exists in the state machine):
//  - indisponible : state "unavailable" — the integration or the device does not answer.
//  - inconnu      : state "unknown" — no value received yet. NOT a certain failure (a sensor that reports only on change stays unknown).
//  - orpheline    : "unavailable" AND attributes.restored = true — restored from the registry, but no integration provides it (removed device / integration not loaded).
//  - désactivée   : a disabled entity has NO state at all: it is not visible through the REST API (counted as "non observable", never invented).
//  - inutilisée   : whether an entity is used by an automation, dashboard or script is not exposed by the REST API: "non déterminable".
export type Kind = "unavailable" | "unknown" | "orphan";
export interface EntityRow { entityId: string; state: string; area: string; device: string; deviceId: string; restored: boolean }
export interface Group { key: string; label: string; total: number; unavailable: number; unknown: number; orphan: number; share: number | null }
export const KIND_LABEL: Record<Kind, string> = { unavailable: "Indisponible", unknown: "Inconnue (pas forcément une panne)", orphan: "Orpheline probable" };

export const kindOf = (e: EntityRow): Kind => (e.state === "unknown" ? "unknown" : e.restored ? "orphan" : "unavailable");
export const domainOf = (id: string) => id.split(".")[0] ?? "";

/** groups the problem entities by a key; `denominator` (all entities per key) gives the share when it is known, otherwise share = null (never guessed) */
export function groupBy(rows: EntityRow[], key: (e: EntityRow) => string, label: (k: string) => string, denominator?: Map<string, number>, top = 15): Group[] {
  const g = new Map<string, Group>();
  for (const e of rows) {
    const k = key(e) || "—"; const x = g.get(k) ?? { key: k, label: label(k), total: 0, unavailable: 0, unknown: 0, orphan: 0, share: null }; x.total++; x[kindOf(e)]++; g.set(k, x);
  }
  for (const x of g.values()) { const d = denominator?.get(x.key); x.share = d && d > 0 ? x.total / d : null; }
  return [...g.values()].sort((a, b) => b.total - a.total || a.label.localeCompare(b.label, "fr")).slice(0, top);
}

export interface Cause { id: string; label: string; count: number; certainty: "certaine" | "probable" | "possible" }
/** main causes, each with the honest degree of certainty */
export function causes(rows: EntityRow[], integrationOf: Map<string, string>, perIntegrationTotal: Map<string, number>): Cause[] {
  const out: Cause[] = [];
  const orphan = rows.filter((e) => kindOf(e) === "orphan").length; if (orphan) out.push({ id: "orphan", label: "Entités restaurées sans intégration active (appareil ou intégration retiré)", count: orphan, certainty: "probable" });
  const perInt = new Map<string, number>(); for (const e of rows) if (kindOf(e) === "unavailable") { const i = integrationOf.get(e.entityId); if (i) perInt.set(i, (perInt.get(i) ?? 0) + 1); }
  let offline = 0; for (const [i, n] of perInt) { const t = perIntegrationTotal.get(i) ?? 0; if (t >= 5 && n / t >= 0.9) offline += n; }
  if (offline) out.push({ id: "integration_offline", label: "Intégration entièrement hors ligne (90 % ou plus de ses entités indisponibles)", count: offline, certainty: "probable" });
  const byDevice = new Map<string, EntityRow[]>(); for (const e of rows) if (e.deviceId) byDevice.set(e.deviceId, [...(byDevice.get(e.deviceId) ?? []), e]);
  const deviceDown = [...byDevice.values()].filter((l) => l.length >= 2 && l.every((e) => kindOf(e) === "unavailable")); const dn = deviceDown.reduce((s, l) => s + l.length, 0);
  if (dn) out.push({ id: "device_down", label: "Appareil injoignable (toutes ses entités indisponibles : alimentation, batterie ou radio)", count: dn, certainty: "possible" });
  const unknown = rows.filter((e) => kindOf(e) === "unknown").length; if (unknown) out.push({ id: "no_value", label: "Aucune valeur reçue pour l’instant (état inconnu, pas une panne démontrée)", count: unknown, certainty: "possible" });
  return out.sort((a, b) => b.count - a.count);
}
