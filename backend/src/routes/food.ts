import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { auditRepo } from "../db/repo.js";
import { db } from "../db/client.js";
import { canAccessSpace } from "../engines/households.js";
import * as food from "../engines/food.js";
import { grocyAvailable } from "../integrations/grocy.js";
import { mealieAvailable } from "../integrations/mealie.js";

export const foodRouter = Router();

// Food data lives in the shared engines (Grocy/Mealie), i.e. in the household's COMMON space.
// Access = household member with the right level on the "food" module; the technical role never matters.
function guard(need: "read" | "write") {
  return (req: Request, res: Response, next: NextFunction) => {
    const common = db.prepare("SELECT id FROM spaces WHERE household_id = ? AND kind = 'common'").get(req.params.householdId) as { id: string } | undefined;
    const uid = req.auth!.user.id;
    if (!common || !canAccessSpace(uid, common.id, "food", "read")) return res.status(404).json({ error: "not_found" });
    if (need === "write" && !canAccessSpace(uid, common.id, "food", "write")) return res.status(403).json({ error: "read_only" });
    next();
  };
}

function fail(res: Response, err: unknown) {
  const m = err instanceof Error ? err.message : "food_error";
  const status = m === "not_found" || m === "product_not_found" ? 404 : /^(invalid_)/.test(m) ? 400 : /grocy_unavailable|mealie_unavailable/.test(m) ? 503 : 502;
  res.status(status).json({ error: m });
}
const wrap = (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response) => fn(req, res).catch((e) => fail(res, e));
const idem = (req: Request) => (typeof req.get("idempotency-key") === "string" ? req.get("idempotency-key")!.slice(0, 80) : undefined);
function audit(req: Request, action: string, params?: Record<string, unknown>) {
  auditRepo.record({ userId: req.auth!.user.id, userDisplayName: req.auth!.user.display_name, action, target: req.params.householdId, params, result: "success" });
}
const H = "/:householdId";

foodRouter.get(`${H}/status`, guard("read"), (_req, res) => {
  res.json({ grocy: grocyAvailable(), mealie: mealieAvailable() });
});

// ----- stock -----
foodRouter.get(`${H}/stock`, guard("read"), wrap(async (_req, res) => { res.json({ items: await food.listStock() }); }));
foodRouter.get(`${H}/lookups`, guard("read"), wrap(async (_req, res) => { res.json(await food.lookups()); }));
foodRouter.get(`${H}/movements`, guard("read"), (req, res) => { res.json({ movements: food.movements(req.params.householdId) }); });

