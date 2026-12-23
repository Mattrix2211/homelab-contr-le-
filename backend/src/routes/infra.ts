import { Router } from "express";
import { z } from "zod";
import { db } from "../db/client.js";
import { auditRepo } from "../db/repo.js";
import { requireRole } from "../middleware/auth.js";
import { filterSnapshot, filterTopology, isFullTech, requireFullTech } from "../engines/authz.js";
import { CONTAINER_SERIES, HOST_SERIES, isPeriod, resourceSeries } from "../engines/seriesCatalog.js";
import { promInstanceFor, type PromTarget } from "../integrations/prometheus.js";
import { clearAssociation, currentPromView, refreshPromView, resolvedInstance, setAssociation } from "../engines/promResolver.js";
import { DEFAULT_OBSOLETE_AFTER_HOURS, LIFECYCLE_LABEL, adviceFor, liveContainerName, duplicateGroups, lifecycleOf } from "../engines/lifecycle.js";
import { allProtections } from "../engines/protection.js";
import { RESUME_KEY, periodsList, resumeGraceMinutes } from "../engines/statePeriods.js";
import { getSetting, setSetting } from "../engines/permissions.js";
import { createSchedule, deleteSchedule, getSchedule, patchSchedule, scheduleLog, scheduleOverview, validateSchedule } from "../engines/schedules.js";
import { TARGET_STATE_LABEL, targetState } from "../engines/promTargets.js";
import { getSnapshot } from "../engines/monitoring.js";
import { liveResolver } from "../engines/infraLive.js";
import { listMerges, mergeNodes, mergePlan, undoMerge } from "../engines/merge.js";
import { addEdge, containerCandidates, createManualNode, dockerHostId, getNode, guestCandidates, listEdges, listNodes, mergeDuplicate, reconcileDiscovery, removeEdge, updateNode } from "../engines/infra.js";
import { listGuests, proxmoxAvailable } from "../integrations/proxmox.js";

export const infraRouter = Router();
const audit = (req: any, action: string, target: string, params?: Record<string, unknown>) =>
  auditRepo.record({ userId: req.auth.user.id, userDisplayName: req.auth.user.display_name, action, target, params, result: "success" });

// Topology, filtered per user: names, addresses, relations and metadata follow the same grants as the metrics.
// Proxmox guests are read once per 15 s for every viewer (one call, shared), never per card.
let guestCache: { at: number; guests: Awaited<ReturnType<typeof listGuests>> } = { at: 0, guests: [] };
async function guests() {
  if (!proxmoxAvailable()) return [];
  if (Date.now() - guestCache.at > 15_000) guestCache = { at: Date.now(), guests: await listGuests() };
  return guestCache.guests;
}

infraRouter.get("/", async (req, res) => {
  const user = req.auth!.user; const full = getSnapshot(); const fullTech = isFullTech(user);
  const { nodes, edges } = filterTopology(user, listNodes({ includeInactive: fullTech }), listEdges(), full);
  const snap = filterSnapshot(user, full);   // live data is filtered like the nodes: a context host exposes its state only
  const gs = fullTech ? await guests() : [];
  const live = liveResolver(nodes, snap, gs as any, fullTech);
  // Discovery identities, groups and duplicate links are administration data: only a full-tech account receives them.
  if (fullTech) await refreshPromView().catch(() => undefined);   // one shared read per 10 s
  // Where each resource's state and measures come from (full-technical accounts only): never a source that is not really wired.
  const sourcesOf = (n: (typeof nodes)[number]) => {
    const out: { id: "prometheus" | "proxmox" | "docker"; label: string }[] = [];
    if (resolvedInstance(n.id)) out.push({ id: "prometheus", label: "Prometheus" });
    if (typeof (n.meta as any).vmid === "number" || String(n.externalRef ?? "").startsWith("pve:") || n.kind === "proxmox") out.push({ id: "proxmox", label: "Proxmox" });
    if (n.kind === "container" || n.kind === "stack" || (n.meta as any).dockerHost) out.push({ id: "docker", label: "Agent Docker" });
    return out;
  };
  const out = nodes.map((n) => ({ ...(fullTech ? { ...n, sources: sourcesOf(n), lifecycle: lifeOf(n) } : { ...n, groupName: null, duplicateOf: null, externalRef: null }), live: live(n) }));
  res.json({ nodes: out, edges, generatedAt: snap.generatedAt, canManage: user.role === "admin" });
});

