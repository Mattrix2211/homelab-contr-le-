import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { auditRepo } from "../db/repo.js";
import { canAccessSpace, householdsOf, spacesVisibleTo, memberLevel } from "../engines/households.js";
import { financeEngine } from "../engines/finance/pool.js";
import { mapRows, parseCsv, type CsvMapping } from "../engines/finance/csv.js";
import { savingsProgress, summarizeLoan } from "../engines/finance/loan.js";
import { groupDuplicates } from "../engines/finance/accounts.js";
import { toCsv, type ExportRow } from "../engines/finance/export.js";
import { db } from "../db/client.js";
import { randomUUID } from "node:crypto";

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
  const exists = /^account_exists:(.+)$/.exec(message);
  if (exists) return res.status(409).json({ error: "account_exists", accountId: exists[1] });
  const status = /^(invalid_|import_failed)/.test(message) ? 400
    : message === "account_has_transactions" || message === "account_linked" || message === "account_changed" ? 409
    : message === "account_not_found" ? 404
    : message === "worker_timeout" ? 504 : 502;
  res.status(status).json({ error: message });
}
function audit(req: Request, action: string, params?: Record<string, unknown>) {
  auditRepo.record({ userId: req.auth!.user.id, userDisplayName: req.auth!.user.display_name, action, target: req.params.spaceId, params, result: "success" });
}

// ---- accounts ----
// Idempotency: a request carrying the same `Idempotency-Key` returns the first result (also while the first is still running).
const inflight = new Map<string, Promise<{ status: number; body: unknown }>>();
async function idempotent(req: Request, op: string, run: () => Promise<{ status: number; body: unknown }>): Promise<{ status: number; body: unknown }> {
  const key = String(req.header("idempotency-key") ?? "").slice(0, 80);
  if (!key) return run();
  const id = `${req.params.spaceId}:${key}`;
  const saved = db.prepare("SELECT status, response FROM finance_ops WHERE space_id = ? AND op_key = ?").get(req.params.spaceId, key) as { status: number; response: string } | undefined;
  if (saved) return { status: saved.status, body: JSON.parse(saved.response) };
  const running = inflight.get(id);
  if (running) return running;
  const p = run().then((r) => {
    if (r.status < 500) db.prepare("INSERT OR IGNORE INTO finance_ops (space_id, op_key, op, status, response) VALUES (?, ?, ?, ?, ?)").run(req.params.spaceId, key, op, r.status, JSON.stringify(r.body));
    return r;
  }).finally(() => inflight.delete(id));
  inflight.set(id, p);
  return p;
}
const wrap = (e: unknown) => { const m = e instanceof Error ? e.message : "finance_error"; const x = /^account_exists:(.+)$/.exec(m); return x ? { status: 409, body: { error: "account_exists", accountId: x[1] } } : null; };

financeRouter.get("/:spaceId/accounts", guard("read"), async (req, res) => {
  try { res.json({ accounts: await engine(req, "accounts", { includeClosed: req.query.closed === "1" }) }); } catch (e) { fail(res, e); }
});