const amount = z.number().positive().max(100000);
foodRouter.post(`${H}/stock/:productId/add`, guard("write"), wrap(async (req, res) => {
  const p = z.object({ amount, bestBefore: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  const r = await food.once(req.params.householdId, req.auth!.user.id, idem(req), () => food.addStock(req.params.householdId, req.auth!.user.id, Number(req.params.productId), p.data.amount, p.data.bestBefore));
  audit(req, "food.stock.add", { productId: req.params.productId, amount: p.data.amount });
  res.json(r);
}));
foodRouter.post(`${H}/stock/:productId/consume`, guard("write"), wrap(async (req, res) => {
  const p = z.object({ amount, spoiled: z.boolean().optional() }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  const r = await food.once(req.params.householdId, req.auth!.user.id, idem(req), () => food.consumeStock(req.params.householdId, req.auth!.user.id, Number(req.params.productId), p.data.amount, p.data.spoiled));
  audit(req, "food.stock.consume", { productId: req.params.productId, amount: p.data.amount, spoiled: !!p.data.spoiled });
  res.json(r);
}));

// ----- shopping list (Grocy) -----
foodRouter.get(`${H}/shopping`, guard("read"), wrap(async (_req, res) => { res.json({ items: await food.listShopping() }); }));
foodRouter.post(`${H}/shopping`, guard("write"), wrap(async (req, res) => {
  const p = z.object({ productId: z.number().int().optional(), note: z.string().min(1).max(120).optional(), amount: amount.default(1) }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  res.status(201).json(await food.addShopping(p.data));
}));
foodRouter.put(`${H}/shopping/:id`, guard("write"), wrap(async (req, res) => {
  const p = z.object({ done: z.boolean() }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  await food.setShoppingDone(Number(req.params.id), p.data.done);
  res.json({ ok: true });
}));
foodRouter.delete(`${H}/shopping/:id`, guard("write"), wrap(async (req, res) => { await food.removeShopping(Number(req.params.id)); res.json({ ok: true }); }));
foodRouter.post(`${H}/shopping/add-missing`, guard("write"), wrap(async (req, res) => {
  const r = await food.addMissing();
  audit(req, "food.shopping.add-missing", r);
  res.json(r);
}));
foodRouter.post(`${H}/shopping/receive`, guard("write"), wrap(async (req, res) => {
  const p = z.object({
    receiptId: z.string().min(8).max(80),
    lines: z.array(z.object({ itemId: z.number().int(), amount: amount.optional(), bestBefore: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() })).min(1).max(200),
  }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  const r = await food.receive(req.params.householdId, req.auth!.user.id, p.data.receiptId, p.data.lines);
  audit(req, "food.shopping.receive", { received: r.received, skipped: r.skipped, failed: r.failed.length });
  res.status(r.failed.length ? 207 : 200).json(r);
}));

// ----- scanner -----
foodRouter.get(`${H}/barcode/:code`, guard("read"), wrap(async (req, res) => {
  if (!/^[0-9A-Za-z\-.]{4,32}$/.test(req.params.code)) return res.status(400).json({ error: "invalid_input" });
  res.json(await food.lookupBarcode(req.params.code));
}));
foodRouter.post(`${H}/products`, guard("write"), wrap(async (req, res) => {
  const p = z.object({ name: z.string().min(1).max(120), barcode: z.string().regex(/^[0-9A-Za-z\-.]{4,32}$/).optional(), locationId: z.number().int().optional(), unitId: z.number().int().optional(), min: z.number().min(0).max(10000).optional() }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  const r = await food.createProduct(p.data);
  audit(req, "food.product.create");
  res.status(201).json(r);
}));

// ----- recipes, suggestions, mapping -----
foodRouter.get(`${H}/recipes`, guard("read"), wrap(async (_req, res) => { res.json({ recipes: await food.listRecipes() }); }));
foodRouter.get(`${H}/recipes/suggestions`, guard("read"), wrap(async (req, res) => { res.json({ suggestions: await food.suggestions(req.params.householdId) }); }));
foodRouter.get(`${H}/recipes/:slug`, guard("read"), wrap(async (req, res) => { res.json(await food.recipeWithCoverage(req.params.householdId, req.params.slug)); }));
foodRouter.get(`${H}/mapping/unmapped`, guard("read"), wrap(async (req, res) => { res.json({ ingredients: await food.unmappedIngredients(req.params.householdId) }); }));
foodRouter.put(`${H}/mapping`, guard("write"), (req, res) => {
  const p = z.object({ ingredient: z.string().min(1).max(120), productId: z.number().int().nullable() }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  food.setMapping(req.params.householdId, p.data.ingredient, p.data.productId);
  food.clearFoodCaches();
  res.json({ ok: true });
});

// ----- meal plan -----
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
foodRouter.get(`${H}/plan`, guard("read"), wrap(async (req, res) => {
  const p = z.object({ start: isoDate, end: isoDate }).safeParse(req.query);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  res.json({ entries: await food.getPlan(p.data.start, p.data.end) });
}));
foodRouter.post(`${H}/plan`, guard("write"), wrap(async (req, res) => {
  const p = z.object({ date: isoDate, entryType: z.enum(["breakfast", "lunch", "dinner", "side"]), recipeId: z.string().min(1).max(80) }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  res.status(201).json(await food.once(req.params.householdId, req.auth!.user.id, idem(req), () => food.addPlan(p.data.date, p.data.entryType, p.data.recipeId)));
}));
foodRouter.delete(`${H}/plan/:id`, guard("write"), wrap(async (req, res) => { await food.removePlan(Number(req.params.id)); res.json({ ok: true }); }));
foodRouter.post(`${H}/plan/to-shopping`, guard("write"), wrap(async (req, res) => {
  const p = z.object({ start: isoDate, end: isoDate }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  const r = await food.planToShopping(req.params.householdId, p.data.start, p.data.end);
  audit(req, "food.plan.to-shopping", r);
  res.json(r);
}));
