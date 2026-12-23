// Incident engine (B3-05c): runs once per monitoring tick, turns the live topology + external probes into grouped incidents (rules in incidentsCore),
// persists their life cycle (open → acknowledged → resolved), their members and their timeline, and sends ONE notification when an incident opens and
// ONE when it ends. The per-resource alerts of the monitoring engine stay (events) but do not notify again for what an incident already covers.
import { randomUUID } from "node:crypto";
import { db } from "../db/client.js";
import { listEdges, listNodes } from "./infra.js";
import { liveResolver } from "./infraLive.js";
import { computeCandidates, type Candidate, type NodeLike, type ProbeReading } from "./incidentsCore.js";
import { readAllKuma, kumaInstances } from "../integrations/uptimeKuma.js";
import { listGuests, proxmoxAvailable } from "../integrations/proxmox.js";
import { dispatchAlert } from "../integrations/notifications.js";
import { shared } from "./sharedCache.js";

export const RESOLVE_TICKS = 2;   // consecutive clean ticks before an incident is declared over (avoids flapping)
type Notifier = (input: { severity: "warning" | "critical"; source: string; message: string }) => number;
let notifier: Notifier = dispatchAlert;
export const setIncidentNotifier = (fn: Notifier) => { notifier = fn; };

export interface IncidentRow { id: string; key: string; kind: Candidate["kind"]; status: "open" | "acknowledged" | "resolved"; severity: "warning" | "critical"; root_node_id: string | null; root_name: string | null; root_confirmed: number; cause: string; impacted: string; opened_at: string; acknowledged_at: string | null; acknowledged_by: string | null; acknowledged_note: string | null; resolved_at: string | null; clean_ticks: number }
export interface MemberRow { incident_id: string; node_id: string; node_name: string; node_kind: string; first_down_at: string; recovered_at: string | null }

const iso = (ms: number) => new Date(ms).toISOString();
const timeline = (incidentId: string, at: string, kind: string, detail = "") => db.prepare("INSERT INTO incident_timeline (id, incident_id, at, kind, detail) VALUES (?, ?, ?, ?, ?)").run(randomUUID(), incidentId, at, kind, detail);

function notify(row: IncidentRow, phase: "opened" | "resolved", at: string, members: number) {
  const title = row.kind === "probe-disagreement" ? `Sondes en désaccord : ${row.root_name}` : row.kind === "common-dependency" ? `Dépendance commune : ${row.root_name}` : `Incident : ${row.root_name ?? "ressource"}`;
  const message = phase === "opened"
    ? `${title} — ${members} ressource${members > 1 ? "s" : ""} touchée${members > 1 ? "s" : ""}. ${row.root_confirmed ? "" : "Cause probable, non confirmée. "}${row.cause}`.trim()
    : `Rétabli : ${title} — durée ${humanDuration(Date.parse(at) - Date.parse(row.opened_at))}.`;
  const channels = notifier({ severity: row.severity, source: `incident:${row.id}`, message });
  timeline(row.id, at, "notified", `${phase === "opened" ? "ouverture" : "rétablissement"} : ${channels} canal${channels > 1 ? "aux" : ""}`);
}
export function humanDuration(ms: number): string {
  const m = Math.max(0, Math.round(ms / 60_000));
  if (m < 1) return "moins d’une minute"; if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60); return h < 48 ? `${h} h ${String(m % 60).padStart(2, "0")}` : h % 24 === 0 ? `${h / 24} j` : `${Math.floor(h / 24)} j ${h % 24} h`;
}

/** Applies one tick's candidates to the stored incidents. Pure with respect to its arguments apart from the database and the notifier. */
export function syncIncidents(cands: Candidate[], now = Date.now()): { opened: string[]; resolved: string[] } {
  const at = iso(now); const opened: string[] = [], resolved: string[] = [];
  const live = db.prepare("SELECT * FROM incidents WHERE status != 'resolved'").all() as IncidentRow[];
  const byKey = new Map(live.map((r) => [r.key, r]));
  const seen = new Set<string>();
  const tx = db.transaction(() => {
    for (const c of cands) {
      seen.add(c.key);
      let row = byKey.get(c.key);
      if (!row) {
        const id = randomUUID();
        db.prepare(`INSERT INTO incidents (id, key, kind, status, severity, root_node_id, root_name, root_confirmed, cause, impacted, opened_at) VALUES (?, ?, ?, 'open', ?, ?, ?, ?, ?, ?, ?)`)
          .run(id, c.key, c.kind, c.severity, c.rootId, c.rootName, c.rootConfirmed ? 1 : 0, c.cause, JSON.stringify(c.impacted ?? []), at);
        for (const m of c.members) db.prepare("INSERT INTO incident_members (incident_id, node_id, node_name, node_kind, first_down_at) VALUES (?, ?, ?, ?, ?)").run(id, m.id, m.name, m.kind, at);
        timeline(id, at, "opened", c.cause);
        row = db.prepare("SELECT * FROM incidents WHERE id = ?").get(id) as IncidentRow; opened.push(id);
        notify(row, "opened", at, c.members.length);
        continue;
      }
      const cur = db.prepare("SELECT * FROM incident_members WHERE incident_id = ? AND recovered_at IS NULL").all(row.id) as MemberRow[];
      const curIds = new Set(cur.map((m) => m.node_id)), want = new Set(c.members.map((m) => m.id));
      for (const m of c.members) if (!curIds.has(m.id)) { db.prepare("INSERT INTO incident_members (incident_id, node_id, node_name, node_kind, first_down_at) VALUES (?, ?, ?, ?, ?)").run(row.id, m.id, m.name, m.kind, at); timeline(row.id, at, "member_added", `${m.name} rejoint l’incident`); }
      for (const m of cur) if (!want.has(m.node_id)) { db.prepare("UPDATE incident_members SET recovered_at = ? WHERE incident_id = ? AND node_id = ? AND first_down_at = ?").run(at, row.id, m.node_id, m.first_down_at); timeline(row.id, at, "member_recovered", `${m.node_name} est rétabli`); }
      if (row.root_node_id !== c.rootId || row.root_confirmed !== (c.rootConfirmed ? 1 : 0) || row.severity !== c.severity || row.cause !== c.cause) {
        if (row.root_confirmed !== (c.rootConfirmed ? 1 : 0) || row.root_node_id !== c.rootId) timeline(row.id, at, "cause_changed", c.cause);
        db.prepare("UPDATE incidents SET root_node_id = ?, root_name = ?, root_confirmed = ?, severity = ?, cause = ? WHERE id = ?").run(c.rootId, c.rootName, c.rootConfirmed ? 1 : 0, c.severity, c.cause, row.id);
      }
      db.prepare("UPDATE incidents SET clean_ticks = 0, impacted = ? WHERE id = ?").run(JSON.stringify(c.impacted ?? []), row.id);
    }
    for (const row of live) {
      if (seen.has(row.key)) continue;
      const n = row.clean_ticks + 1;
      if (n < RESOLVE_TICKS) { db.prepare("UPDATE incidents SET clean_ticks = ? WHERE id = ?").run(n, row.id); continue; }
      db.prepare("UPDATE incident_members SET recovered_at = ? WHERE incident_id = ? AND recovered_at IS NULL").run(at, row.id);
      db.prepare("UPDATE incidents SET status = 'resolved', resolved_at = ?, clean_ticks = ? WHERE id = ?").run(at, n, row.id);
      timeline(row.id, at, "resolved", `rétabli après ${humanDuration(now - Date.parse(row.opened_at))}`);
      const members = (db.prepare("SELECT COUNT(*) AS n FROM incident_members WHERE incident_id = ?").get(row.id) as { n: number }).n;
      notify({ ...row, status: "resolved" }, "resolved", at, members); resolved.push(row.id);
    }
  });
  tx();
  return { opened, resolved };
}

