import { availability, merge, observationWindow, probeAvailability, total } from "../engines/availabilityCore.js";
import { periodsFor } from "../engines/statePeriods.js";
import { Router } from "express";
import { z } from "zod";
import { db } from "../db/client.js";
import { auditRepo, grantsRepo } from "../db/repo.js";
import { requireRole } from "../middleware/auth.js";
import { canViewResourceAlerts, computeScope, isFullTech, requireFullTech } from "../engines/authz.js";
import { getSnapshot } from "../engines/monitoring.js";
import { acknowledge, humanDuration, type IncidentRow, type MemberRow } from "../engines/incidents.js";
import { computeCandidates, probesFor, type ProbeReading } from "../engines/incidentsCore.js";
import { listEdges, listNodes } from "../engines/infra.js";
import { liveResolver } from "../engines/infraLive.js";
import { kumaInstances, readAllKuma } from "../integrations/uptimeKuma.js";

export const incidentsRouter = Router();
const clamp = (raw: unknown, d: number, cap: number) => { const n = Number(raw); return Number.isFinite(n) ? Math.max(1, Math.min(n, cap)) : d; };

const rowOut = (r: IncidentRow, members: MemberRow[]) => ({
  id: r.id, kind: r.kind, status: r.status, severity: r.severity, rootNodeId: r.root_node_id, rootName: r.root_name, rootConfirmed: !!r.root_confirmed, cause: r.cause,
  openedAt: r.opened_at, acknowledgedAt: r.acknowledged_at, acknowledgedBy: r.acknowledged_by, acknowledgedNote: r.acknowledged_note, resolvedAt: r.resolved_at,
  durationMs: (r.resolved_at ? Date.parse(r.resolved_at) : Date.now()) - Date.parse(r.opened_at),
  impacted: (() => { try { return JSON.parse(r.impacted || "[]") as { id: string; name: string; kind: string }[]; } catch { return []; } })(),
  members: members.map((m) => ({ id: m.node_id, name: m.node_name, kind: m.node_kind, firstDownAt: m.first_down_at, recoveredAt: m.recovered_at })),
});
function loadMembers(ids: string[]): Map<string, MemberRow[]> {
  const out = new Map<string, MemberRow[]>(); if (!ids.length) return out;
  for (const m of db.prepare(`SELECT * FROM incident_members WHERE incident_id IN (${ids.map(() => "?").join(",")}) ORDER BY first_down_at`).all(...ids) as MemberRow[]) out.set(m.incident_id, [...(out.get(m.incident_id) ?? []), m]);
  return out;
}
function select(status: string, limit: number): IncidentRow[] {
  const where = status === "open" ? "status != 'resolved'" : status === "resolved" ? "status = 'resolved'" : "1=1";
  return db.prepare(`SELECT * FROM incidents WHERE ${where} ORDER BY (status = 'resolved'), opened_at DESC LIMIT ?`).all(limit) as IncidentRow[];
}

/** Restricted account holding the alerts permission: only the resources it may already see, named by their own name, with a neutral text. The cause, the root and the
 *  other members are never forwarded — they could name resources the account is not allowed to know about. */
function neutralFor(user: Parameters<typeof canViewResourceAlerts>[0], rows: IncidentRow[]) {
  if (!canViewResourceAlerts(user)) return [];
  const snap = getSnapshot(); const v = computeScope(grantsRepo.listForUser(user.id), snap);
  const visible = new Set<string>([...snap.hosts.filter((h) => v.hosts.has(h.id) && !v.contextHosts.has(h.id)).map((h) => h.id), ...snap.services.filter((s) => v.services.has(s.id)).map((s) => s.id)]);
  const mem = loadMembers(rows.map((r) => r.id)); const out: unknown[] = [];
  for (const r of rows) {
    const mine = (mem.get(r.id) ?? []).filter((m) => visible.has(m.node_id)); if (!mine.length) continue;
    out.push({ id: r.id, kind: "outage", status: r.status === "resolved" ? "resolved" : "open", severity: r.severity, rootNodeId: null, rootName: null, rootConfirmed: false, cause: "", openedAt: r.opened_at, acknowledgedAt: null, acknowledgedBy: null, acknowledgedNote: null, resolvedAt: r.resolved_at,
      durationMs: (r.resolved_at ? Date.parse(r.resolved_at) : Date.now()) - Date.parse(r.opened_at), members: mine.map((m) => ({ id: m.node_id, name: m.node_name, kind: "", firstDownAt: m.first_down_at, recoveredAt: m.recovered_at })) });
  }
  return out;
}

incidentsRouter.get("/", (req, res) => {
  const user = req.auth!.user; const status = ["open", "resolved", "all"].includes(String(req.query.status)) ? String(req.query.status) : "open";
  const rows = select(status, clamp(req.query.limit, 50, 200));
  if (!isFullTech(user)) return res.json({ incidents: neutralFor(user, rows), neutral: true });
  const mem = loadMembers(rows.map((r) => r.id));
  res.json({ incidents: rows.map((r) => rowOut(r, mem.get(r.id) ?? [])), neutral: false });
});

