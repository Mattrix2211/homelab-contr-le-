import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { auditRepo } from "../db/repo.js";
import { db } from "../db/client.js";
import { canAccessSpace } from "../engines/households.js";
import * as home from "../engines/home.js";
import { homeAssistantAvailable } from "../integrations/homeassistant.js";

export const homeRouter = Router();

// Maison & énergie data is the household's: access = member with the right level on the "home" module of the
// COMMON space; the technical role never matters (same rule as routes/food.ts).
function guard(need: "read" | "write") {
  return (req: Request, res: Response, next: NextFunction) => {
    const common = db.prepare("SELECT id FROM spaces WHERE household_id = ? AND kind = 'common'").get(req.params.householdId) as { id: string } | undefined;
    const uid = req.auth!.user.id;
    if (!common || !canAccessSpace(uid, common.id, "home", "read")) return res.status(404).json({ error: "not_found" });
    if (need === "write" && !canAccessSpace(uid, common.id, "home", "write")) return res.status(403).json({ error: "read_only" });
    next();
  };
}

function fail(res: Response, err: unknown) {
  const m = err instanceof Error ? err.message : "home_error";
  const status = /^home_assistant_(unavailable|unreachable)$/.test(m) ? 503
    : ["invalid_input", "not_commandable", "entity_not_selected"].includes(m) ? 400
    : ["command_not_allowed", "setpoint_out_of_range", "entity_not_allowed"].includes(m) ? 403
    : m === "not_found" ? 404 : 502;
  res.status(status).json({ error: status === 502 && !/^home_assistant_/.test(m) ? "home_error" : m });
}
const wrap = (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response) => fn(req, res).catch((e) => fail(res, e));
function audit(req: Request, action: string, params?: Record<string, unknown>, result: "success" | "denied" | "error" = "success", error?: string) {
  auditRepo.record({ userId: req.auth!.user.id, userDisplayName: req.auth!.user.display_name, action, target: req.params.householdId, params, result, error });
}
const H = "/:householdId";

homeRouter.get(`${H}/status`, guard("read"), (_req, res) => { res.json({ homeAssistant: homeAssistantAvailable() }); });

// ----- entity selection -----
homeRouter.get(`${H}/discover`, guard("write"), wrap(async (req, res) => {
  const selected = new Set(home.listEntities(req.params.householdId).map((e) => e.entityId));
  res.json({ entities: (await home.discover()).map((d) => ({ ...d, selected: selected.has(d.entityId) })) });
}));
homeRouter.get(`${H}/entities`, guard("read"), (req, res) => { res.json({ entities: home.listEntities(req.params.householdId) }); });
homeRouter.put(`${H}/entities`, guard("write"), wrap(async (req, res) => {
  const p = z.object({
    entities: z.array(z.object({
      entityId: z.string().max(120), label: z.string().max(60), room: z.string().max(40).optional(), commandable: z.boolean().optional(), kind: z.string().max(20),
    })).max(150),
  }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  const rows = home.normalizeSelection(p.data.entities);
  home.replaceEntities(req.params.householdId, rows);
  audit(req, "home.entities.update", { count: rows.length, commandable: rows.filter((r) => r.commandable).map((r) => r.entityId) });
  res.json({ entities: rows });
}));

// ----- dashboard + commands -----
homeRouter.get(`${H}/dashboard`, guard("read"), wrap(async (req, res) => { res.json(await home.dashboard(req.params.householdId)); }));

homeRouter.post(`${H}/command`, guard("write"), wrap(async (req, res) => {
  const p = z.object({ entityId: z.string().max(120), command: z.enum(home.COMMAND_NAMES), temperature: z.number().optional() }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  const { entityId, command, temperature } = p.data;
  const params = { entityId, command, ...(temperature !== undefined ? { temperature } : {}) };
  const refuse = (code: string) => { audit(req, "home.command", params, "denied", code); fail(res, new Error(code)); };
  // 1. allowlist: only entities the household selected AND marked commandable
  const entity = home.getEntity(req.params.householdId, entityId);
  if (!entity || !entity.commandable) return refuse("entity_not_allowed");
  // 2. closed set of domains/services and safe setpoints
  let call: home.ServiceCall;
  try { call = home.resolveCommand(entityId, command, temperature); } catch (e) { return refuse(e instanceof Error ? e.message : "command_not_allowed"); }
  try {
    await home.runCommand(call);
  } catch (e) {
    audit(req, "home.command", params, "error", e instanceof Error ? e.message : "error");
    throw e;
  }
  audit(req, "home.command", params);
  res.json({ ok: true });
}));

// ----- energy -----
homeRouter.get(`${H}/energy`, guard("read"), wrap(async (req, res) => { res.json(await home.energyReport(req.params.householdId)); }));
homeRouter.get(`${H}/energy/settings`, guard("read"), (req, res) => { res.json(home.getSettings(req.params.householdId)); });
const price = z.number().min(0).max(10);
homeRouter.put(`${H}/energy/settings`, guard("write"), wrap(async (req, res) => {
  const p = z.object({
    powerEntity: z.string().max(120).nullable(), energyEntity: z.string().max(120).nullable(),
    tariff: z.object({
      priceKwh: price.nullable(),
      offpeak: z.object({ priceKwh: price, start: z.string(), end: z.string() }).nullable(),
    }),
  }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  home.saveSettings(req.params.householdId, p.data);
  home.clearHomeCaches();
  audit(req, "home.energy.settings", { power: p.data.powerEntity, energy: p.data.energyEntity });
  res.json(home.getSettings(req.params.householdId));
}));

// ----- alerts -----
homeRouter.get(`${H}/alerts`, guard("read"), wrap(async (req, res) => { res.json({ breaches: await home.evaluateHomeAlerts(req.params.householdId) }); }));
homeRouter.get(`${H}/alerts/rules`, guard("read"), (req, res) => { res.json({ rules: home.listRules(req.params.householdId) }); });
homeRouter.post(`${H}/alerts/rules`, guard("write"), wrap(async (req, res) => {
  const p = z.object({ entityId: z.string().max(120), op: z.enum(["lt", "gt"]), threshold: z.number().min(-100000).max(1000000) }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  const id = home.addRule(req.params.householdId, p.data.entityId, p.data.op, p.data.threshold);
  audit(req, "home.alert.create", { id, ...p.data });
  res.status(201).json({ id });
}));
homeRouter.put(`${H}/alerts/rules/:id`, guard("write"), wrap(async (req, res) => {
  const p = z.object({ enabled: z.boolean() }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  if (!home.setRuleEnabled(req.params.householdId, req.params.id, p.data.enabled)) return res.status(404).json({ error: "not_found" });
  audit(req, "home.alert.update", { id: req.params.id, enabled: p.data.enabled });
  res.json({ ok: true });
}));
homeRouter.delete(`${H}/alerts/rules/:id`, guard("write"), wrap(async (req, res) => {
  if (!home.deleteRule(req.params.householdId, req.params.id)) return res.status(404).json({ error: "not_found" });
  audit(req, "home.alert.delete", { id: req.params.id });
  res.json({ ok: true });
}));
