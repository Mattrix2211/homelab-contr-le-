import { Router } from "express";
import { z } from "zod";
import { auditRepo } from "../db/repo.js";
import { requireRole } from "../middleware/auth.js";
import { filterSnapshot, filterTopology, isFullTech, requireFullTech } from "../engines/authz.js";
import { CONTAINER_SERIES, HOST_SERIES, isPeriod, resourceSeries } from "../engines/seriesCatalog.js";
import { promInstanceFor } from "../integrations/prometheus.js";
import { getSnapshot } from "../engines/monitoring.js";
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
const RANKS: Record<string, number> = { down: 5, unavailable: 4, degraded: 3, stale: 2, unknown: 1, operational: 0 };

infraRouter.get("/", async (req, res) => {
  const user = req.auth!.user; const full = getSnapshot(); const fullTech = isFullTech(user);
  const { nodes, edges } = filterTopology(user, listNodes({ includeInactive: fullTech }), listEdges(), full);
  const snap = filterSnapshot(user, full);   // live data is filtered like the nodes: a context host exposes its state only
  const gs = fullTech ? await guests() : [];
  const byParent = new Map<string, typeof nodes>();
  for (const n of nodes) if (n.parentId) byParent.set(n.parentId, [...(byParent.get(n.parentId) ?? []), n]);
  const unknownLive = { status: "unknown", state: "unknown", stateReason: "Aucune source de supervision pour cette ressource", lastSeenAt: null };
  const live = (n: (typeof nodes)[number], depth = 0): any => {
    if (n.type === "host") { const r: any = snap.hosts.find((h) => h.id === n.id); return r ? pick(r) : unknownLive; }
    if (n.type === "service") {
      const r: any = snap.services.find((s) => s.id === n.id);
      if (r) return pick(r);
      const cn = (n.meta as any)?.containerNames?.[0] ?? (fullTech ? n.name : undefined);
      const c: any = cn ? snap.containers.find((x) => x.name === cn) : undefined;
      return c ? { status: c.status, state: c.status === "online" ? "operational" : c.status === "offline" ? "down" : "degraded", stateReason: c.health ? `Santé Docker : ${c.health}` : undefined, lastSeenAt: null, cpuPercent: c.cpuPercent, uptimeSeconds: c.uptimeSeconds } : unknownLive;
    }
    if (n.kind === "lxc" || n.kind === "vm") {
      const vmid = (n.meta as any)?.vmid; const g = gs.find((x) => x.vmid === vmid);
      return g ? { status: g.status === "running" ? "online" : "offline", state: g.status === "running" ? "operational" : "down", stateReason: g.status === "running" ? undefined : "Invité arrêté", lastSeenAt: null, cpuPercent: Math.round(g.cpu * 10) / 10, ramPercent: g.maxmem ? Math.round((g.mem / g.maxmem) * 1000) / 10 : undefined, uptimeSeconds: g.uptime } : unknownLive;
    }
    if (depth < 3) {   // stack / group: the worst state of what it contains, never an invented "all good"
      const kids = (byParent.get(n.id) ?? []).map((k) => ({ k, l: live(k, depth + 1) }));
      if (kids.length) { const worst = kids.reduce((a, b) => ((RANKS[b.l.state] ?? 1) > (RANKS[a.l.state] ?? 1) ? b : a)); return { ...worst.l, stateReason: worst.l.state === "operational" ? undefined : `${worst.k.name} : ${worst.l.stateReason ?? worst.l.state}`, cpuPercent: undefined, ramPercent: undefined, uptimeSeconds: undefined }; }
    }
    return unknownLive;
  };
  const pick = (r: any) => ({ status: r.status, state: r.state, stateReason: r.stateReason, lastSeenAt: r.lastSeenAt, cpuPercent: r.cpuPercent, ramPercent: r.ramPercent, uptimeSeconds: r.uptimeSeconds });
  // Discovery identities, groups and duplicate links are administration data: only a full-tech account receives them.
  const out = nodes.map((n) => ({ ...(fullTech ? n : { ...n, groupName: null, duplicateOf: null, externalRef: null }), live: live(n) }));
  res.json({ nodes: out, edges, generatedAt: snap.generatedAt, canManage: user.role === "admin" });
});

// History of one resource (B3-05b). Full-tech accounts only (graphs reveal the whole host); the server builds the queries from the node's
// own identity — the client names a resource and a period, never PromQL.
infraRouter.get("/:id/series", requireFullTech, async (req, res) => {
  const n = getNode(req.params.id);
  if (!n || n.review === "proposed") return res.status(404).json({ error: "not_found" });
  const period = req.query.period ?? "24h"; if (!isPeriod(period)) return res.status(400).json({ error: "invalid_period" });
  const compare = req.query.compare === "1";
  if (n.type === "host" || (n.type === "device" && ["lxc", "vm", "docker-host"].includes(n.kind) && (n.meta as any).promInstance)) {
    const inst = ((n.meta as any).promInstance as string | undefined) || promInstanceFor({ id: n.id, ip: n.address });
    return res.json({ kind: "host", ...(await resourceSeries(HOST_SERIES, inst, period, compare)) });
  }
  if (n.kind === "container" || (n.type === "service" && (n.meta as any).containerNames?.length)) {
    const cname = ((n.meta as any).containerNames?.[0] as string | undefined) ?? n.name;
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
infraRouter.post("/nodes/:id/merge", requireRole("admin"), (req, res) => {
  const p = z.object({ into: z.string().max(80) }).safeParse(req.body); if (!p.success) return res.status(400).json({ error: "invalid_input" });
  const r = mergeDuplicate(req.params.id, p.data.into);
  if (r.error) return res.status(r.error === "self_merge" ? 400 : 404).json({ error: r.error });
  audit(req, "infra.node.merge", req.params.id, { into: p.data.into }); res.json({ ok: true });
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
