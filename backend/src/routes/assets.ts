import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { db } from "../db/client.js";
import { auditRepo } from "../db/repo.js";
import { canAccessSpace, householdsOf, spacesVisibleTo } from "../engines/households.js";
import { financeEngine } from "../engines/finance/pool.js";
import {
  DATA_SCHEMAS, MODULE_OF, addMonthsIso, assetView, getAsset, loadRecords, recordBody, recordView, summarize, validateRecord,
  type AssetKind, type AssetRow, type RecordRow,
} from "../engines/assets.js";

// Un seul routeur pour véhicules, animaux et immobilier : le module qui gouverne l'accès dépend du type d'actif.
export const assetsRouter = Router();

const kindParam = z.enum(["vehicle", "pet", "property"]);
const iso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

assetsRouter.get("/spaces", (req, res) => {
  const k = kindParam.safeParse(req.query.kind);
  if (!k.success) return res.status(400).json({ error: "invalid_input" });
  const uid = req.auth!.user.id;
  const mod = MODULE_OF[k.data];
  const out: { spaceId: string; household: string; kind: string; canWrite: boolean; canPostFinance: boolean }[] = [];
  for (const h of householdsOf(uid)) for (const s of spacesVisibleTo(uid, h.id)) {
    if (!canAccessSpace(uid, s.id, mod, "read")) continue;
    out.push({ spaceId: s.id, household: h.name, kind: s.kind, canWrite: canAccessSpace(uid, s.id, mod, "write"), canPostFinance: canAccessSpace(uid, s.id, "finance", "write") });
  }
  res.json({ spaces: out });
});

const audit = (req: Request, action: string, params?: Record<string, unknown>) =>
  auditRepo.record({ userId: req.auth!.user.id, userDisplayName: req.auth!.user.display_name, action, target: req.params.spaceId, params, result: "success" });

// Contrôle d'accès : l'espace ET le module du type d'actif. Introuvable / hors périmètre = 404 (pas de fuite d'existence).
function check(req: Request, res: Response, kind: AssetKind, need: "read" | "write"): boolean {
  const uid = req.auth!.user.id;
  const mod = MODULE_OF[kind];
  if (!canAccessSpace(uid, req.params.spaceId, mod, "read")) { res.status(404).json({ error: "not_found" }); return false; }
  if (need === "write" && !canAccessSpace(uid, req.params.spaceId, mod, "write")) { res.status(403).json({ error: "read_only" }); return false; }
  return true;
}
// Routes avec :id — l'actif détermine le module. Hors espace ou hors module = 404.
function withAsset(need: "read" | "write") {
  return (req: Request, res: Response, next: NextFunction) => {
    const a = getAsset(req.params.spaceId, req.params.id);
    if (!a) return res.status(404).json({ error: "not_found" });
    if (!check(req, res, a.kind, need)) return;
    res.locals.asset = a;
    next();
  };
}
const S = "/:spaceId/assets";

function headline(a: AssetRow) {
  return summarize(a, loadRecords(a.id));
}

assetsRouter.get(S, (req, res) => {
  const p = z.object({ kind: kindParam, archived: z.enum(["0", "1"]).default("0") }).safeParse(req.query);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  if (!check(req, res, p.data.kind, "read")) return;
  const rows = db.prepare(`SELECT * FROM assets WHERE space_id = ? AND kind = ? ${p.data.archived === "1" ? "" : "AND archived_at IS NULL"} ORDER BY archived_at IS NOT NULL, name LIMIT 200`).all(req.params.spaceId, p.data.kind) as AssetRow[];
  res.json({ assets: rows.map((a) => ({ ...assetView(a), summary: headline(a) })) });
});

const createBody = z.object({ kind: kindParam, name: z.string().trim().min(1).max(120), data: z.record(z.unknown()).default({}) });
assetsRouter.post(S, (req, res) => {
  const p = createBody.safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  if (!check(req, res, p.data.kind, "write")) return;
  const d = DATA_SCHEMAS[p.data.kind].safeParse(p.data.data);
  if (!d.success) return res.status(400).json({ error: "invalid_input" });
  const id = randomUUID();
  db.prepare("INSERT INTO assets (id, space_id, kind, name, data) VALUES (?, ?, ?, ?, ?)").run(id, req.params.spaceId, p.data.kind, p.data.name, JSON.stringify(d.data));
  audit(req, "assets.create", { kind: p.data.kind });
  res.status(201).json({ id });
});

