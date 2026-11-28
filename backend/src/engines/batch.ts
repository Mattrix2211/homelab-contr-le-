// Batch cooking: prepared dishes kept in the fridge / freezer, taken first-in-first-out, with expiry and thaw reminders.
// Data model and FIFO rules inspired by BonApp (MIT); implemented from scratch on SQLite, scoped by household, with a movement
// journal and idempotent mutations (Idempotency-Key) — BonApp's read-modify-write on Mealie extras is not atomic.
import { randomUUID } from "node:crypto";
import { db } from "../db/client.js";

export type Location = "fridge" | "freezer";
export interface BatchRow { id: string; household_id: string; recipe_slug: string | null; name: string; location: Location; count: number; prepared_on: string; fridge_days: number; freezer_days: number; created_by: string | null }
export type ExpiryStatus = "expired" | "soon" | "ok";

const addDays = (iso: string, n: number) => new Date(Date.parse(iso) + n * 86400000).toISOString().slice(0, 10);
export const expiryOf = (b: Pick<BatchRow, "prepared_on" | "location" | "fridge_days" | "freezer_days">) => addDays(b.prepared_on, b.location === "fridge" ? b.fridge_days : b.freezer_days);
export function expiryStatus(expires: string, location: Location, today: string): ExpiryStatus {
  if (expires < today) return "expired";
  return expires <= addDays(today, location === "fridge" ? 1 : 14) ? "soon" : "ok";
}
// freezer dishes must be taken out the day before they are planned: the reminder date for a planned meal
export const thawDate = (mealDate: string) => addDays(mealDate, -1);

export function view(b: BatchRow, today = new Date().toISOString().slice(0, 10)) {
  const expires = expiryOf(b);
  return { id: b.id, recipeSlug: b.recipe_slug, name: b.name, location: b.location, count: b.count, preparedOn: b.prepared_on, expiresOn: expires, status: expiryStatus(expires, b.location, today) };
}

export function listBatches(householdId: string) {
  return (db.prepare("SELECT * FROM food_batches WHERE household_id = ? AND count > 0 ORDER BY prepared_on, name").all(householdId) as BatchRow[]).map((b) => view(b));
}

function journal(h: string, u: string | null, kind: string, b: Pick<BatchRow, "name">, n: number) {
  db.prepare("INSERT INTO food_movements (id, household_id, user_id, kind, product_id, product_name, amount, ref) VALUES (?, ?, ?, ?, 0, ?, ?, 'batch')").run(randomUUID(), h, u, kind, b.name, n);
}

// Same recipe + location + preparation date = one line (counts are merged), like BonApp's normalizeStock.
export function addBatch(h: string, u: string | null, i: { name: string; recipeSlug?: string | null; location: Location; count: number; preparedOn: string; fridgeDays?: number; freezerDays?: number }) {
  const existing = db.prepare("SELECT * FROM food_batches WHERE household_id = ? AND name = ? AND location = ? AND prepared_on = ?").get(h, i.name, i.location, i.preparedOn) as BatchRow | undefined;
  if (existing) {
    db.prepare("UPDATE food_batches SET count = count + ? WHERE id = ?").run(i.count, existing.id);
    journal(h, u, "add", existing, i.count);
    return { id: existing.id, merged: true };
  }
  const id = randomUUID();
  db.prepare("INSERT INTO food_batches (id, household_id, recipe_slug, name, location, count, prepared_on, fridge_days, freezer_days, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .run(id, h, i.recipeSlug ?? null, i.name, i.location, i.count, i.preparedOn, i.fridgeDays ?? 3, i.freezerDays ?? 90, u);
  journal(h, u, "add", { name: i.name }, i.count);
  return { id, merged: false };
}

// Take dishes: a precise line if given, otherwise the OLDEST preparation of that recipe first (FIFO). Never below zero.
export function takeBatch(h: string, u: string | null, target: { batchId?: string; name?: string }, n = 1) {
  return db.transaction(() => {
    const rows = target.batchId
      ? (db.prepare("SELECT * FROM food_batches WHERE id = ? AND household_id = ? AND count > 0").all(target.batchId, h) as BatchRow[])
      : (db.prepare("SELECT * FROM food_batches WHERE household_id = ? AND name = ? AND count > 0 ORDER BY prepared_on, rowid").all(h, target.name) as BatchRow[]);
    const available = rows.reduce((t, r) => t + r.count, 0);
    if (available < n) throw new Error("insufficient_batch_stock");
    let left = n;
    for (const r of rows) {
      const t = Math.min(r.count, left);
      db.prepare("UPDATE food_batches SET count = count - ? WHERE id = ?").run(t, r.id);
      journal(h, u, "consume", r, t);
      left -= t;
      if (left === 0) break;
    }
    return { taken: n };
  })();
}

export function removeBatch(h: string, id: string): boolean {
  return db.prepare("DELETE FROM food_batches WHERE id = ? AND household_id = ?").run(id, h).changes > 0;
}