export function acknowledge(id: string, userName: string, note: string | null, now = Date.now()): "ok" | "not_found" | "not_open" {
  const row = db.prepare("SELECT * FROM incidents WHERE id = ?").get(id) as IncidentRow | undefined;
  if (!row) return "not_found"; if (row.status !== "open") return "not_open";
  const at = iso(now);
  db.prepare("UPDATE incidents SET status = 'acknowledged', acknowledged_at = ?, acknowledged_by = ?, acknowledged_note = ? WHERE id = ?").run(at, userName, note, id);
  timeline(id, at, "acknowledged", `${userName}${note ? ` : ${note}` : ""}`);
  return "ok";
}

/** Nodes (ids) covered by an open or acknowledged incident: their own alerts do not notify again. */
export function coveredNodeIds(): Set<string> {
  const rows = db.prepare("SELECT DISTINCT m.node_id AS id FROM incident_members m JOIN incidents i ON i.id = m.incident_id WHERE i.status != 'resolved' AND m.recovered_at IS NULL").all() as { id: string }[];
  return new Set(rows.map((r) => r.id));
}
export function isCoveredAlertSource(source: string): boolean {
  const m = /^(?:host|service):(.+)$/.exec(source); if (!m) return false;
  return coveredNodeIds().has(m[1]);
}

// ---- probes: only verdict CHANGES are stored (availability history for the external views)
const lastProbe = new Map<string, string>();
let probeLoaded = false;
function recordProbeChanges(readings: { instance: { id: string }; available: boolean; monitors: { name: string; status: string }[] }[], now: number) {
  if (!probeLoaded) { for (const r of db.prepare("SELECT instance_id, monitor, status FROM probe_changes ORDER BY at").all() as { instance_id: string; monitor: string; status: string }[]) lastProbe.set(`${r.instance_id}\u0000${r.monitor}`, r.status); probeLoaded = true; }
  for (const r of readings) {
    if (!r.available) continue;   // an unreachable instance says nothing about its monitors: no change recorded
    for (const m of r.monitors) {
      const k = `${r.instance.id}\u0000${m.name}`;
      if (lastProbe.get(k) === m.status) continue;
      lastProbe.set(k, m.status);
      db.prepare("INSERT OR IGNORE INTO probe_changes (instance_id, monitor, at, status) VALUES (?, ?, ?, ?)").run(r.instance.id, m.name, iso(now), m.status);
    }
  }
}

type SnapLike = { hosts: any[]; services: any[]; containers: any[] };
/** One engine tick. Never throws: an incident engine failure must not stop monitoring. */
export async function incidentsTick(snap: SnapLike, now = Date.now()): Promise<void> {
  try {
    const nodes = listNodes();
    const gs = proxmoxAvailable() ? ((await shared("proxmox:guests", 15_000, listGuests)) ?? []) : [];
    const live = liveResolver(nodes, snap, gs as any, true);
    const like: NodeLike[] = nodes.map((n) => ({ id: n.id, name: n.name, kind: n.kind, type: n.type, parentId: n.parentId, review: n.review, critical: n.critical, state: live(n).state, meta: n.meta }));
    const readings = kumaInstances().length ? await readAllKuma() : [];
    recordProbeChanges(readings, now);
    const probes: ProbeReading[] = readings.map((r) => ({ instanceId: r.instance.id, label: r.instance.label, vantage: r.instance.vantage, available: r.available, monitors: r.monitors.map((m) => ({ name: m.name, status: m.status })) }));
    syncIncidents(computeCandidates({ nodes: like, edges: listEdges(), probes }), now);
  } catch (err) { console.error("[incidents] tick failed", err instanceof Error ? err.message : err); }
}
