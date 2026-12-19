// Alerts for restricted accounts that hold the "alerts of my granted resources" permission (off by default).
// The global alert stream is never opened: the server rebuilds each alert from what the account may already see (the resource's own
// name) and its severity. The stored message is NEVER forwarded: an alert text can name other machines, integrations or causes
// ("Proxmox hors ligne : 12 conteneurs affectés"), which would reveal resources the account is not allowed to know about.
import { eventsRepo, grantsRepo } from "../db/repo.js";
import { canViewResourceAlerts, computeScope, type Principal, type SnapshotLike } from "./authz.js";

export interface NeutralAlert { id: string; category: "alert"; severity: "warning" | "critical"; source: string; message: string; created_at: string; resolved_at: string | null; active: number }

const RANK: Record<string, number> = { critical: 0, warning: 1, info: 2 };
/** Critical before warning, then newest first — used everywhere an alert list is shown. */
export const bySeverityThenDate = <T extends { severity: string; created_at: string }>(a: T, b: T) => (RANK[a.severity] ?? 3) - (RANK[b.severity] ?? 3) || b.created_at.localeCompare(a.created_at);

const severityText = (s: string) => (s === "critical" ? "état critique" : "avertissement");

function visibleNames(p: Principal, snap: SnapshotLike): Map<string, string> {
  const v = computeScope(grantsRepo.listForUser(p.id), snap); const out = new Map<string, string>();
  for (const h of snap.hosts) if (v.hosts.has(h.id) && !v.contextHosts.has(h.id)) out.set(`host:${h.id}`, h.name);
  for (const s of snap.services) if (v.services.has(s.id)) out.set(`service:${s.id}`, s.name);
  return out;
}

/** Neutral alerts (active ones, or the history) of the resources this account may see. [] when the permission is off. */
export function neutralAlertsFor(p: Principal, snap: SnapshotLike, opts: { history?: boolean; limit?: number } = {}): NeutralAlert[] {
  if (!canViewResourceAlerts(p)) return [];
  const names = visibleNames(p, snap);
  const rows = (opts.history ? eventsRepo.list(500) : eventsRepo.activeAlerts()) as any[];
  return rows
    .filter((r) => r.category === "alert" && (r.severity === "critical" || r.severity === "warning") && names.has(r.source))
    .map((r) => ({ id: r.id, category: "alert" as const, severity: r.severity, source: r.source, message: `${names.get(r.source)} : ${severityText(r.severity)}`, created_at: r.created_at, resolved_at: r.resolved_at ?? null, active: r.active ? 1 : 0 }))
    .sort(bySeverityThenDate).slice(0, opts.limit ?? 200);
}