// Counters for the widgets (any account that may see incidents; neutral for a restricted one).
incidentsRouter.get("/overview", (req, res) => {
  const user = req.auth!.user; const open = select("open", 200);
  const list = isFullTech(user) ? open.map((r) => ({ id: r.id, severity: r.severity, status: r.status, openedAt: r.opened_at })) : (neutralFor(user, open) as any[]).map((r) => ({ id: r.id, severity: r.severity, status: r.status, openedAt: r.openedAt }));
  const last = select("resolved", 1)[0];
  const lastOk = last && (isFullTech(user) || (neutralFor(user, [last]) as unknown[]).length > 0) ? { resolvedAt: last.resolved_at, durationMs: Date.parse(last.resolved_at!) - Date.parse(last.opened_at) } : null;
  res.json({ open: list.filter((x) => x.status === "open").length, acknowledged: list.filter((x) => x.status === "acknowledged").length, critical: list.filter((x) => x.severity === "critical").length, oldestOpenAt: list.map((x) => x.openedAt).sort()[0] ?? null, lastResolved: lastOk });
});

const watchedKuma = (monitor: string, self: string, all: { instance: { id: string; label: string } }[]): { id: string; basis: "name" } | null => {
  const n = monitor.toLowerCase(); const o = all.find((x) => x.instance.id !== self && n.includes(x.instance.label.toLowerCase())); return o ? { id: o.instance.id, basis: "name" } : null;
};
// Probes: who measured what, from where, how fresh; where the views disagree. Full technical accounts only.
incidentsRouter.get("/probes", requireFullTech, async (_req, res) => {
  const readings = kumaInstances().length ? await readAllKuma() : [];
  const nodes = listNodes(); const snap = getSnapshot(); const live = liveResolver(nodes, snap as any, [], true);
  const reading: ProbeReading[] = readings.map((r) => ({ instanceId: r.instance.id, label: r.instance.label, vantage: r.instance.vantage, available: r.available, monitors: r.monitors.map((m) => ({ name: m.name, status: m.status })) }));
  const disagreements = computeCandidates({ nodes: nodes.map((n) => ({ id: n.id, name: n.name, kind: n.kind, type: n.type, parentId: n.parentId, review: n.review, critical: n.critical, state: live(n).state, meta: n.meta })), edges: [], probes: reading })
    .filter((c) => c.kind === "probe-disagreement").map((c) => { const n = nodes.find((x) => x.id === c.rootId)!; return { nodeId: n.id, name: n.name, cause: c.cause, views: probesFor({ id: n.id, name: n.name, kind: n.kind, parentId: n.parentId, review: n.review, meta: n.meta }, reading) }; });
  res.json({
    configured: readings.length, independentConfigured: readings.some((r) => r.instance.vantage === "independent"),
    instances: readings.map((r) => ({ id: r.instance.id, label: r.instance.label, vantage: r.instance.vantage, available: r.available, error: r.error, checkedAt: r.checkedAt,
      counts: { up: r.monitors.filter((m) => m.status === "up").length, down: r.monitors.filter((m) => m.status === "down").length, pending: r.monitors.filter((m) => m.status === "pending").length, maintenance: r.monitors.filter((m) => m.status === "maintenance").length },
      // a monitor that WATCHES another Kuma (suspected from its name) is not a connection to it: `connected` is what Squale itself read from that instance
      monitors: r.monitors.map((m) => ({ name: m.name, status: m.status, responseTimeMs: m.responseTimeMs, watchesInstance: watchedKuma(m.name, r.instance.id, readings) })) })),
    disagreements,
  });
});