// History of one resource (B3-05b). Full-tech accounts only (graphs reveal the whole host); the server builds the queries from the node's
// own identity — the client names a resource and a period, never PromQL.
infraRouter.get("/:id/series", requireFullTech, async (req, res) => {
  const n = getNode(req.params.id);
  if (!n || n.review === "proposed") return res.status(404).json({ error: "not_found" });
  const period = req.query.period ?? "24h"; if (!isPeriod(period)) return res.status(400).json({ error: "invalid_period" });
  const compare = req.query.compare === "1";
  const machine = n.type === "host" || (n.type === "device" && ["lxc", "vm", "docker-host"].includes(n.kind));
  if (machine) {
    // B3-05e lot 2: an explicit label wins; otherwise the instance Prometheus really scrapes for this machine (matched by address, confirmed by an administrator) — never "<ip>:9100" by assumption
    let inst = (n.meta as any).promInstance as string | undefined;
    if (!inst) {
      await refreshPromView().catch(() => undefined); let r = currentPromView().resolutions.find((x) => x.resourceId === n.id);
      if (!r) { await refreshPromView(true).catch(() => undefined); r = currentPromView().resolutions.find((x) => x.resourceId === n.id); }   // a resource added since the last shared read
      inst = r?.instance ?? undefined;
    }
    if (!inst && n.type === "host") inst = promInstanceFor({ id: n.id, ip: n.address });
    if (inst) return res.json({ kind: "host", ...(await resourceSeries(HOST_SERIES, inst, period, compare)) });
    return res.status(404).json({ error: "no_prometheus_target", message: "Aucune cible Prometheus n’est associée à cette ressource : associez-la dans Administration › Prometheus" });
  }
  if (n.kind === "container" || (n.type === "service" && (n.meta as any).containerNames?.length)) {
    const configured = ((n.meta as any).containerNames as string[] | undefined)?.length ? (n.meta as any).containerNames as string[] : [n.name];
    const cname = liveContainerName(configured, getSnapshot().containers);
    return res.json({ kind: "container", ...(await resourceSeries(CONTAINER_SERIES, cname, period, compare)) });
  }
  return res.status(404).json({ error: "no_series", message: "Aucun historique pour ce type de ressource" });
});

