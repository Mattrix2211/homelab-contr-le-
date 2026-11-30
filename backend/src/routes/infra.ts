import { Router } from "express";
import { z } from "zod";
import { auditRepo } from "../db/repo.js";
import { requireRole } from "../middleware/auth.js";
import { filterSnapshot, filterTopology, isFullTech } from "../engines/authz.js";
import { getSnapshot } from "../engines/monitoring.js";
import { addEdge, containerCandidates, createManualNode, dockerHostId, getNode, guestCandidates, listEdges, listNodes, reconcileDiscovery, removeEdge, updateNode } from "../engines/infra.js";
import { listGuests, proxmoxAvailable } from "../integrations/proxmox.js";

export const infraRouter = Router();
const audit = (req: any, action: string, target: string, params?: Record<string, unknown>) =>
  auditRepo.record({ userId: req.auth.user.id, userDisplayName: req.auth.user.display_name, action, target, params, result: "success" });

// Topology, filtered per user: names, addresses, relations and metadata follow the same grants as the metrics.
infraRouter.get("/", (req, res) => {
  const user = req.auth!.user; const full = getSnapshot();
  const { nodes, edges } = filterTopology(user, listNodes({ includeInactive: isFullTech(user) }), listEdges(), full);
  const snap = filterSnapshot(user, full);   // live data is filtered like the nodes: a context host exposes its state only
  const live = (n: { id: string; type: string }) => {
    const r: any = n.type === "host" ? snap.hosts.find((h) => h.id === n.id) : n.type === "service" ? snap.services.find((s) => s.id === n.id) : undefined;
    return r ? { status: r.status, state: r.state, stateReason: r.stateReason, lastSeenAt: r.lastSeenAt, cpuPercent: r.cpuPercent, ramPercent: r.ramPercent, uptimeSeconds: r.uptimeSeconds }
             : { status: "unknown", state: "unknown", stateReason: "Aucune source de supervision pour cette ressource", lastSeenAt: null };
  };
  res.json({ nodes: nodes.map((n) => ({ ...n, live: live(n) })), edges, generatedAt: snap.generatedAt, canManage: user.role === "admin" });
});

const nodeSchema = z.object({
  type: z.enum(["host", "service", "device"]), kind: z.string().trim().min(1).max(40), name: z.string().trim().min(1).max(80),
  icon: z.string().max(40).nullable().optional(), role: z.string().max(80).optional(), address: z.string().max(120).optional(),
  parentId: z.string().max(80).nullable().optional(), critical: z.boolean().optional(), expected: z.enum(["running", "stopped"]).optional(),
  layout: z.object({ x: z.number(), y: z.number() }).nullable().optional(),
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
