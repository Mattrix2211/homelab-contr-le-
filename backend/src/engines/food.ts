// Food domain logic over Grocy (stock, shopping list) and Mealie (recipes, meal plan).
// Single source of truth: the shopping list is Grocy's. Master Dashboard never keeps its own copy; it keeps
//  - food_movements: the history of mutations it performed (audit/UX),
//  - food_ops: idempotency keys, so a retried/double-clicked request never double counts,
//  - food_product_map: ingredient name -> Grocy product.
// Meal-plan -> shopping list is idempotent by construction (items already listed are skipped).

import { randomUUID } from "node:crypto";
import { db } from "../db/client.js";
import { grocy } from "../integrations/grocy.js";
import { mealie, mealieAvailable, mealPlanPath } from "../integrations/mealie.js";
import { compare, formatQty, toQty, type Enough } from "./units.js";

export const normalize = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();

// ---------- idempotency ----------
const inflight = new Map<string, Promise<unknown>>();
export async function once<T>(householdId: string, userId: string | null, key: string | undefined, fn: () => Promise<T>): Promise<T> {
  if (!key) return fn();
  const k = `${householdId}:${key}`;
  const done = db.prepare("SELECT result FROM food_ops WHERE key = ? AND state = 'done'").get(k) as { result: string } | undefined;
  if (done) return JSON.parse(done.result) as T;
  const running = inflight.get(k);
  if (running) return running as Promise<T>;
  const p = (async () => {
    const result = await fn();
    db.prepare("INSERT OR REPLACE INTO food_ops (key, household_id, user_id, state, result) VALUES (?, ?, ?, 'done', ?)").run(k, householdId, userId, JSON.stringify(result ?? null));
    return result;
  })().finally(() => inflight.delete(k));
  inflight.set(k, p);
  return p;
}