const nodeSchema = z.object({
  type: z.enum(["host", "service", "device"]), kind: z.string().trim().min(1).max(40), name: z.string().trim().min(1).max(80),
  icon: z.string().max(40).nullable().optional(), role: z.string().max(80).optional(), address: z.string().max(120).optional(),
  parentId: z.string().max(80).nullable().optional(), critical: z.boolean().optional(), expected: z.enum(["running", "stopped"]).optional(),
  layout: z.object({ x: z.number(), y: z.number() }).nullable().optional(),
  groupName: z.string().trim().max(60).nullable().optional(),
});
// ---- B3-05e / lot 2: association of resources with Prometheus scrape targets (read for full-tech accounts, change for administrators).
// The scrape URL is never returned (it can carry credentials): job, instance, address, health and times only.
infraRouter.get("/prometheus/targets", requireFullTech, async (_req, res) => {
  const v = await refreshPromView(true); const now = Date.now();
  const pub = (t: PromTarget) => ({ job: t.job, instance: t.instance, address: t.address, health: t.health, lastScrape: t.lastScrape, lastError: t.lastError });
  res.json({
    readable: v.readable, error: v.error, checkedAt: new Date(v.at).toISOString(), targets: v.targets.map(pub),
    resources: v.resolutions.map((r) => {
      const h = v.hosts.find((x) => x.id === r.resourceId)!; const st = targetState(r, h, v.readable, now);
      return { id: r.resourceId, name: h.name, address: h.address, expected: h.expected ?? "running", status: r.status, instance: r.instance, vanished: r.vanished, reason: r.reason, targetState: st, targetStateLabel: TARGET_STATE_LABEL[st],
        candidates: r.candidates.map((c) => ({ instance: c.target.instance, job: c.target.job, via: c.via, health: c.target.health })), siblings: r.siblings.map(pub) };
    }),
  });
});
infraRouter.put("/prometheus/associations/:id", requireRole("admin"), async (req, res) => {
  const p = z.object({ instance: z.string().trim().min(1).max(200) }).safeParse(req.body); if (!p.success) return res.status(400).json({ error: "invalid_input" });
  const n = getNode(req.params.id); if (!n || n.review === "proposed") return res.status(404).json({ error: "not_found" });
  const v = await refreshPromView(true);
  if (!v.readable) return res.status(503).json({ error: "prometheus_unreadable" });             // never confirm against a list we could not read
  if (!v.targets.some((t) => t.instance === p.data.instance)) return res.status(404).json({ error: "target_not_found" });
  setAssociation(n.id, p.data.instance, req.auth!.user.display_name); audit(req, "infra.prometheus.associate", n.id, { instance: p.data.instance });
  res.json({ ok: true });
});
infraRouter.delete("/prometheus/associations/:id", requireRole("admin"), (req, res) => {
  if (!clearAssociation(req.params.id)) return res.status(404).json({ error: "not_found" });
  audit(req, "infra.prometheus.dissociate", req.params.id); res.json({ ok: true });
});