// Availability over a period: from what Squale itself recorded (incident members = measured downtime; voluntary stops and maintenance never create one)
// and from the verdict changes of the probes. A period with no data is "unknown", never 100 %.
incidentsRouter.get("/availability", requireFullTech, (req, res) => {
  const days = clamp(req.query.days, 30, 365); const now = Date.now(); const since = now - days * 86_400_000;
  const mem = db.prepare("SELECT node_id, node_name, first_down_at, recovered_at FROM incident_members WHERE recovered_at IS NULL OR recovered_at >= ?").all(new Date(since).toISOString()) as { node_id: string; node_name: string; first_down_at: string; recovered_at: string | null }[];
  const down = new Map<string, { name: string; ms: number; outages: number }>(); const downIntervals = new Map<string, { from: number; to: number }[]>();
  for (const m of mem) {
    const a = Math.max(since, Date.parse(m.first_down_at)), b = Math.min(now, m.recovered_at ? Date.parse(m.recovered_at) : now); if (b <= a) continue;
    const cur = down.get(m.node_id) ?? { name: m.node_name, ms: 0, outages: 0 }; cur.ms += b - a; cur.outages++; down.set(m.node_id, cur); downIntervals.set(m.node_id, [...(downIntervals.get(m.node_id) ?? []), { from: a, to: b }]);
  }
  const firstEver = (db.prepare("SELECT MIN(opened_at) AS t FROM incidents").get() as { t: string | null }).t;
  // B3-05e lot 5: declared stops are not outages. They leave the denominator; with no observable time left the availability is null ("indéterminée").
  const nodes = listNodes();
  const resources = nodes.filter((n) => n.review === "accepted" && (n.type === "host" || n.type === "device" || n.type === "service" || n.kind === "lxc" || n.kind === "vm"))
    .map((n) => { const d = down.get(n.id); const ex = periodsFor(n.id, now, days + 1);
      const w = observationWindow(since, now, n.firstSeenAt, n.absentSince ?? null);
      const av = availability(downIntervals.get(n.id) ?? [], ex, w.from, w.to);
      return { id: n.id, name: n.name, kind: n.kind, observedFrom: new Date(w.from).toISOString(), observedDays: Math.round(w.days * 10) / 10, partialWindow: w.partial, observationEnded: w.ended, downMs: av.downMs, outages: d?.outages ?? 0, availability: av.availability, observableMs: av.observableMs, excludedMs: av.excludedMs, voluntaryStop: n.expected === "stopped" || av.excludedMs > 0, indeterminate: av.availability === null }; })
    .sort((a, b) => (a.availability ?? 2) - (b.availability ?? 2) || a.name.localeCompare(b.name, "fr"));
  const labels = new Map(kumaInstances().map((i) => [i.id, i.label]));
  const probes: { instanceId: string; label: string; monitor: string; availability: number | null; excludedMs: number; resource: string | null }[] = [];
  const ch = db.prepare("SELECT instance_id, monitor, at, status FROM probe_changes WHERE at >= ? ORDER BY instance_id, monitor, at").all(new Date(since).toISOString()) as { instance_id: string; monitor: string; at: string; status: string }[];
  const prev = db.prepare("SELECT status FROM probe_changes WHERE instance_id = ? AND monitor = ? AND at < ? ORDER BY at DESC LIMIT 1");
  const groups = new Map<string, typeof ch>(); for (const c of ch) groups.set(`${c.instance_id}\u0000${c.monitor}`, [...(groups.get(`${c.instance_id}\u0000${c.monitor}`) ?? []), c]);
  // the monitor is tied to a resource by its name only when exactly one accepted resource carries that name: a doubtful link excludes nothing
  const byName = new Map<string, string[]>(); for (const n of nodes) if (n.review === "accepted") byName.set(n.name.trim().toLowerCase(), [...(byName.get(n.name.trim().toLowerCase()) ?? []), n.id]);
  for (const [k, list] of groups) {
    const [instanceId, monitor] = k.split("\u0000"); const initial = (prev.get(instanceId, monitor, new Date(since).toISOString()) as { status: string } | undefined)?.status ?? null;
    const ids = byName.get(monitor.trim().toLowerCase()); const rid = ids && ids.length === 1 ? ids[0] : null; const ex = rid ? periodsFor(rid, now, days + 1) : [];
    probes.push({ instanceId, label: labels.get(instanceId) ?? instanceId, monitor, availability: probeAvailability(list.map((c) => ({ at: Date.parse(c.at), status: c.status })), initial, ex, since, now), excludedMs: rid ? total(merge(ex, since, now)) : 0, resource: rid });
  }
  res.json({ days, since: new Date(since).toISOString(), recordedSince: firstEver, resources, probes });
});

incidentsRouter.get("/:id", requireFullTech, (req, res) => {
  const row = db.prepare("SELECT * FROM incidents WHERE id = ?").get(req.params.id) as IncidentRow | undefined;
  if (!row) return res.status(404).json({ error: "not_found" });
  const tl = db.prepare("SELECT at, kind, detail FROM incident_timeline WHERE incident_id = ? ORDER BY at, rowid").all(row.id);
  res.json({ incident: rowOut(row, loadMembers([row.id]).get(row.id) ?? []), timeline: tl, duration: humanDuration((row.resolved_at ? Date.parse(row.resolved_at) : Date.now()) - Date.parse(row.opened_at)) });
});

incidentsRouter.post("/:id/ack", requireFullTech, requireRole("operator"), (req, res) => {
  const p = z.object({ note: z.string().trim().max(300).optional() }).safeParse(req.body ?? {}); if (!p.success) return res.status(400).json({ error: "invalid_input" });
  const u = req.auth!.user; const r = acknowledge(req.params.id, u.display_name, p.data.note || null);
  if (r === "not_found") return res.status(404).json({ error: "not_found" });
  if (r === "not_open") return res.status(409).json({ error: "not_open" });
  auditRepo.record({ userId: u.id, userDisplayName: u.display_name, action: "incident.acknowledge", target: req.params.id, params: { note: p.data.note ?? undefined }, result: "success" });
  res.json({ ok: true });
});