function movement(householdId: string, userId: string | null, kind: "add" | "consume" | "spoil" | "receive", productId: number, name: string, amount: number, ref?: string) {
  db.prepare("INSERT INTO food_movements (id, household_id, user_id, kind, product_id, product_name, amount, ref) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(randomUUID(), householdId, userId, kind, productId, name, amount, ref ?? null);
}
export function movements(householdId: string, limit = 100) {
  return db.prepare("SELECT id, kind, product_id AS productId, product_name AS productName, amount, ref, created_at AS createdAt FROM food_movements WHERE household_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?").all(householdId, Math.min(limit, 500));
}

// ---------- stock ----------
export type StockStatus = "ok" | "low" | "out" | "due_soon" | "overdue";
export interface StockItem {
  productId: number; name: string; amount: number; unit: string; location: string; bestBefore: string | null; min: number; status: StockStatus;
}

async function catalog() {
  const [products, locations, units] = await Promise.all([
    grocy<any[]>("GET", "/api/objects/products"),
    grocy<any[]>("GET", "/api/objects/locations"),
    grocy<any[]>("GET", "/api/objects/quantity_units"),
  ]);
  return { products, loc: new Map(locations.map((l) => [l.id, l.name as string])), unit: new Map(units.map((u) => [u.id, (u.name as string)])) };
}

export async function listStock(dueSoonDays = 5): Promise<StockItem[]> {
  const [{ products, loc, unit }, stock, vol] = await Promise.all([
    catalog(),
    grocy<any[]>("GET", "/api/stock"),
    grocy<any>("GET", `/api/stock/volatile?due_soon_days=${dueSoonDays}`),
  ]);
  const overdue = new Set((vol.overdue_products ?? []).map((r: any) => r.product_id));
  const soon = new Set((vol.due_products ?? []).map((r: any) => r.product_id));
  const byId = new Map(stock.map((r) => [r.product_id, r]));
  const items: StockItem[] = [];
  for (const p of products) {
    const row = byId.get(p.id);
    const amount = row ? Number(row.amount) : 0;
    const min = Number(p.min_stock_amount ?? 0);
    if (!row && min <= 0) continue; // never stocked and not tracked: not shown
    const status: StockStatus = overdue.has(p.id) ? "overdue" : amount <= 0 ? "out" : soon.has(p.id) ? "due_soon" : amount < min ? "low" : "ok";
    const bb = row?.best_before_date && !String(row.best_before_date).startsWith("2999") ? String(row.best_before_date) : null;
    items.push({ productId: p.id, name: p.name, amount, unit: unit.get(p.qu_id_stock) ?? "", location: loc.get(p.location_id) ?? "", bestBefore: bb, min, status });
  }
  const rank: Record<StockStatus, number> = { overdue: 0, out: 1, due_soon: 2, low: 3, ok: 4 };
  return items.sort((a, b) => rank[a.status] - rank[b.status] || a.name.localeCompare(b.name, "fr"));
}

async function productName(id: number): Promise<string> {
  const rows = await grocy<any[]>("GET", "/api/objects/products");
  const p = rows.find((x) => x.id === id);
  if (!p) throw new Error("product_not_found");
  return p.name;
}

export async function addStock(h: string, u: string | null, productId: number, amount: number, bestBefore?: string) {
  const name = await productName(productId);
  await grocy("POST", `/api/stock/products/${productId}/add`, { amount, transaction_type: "purchase", ...(bestBefore ? { best_before_date: bestBefore } : {}) });
  movement(h, u, "add", productId, name, amount);
  return { ok: true };
}

export async function consumeStock(h: string, u: string | null, productId: number, amount: number, spoiled = false) {
  const name = await productName(productId);
  await grocy("POST", `/api/stock/products/${productId}/consume`, { amount, spoiled, transaction_type: "consume" });
  movement(h, u, spoiled ? "spoil" : "consume", productId, name, amount);
  return { ok: true };
}

// ---------- shopping list (Grocy is the only copy) ----------
export interface ShoppingItem { id: number; productId: number | null; name: string; amount: number; unit: string; done: boolean; note: string }

export async function listShopping(): Promise<ShoppingItem[]> {
  const [rows, { products, unit }] = await Promise.all([grocy<any[]>("GET", "/api/objects/shopping_list"), catalog()]);
  const byId = new Map(products.map((p) => [p.id, p]));
  return rows.map((r) => {
    const p = r.product_id ? byId.get(r.product_id) : null;
    return { id: r.id, productId: r.product_id ?? null, name: p?.name ?? r.note ?? "Article", amount: Number(r.amount ?? 1), unit: p ? (unit.get(p.qu_id_stock) ?? "") : "", done: !!Number(r.done ?? 0), note: p ? (r.note ?? "") : "" };
  }).sort((a, b) => Number(a.done) - Number(b.done) || a.name.localeCompare(b.name, "fr"));
}

export async function addShopping(input: { productId?: number; note?: string; amount: number }) {
  if (!input.productId && !input.note) throw new Error("invalid_input");
  const rows = await grocy<any[]>("GET", "/api/objects/shopping_list");
  if (input.productId) {
    const existing = rows.find((r) => r.product_id === input.productId && !Number(r.done ?? 0));
    if (existing) return { id: existing.id, alreadyListed: true }; // one line per product: never listed twice
  } else {
    const ex = rows.find((r) => !r.product_id && normalize(r.note ?? "") === normalize(input.note!));
    if (ex) return { id: ex.id, alreadyListed: true };
  }
  const r = await grocy<any>("POST", "/api/objects/shopping_list", { shopping_list_id: 1, amount: input.amount, ...(input.productId ? { product_id: input.productId } : { note: input.note }) });
  return { id: Number(r.created_object_id), alreadyListed: false }; // Grocy 4.2 returns the id as a STRING
}

export const setShoppingDone = (id: number, done: boolean) => grocy("PUT", `/api/objects/shopping_list/${id}`, { done: done ? 1 : 0 });
export const removeShopping = (id: number) => grocy("DELETE", `/api/objects/shopping_list/${id}`);

// Adds every product below its minimum stock that is not already listed.
export async function addMissing() {
  const vol = await grocy<any>("GET", "/api/stock/volatile?due_soon_days=0");
  let added = 0, skipped = 0;
  for (const m of vol.missing_products ?? []) {
    const r = await addShopping({ productId: m.id, amount: Math.max(1, Math.ceil(Number(m.amount_missing ?? 1))) });
    r.alreadyListed ? skipped++ : added++;
  }
  return { added, alreadyListed: skipped };
}

// Receipt of groceries: ticked lines become stock, then leave the list. Every line is a two-step operation
// (add stock -> remove list row); the 'stocked' marker makes a retry after a crash skip the first step, so
// stock is never counted twice.
export async function receive(h: string, u: string | null, receiptId: string, lines: { itemId: number; amount?: number; bestBefore?: string }[]) {
  const rows = await grocy<any[]>("GET", "/api/objects/shopping_list");
  const { products } = await catalog();
  const out = { received: 0, skipped: 0, failed: [] as { itemId: number; error: string }[] };
  for (const l of lines) {
    const key = `${h}:recv:${receiptId}:${l.itemId}`;
    const op = db.prepare("SELECT state FROM food_ops WHERE key = ?").get(key) as { state: string } | undefined;
    if (op?.state === "done") { out.skipped++; continue; }
    const row = rows.find((r) => r.id === l.itemId);
    try {
      if (op?.state !== "stocked") {
        if (!row || !row.product_id) { out.skipped++; continue; }
        const amount = l.amount ?? Number(row.amount ?? 1);
        if (!(amount > 0)) throw new Error("invalid_amount");
        await grocy("POST", `/api/stock/products/${row.product_id}/add`, { amount, transaction_type: "purchase", ...(l.bestBefore ? { best_before_date: l.bestBefore } : {}) });
        db.prepare("INSERT OR REPLACE INTO food_ops (key, household_id, user_id, state, result) VALUES (?, ?, ?, 'stocked', ?)").run(key, h, u, JSON.stringify({ productId: row.product_id, amount }));
        movement(h, u, "receive", row.product_id, products.find((p) => p.id === row.product_id)?.name ?? "?", amount, receiptId);
      }
      await grocy("DELETE", `/api/objects/shopping_list/${l.itemId}`).catch((e) => { if (!/404|Object not found/.test(String(e.message))) throw e; }); // Grocy 4.2: already deleted -> 400 "Object not found"
      db.prepare("UPDATE food_ops SET state = 'done' WHERE key = ?").run(key);
      out.received++;
    } catch (e) {
      out.failed.push({ itemId: l.itemId, error: e instanceof Error ? e.message : "failed" });
    }
  }
  return out;
}

// ---------- scanner ----------
export async function lookupBarcode(code: string) {
  try {
    const r = await grocy<any>("GET", `/api/stock/products/by-barcode/${encodeURIComponent(code)}`);
    return { found: true as const, productId: r.product.id as number, name: r.product.name as string, stockAmount: Number(r.stock_amount ?? 0) };
  } catch (e) {
    if (e instanceof Error && e.message.startsWith("grocy_http_400")) return { found: false as const };
    throw e;
  }
}

export async function createProduct(input: { name: string; barcode?: string; locationId?: number; unitId?: number; min?: number }) {
  const r = await grocy<any>("POST", "/api/objects/products", {
    name: input.name, location_id: input.locationId ?? 1, qu_id_stock: input.unitId ?? 1, qu_id_purchase: input.unitId ?? 1,
    qu_id_consume: input.unitId ?? 1, qu_id_price: input.unitId ?? 1, min_stock_amount: input.min ?? 0,
  });
  if (input.barcode) await grocy("POST", "/api/objects/product_barcodes", { product_id: Number(r.created_object_id), barcode: input.barcode });
  return { productId: Number(r.created_object_id) }; // Grocy 4.2 returns the id as a STRING
}

export async function lookups() {
  const { loc, unit } = await catalog();
  return { locations: [...loc].map(([id, name]) => ({ id, name })), units: [...unit].map(([id, name]) => ({ id, name })) };
}

// ---------- recipes, coverage, suggestions ----------
export interface RecipeSummary { id: string; slug: string; name: string; totalTime: string | null; servings: number | null }
export interface Ingredient { name: string; display: string; productId: number | null; inStock: boolean; stockAmount: number; dueSoon: boolean; /** quantity check: enough / partial / missing, or unknown when units cannot be compared (then presence decides) */ enough: Enough; need: string | null; have: string | null }
export interface RecipeCoverage extends RecipeSummary { ingredients: Ingredient[]; covered: number; total: number; missing: string[]; usesExpiring: number }

let recipeCache: { at: number; list: RecipeSummary[] } | null = null;
const detailCache = new Map<string, { at: number; data: any }>();
const TTL = 60_000;
export function clearFoodCaches() { recipeCache = null; detailCache.clear(); }

export async function listRecipes(): Promise<RecipeSummary[]> {
  if (!mealieAvailable()) throw new Error("mealie_unavailable"); // a cache must never hide an unavailable engine
  if (recipeCache && Date.now() - recipeCache.at < TTL) return recipeCache.list;
  const res = await mealie<any>("GET", "/api/recipes?perPage=200&page=1");
  const list = (res.items ?? []).map((r: any) => ({ id: r.id, slug: r.slug, name: r.name, totalTime: r.totalTime ?? null, servings: r.recipeServings ?? null }));
  recipeCache = { at: Date.now(), list };
  return list;
}

async function recipeDetail(slug: string) {
  if (!mealieAvailable()) throw new Error("mealie_unavailable");
  const c = detailCache.get(slug);
  if (c && Date.now() - c.at < 5 * TTL) return c.data;
  const data = await mealie<any>("GET", `/api/recipes/${encodeURIComponent(slug)}`);
  detailCache.set(slug, { at: Date.now(), data });
  return data;
}

function mapping(h: string) {
  const rows = db.prepare("SELECT ingredient_key, product_id FROM food_product_map WHERE household_id = ?").all(h) as { ingredient_key: string; product_id: number }[];
  return new Map(rows.map((r) => [r.ingredient_key, r.product_id]));
}
export function setMapping(h: string, ingredient: string, productId: number | null) {
  if (productId === null) db.prepare("DELETE FROM food_product_map WHERE household_id = ? AND ingredient_key = ?").run(h, normalize(ingredient));
  else db.prepare("INSERT OR REPLACE INTO food_product_map (household_id, ingredient_key, product_id) VALUES (?, ?, ?)").run(h, normalize(ingredient), productId);
}

export async function coverage(h: string, summary: RecipeSummary, stock: StockItem[], products: { id: number; name: string }[]): Promise<RecipeCoverage> {
  const detail = await recipeDetail(summary.slug);
  const map = mapping(h);
  const byName = new Map(products.map((p) => [normalize(p.name), p.id]));
  const byId = new Map(stock.map((s) => [s.productId, s]));
  const ingredients: Ingredient[] = (detail.recipeIngredient ?? []).map((i: any) => {
    const name: string = i.food?.name ?? i.note ?? i.display ?? "?";
    const key = normalize(name);
    const productId = map.get(key) ?? byName.get(key) ?? null;
    const s = productId ? byId.get(productId) : undefined;
    // Quantities: compare what the recipe needs with the stock when the units are comparable (g/kg, ml/cl/l, same count unit);
    // otherwise fall back to "is there any in stock".
    const needQ = typeof i.quantity === "number" && i.quantity > 0 ? toQty(i.quantity, i.unit?.name ?? i.unit ?? null) : null;
    const haveQ = s ? toQty(s.amount, s.unit) : null;
    const cmp = s && needQ ? compare(needQ, haveQ) : { status: "unknown" as Enough, ratio: null };
    const present = !!s && s.amount > 0;
    const inStock = cmp.status === "enough" || (cmp.status === "unknown" && present);
    return { name, display: i.display ?? name, productId, inStock, stockAmount: s?.amount ?? 0, dueSoon: s?.status === "due_soon", enough: s ? cmp.status : "missing", need: needQ ? formatQty(needQ) : null, have: haveQ ? formatQty(haveQ) : null };
  });
  const covered = ingredients.filter((i) => i.inStock).length;
  return { ...summary, ingredients, covered, total: ingredients.length, missing: ingredients.filter((i) => !i.inStock).map((i) => i.name), usesExpiring: ingredients.filter((i) => i.inStock && i.dueSoon).length };
}

export async function suggestions(h: string) {
  const [recipes, stock, { products }] = await Promise.all([listRecipes(), listStock(), catalog()]);
  const all = await Promise.all(recipes.map((r) => coverage(h, r, stock, products)));
  // best coverage first; recipes that use soon-to-expire food come ahead of equal ones (anti-waste)
  return all.sort((a, b) => b.covered / Math.max(1, b.total) - a.covered / Math.max(1, a.total) || b.usesExpiring - a.usesExpiring || a.name.localeCompare(b.name, "fr"));
}

export async function recipeWithCoverage(h: string, slug: string) {
  const [recipes, stock, { products }] = await Promise.all([listRecipes(), listStock(), catalog()]);
  const r = recipes.find((x) => x.slug === slug);
  if (!r) throw new Error("not_found");
  return coverage(h, r, stock, products);
}

export async function unmappedIngredients(h: string) {
  const s = await suggestions(h);
  const seen = new Map<string, string>();
  for (const r of s) for (const i of r.ingredients) if (!i.productId) seen.set(normalize(i.name), i.name);
  return [...seen.values()].sort((a, b) => a.localeCompare(b, "fr"));
}

// ---------- meal plan ----------
export interface PlanEntry { id: number; date: string; entryType: string; recipeId: string | null; slug: string | null; name: string }

export async function getPlan(start: string, end: string): Promise<PlanEntry[]> {
  const base = await mealPlanPath();
  const res = await mealie<any>("GET", `${base}?start_date=${start}&end_date=${end}&perPage=200`);
  return (res.items ?? []).map((e: any) => ({ id: e.id, date: e.date, entryType: e.entryType, recipeId: e.recipeId ?? null, slug: e.recipe?.slug ?? null, name: e.recipe?.name ?? e.title ?? "Repas" }))
    .sort((a: PlanEntry, b: PlanEntry) => a.date.localeCompare(b.date));
}
export async function addPlan(date: string, entryType: string, recipeId: string) {
  const base = await mealPlanPath();
  const e = await mealie<any>("POST", base, { date, entryType, recipeId });
  return { id: e.id as number };
}
export async function removePlan(id: number) {
  const base = await mealPlanPath();
  await mealie("DELETE", `${base}/${id}`);
}

// Ingredients of the planned meals that are not in stock -> Grocy shopping list (deduplicated).
export async function planToShopping(h: string, start: string, end: string) {
  const [plan, stock, { products }] = await Promise.all([getPlan(start, end), listStock(), catalog()]);
  const recipes = await listRecipes();
  const slugs = [...new Set(plan.map((p) => p.slug).filter((s): s is string => !!s))];
  let added = 0, alreadyListed = 0, unmapped = 0;
  const seen = new Set<string>();
  for (const slug of slugs) {
    const r = recipes.find((x) => x.slug === slug);
    if (!r) continue;
    const cov = await coverage(h, r, stock, products);
    for (const ing of cov.ingredients) {
      if (ing.inStock) continue;
      const key = ing.productId ? `p${ing.productId}` : `n${normalize(ing.name)}`;
      if (seen.has(key)) continue; // same ingredient in two recipes: one line
      seen.add(key);
      const res = await addShopping(ing.productId ? { productId: ing.productId, amount: 1 } : { note: ing.name, amount: 1 });
      if (!ing.productId) unmapped++;
      res.alreadyListed ? alreadyListed++ : added++;
    }
  }
  return { added, alreadyListed, unmapped, recipes: slugs.length };
}