// B3-05e lot 5: when a deliberately stopped resource is powered on again, supervision resumes after this delay (0 = immediately). Periods are kept as history.
infraRouter.get("/supervision/resume-rule", requireFullTech, (_req, res) => res.json({ graceMinutes: resumeGraceMinutes(), max: 1440 }));
infraRouter.put("/supervision/resume-rule", requireRole("admin"), (req, res) => {
  const p = z.object({ graceMinutes: z.number().int().min(0).max(1440) }).safeParse(req.body); if (!p.success) return res.status(400).json({ error: "invalid_input" });
  setSetting(RESUME_KEY, String(p.data.graceMinutes), req.auth!.user.display_name); audit(req, "infra.resume_rule", "supervision", { graceMinutes: p.data.graceMinutes }); res.json({ graceMinutes: p.data.graceMinutes });
});
// V4.1: optional recurring schedules (recurring voluntary stop, expected operating hours, exceptional period). Reading follows full technical access; writing is administrator-only and audited.
const scheduleSchema = z.object({
  label: z.string().trim().max(80).optional(), mode: z.enum(["off", "on"]), kind: z.enum(["weekly", "once"]), days: z.array(z.number().int().min(1).max(7)).max(7).optional(),
  start: z.string().max(5).nullable().optional(), end: z.string().max(5).nullable().optional(), tz: z.string().max(64).optional(),
  onceFrom: z.string().datetime().nullable().optional(), onceTo: z.string().datetime().nullable().optional(), graceMinutes: z.number().int().min(0).max(1440).nullable().optional(),
});
infraRouter.get("/nodes/:id/schedules", requireFullTech, (req, res) => { if (!getNode(req.params.id)) return res.status(404).json({ error: "not_found" }); res.json({ ...scheduleOverview(req.params.id), log: scheduleLog(req.params.id) }); });
infraRouter.post("/nodes/:id/schedules", requireRole("admin"), (req, res) => {
  const p = scheduleSchema.safeParse(req.body); if (!p.success) return res.status(400).json({ error: "invalid_input" });
  if (!getNode(req.params.id)) return res.status(404).json({ error: "not_found" });
  const bad = validateSchedule(p.data); if (bad) return res.status(400).json({ error: bad });
  const id = createSchedule(req.params.id, p.data, req.auth!.user.display_name); audit(req, "infra.schedule.create", req.params.id, { scheduleId: id, mode: p.data.mode, kind: p.data.kind });
  res.status(201).json({ id, ...scheduleOverview(req.params.id) });
});
infraRouter.patch("/schedules/:sid", requireRole("admin"), (req, res) => {
  const p = z.object({ enabled: z.boolean().optional(), suspendedUntil: z.string().datetime().nullable().optional(), label: z.string().trim().max(80).optional(), graceMinutes: z.number().int().min(0).max(1440).nullable().optional() }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  const sid = Number(req.params.sid); const cur = Number.isInteger(sid) ? getSchedule(sid) : null; if (!cur) return res.status(404).json({ error: "not_found" });
  if (p.data.suspendedUntil && Date.parse(p.data.suspendedUntil) <= Date.now()) return res.status(400).json({ error: "suspension_in_past" });
  patchSchedule(sid, p.data, req.auth!.user.display_name); audit(req, "infra.schedule.update", cur.nodeId, { scheduleId: sid, fields: Object.keys(p.data) }); res.json(scheduleOverview(cur.nodeId));
});
infraRouter.delete("/schedules/:sid", requireRole("admin"), (req, res) => {
  const sid = Number(req.params.sid); const cur = Number.isInteger(sid) ? getSchedule(sid) : null; if (!cur) return res.status(404).json({ error: "not_found" });
  deleteSchedule(sid, req.auth!.user.display_name); audit(req, "infra.schedule.delete", cur.nodeId, { scheduleId: sid }); res.json(scheduleOverview(cur.nodeId));
});
infraRouter.get("/nodes/:id/state-periods", requireFullTech, (req, res) => res.json({ periods: periodsList(req.params.id) }));

// B3-05e lot 3: life cycle and cleanup of the inventory. Nothing is ever deleted: "archive" hides, "restore" brings back, history and associations are kept.
const obsoleteAfterMs = () => { const n = Number(getSetting("infra.obsolete_after_hours", "")); return (getSetting("infra.obsolete_after_hours", "") !== "" && Number.isFinite(n) && n >= 1 ? n : DEFAULT_OBSOLETE_AFTER_HOURS) * 3_600_000; };
const lifeOf = (n: ReturnType<typeof listNodes>[number]) => lifecycleOf(n, Date.now(), obsoleteAfterMs());
infraRouter.get("/lifecycle", requireFullTech, (_req, res) => {
  const nodes = listNodes({ includeInactive: true });
  const items = nodes.map((n) => { const l = lifeOf(n); return { id: n.id, name: n.name, kind: n.kind, source: n.source, review: n.review, critical: n.critical, parentId: n.parentId, lifecycle: l, label: LIFECYCLE_LABEL[l], absentSince: n.absentSince, lastSeenAt: n.lastSeenAt, duplicateOf: n.duplicateOf }; });
  const counts: Record<string, number> = {}; for (const i of items) counts[i.lifecycle] = (counts[i.lifecycle] ?? 0) + 1;
  const dups = duplicateGroups(nodes.map((n) => ({ id: n.id, name: n.name, parentId: n.parentId, kind: n.kind, composeService: n.meta?.composeService, image: n.meta?.image, review: n.review })));
  const an = nodes.map((n) => ({ id: n.id, name: n.name, kind: n.kind, review: n.review, parentId: n.parentId, lifecycle: lifeOf(n), absentSince: n.absentSince ?? null, meta: n.meta as { composeService?: string } }));
  const advice = an.map((n) => adviceFor(n, an)).filter((a): a is NonNullable<typeof a> => !!a);
  res.json({ obsoleteAfterHours: obsoleteAfterMs() / 3_600_000, counts, items, duplicates: dups, advice });
});
const lifeBody = z.object({ action: z.enum(["archive", "restore"]), ids: z.array(z.string().max(120)).min(1).max(200) });
function lifeImpact(action: "archive" | "restore", id: string) {
  const n = getNode(id); if (!n) return { id, ok: false, reason: "Ressource introuvable" };
  const l = lifeOf(n); const prot = allProtections().some((p) => p.kind === "container" && ((n.meta.containerNames ?? []) as string[]).some((c) => c.toLowerCase() === p.ref.toLowerCase()));
  const count = (sql: string, ...a: unknown[]) => (db.prepare(sql).get(...a) as { n: number }).n;
  const impact = { children: count("SELECT COUNT(*) n FROM infra_nodes WHERE parent_id = ? AND review != 'archived'", id), relations: count("SELECT COUNT(*) n FROM infra_edges WHERE from_id = ? OR to_id = ?", id, id), permissions: count("SELECT COUNT(*) n FROM resource_grants WHERE resource_id = ?", id), incidents: count("SELECT COUNT(*) n FROM incident_members WHERE node_id = ?", id), prometheusAssociation: count("SELECT COUNT(*) n FROM prom_target_map WHERE resource_id = ?", id) };
  if (action === "restore") return n.review === "archived" || n.review === "hidden" ? { id, name: n.name, ok: true, lifecycle: l, impact } : { id, name: n.name, ok: false, lifecycle: l, reason: "Déjà active dans l’inventaire", impact };
  if (n.review === "archived" || n.review === "hidden") return { id, name: n.name, ok: false, lifecycle: l, reason: "Déjà archivée", impact };
  if (prot) return { id, name: n.name, ok: false, lifecycle: l, reason: "Ressource protégée : elle ne peut pas être retirée de l’inventaire", impact };
  if (l === "active" || l === "voluntary_stop" || l === "confirmed") return { id, name: n.name, ok: false, lifecycle: l, reason: "Ressource encore active ou arrêtée volontairement : traitez-la individuellement", impact };
  return { id, name: n.name, ok: true, lifecycle: l, impact };
}
infraRouter.post("/lifecycle/preview", requireRole("admin"), (req, res) => {
  const p = lifeBody.safeParse(req.body); if (!p.success) return res.status(400).json({ error: "invalid_input" });
  res.json({ action: p.data.action, items: p.data.ids.map((id) => lifeImpact(p.data.action, id)) });
});
infraRouter.post("/lifecycle/apply", requireRole("admin"), (req, res) => {
  const p = lifeBody.safeParse(req.body); if (!p.success) return res.status(400).json({ error: "invalid_input" });
  const results = p.data.ids.map((id) => {
    const i = lifeImpact(p.data.action, id); if (!i.ok) return i;
    if (p.data.action === "archive") updateNode(id, { review: "archived" });
    else { updateNode(id, { review: "accepted" }); db.prepare("UPDATE infra_nodes SET duplicate_of = NULL, absent_since = NULL WHERE id = ?").run(id); }
    audit(req, p.data.action === "archive" ? "infra.lifecycle.archive" : "infra.lifecycle.restore", id, {}); return i;
  });
  res.json({ action: p.data.action, applied: results.filter((r) => r.ok).length, refused: results.filter((r) => !r.ok).length, items: results });
});
infraRouter.put("/lifecycle/rule", requireRole("admin"), (req, res) => {
  const p = z.object({ obsoleteAfterHours: z.number().int().min(1).max(8760) }).safeParse(req.body); if (!p.success) return res.status(400).json({ error: "invalid_input" });
  setSetting("infra.obsolete_after_hours", String(p.data.obsoleteAfterHours), req.auth!.user.display_name); audit(req, "infra.lifecycle.rule", "inventory", p.data); res.json(p.data);
});

infraRouter.post("/nodes", requireRole("admin"), (req, res) => {
  const p = nodeSchema.safeParse(req.body); if (!p.success) return res.status(400).json({ error: "invalid_input" });
  if (p.data.parentId && !getNode(p.data.parentId)) return res.status(404).json({ error: "parent_not_found" });
  const id = createManualNode(p.data as any); audit(req, "infra.node.create", id, { name: p.data.name, kind: p.data.kind });
  res.status(201).json({ id });
});
const patchSchema = nodeSchema.partial().extend({
  maintenanceUntil: z.string().datetime().nullable().optional(), maintenanceReason: z.string().trim().max(200).nullable().optional(), review: z.enum(["accepted", "hidden", "archived"]).optional(),
});
infraRouter.patch("/nodes/:id", requireRole("admin"), (req, res) => {
  const p = patchSchema.safeParse(req.body); if (!p.success) return res.status(400).json({ error: "invalid_input" });
  const cur = getNode(req.params.id); if (!cur) return res.status(404).json({ error: "not_found" });
  if (p.data.parentId && !getNode(p.data.parentId)) return res.status(404).json({ error: "parent_not_found" });
  if (p.data.maintenanceUntil && !p.data.maintenanceReason && !cur.maintenanceReason) return res.status(400).json({ error: "maintenance_reason_required" });
  if (p.data.maintenanceUntil && new Date(p.data.maintenanceUntil).getTime() <= Date.now()) return res.status(400).json({ error: "maintenance_end_in_past" });
  updateNode(cur.id, p.data as any); audit(req, "infra.node.update", cur.id, { fields: Object.keys(p.data), maintenanceReason: p.data.maintenanceReason ?? undefined, maintenanceUntil: p.data.maintenanceUntil ?? undefined, expected: p.data.expected });
  res.json({ ok: true });
});
infraRouter.post("/nodes/:id/merge/preview", requireRole("admin"), (req, res) => {
  const p = z.object({ into: z.string().max(80) }).safeParse(req.body); if (!p.success) return res.status(400).json({ error: "invalid_input" });
  res.json(mergePlan(req.params.id, p.data.into));
});
infraRouter.post("/nodes/:id/merge", requireRole("admin"), (req, res) => {
  const p = z.object({ into: z.string().max(80), acknowledge: z.boolean().optional() }).safeParse(req.body); if (!p.success) return res.status(400).json({ error: "invalid_input" });
  const r = mergeNodes(req.params.id, p.data.into, req.auth!.user.email, p.data.acknowledge === true);
  if (r.error) return res.status(r.error === "self_merge" ? 400 : r.error === "not_found" ? 404 : 409).json({ error: r.error, plan: r.plan });
  audit(req, "infra.node.merge", req.params.id, { into: p.data.into, mergeId: r.mergeId }); res.json({ ok: true, mergeId: r.mergeId });
});
infraRouter.get("/merges", requireRole("admin"), (_req, res) => res.json({ merges: listMerges() }));
infraRouter.post("/merges/:id/undo", requireRole("admin"), (req, res) => {
  const r = undoMerge(req.params.id, req.auth!.user.email); if (r.error) return res.status(r.error === "not_found" ? 404 : 409).json({ error: r.error });
  audit(req, "infra.node.merge_undo", req.params.id, {}); res.json({ ok: true });
});
infraRouter.post("/edges", requireRole("admin"), (req, res) => {
  const p = z.object({ from: z.string().max(80), to: z.string().max(80), kind: z.enum(["depends_on", "hosted_on", "connected_to"]) }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  const r = addEdge(p.data.from, p.data.to, p.data.kind);
  if (r.error) return res.status(r.error === "self_edge" ? 400 : 404).json({ error: r.error });
  audit(req, "infra.edge.add", r.id!); res.status(201).json({ id: r.id });
});
infraRouter.delete("/edges/:id", requireRole("admin"), (req, res) => {
  if (!removeEdge(req.params.id)) return res.status(404).json({ error: "not_found" });
  audit(req, "infra.edge.remove", req.params.id); res.json({ ok: true });
});

// Discovery: PROPOSES nodes (never adds them to the topology without validation, never deletes anything).
export async function runDiscovery() {
  const snap = getSnapshot(); const dh = dockerHostId();
  let cands = containerCandidates(snap.containers, dh);
  if (proxmoxAvailable()) {
    const guests = await listGuests();
    const pveHost = snap.hosts.find((h) => h.kind === "proxmox")?.id ?? null;
    cands = cands.concat(guestCandidates(guests, "pve", pveHost));
  }
  return reconcileDiscovery(cands);
}
infraRouter.post("/discover", requireRole("admin"), async (req, res) => {
  const r = await runDiscovery(); audit(req, "infra.discover", "infra", r); res.json(r);
});
