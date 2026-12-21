// B3-05e lot 6 — repeated events are shown ONCE, with a count and the first / last occurrence. Pure; nothing is deleted or merged in the database.
export interface EventRow { id: string; category: string; severity: string; source: string; message: string; active: number | boolean; created_at: string; resolved_at: string | null }
export interface EventGroup { key: string; category: string; severity: string; source: string; message: string; count: number; activeCount: number; firstAt: string; lastAt: string; lastResolvedAt: string | null; status: "active" | "resolved"; ids: string[] }
/** the variable parts (numbers, ids, durations) do not make two occurrences different events */
export const normaliseMessage = (m: string) => m.toLowerCase().replace(/\b[0-9a-f]{12,64}\b/g, "#").replace(/\d+([.,]\d+)?/g, "#").replace(/\s+/g, " ").trim();
const rank: Record<string, number> = { info: 0, warning: 1, critical: 2 };
export function groupEvents(rows: EventRow[]): EventGroup[] {
  const groups = new Map<string, EventGroup>();
  for (const r of rows) {
    const key = [r.category, r.source, normaliseMessage(r.message)].join("\u0000");
    const g = groups.get(key) ?? { key, category: r.category, severity: r.severity, source: r.source, message: r.message, count: 0, activeCount: 0, firstAt: r.created_at, lastAt: r.created_at, lastResolvedAt: null, status: "resolved" as const, ids: [] };
    g.count++; if (r.active) g.activeCount++; g.ids.push(r.id);
    if (r.created_at < g.firstAt) g.firstAt = r.created_at;
    if (r.created_at >= g.lastAt) { g.lastAt = r.created_at; g.message = r.message; }
    if ((rank[r.severity] ?? 0) > (rank[g.severity] ?? 0)) g.severity = r.severity;
    if (r.resolved_at && (!g.lastResolvedAt || r.resolved_at > g.lastResolvedAt)) g.lastResolvedAt = r.resolved_at;
    g.status = g.activeCount > 0 ? "active" : "resolved"; groups.set(key, g);
  }
  return [...groups.values()].sort((a, b) => (a.status === b.status ? 0 : a.status === "active" ? -1 : 1) || (rank[b.severity] ?? 0) - (rank[a.severity] ?? 0) || b.lastAt.localeCompare(a.lastAt));
}
