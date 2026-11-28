import { Router } from "express";
import { z } from "zod";
import { db } from "../db/client.js";
import { auditRepo } from "../db/repo.js";
import { getSpace, memberRole } from "../engines/households.js";
import { catalog, createFlow, runFlow, simulate, validateFlow, type FlowRow } from "../engines/flows.js";

export const flowsRouter = Router();
const audit = (req: any, action: string, target: string, params?: Record<string, unknown>) =>
  auditRepo.record({ userId: req.auth.user.id, userDisplayName: req.auth.user.display_name, action, target, params, result: "success" });

const visible = (uid: string, f: FlowRow & { space_id: string }) => {
  const sp = getSpace(f.space_id);
  if (!sp || !memberRole(sp.household_id, uid)) return false;
  return sp.kind === "common" || sp.owner_user_id === uid; // private-space flows: owner only
};
const mine = (req: any, id: string): FlowRow | undefined => {
  const f = db.prepare("SELECT * FROM flows WHERE id = ?").get(id) as FlowRow | undefined;
  return f && visible(req.auth.user.id, f) ? f : undefined;
};
// edit/delete: the author or the household owner
const canEdit = (req: any, f: FlowRow) => f.created_by === req.auth.user.id || memberRole(f.household_id, req.auth.user.id) === "owner";

flowsRouter.get("/catalog", (_req, res) => { res.json(catalog()); });

flowsRouter.get("/", (req, res) => {
  const rows = (db.prepare("SELECT * FROM flows ORDER BY created_at").all() as FlowRow[]).filter((f) => visible(req.auth!.user.id, f));
  res.json({
    flows: rows.map((f) => ({
      id: f.id, householdId: f.household_id, spaceId: f.space_id, spaceKind: getSpace(f.space_id)?.kind, name: f.name, enabled: !!f.enabled,
      trigger: { kind: f.trigger_kind, params: JSON.parse(f.trigger_params) }, action: { kind: f.action_kind, params: JSON.parse(f.action_params) },
      cooldownHours: f.cooldown_hours, lastRunAt: (f as any).last_run_at, lastStatus: (f as any).last_status, mine: f.created_by === req.auth!.user.id, editable: canEdit(req, f),
      recent: db.prepare("SELECT status, message, created_at AS at FROM flow_runs WHERE flow_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 5").all(f.id),
    })),
  });
});

const body = z.object({
  spaceId: z.string().min(1).max(64), name: z.string().min(1).max(100),
  trigger: z.object({ kind: z.string().max(40), params: z.record(z.string(), z.union([z.string().max(200), z.number()])).default({}) }),
  action: z.object({ kind: z.string().max(40), params: z.record(z.string(), z.union([z.string().max(200), z.number()])).default({}) }),
  cooldownHours: z.number().int().min(1).max(24 * 30).default(24),
});

flowsRouter.post("/", (req, res) => {
  const p = body.safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  const uid = req.auth!.user.id;
  const sp = getSpace(p.data.spaceId);
  if (!sp || !memberRole(sp.household_id, uid) || (sp.kind === "private" && sp.owner_user_id !== uid)) return res.status(404).json({ error: "not_found" });
  const bad = validateFlow(p.data.spaceId, uid, p.data.trigger.kind, p.data.action.kind);
  if (bad) return res.status(bad === "trigger_not_permitted" || bad === "action_not_permitted" ? 403 : 400).json({ error: bad });
  const id = createFlow({ householdId: sp.household_id, spaceId: p.data.spaceId, name: p.data.name, trigger: p.data.trigger, action: p.data.action, cooldownHours: p.data.cooldownHours, authorId: uid });
  audit(req, "flow.create", id, { trigger: p.data.trigger.kind, action: p.data.action.kind });
  res.status(201).json({ id });
});

flowsRouter.put("/:id/enabled", (req, res) => {
  const f = mine(req, req.params.id);
  const p = z.object({ enabled: z.boolean() }).safeParse(req.body);
  if (!f) return res.status(404).json({ error: "not_found" });
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  if (!canEdit(req, f)) return res.status(403).json({ error: "owner_required" });
  // re-enabling re-validates the author's rights
  if (p.data.enabled && f.created_by) { const bad = validateFlow(f.space_id, f.created_by, f.trigger_kind, f.action_kind); if (bad) return res.status(403).json({ error: bad }); }
  db.prepare("UPDATE flows SET enabled = ? WHERE id = ?").run(p.data.enabled ? 1 : 0, f.id);
  audit(req, "flow.toggle", f.id, { enabled: p.data.enabled });
  res.json({ ok: true });
});

flowsRouter.delete("/:id", (req, res) => {
  const f = mine(req, req.params.id);
  if (!f) return res.status(404).json({ error: "not_found" });
  if (!canEdit(req, f)) return res.status(403).json({ error: "owner_required" });
  db.prepare("DELETE FROM flows WHERE id = ?").run(f.id);
  audit(req, "flow.delete", f.id);
  res.json({ ok: true });
});

// Dry run: what WOULD happen now, with no side effect.
flowsRouter.post("/:id/simulate", async (req, res) => {
  const f = mine(req, req.params.id);
  if (!f) return res.status(404).json({ error: "not_found" });
  try { res.json(await simulate(f)); } catch (e) { res.status(502).json({ error: e instanceof Error ? e.message : "failed" }); }
});
// Run now (same idempotent path as the scheduler).
flowsRouter.post("/:id/run", async (req, res) => {
  const f = mine(req, req.params.id);
  if (!f) return res.status(404).json({ error: "not_found" });
  if (!canEdit(req, f)) return res.status(403).json({ error: "owner_required" });
  res.json(await runFlow(f));
});