assetsRouter.patch(`${S}/:id`, withAsset("write"), (req, res) => {
  const a = res.locals.asset as AssetRow;
  const p = z.object({ name: z.string().trim().min(1).max(120).optional(), data: z.record(z.unknown()).optional(), archived: z.boolean().optional() }).refine((v) => Object.keys(v).length > 0).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  let data = a.data;
  if (p.data.data) {
    const d = DATA_SCHEMAS[a.kind].safeParse(p.data.data);
    if (!d.success) return res.status(400).json({ error: "invalid_input" });
    data = JSON.stringify(d.data);
  }
  db.prepare("UPDATE assets SET name = ?, data = ?, archived_at = ? WHERE id = ? AND space_id = ?").run(
    p.data.name ?? a.name, data, p.data.archived === undefined ? a.archived_at : p.data.archived ? a.archived_at ?? new Date().toISOString() : null, a.id, a.space_id);
  audit(req, "assets.update", { kind: a.kind });
  res.json({ ok: true });
});

assetsRouter.delete(`${S}/:id`, withAsset("write"), (req, res) => {
  const a = res.locals.asset as AssetRow;
  db.prepare("DELETE FROM assets WHERE id = ? AND space_id = ?").run(a.id, a.space_id); // les relevés suivent (ON DELETE CASCADE)
  audit(req, "assets.delete", { kind: a.kind });
  res.json({ ok: true });
});

assetsRouter.get(`${S}/:id`, withAsset("read"), (req, res) => {
  const a = res.locals.asset as AssetRow;
  res.json({ asset: assetView(a) });
});
assetsRouter.get(`${S}/:id/summary`, withAsset("read"), (req, res) => {
  const a = res.locals.asset as AssetRow;
  res.json({ asset: assetView(a), summary: headline(a) });
});
assetsRouter.get(`${S}/:id/records`, withAsset("read"), (req, res) => {
  const a = res.locals.asset as AssetRow;
  const k = typeof req.query.kind === "string" ? req.query.kind : undefined;
  res.json({ records: loadRecords(a.id).filter((r) => !k || r.kind === k) });
});

// ---- publication dans Finances (sans second moteur) : jamais deux fois pour un même relevé ----
const PENDING = "finance:pending";
type PostResult = { status: "posted" | "already" | "failed" | "pending"; ref?: string };
async function postToFinance(spaceId: string, a: AssetRow, r: RecordRow, target: { accountId: string; categoryId?: string | null }): Promise<PostResult> {
  // réservation atomique : une seule requête peut passer de NULL à « pending »
  const claim = db.prepare("UPDATE asset_records SET ref = ? WHERE id = ? AND ref IS NULL").run(PENDING, r.id);
  if (claim.changes === 0) {
    const cur = (db.prepare("SELECT ref FROM asset_records WHERE id = ?").get(r.id) as { ref: string | null } | undefined)?.ref ?? null;
    return cur === PENDING ? { status: "pending" } : { status: "already", ref: cur ?? undefined };
  }
  const cents = r.amount_cents ?? 0;
  const income = r.kind === "rent";
  try {
    await financeEngine().call(spaceId, "addTransaction", {
      accountId: target.accountId, date: r.date, amount: income ? cents : -cents, payee: (r.note || a.name).slice(0, 120), categoryId: target.categoryId ?? null, notes: `Master Dashboard · ${a.name}`.slice(0, 300),
    });
  } catch {
    db.prepare("UPDATE asset_records SET ref = NULL WHERE id = ? AND ref = ?").run(r.id, PENDING);
    return { status: "failed" };
  }
  const ref = `finance:${target.accountId}:${r.date}`;
  db.prepare("UPDATE asset_records SET ref = ? WHERE id = ?").run(ref, r.id);
  return { status: "posted", ref };
}
const mayPost = (uid: string, spaceId: string) => canAccessSpace(uid, spaceId, "finance", "write");

