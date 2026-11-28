// Food quantities: parsing of FR unit names, conversion inside a dimension (mass / volume), comparison need vs stock.
// Design inspired by BonApp (MIT, github.com/AymericLeFeyer/bonap — metric scales + FR aliases + "no conversion across
// dimensions without a density"); implemented from scratch. No mass<->volume conversion: it would need a density per food.
export type Dimension = "mass" | "volume" | "count";
export interface Qty { dimension: Dimension; base: number; unitKey: string } // base: grams, millilitres, or a count of `unitKey`

const strip = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[.\s]+/g, " ").trim();
const SCALES: Record<string, [Dimension, number]> = {
  mg: ["mass", 0.001], g: ["mass", 1], gr: ["mass", 1], gramme: ["mass", 1], grammes: ["mass", 1], kg: ["mass", 1000], kilo: ["mass", 1000], kilos: ["mass", 1000], kilogramme: ["mass", 1000], kilogrammes: ["mass", 1000],
  ml: ["volume", 1], cl: ["volume", 10], dl: ["volume", 100], l: ["volume", 1000], litre: ["volume", 1000], litres: ["volume", 1000],
  "c a s": ["volume", 15], "cuillere a soupe": ["volume", 15], "cuilleres a soupe": ["volume", 15], "c a c": ["volume", 5], "cuillere a cafe": ["volume", 5], "cuilleres a cafe": ["volume", 5],
  piece: ["count", 1], pieces: ["count", 1], unite: ["count", 1], unites: ["count", 1], "": ["count", 1],
};

export function toQty(amount: number, unit: string | null | undefined): Qty | null {
  if (!Number.isFinite(amount)) return null;
  const k = strip(unit ?? "");
  const s = SCALES[k];
  if (s) return { dimension: s[0], base: amount * s[1], unitKey: s[0] === "count" ? "" : s[0] };
  return { dimension: "count", base: amount, unitKey: k }; // gousse, tranche, paquet…: comparable only with the same unit
}

export type Enough = "enough" | "partial" | "missing" | "unknown";
// need vs stock: "unknown" when the two cannot be compared (different dimensions or different count units): callers fall back to presence.
export function compare(need: Qty | null, have: Qty | null): { status: Enough; ratio: number | null } {
  if (!need || !have) return { status: "unknown", ratio: null };
  if (need.dimension !== have.dimension || need.unitKey !== have.unitKey) return { status: "unknown", ratio: null };
  if (have.base <= 0) return { status: "missing", ratio: 0 };
  const ratio = have.base / Math.max(need.base, 1e-9);
  return { status: ratio >= 0.999 ? "enough" : "partial", ratio: Math.min(ratio, 1) };
}

// 1500 g -> "1,5 kg", 250 ml -> "25 cl"? (kept as ml below 1 l), 0.5 kg -> "500 g"
export function formatQty(q: Qty): string {
  const fmt = (n: number) => (Math.round(n * 100) / 100).toString().replace(".", ",");
  if (q.dimension === "mass") return q.base >= 1000 ? `${fmt(q.base / 1000)} kg` : `${fmt(q.base)} g`;
  if (q.dimension === "volume") return q.base >= 1000 ? `${fmt(q.base / 1000)} l` : `${fmt(q.base)} ml`;
  return `${fmt(q.base)}${q.unitKey ? ` ${q.unitKey}` : ""}`;
}

export const scaleForServings = (amount: number, recipeServings: number | null | undefined, wanted: number | null | undefined) =>
  recipeServings && wanted && recipeServings > 0 && wanted > 0 ? amount * (wanted / recipeServings) : amount;
