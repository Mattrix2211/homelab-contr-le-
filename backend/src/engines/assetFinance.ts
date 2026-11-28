import { db } from "../db/client.js";
import { auditRepo } from "../db/repo.js";
import { canAccessSpace } from "./households.js";
import { financeEngine } from "./finance/pool.js";
import type { AssetRow, RecordRow } from "./assets.js";

// Posting an asset record to Finances is IDEMPOTENT end to end: the transaction carries a deterministic `imported_id`, so Actual ignores a
// second import of the same record. That makes every retry safe, including after a crash between "transaction written" and "marker saved"
// (the record stays `finance:pending` and the reconciler below finishes the job with the author's CURRENT rights).
export const PENDING = "finance:pending";
export const STALE_MS = 90_000;
const MAX_ATTEMPTS = 20;
export type PostResult = { status: "posted" | "already" | "failed" | "pending"; ref?: string };
interface Target { accountId: string; categoryId?: string | null; userId: string; at: number; attempts: number }

const importedId = (recordId: string) => `md-asset-record:${recordId}`;
const refOf = (accountId: string, date: string) => `finance:${accountId}:${date}`;

async function send(spaceId: string, a: Pick<AssetRow, "name">, r: RecordRow, t: Pick<Target, "accountId" | "categoryId">) {
  const cents = r.amount_cents ?? 0;
  await financeEngine().call(spaceId, "importTransactions", {
    accountId: t.accountId,
    rows: [{ date: r.date, amount: r.kind === "rent" ? cents : -cents, payee: (r.note || a.name).slice(0, 120), importedId: importedId(r.id), notes: `Master Dashboard · ${a.name}`, categoryId: t.categoryId ?? null }],
  });
}

export async function postRecordToFinance(spaceId: string, a: AssetRow, r: RecordRow, target: { accountId: string; categoryId?: string | null }, userId: string): Promise<PostResult> {
  const cur = db.prepare("SELECT ref, finance_target FROM asset_records WHERE id = ?").get(r.id) as { ref: string | null; finance_target: string | null } | undefined;
  if (cur?.ref === PENDING) {
    const t = cur.finance_target ? (JSON.parse(cur.finance_target) as Target) : null;
    if (t && Date.now() - t.at > STALE_MS) { const out = await reconcileOne(r.id); return out ?? { status: "pending" }; }
    return { status: "pending" };
  }
  if (cur?.ref) return { status: "already", ref: cur.ref };
  // atomic reservation: only one request can move NULL -> pending
  const t: Target = { accountId: target.accountId, categoryId: target.categoryId ?? null, userId, at: Date.now(), attempts: 0 };
  const claim = db.prepare("UPDATE asset_records SET ref = ?, finance_target = ? WHERE id = ? AND ref IS NULL").run(PENDING, JSON.stringify(t), r.id);
  if (claim.changes === 0) return { status: "pending" };
  try {
    await send(spaceId, a, r, t);
  } catch {
    // The import is idempotent: if the worker died AFTER writing, a later retry is ignored by imported_id, never duplicated.
    db.prepare("UPDATE asset_records SET ref = NULL, finance_target = NULL WHERE id = ? AND ref = ?").run(r.id, PENDING);
    return { status: "failed" };
  }
  const ref = refOf(t.accountId, r.date);
  db.prepare("UPDATE asset_records SET ref = ?, finance_target = NULL WHERE id = ?").run(ref, r.id);
  return { status: "posted", ref };
}

const audit = (action: string, recordId: string, result: "success" | "error", error?: string) =>
  auditRepo.record({ userId: null, userDisplayName: "Réconciliation Finances", action, target: "asset-record", params: { record: recordId }, result, error });

function abandon(recordId: string, reason: string) {
  db.prepare("UPDATE asset_records SET ref = NULL, finance_target = NULL WHERE id = ? AND ref = ?").run(recordId, PENDING);
  audit("assets.record.finance.abandoned", recordId, "error", reason);
}

/** Finish ONE stale pending record. Returns null if it is not pending/stale. */
export async function reconcileOne(recordId: string): Promise<PostResult | null> {
  const row = db.prepare(
    `SELECT r.*, a.space_id AS sp, a.name AS aname FROM asset_records r JOIN assets a ON a.id = r.asset_id WHERE r.id = ? AND r.ref = ?`
  ).get(recordId, PENDING) as (RecordRow & { sp: string; aname: string; finance_target: string | null }) | undefined;
  if (!row) return null;
  const t = row.finance_target ? (JSON.parse(row.finance_target) as Target) : null;
  if (!t) { abandon(row.id, "no_target"); return { status: "failed" }; }
  if (Date.now() - t.at <= STALE_MS) return { status: "pending" };
  // runs with the AUTHOR'S current rights on the space, like automations: no access any more -> stop and say so
  if (!canAccessSpace(t.userId, row.sp, "finance", "write")) { abandon(row.id, "author_lost_finance_access"); return { status: "failed" }; }
  try {
    await send(row.sp, { name: row.aname }, row, t);
  } catch (e) {
    t.attempts += 1;
    if (t.attempts >= MAX_ATTEMPTS) { abandon(row.id, `gave_up: ${e instanceof Error ? e.message : "failed"}`); return { status: "failed" }; }
    db.prepare("UPDATE asset_records SET finance_target = ? WHERE id = ? AND ref = ?").run(JSON.stringify(t), row.id, PENDING);
    return { status: "pending" };
  }
  const ref = refOf(t.accountId, row.date);
  db.prepare("UPDATE asset_records SET ref = ?, finance_target = NULL WHERE id = ? AND ref = ?").run(ref, row.id, PENDING);
  audit("assets.record.finance.reconciled", row.id, "success");
  return { status: "posted", ref };
}

export async function reconcilePendingFinance(): Promise<{ checked: number; posted: number }> {
  const ids = (db.prepare("SELECT id FROM asset_records WHERE ref = ?").all(PENDING) as { id: string }[]).map((r) => r.id);
  let posted = 0;
  for (const id of ids) { const out = await reconcileOne(id); if (out?.status === "posted") posted++; }
  return { checked: ids.length, posted };
}

export function startAssetFinanceReconciler(): void {
  const run = () => { reconcilePendingFinance().catch(() => undefined); };
  setTimeout(run, 30_000).unref();
  setInterval(run, 10 * 60_000).unref();
}