assetsRouter.post(`${S}/:id/records`, withAsset("write"), async (req, res) => {
  const a = res.locals.asset as AssetRow;
  const p = recordBody.safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  const bad = validateRecord(a.kind, p.data);
  if (bad) return res.status(400).json({ error: bad });
  if (p.data.postToFinance && !mayPost(req.auth!.user.id, a.space_id)) return res.status(403).json({ error: "finance_forbidden" });
  const id = p.data.clientId ?? randomUUID();
  const existing = db.prepare("SELECT * FROM asset_records WHERE id = ?").get(id) as RecordRow | undefined;
  if (existing) {
    // double envoi du même formulaire : on renvoie le relevé existant (de cet actif seulement), sans rien republier
    if (existing.asset_id !== a.id) return res.status(409).json({ error: "conflict" });
    return res.json({ id, duplicate: true, record: recordView(existing) });
  }
  const extra: Record<string, number> = {};
  if (p.data.odometerKm != null) extra.odometerKm = p.data.odometerKm;
  if (p.data.nextKm != null) extra.nextKm = p.data.nextKm;
  db.prepare("INSERT INTO asset_records (id, asset_id, kind, date, amount_cents, value, note, due_date, extra, renew_months) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .run(id, a.id, p.data.kind, p.data.date, p.data.amountCents ?? null, p.data.value ?? null, p.data.note ?? "", p.data.dueDate ?? null, JSON.stringify(extra), p.data.renewMonths ?? null);
  audit(req, "assets.record.create", { kind: a.kind, record: p.data.kind });
  let finance: PostResult | undefined;
  if (p.data.postToFinance) {
    finance = await postToFinance(a.space_id, a, db.prepare("SELECT * FROM asset_records WHERE id = ?").get(id) as RecordRow, p.data.postToFinance);
    audit(req, "assets.record.finance", { status: finance.status });
  }
  res.status(201).json({ id, finance, record: recordView(db.prepare("SELECT * FROM asset_records WHERE id = ?").get(id) as RecordRow) });
});

// Publier (ou republier après un échec) un relevé existant dans Finances.
assetsRouter.post(`${S}/:id/records/:rid/post-finance`, withAsset("write"), async (req, res) => {
  const a = res.locals.asset as AssetRow;
  const p = z.object({ accountId: z.string().min(1).max(64), categoryId: z.string().max(64).nullable().optional() }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  const r = db.prepare("SELECT * FROM asset_records WHERE id = ? AND asset_id = ?").get(req.params.rid, a.id) as RecordRow | undefined;
  if (!r) return res.status(404).json({ error: "not_found" });
  if (!(r.amount_cents && r.amount_cents > 0)) return res.status(400).json({ error: "amount_required" });
  if (!mayPost(req.auth!.user.id, a.space_id)) return res.status(403).json({ error: "finance_forbidden" });
  const out = await postToFinance(a.space_id, a, r, p.data);
  audit(req, "assets.record.finance", { status: out.status });
  res.status(out.status === "failed" ? 502 : 200).json({ finance: out });
});

const patchBody = z.object({
  date: iso.optional(), amountCents: z.number().int().min(0).max(1e12).nullable().optional(), value: z.number().finite().min(0).max(1e9).nullable().optional(),
  note: z.string().max(500).optional(), dueDate: iso.nullable().optional(), renewMonths: z.number().int().min(1).max(120).nullable().optional(), odometerKm: z.number().finite().min(0).max(5e6).nullable().optional(), nextKm: z.number().finite().min(0).max(5e6).nullable().optional(),
}).strict();
assetsRouter.patch(`${S}/:id/records/:rid`, withAsset("write"), (req, res) => {
  const a = res.locals.asset as AssetRow;
  const p = patchBody.refine((v) => Object.keys(v).length > 0).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  const r = db.prepare("SELECT * FROM asset_records WHERE id = ? AND asset_id = ?").get(req.params.rid, a.id) as RecordRow | undefined;
  if (!r) return res.status(404).json({ error: "not_found" });
  const cur = recordView(r);
  const merged = { kind: r.kind, date: p.data.date ?? cur.date, amountCents: p.data.amountCents === undefined ? cur.amountCents : p.data.amountCents, value: p.data.value === undefined ? cur.value : p.data.value,
    note: p.data.note ?? cur.note, dueDate: p.data.dueDate === undefined ? cur.dueDate : p.data.dueDate, odometerKm: p.data.odometerKm === undefined ? cur.odometerKm : p.data.odometerKm, nextKm: p.data.nextKm === undefined ? cur.nextKm : p.data.nextKm };
  const bad = validateRecord(a.kind, merged);
  if (bad) return res.status(400).json({ error: bad });
  const extra: Record<string, number> = {};
  if (merged.odometerKm != null) extra.odometerKm = merged.odometerKm;
  if (merged.nextKm != null) extra.nextKm = merged.nextKm;
  // un relevé déjà publié dans Finances ne change plus de montant/date ici (la transaction n'est pas réécrite)
  if (r.ref && (p.data.amountCents !== undefined || p.data.date !== undefined)) return res.status(409).json({ error: "already_posted" });
  db.prepare("UPDATE asset_records SET date = ?, amount_cents = ?, value = ?, note = ?, due_date = ?, extra = ?, renew_months = ? WHERE id = ?")
    .run(merged.date, merged.amountCents, merged.value, merged.note, merged.dueDate, JSON.stringify(extra), p.data.renewMonths === undefined ? r.renew_months : p.data.renewMonths, r.id);
  audit(req, "assets.record.update", { kind: a.kind });
  res.json({ ok: true });
});

// "Fait" keeps the due date in the history and, when a renewal period is set, creates the next occurrence. Idempotent: the renewal has a
// deterministic id, so a double tap / retry never creates two.
const completeBody = z.object({ doneDate: iso.optional() }).strict();
assetsRouter.post(`${S}/:id/records/:rid/complete`, withAsset("write"), (req, res) => {
  const a = res.locals.asset as AssetRow;
  const p = completeBody.safeParse(req.body ?? {});
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  const r = db.prepare("SELECT * FROM asset_records WHERE id = ? AND asset_id = ?").get(req.params.rid, a.id) as RecordRow | undefined;
  if (!r) return res.status(404).json({ error: "not_found" });
  if (!r.due_date) return res.status(400).json({ error: "no_due_date" });
  const nextId = `${r.id}:renew`;
  const existingNext = db.prepare("SELECT id, due_date FROM asset_records WHERE id = ?").get(nextId) as { id: string; due_date: string | null } | undefined;
  if (r.done_at) return res.json({ ok: true, alreadyDone: true, next: existingNext ? { id: existingNext.id, dueDate: existingNext.due_date } : null });
  const doneDate = p.data.doneDate ?? new Date().toISOString().slice(0, 10);
  let next: { id: string; dueDate: string } | null = null;
  db.transaction(() => {
    db.prepare("UPDATE asset_records SET done_at = ? WHERE id = ? AND done_at IS NULL").run(doneDate, r.id);
    if (r.renew_months) {
      const due = addMonthsIso(doneDate, r.renew_months);
      db.prepare("INSERT OR IGNORE INTO asset_records (id, asset_id, kind, date, amount_cents, value, note, due_date, extra, renew_months, renewed_from) VALUES (?, ?, ?, ?, NULL, NULL, ?, ?, '{}', ?, ?)")
        .run(nextId, a.id, r.kind, doneDate, r.note, due, r.renew_months, r.id);
      next = { id: nextId, dueDate: due };
    }
  })();
  audit(req, "assets.record.complete", { kind: a.kind, renewed: !!next });
  res.json({ ok: true, next });
});

assetsRouter.delete(`${S}/:id/records/:rid`, withAsset("write"), (req, res) => {
  const a = res.locals.asset as AssetRow;
  // a record already posted to Finances leaves its transaction there: make that consequence explicit before deleting
  const posted = db.prepare("SELECT ref FROM asset_records WHERE id = ? AND asset_id = ?").get(req.params.rid, a.id) as { ref: string | null } | undefined;
  if (posted?.ref && req.query.confirm !== "1") return res.status(409).json({ error: "finance_transaction_stays" });
  const r = db.prepare("DELETE FROM asset_records WHERE id = ? AND asset_id = ?").run(req.params.rid, a.id);
  if (!r.changes) return res.status(404).json({ error: "not_found" });
  audit(req, "assets.record.delete", { kind: a.kind });
  res.json({ ok: true });
});