financeRouter.post("/:spaceId/accounts", guard("write"), async (req, res) => {
  const p = z.object({ name: z.string().trim().min(1).max(80), openingBalance: z.number().int().min(-1e12).max(1e12).default(0), offbudget: z.boolean().default(false) }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  try {
    const out = await idempotent(req, "account.create", async () => {
      try { const r = await engine(req, "createAccount", p.data); audit(req, "finance.account.create", { name: p.data.name }); return { status: 201, body: r }; }
      catch (e) { const w = wrap(e); if (w) return w; throw e; }
    });
    res.status(out.status).json(out.body);
  } catch (e) { fail(res, e); }
});

// Accounts that look like the same one entered twice (same name once normalised): the starting point of the clean-up procedure.
financeRouter.get("/:spaceId/accounts/duplicates", guard("read"), async (req, res) => {
  try {
    const accounts = (await engine(req, "accounts", { includeClosed: false })) as { id: string; name: string; balance: number; offbudget: boolean }[];
    const out = [];
    for (const g of groupDuplicates(accounts)) {
      const items = [];
      for (const a of g.accounts) items.push({ ...a, usage: await engine(req, "accountUsage", { id: a.id }), links: accountLinks(req.params.spaceId, a.id) });
      out.push({ name: g.name, accounts: items });
    }
    res.json({ duplicates: out });
  } catch (e) { fail(res, e); }
});

function accountLinks(spaceId: string, accountId: string): string[] {
  const links: string[] = [];
  for (const r of db.prepare("SELECT name, kind FROM finance_goals WHERE space_id = ? AND data LIKE ?").all(spaceId, `%"accountId":"${accountId}"%`) as { name: string; kind: string }[]) links.push(`${r.kind === "loan" ? "Crédit" : "Objectif d’épargne"} « ${r.name} »`);
  const n = (db.prepare("SELECT COUNT(*) AS n FROM asset_records WHERE ref LIKE ?").get(`finance:${accountId}:%`) as { n: number }).n;
  if (n > 0) links.push(`${n} relevé(s) d’un bien, véhicule ou animal`);
  return links;
}

financeRouter.patch("/:spaceId/accounts/:accountId", guard("write"), async (req, res) => {
  const p = z.object({ name: z.string().trim().min(1).max(80).optional(), offbudget: z.boolean().optional() }).safeParse(req.body);
  if (!p.success || (p.data.name === undefined && p.data.offbudget === undefined)) return res.status(400).json({ error: "invalid_input" });
  try { await engine(req, "updateAccount", { id: req.params.accountId, ...p.data }); audit(req, "finance.account.update", { accountId: req.params.accountId, fields: Object.keys(p.data) }); res.json({ ok: true }); }
  catch (e) { fail(res, e); }
});

financeRouter.post("/:spaceId/accounts/:accountId/close", guard("write"), async (req, res) => {
  const p = z.object({ transferAccountId: z.string().max(64).optional() }).safeParse(req.body ?? {});
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  try { await engine(req, "closeAccount", { id: req.params.accountId, ...p.data }); audit(req, "finance.account.close", { accountId: req.params.accountId, transfer: !!p.data.transferAccountId }); res.json({ ok: true }); }
  catch (e) { fail(res, e); }
});

financeRouter.post("/:spaceId/accounts/:accountId/reopen", guard("write"), async (req, res) => {
  try { await engine(req, "reopenAccount", { id: req.params.accountId }); audit(req, "finance.account.reopen", { accountId: req.params.accountId }); res.json({ ok: true }); }
  catch (e) { fail(res, e); }
});

// Review before correcting an account created by mistake: classified entries (starting balance vs real operations vs transfers),
// links, and the consequence on the on-budget total. Read-only.
financeRouter.get("/:spaceId/accounts/:accountId/review", guard("read"), async (req, res) => {
  try {
    const r = (await engine(req, "accountReview", { id: req.params.accountId })) as any;
    const links = accountLinks(req.params.spaceId, r.id);
    const operations = r.entries.filter((e: any) => e.kind !== "starting").length;
    const eligible = operations === 0 && r.schedules === 0 && links.length === 0;
    const reasons: string[] = [];
    if (operations > 0) reasons.push(`${operations} opération(s) réelle(s) : ne jamais supprimer, clôturer le compte`);
    if (r.schedules > 0) reasons.push(`${r.schedules} échéancier(s) lié(s)`);
    for (const l of links) reasons.push(`Lié à : ${l}`);
    const onBudget = !r.offbudget && !r.closed;
    res.json({
      account: { id: r.id, name: r.name, balance: r.balance, offbudget: r.offbudget, closed: r.closed },
      entries: r.entries, operations, startingCents: r.startingCents, links, schedules: r.schedules, eligible, reasons,
      // consequence on the on-budget total: before = total including this account, after = without it
      budgetTotalBefore: r.budgetTotalWithout + (onBudget ? r.balance : 0), budgetTotalAfter: r.budgetTotalWithout,
    });
  } catch (e) { fail(res, e); }
});

// Permanent deletion: only an account created by mistake (nothing but starting-balance entries, no schedule, no link), only with the
// exact account name AND the exact starting amount that was reviewed. Real transactions are never deleted automatically.
financeRouter.delete("/:spaceId/accounts/:accountId", guard("write"), async (req, res) => {
  const p = z.object({ confirmName: z.string().min(1).max(80), startingCents: z.number().int() }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "confirmation_required" });
  try {
    const accounts = (await engine(req, "accounts", { includeClosed: true })) as { id: string; name: string; balance: number }[];
    const acc = accounts.find((a) => a.id === req.params.accountId);
    if (!acc) return res.status(404).json({ error: "not_found" });
    if (acc.name.trim() !== p.data.confirmName.trim()) return res.status(400).json({ error: "confirmation_mismatch" });
    const links = accountLinks(req.params.spaceId, acc.id);
    if (links.length) return res.status(409).json({ error: "account_linked", links });
    const out = (await engine(req, "deleteAccount", { id: acc.id, startingCents: p.data.startingCents })) as { removedStartingCents: number };
    audit(req, "finance.account.delete", { accountId: acc.id, name: acc.name, balanceBeforeCents: acc.balance, removedStartingCents: out.removedStartingCents });
    res.json({ ok: true, removedStartingCents: out.removedStartingCents });
  } catch (e) { fail(res, e); }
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

// ---------- editing, transfers ----------
financeRouter.patch("/:spaceId/transactions/:id", guard("write"), async (req, res) => {
  const p = z.object({
    categoryId: z.string().max(64).nullable().optional(), payee: z.string().max(120).optional(), notes: z.string().max(300).optional(),
    date: isoDate.optional(), amount: z.number().int().min(-1e12).max(1e12).optional(),
  }).refine((v) => Object.keys(v).length > 0).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  try { await engine(req, "updateTransaction", { id: req.params.id, patch: p.data }); audit(req, "finance.transaction.update"); res.json({ ok: true }); } catch (e) { fail(res, e); }
});

financeRouter.delete("/:spaceId/transactions/:id", guard("write"), async (req, res) => {
  try { await engine(req, "deleteTransaction", { id: req.params.id }); audit(req, "finance.transaction.delete", { id: req.params.id }); res.json({ ok: true }); } catch (e) { fail(res, e); }
});

financeRouter.post("/:spaceId/transfers", guard("write"), async (req, res) => {
  const p = z.object({ fromAccountId: z.string().max(64), toAccountId: z.string().max(64), date: isoDate, amount: z.number().int().min(1).max(1e12), notes: z.string().max(300).optional() }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  try { await engine(req, "addTransfer", p.data); audit(req, "finance.transfer"); res.status(201).json({ ok: true }); } catch (e) { fail(res, e); }
});

// ---------- categorisation rules ----------
financeRouter.get("/:spaceId/rules", guard("read"), async (req, res) => {
  try { res.json({ rules: await engine(req, "rules") }); } catch (e) { fail(res, e); }
});
financeRouter.post("/:spaceId/rules", guard("write"), async (req, res) => {
  const p = z.object({ contains: z.string().min(2).max(80), categoryId: z.string().min(1).max(64) }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  try { const r = await engine(req, "createRule", p.data); audit(req, "finance.rule.create"); res.status(201).json(r); } catch (e) { fail(res, e); }
});
financeRouter.delete("/:spaceId/rules/:id", guard("write"), async (req, res) => {
  try { await engine(req, "deleteRule", { id: req.params.id }); audit(req, "finance.rule.delete"); res.json({ ok: true }); } catch (e) { fail(res, e); }
});
financeRouter.post("/:spaceId/rules/apply", guard("write"), async (req, res) => {
  try { const r = await engine(req, "applyRules"); audit(req, "finance.rule.apply", r); res.json(r); } catch (e) { fail(res, e); }
});

// ---------- recurring schedules (subscriptions, contracts, income, loan payments) ----------
const KINDS = ["subscription", "contract", "income", "loan", "other"] as const;
financeRouter.get("/:spaceId/schedules", guard("read"), async (req, res) => {
  try {
    const list: any[] = await engine(req, "schedules");
    const kinds = new Map((db.prepare("SELECT schedule_id, kind FROM finance_schedule_meta WHERE space_id = ?").all(req.params.spaceId) as { schedule_id: string; kind: string }[]).map((r) => [r.schedule_id, r.kind]));
    const perYear = (s: any) => Math.abs(s.amount) * (s.frequency === "weekly" ? 52 / s.interval : s.frequency === "yearly" ? 1 / s.interval : 12 / s.interval);
    const schedules = list.map((s) => ({ ...s, kind: kinds.get(s.id) ?? "other", yearlyCostCents: Math.round(perYear(s)) }));
    const monthlyCommitments = schedules.filter((s) => s.amount < 0 && s.kind !== "income").reduce((t, s) => t + s.yearlyCostCents / 12, 0);
    res.json({ schedules, monthlyCommitmentsCents: Math.round(monthlyCommitments) });
  } catch (e) { fail(res, e); }
});
financeRouter.post("/:spaceId/schedules", guard("write"), async (req, res) => {
  const p = z.object({
    name: z.string().min(1).max(80), accountId: z.string().max(64), amount: z.number().int().min(-1e12).max(1e12).refine((n) => n !== 0),
    start: isoDate, frequency: z.enum(["weekly", "monthly", "yearly"]), interval: z.number().int().min(1).max(24).default(1), kind: z.enum(KINDS),
  }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  try {
    const r = await engine(req, "createSchedule", p.data);
    db.prepare("INSERT OR REPLACE INTO finance_schedule_meta (space_id, schedule_id, kind) VALUES (?, ?, ?)").run(req.params.spaceId, r.id, p.data.kind);
    audit(req, "finance.schedule.create", { kind: p.data.kind });
    res.status(201).json(r);
  } catch (e) { fail(res, e); }
});
financeRouter.delete("/:spaceId/schedules/:id", guard("write"), async (req, res) => {
  try {
    await engine(req, "deleteSchedule", { id: req.params.id });
    db.prepare("DELETE FROM finance_schedule_meta WHERE space_id = ? AND schedule_id = ?").run(req.params.spaceId, req.params.id);
    audit(req, "finance.schedule.delete");
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

// ---------- indicators and forecast ----------
financeRouter.get("/:spaceId/stats", guard("read"), async (req, res) => {
  const p = z.object({ months: z.coerce.number().int().min(1).max(24).default(6), endMonth: month }).safeParse(req.query);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  try { res.json(await engine(req, "stats", p.data)); } catch (e) { fail(res, e); }
});
financeRouter.get("/:spaceId/forecast", guard("read"), async (req, res) => {
  const p = z.object({ months: z.coerce.number().int().min(1).max(24).default(6) }).safeParse(req.query);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  try { res.json(await engine(req, "forecast", p.data)); } catch (e) { fail(res, e); }
});

// ---------- savings goals and loans ----------
const goalData = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("savings"), name: z.string().min(1).max(80), targetCents: z.number().int().min(1).max(1e12), accountId: z.string().max(64), deadline: isoDate.nullable().default(null) }),
  z.object({ kind: z.literal("loan"), name: z.string().min(1).max(80), principalCents: z.number().int().min(1).max(1e12), annualRatePct: z.number().min(0).max(30), months: z.number().int().min(1).max(600), startDate: isoDate }),
]);

financeRouter.get("/:spaceId/goals", guard("read"), async (req, res) => {
  const rows = db.prepare("SELECT id, kind, name, data FROM finance_goals WHERE space_id = ? ORDER BY created_at").all(req.params.spaceId) as { id: string; kind: string; name: string; data: string }[];
  try {
    const accounts: any[] = rows.some((r) => r.kind === "savings") ? await engine(req, "accounts") : [];
    const goals = rows.map((r) => {
      const d = JSON.parse(r.data);
      if (r.kind === "savings") {
        const current = accounts.find((a) => a.id === d.accountId)?.balance ?? 0;
        return { id: r.id, kind: r.kind, name: r.name, ...d, currentCents: current, ...savingsProgress({ targetCents: d.targetCents, currentCents: current, deadline: d.deadline }) };
      }
      return { id: r.id, kind: r.kind, name: r.name, ...d, ...summarizeLoan(d) };
    });
    res.json({ goals });
  } catch (e) { fail(res, e); }
});
financeRouter.post("/:spaceId/goals", guard("write"), (req, res) => {
  const p = goalData.safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  const { kind, name, ...data } = p.data;
  const id = randomUUID();
  db.prepare("INSERT INTO finance_goals (id, space_id, kind, name, data) VALUES (?, ?, ?, ?, ?)").run(id, req.params.spaceId, kind, name, JSON.stringify(data));
  audit(req, "finance.goal.create", { kind });
  res.status(201).json({ id });
});
financeRouter.delete("/:spaceId/goals/:id", guard("write"), (req, res) => {
  const r = db.prepare("DELETE FROM finance_goals WHERE id = ? AND space_id = ?").run(req.params.id, req.params.spaceId);
  if (r.changes === 0) return res.status(404).json({ error: "not_found" });
  audit(req, "finance.goal.delete");
  res.json({ ok: true });
});

// ---------- export ----------
financeRouter.get("/:spaceId/export", guard("read"), async (req, res) => {
  const p = z.object({ from: isoDate, to: isoDate }).safeParse(req.query);
  if (!p.success || p.data.from > p.data.to) return res.status(400).json({ error: "invalid_input" });
  try {
    const [accounts, groups] = await Promise.all([engine(req, "accounts") as Promise<any[]>, engine(req, "categories") as Promise<any[]>]);
    const cat = new Map(groups.flatMap((g) => g.categories.map((c: any) => [c.id, c.name] as const)));
    const rows: ExportRow[] = [];
    for (const a of accounts) {
      for (const t of (await engine(req, "transactions", { accountId: a.id, from: p.data.from, to: p.data.to })) as any[]) {
        rows.push({ account: a.name, date: t.date, payee: t.payee, category: t.category ? String(cat.get(t.category) ?? "") : "", notes: t.notes, amount: t.amount, kind: t.starting ? "solde initial" : t.transfer ? "virement" : t.amount < 0 ? "dépense" : "revenu" });
      }
    }
    rows.sort((x, y) => x.date.localeCompare(y.date) || x.account.localeCompare(y.account));
    audit(req, "finance.export", { rows: rows.length });
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="transactions-${p.data.from}_${p.data.to}.csv"`);
    res.send(toCsv(rows));
  } catch (e) { fail(res, e); }
});
