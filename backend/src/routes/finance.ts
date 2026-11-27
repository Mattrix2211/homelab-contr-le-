import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { auditRepo } from "../db/repo.js";
import { canAccessSpace, householdsOf, spacesVisibleTo, memberLevel } from "../engines/households.js";
import { financeEngine } from "../engines/finance/pool.js";
import { mapRows, parseCsv, type CsvMapping } from "../engines/finance/csv.js";

export const financeRouter = Router();

// Spaces the caller can use for finance (never derived from technical role).
financeRouter.get("/spaces", (req, res) => {
  const uid = req.auth!.user.id;
  const out: { spaceId: string; householdId: string; household: string; kind: string; name: string; canWrite: boolean }[] = [];
  for (const h of householdsOf(uid)) {
    for (const s of spacesVisibleTo(uid, h.id)) {
      if (!canAccessSpace(uid, s.id, "finance", "read")) continue;
      out.push({
        spaceId: s.id, householdId: h.id, household: h.name, kind: s.kind, name: s.name,
        canWrite: canAccessSpace(uid, s.id, "finance", "write") && (s.kind === "private" || memberLevel(h.id, uid, "finance") === "write"),
      });
    }
  }
  res.json({ spaces: out });
});

// Deny by default; a space the caller cannot access is reported as not found.
function guard(need: "read" | "write") {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!canAccessSpace(req.auth!.user.id, req.params.spaceId, "finance", need)) {
      return res.status(need === "write" && canAccessSpace(req.auth!.user.id, req.params.spaceId, "finance", "read") ? 403 : 404).json({
        error: need === "write" && canAccessSpace(req.auth!.user.id, req.params.spaceId, "finance", "read") ? "read_only" : "not_found",
      });
    }
    next();
  };
}

const engine = (req: Request, op: string, params?: unknown) => financeEngine().call(req.params.spaceId, op, params);
function fail(res: Response, err: unknown) {
  const message = err instanceof Error ? err.message : "finance_error";
  const status = /^(invalid_|import_failed)/.test(message) ? 400 : message === "worker_timeout" ? 504 : 502;
  res.status(status).json({ error: message });
}
function audit(req: Request, action: string, params?: Record<string, unknown>) {
  auditRepo.record({ userId: req.auth!.user.id, userDisplayName: req.auth!.user.display_name, action, target: req.params.spaceId, params, result: "success" });
}

financeRouter.get("/:spaceId/accounts", guard("read"), async (req, res) => {
  try { res.json({ accounts: await engine(req, "accounts") }); } catch (e) { fail(res, e); }
});

financeRouter.post("/:spaceId/accounts", guard("write"), async (req, res) => {
  const p = z.object({ name: z.string().min(1).max(80), openingBalance: z.number().int().min(-1e12).max(1e12).default(0), offbudget: z.boolean().default(false) }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  try { const r = await engine(req, "createAccount", p.data); audit(req, "finance.account.create"); res.status(201).json(r); } catch (e) { fail(res, e); }
});

financeRouter.get("/:spaceId/categories", guard("read"), async (req, res) => {
  try { res.json({ groups: await engine(req, "categories") }); } catch (e) { fail(res, e); }
});

financeRouter.post("/:spaceId/categories", guard("write"), async (req, res) => {
  const p = z.object({ group: z.string().min(1).max(60), name: z.string().min(1).max(60) }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  try { const r = await engine(req, "createCategory", p.data); audit(req, "finance.category.create"); res.status(201).json(r); } catch (e) { fail(res, e); }
});

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
financeRouter.get("/:spaceId/transactions", guard("read"), async (req, res) => {
  const p = z.object({ accountId: z.string().min(1).max(64), from: isoDate, to: isoDate }).safeParse(req.query);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  try { res.json({ transactions: await engine(req, "transactions", p.data) }); } catch (e) { fail(res, e); }
});

financeRouter.post("/:spaceId/transactions", guard("write"), async (req, res) => {
  const p = z.object({
    accountId: z.string().min(1).max(64), date: isoDate, amount: z.number().int().min(-1e12).max(1e12),
    payee: z.string().max(120).default(""), categoryId: z.string().max(64).nullable().optional(), notes: z.string().max(300).default(""),
  }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  try { const r = await engine(req, "addTransaction", p.data); audit(req, "finance.transaction.add"); res.status(201).json(r); } catch (e) { fail(res, e); }
});

const mappingSchema = z.object({
  dateCol: z.number().int().min(0).max(100), dateFormat: z.enum(["DMY", "YMD", "MDY"]),
  amountMode: z.enum(["single", "split"]),
  amountCol: z.number().int().min(0).max(100).optional(), debitCol: z.number().int().min(0).max(100).optional(), creditCol: z.number().int().min(0).max(100).optional(),
  labelCol: z.number().int().min(0).max(100), notesCol: z.number().int().min(0).max(100).optional(),
  decimal: z.enum([",", "."]), hasHeader: z.boolean(),
});
const MAX_CSV = 2_000_000;
const MAX_ROWS = 20_000;

// Preview needs read access only and never touches the engine.
financeRouter.post("/:spaceId/import/preview", guard("read"), (req, res) => {
  const p = z.object({ csv: z.string().max(MAX_CSV), mapping: mappingSchema.optional() }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  const table = parseCsv(p.data.csv);
  if (table.length > MAX_ROWS) return res.status(400).json({ error: "too_many_rows" });
  const result = p.data.mapping ? mapRows(table, p.data.mapping as CsvMapping) : null;
  res.json({ header: table[0] ?? [], sample: table.slice(0, 6), rowCount: table.length, parsed: result ? { ok: result.rows.length, errors: result.errors.slice(0, 20), errorCount: result.errors.length, rows: result.rows.slice(0, 5) } : null });
});

financeRouter.post("/:spaceId/import", guard("write"), async (req, res) => {
  const p = z.object({ accountId: z.string().min(1).max(64), csv: z.string().max(MAX_CSV), mapping: mappingSchema }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  const table = parseCsv(p.data.csv);
  if (table.length > MAX_ROWS) return res.status(400).json({ error: "too_many_rows" });
  const { rows, errors } = mapRows(table, p.data.mapping as CsvMapping);
  // Never half-import silently: any unreadable line aborts and is reported.
  if (errors.length > 0) return res.status(422).json({ error: "invalid_rows", errors: errors.slice(0, 20), errorCount: errors.length });
  if (rows.length === 0) return res.status(400).json({ error: "invalid_input" });
  try {
    const r = await engine(req, "importTransactions", { accountId: p.data.accountId, rows });
    audit(req, "finance.import", { rows: rows.length, ...r });
    res.json(r);
  } catch (e) { fail(res, e); }
});

const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
financeRouter.get("/:spaceId/budget/:month", guard("read"), async (req, res) => {
  if (!month.safeParse(req.params.month).success) return res.status(400).json({ error: "invalid_input" });
  try { res.json(await engine(req, "budgetMonth", { month: req.params.month })); } catch (e) { fail(res, e); }
});

financeRouter.put("/:spaceId/budget", guard("write"), async (req, res) => {
  const p = z.object({ month, categoryId: z.string().min(1).max(64), amount: z.number().int().min(0).max(1e12) }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  try { const r = await engine(req, "setBudget", p.data); audit(req, "finance.budget.set", { month: p.data.month }); res.json(r); } catch (e) { fail(res, e); }
});
