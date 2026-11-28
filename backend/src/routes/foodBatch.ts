import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { db } from "../db/client.js";
import { auditRepo } from "../db/repo.js";
import { canAccessSpace } from "../engines/households.js";
import { once } from "../engines/food.js";
import { addBatch, listBatches, removeBatch, takeBatch } from "../engines/batch.js";

export const foodBatchRouter = Router();
const H = "/:householdId/batch";
function guard(need: "read" | "write") {
  return (req: Request, res: Response, next: NextFunction) => {
    const common = db.prepare("SELECT id FROM spaces WHERE household_id = ? AND kind = 'common'").get(req.params.householdId) as { id: string } | undefined;
    const uid = req.auth!.user.id;
    if (!common || !canAccessSpace(uid, common.id, "food", "read")) return res.status(404).json({ error: "not_found" });
    if (need === "write" && !canAccessSpace(uid, common.id, "food", "write")) return res.status(403).json({ error: "read_only" });
    next();
  };
}
const idem = (req: Request) => req.get("idempotency-key")?.slice(0, 80);
const audit = (req: Request, action: string, params?: Record<string, unknown>) =>
  auditRepo.record({ userId: req.auth!.user.id, userDisplayName: req.auth!.user.display_name, action, target: req.params.householdId, params, result: "success" });
const iso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

foodBatchRouter.get(H, guard("read"), (req, res) => { res.json({ batches: listBatches(req.params.householdId) }); });

foodBatchRouter.post(H, guard("write"), async (req, res) => {
  const p = z.object({
    name: z.string().min(1).max(120), recipeSlug: z.string().max(160).nullable().optional(), location: z.enum(["fridge", "freezer"]),
    count: z.number().int().min(1).max(200), preparedOn: iso, fridgeDays: z.number().int().min(1).max(14).optional(), freezerDays: z.number().int().min(1).max(730).optional(),
  }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  const r = await once(req.params.householdId, req.auth!.user.id, idem(req), async () => addBatch(req.params.householdId, req.auth!.user.id, p.data));
  audit(req, "food.batch.add", { count: p.data.count, location: p.data.location });
  res.status(201).json(r);
});

foodBatchRouter.post(`${H}/take`, guard("write"), async (req, res) => {
  const p = z.object({ batchId: z.string().max(64).optional(), name: z.string().max(120).optional(), count: z.number().int().min(1).max(50).default(1) }).refine((v) => v.batchId || v.name).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  try {
    const r = await once(req.params.householdId, req.auth!.user.id, idem(req), async () => takeBatch(req.params.householdId, req.auth!.user.id, p.data, p.data.count));
    audit(req, "food.batch.take", { count: p.data.count });
    res.json(r);
  } catch (e) { res.status(e instanceof Error && e.message === "insufficient_batch_stock" ? 409 : 502).json({ error: e instanceof Error ? e.message : "failed" }); }
});

foodBatchRouter.delete(`${H}/:id`, guard("write"), (req, res) => {
  if (!removeBatch(req.params.householdId, req.params.id)) return res.status(404).json({ error: "not_found" });
  audit(req, "food.batch.remove");
  res.json({ ok: true });
});
