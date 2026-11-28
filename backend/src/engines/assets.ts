// Moteur unique « actifs » du foyer : véhicules, animaux, biens immobiliers.
// Les fonctions de calcul sont pures (testées unitairement) ; les montants sont des centimes entiers.
import { z } from "zod";
import { db } from "../db/client.js";

export type AssetKind = "vehicle" | "pet" | "property";
export const ASSET_KINDS: AssetKind[] = ["vehicle", "pet", "property"];
// Module métier qui gouverne chaque type d'actif (canAccessSpace).
export const MODULE_OF: Record<AssetKind, string> = { vehicle: "vehicles", pet: "pets", property: "property" };
export const KIND_OF_MODULE: Record<string, AssetKind> = { vehicles: "vehicle", pets: "pet", property: "property" };

export interface AssetRow { id: string; space_id: string; kind: AssetKind; name: string; data: string; created_at: string; archived_at: string | null }
export interface RecordRow {
  id: string; asset_id: string; kind: string; date: string; amount_cents: number | null; value: number | null; note: string;
  due_date: string | null; extra: string; ref: string | null; created_at: string;
  done_at: string | null; renew_months: number | null; renewed_from: string | null;
}

// ---------- validation ----------
const iso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((s) => !Number.isNaN(Date.parse(s + "T00:00:00Z")) && new Date(s + "T00:00:00Z").toISOString().slice(0, 10) === s, "invalid_date");
const cents = z.number().int().min(0).max(1e12);
const str = (n: number) => z.string().trim().max(n);

export const DATA_SCHEMAS: Record<AssetKind, z.ZodType<Record<string, unknown>>> = {
  vehicle: z.object({ plate: str(20).optional(), make: str(60).optional(), model: str(60).optional(), year: z.number().int().min(1886).max(2100).optional(), purchaseCents: cents.optional() }).strict(),
  pet: z.object({ species: str(40).min(1), breed: str(60).optional(), birthDate: iso.optional(), chipId: str(40).optional() }).strict(),
  property: z.object({ address: str(200).optional(), purchaseCents: cents.optional(), valueCents: cents.optional(), loanGoalId: str(64).optional() }).strict(),
};

export const RECORD_KINDS: Record<AssetKind, string[]> = {
  vehicle: ["odometer", "fuel", "maintenance", "insurance", "inspection", "expense"],
  pet: ["weight", "vaccine", "deworming", "antiparasitic", "vet", "food", "expense"],
  property: ["rent", "charges", "works", "tax", "loan", "maintenance", "expense"],
};
// Libellés (fr) utilisés pour les échéances du calendrier.
const DUE_LABEL: Record<AssetKind, Record<string, string>> = {
  vehicle: { maintenance: "Révision", insurance: "Assurance", inspection: "Contrôle technique", fuel: "Plein", expense: "Dépense", odometer: "Relevé" },
  pet: { vaccine: "Vaccin", deworming: "Vermifuge", antiparasitic: "Antiparasitaire", vet: "Rendez-vous vétérinaire", weight: "Pesée", food: "Alimentation", expense: "Dépense" },
  property: { maintenance: "Entretien", works: "Travaux", tax: "Taxe", loan: "Échéance de crédit", rent: "Loyer", charges: "Charges", expense: "Dépense" },
};
const NEEDS_VALUE = new Set(["odometer", "fuel", "weight"]);
// Relevés qui représentent une entrée d'argent (le reste est une dépense).
const INCOME_KINDS = new Set(["rent"]);
const AMOUNT_REQUIRED = new Set(["insurance", "rent", "charges", "tax", "loan"]);
const NO_AMOUNT = new Set(["odometer", "weight"]);

export const recordBody = z.object({
  clientId: z.string().uuid().optional(),
  kind: z.string().min(1).max(30),
  date: iso,
  amountCents: cents.nullable().optional(),
  value: z.number().finite().min(0).max(1e9).nullable().optional(),
  note: z.string().max(500).optional(),
  dueDate: iso.nullable().optional(),
  renewMonths: z.number().int().min(1).max(120).nullable().optional(),
  odometerKm: z.number().finite().min(0).max(5e6).nullable().optional(),
  nextKm: z.number().finite().min(0).max(5e6).nullable().optional(),
  postToFinance: z.object({ accountId: z.string().min(1).max(64), categoryId: z.string().max(64).nullable().optional() }).optional(),
}).strict();
export type RecordInput = z.infer<typeof recordBody>;

/** Contrôle croisé type d'actif ↔ type de relevé. Retourne un code d'erreur ou null. */
export function validateRecord(kind: AssetKind, r: RecordInput): string | null {
  if (!RECORD_KINDS[kind].includes(r.kind)) return "invalid_record_kind";
  if (NEEDS_VALUE.has(r.kind) && !(typeof r.value === "number" && r.value > 0)) return "value_required";
  if (!NEEDS_VALUE.has(r.kind) && r.value != null) return "value_not_allowed";
  if (r.kind === "fuel" && r.amountCents == null) return "amount_required";
  if (AMOUNT_REQUIRED.has(r.kind) && r.amountCents == null) return "amount_required";
  if (NO_AMOUNT.has(r.kind) && r.amountCents != null) return "amount_not_allowed";
  if ((r.odometerKm != null || r.nextKm != null) && kind !== "vehicle") return "km_not_allowed";
  if (r.nextKm != null && r.kind !== "maintenance") return "km_not_allowed";
  if (r.odometerKm != null && r.kind === "odometer") return "km_not_allowed"; // le relevé kilométrique porte déjà la valeur
  if (r.postToFinance && !(r.amountCents && r.amountCents > 0)) return "amount_required";
  return null;
}

export function parseData(a: Pick<AssetRow, "data">): Record<string, unknown> {
  try { const v = JSON.parse(a.data); return v && typeof v === "object" ? v : {}; } catch { return {}; }
}
export function parseExtra(r: Pick<RecordRow, "extra">): { odometerKm?: number; nextKm?: number } {
  try { const v = JSON.parse(r.extra); return v && typeof v === "object" ? v : {}; } catch { return {}; }
}

export const assetView = (a: AssetRow) => ({ id: a.id, spaceId: a.space_id, kind: a.kind, name: a.name, data: parseData(a), createdAt: a.created_at, archivedAt: a.archived_at });
export const recordView = (r: RecordRow) => {
  const x = parseExtra(r);
  return { id: r.id, assetId: r.asset_id, kind: r.kind, date: r.date, amountCents: r.amount_cents, value: r.value, note: r.note, dueDate: r.due_date, odometerKm: x.odometerKm ?? null, nextKm: x.nextKm ?? null, ref: r.ref, doneAt: r.done_at, renewMonths: r.renew_months, renewedFrom: r.renewed_from, createdAt: r.created_at };
};
export type RecordView = ReturnType<typeof recordView>;

// ---------- pure metrics ----------
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const amt = (rs: RecordView[], ...kinds: string[]) => sum(rs.filter((r) => kinds.includes(r.kind)).map((r) => r.amountCents ?? 0));
const byDate = (a: RecordView, b: RecordView) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
const round = (n: number, d = 2) => { const f = 10 ** d; return Math.round(n * f) / f; };
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);

export interface DueItem { id: string; kind: string; label: string; date: string; overdue: boolean; daysLeft: number }
/** Échéances à venir (et en retard) : relevés avec une date d'échéance et pas encore faits. « Fait » garde la date dans l'historique (`doneAt`). */
export function dueItems(records: RecordView[], today: string): DueItem[] {
  return records.filter((r) => r.dueDate && !r.doneAt).map((r) => ({ id: r.id, kind: r.kind, label: r.note, date: r.dueDate!, overdue: r.dueDate! < today, daysLeft: daysBetween(today, r.dueDate!) }))
    .sort((a, b) => (a.date < b.date ? -1 : 1));
}

export interface VehicleSummary {
  kind: "vehicle"; currentKm: number | null; distanceKm: number; avgConsumptionL100: number | null; lastConsumptionL100: number | null;
  consumptionSeries: { date: string; l100: number; km: number }[]; odometerSeries: { date: string; km: number }[];
  costPerKmCents: number | null; runningCostCents: number; purchaseCents: number; tcoCents: number; yearlyCostCents: number | null;
  costByKind: Record<string, number>; costByYear: Record<string, number>; fuelLiters: number; fuelCents: number; dues: DueItem[];
}
export function vehicleSummary(data: Record<string, unknown>, recs: RecordView[], today: string): VehicleSummary {
  const rs = [...recs].sort(byDate);
  const readings: { date: string; km: number }[] = [];
  for (const r of rs) {
    if (r.kind === "odometer" && r.value != null) readings.push({ date: r.date, km: r.value });
    else if (r.odometerKm != null) readings.push({ date: r.date, km: r.odometerKm });
  }
  readings.sort((a, b) => a.km - b.km || (a.date < b.date ? -1 : 1));
  const kms = readings.map((x) => x.km);
  const currentKm = kms.length ? Math.max(...kms) : null;
  const distanceKm = kms.length ? Math.max(...kms) - Math.min(...kms) : 0;
  // Consommation « plein à plein » : litres du plein suivant / distance depuis le plein précédent.
  const fills = rs.filter((r) => r.kind === "fuel" && r.value != null && r.odometerKm != null).sort((a, b) => a.odometerKm! - b.odometerKm!);
  const series: { date: string; l100: number; km: number }[] = [];
  let litersAfter = 0; let kmAfter = 0;
  for (let i = 1; i < fills.length; i++) {
    const d = fills[i].odometerKm! - fills[i - 1].odometerKm!;
    if (d <= 0) continue;
    series.push({ date: fills[i].date, km: fills[i].odometerKm!, l100: round((fills[i].value! / d) * 100) });
    litersAfter += fills[i].value!; kmAfter += d;
  }
  const costByKind: Record<string, number> = {};
  const costByYear: Record<string, number> = {};
  for (const r of rs) {
    if (!["fuel", "maintenance", "insurance", "inspection", "expense"].includes(r.kind) || !r.amountCents) continue;
    costByKind[r.kind] = (costByKind[r.kind] ?? 0) + r.amountCents;
    costByYear[r.date.slice(0, 4)] = (costByYear[r.date.slice(0, 4)] ?? 0) + r.amountCents;
  }
  const running = sum(Object.values(costByKind));
  const purchase = typeof data.purchaseCents === "number" ? data.purchaseCents : 0;
  const dated = rs.filter((r) => r.amountCents).map((r) => r.date);
  const spanDays = dated.length ? Math.max(1, daysBetween(dated[0], dated[dated.length - 1])) : 0;
  return {
    kind: "vehicle", currentKm, distanceKm,
    avgConsumptionL100: kmAfter > 0 ? round((litersAfter / kmAfter) * 100) : null,
    lastConsumptionL100: series.length ? series[series.length - 1].l100 : null,
    consumptionSeries: series, odometerSeries: readings.sort((a, b) => (a.date < b.date ? -1 : 1)),
    // coût d'usage par km (hors achat) : tous les frais courants / distance parcourue sur la période suivie
    costPerKmCents: distanceKm > 0 ? round(running / distanceKm) : null,
    runningCostCents: running, purchaseCents: purchase, tcoCents: running + purchase,
    // moyenne annualisée sur la période observée (au moins un an pour ne pas extrapoler un seul plein)
    yearlyCostCents: running > 0 ? Math.round(running / Math.max(1, spanDays / 365.25)) : null,
    costByKind, costByYear,
    fuelLiters: round(sum(rs.filter((r) => r.kind === "fuel").map((r) => r.value ?? 0))), fuelCents: costByKind.fuel ?? 0,
    dues: dueItems(rs, today),
  };
}

export interface PetSummary {
  kind: "pet"; ageYears: number | null; weightSeries: { date: string; kg: number }[]; latestKg: number | null;
  trend: "up" | "down" | "stable" | null; trendKgPerMonth: number | null; vetCents: number; foodCents: number; expenseCents: number; totalCostCents: number; dues: DueItem[];
}
export function petSummary(data: Record<string, unknown>, recs: RecordView[], today: string): PetSummary {
  const rs = [...recs].sort(byDate);
  const w = rs.filter((r) => r.kind === "weight" && r.value != null).map((r) => ({ date: r.date, kg: r.value! }));
  let slope: number | null = null;
  if (w.length >= 2) {
    // régression linéaire (kg par mois) : insensible à un point isolé, contrairement à premier/dernier
    const t0 = Date.parse(w[0].date + "T00:00:00Z");
    const xs = w.map((p) => (Date.parse(p.date + "T00:00:00Z") - t0) / 86400000 / 30.4375);
    const mx = sum(xs) / xs.length; const my = sum(w.map((p) => p.kg)) / w.length;
    const den = sum(xs.map((x) => (x - mx) ** 2));
    slope = den > 0 ? sum(xs.map((x, i) => (x - mx) * (w[i].kg - my))) / den : null;
  }
  const latest = w.length ? w[w.length - 1].kg : null;
  // « stable » sous 1 % du poids par mois
  const trend = slope == null || latest == null ? null : Math.abs(slope) < latest * 0.01 ? "stable" : slope > 0 ? "up" : "down";
  const vet = amt(rs, "vet", "vaccine", "deworming", "antiparasitic"); const food = amt(rs, "food"); const exp = amt(rs, "expense");
  const bd = typeof data.birthDate === "string" ? data.birthDate : null;
  return {
    kind: "pet", ageYears: bd ? round(daysBetween(bd, today) / 365.25, 1) : null, weightSeries: w, latestKg: latest, trend,
    trendKgPerMonth: slope == null ? null : round(slope, 2), vetCents: vet, foodCents: food, expenseCents: exp, totalCostCents: vet + food + exp, dues: dueItems(rs, today),
  };
}

export interface PropertySummary {
  kind: "property"; valueCents: number | null; monthsCovered: number; rentMonthlyCents: number; grossYield: number | null;
  netMonthlyCents: number; netYearCents: number; windowNetCents: number; worksCents: number; totalCostCents: number; purchaseCents: number;
  loanMonthlyCents: number; monthly: { month: string; rent: number; out: number; net: number }[]; costByKind: Record<string, number>; dues: DueItem[];
}
export function propertySummary(data: Record<string, unknown>, recs: RecordView[], today: string): PropertySummary {
  const rs = [...recs].sort(byDate);
  const value = typeof data.valueCents === "number" ? data.valueCents : typeof data.purchaseCents === "number" ? data.purchaseCents : null;
  // fenêtre = 12 derniers mois glissants ; les mois réellement couverts évitent de sous-estimer un bien suivi depuis peu
  const start = new Date(Date.parse(today + "T00:00:00Z")); start.setUTCFullYear(start.getUTCFullYear() - 1); start.setUTCDate(start.getUTCDate() + 1);
  const from = start.toISOString().slice(0, 10);
  const flow = rs.filter((r) => ["rent", "charges", "loan", "tax"].includes(r.kind) && r.date >= from && r.date <= today);
  const firstFlow = flow.length ? flow[0].date : today;
  const monthsCovered = Math.min(12, Math.max(1, (Number(today.slice(0, 4)) - Number(firstFlow.slice(0, 4))) * 12 + Number(today.slice(5, 7)) - Number(firstFlow.slice(5, 7)) + 1));
  const rent = amt(flow, "rent"); const out = amt(flow, "charges", "loan", "tax");
  const rentMonthly = Math.round(rent / monthsCovered);
  const net = rent - out;
  const netMonthly = Math.round(net / monthsCovered);
  const costByKind: Record<string, number> = {};
  for (const r of rs) if (r.kind !== "rent" && r.amountCents) costByKind[r.kind] = (costByKind[r.kind] ?? 0) + r.amountCents;
  const months = new Map<string, { rent: number; out: number }>();
  for (const r of rs) {
    if (!r.amountCents || !["rent", "charges", "loan", "tax", "works", "maintenance", "expense"].includes(r.kind)) continue;
    const m = months.get(r.date.slice(0, 7)) ?? { rent: 0, out: 0 };
    if (r.kind === "rent") m.rent += r.amountCents; else m.out += r.amountCents;
    months.set(r.date.slice(0, 7), m);
  }
  const loans = rs.filter((r) => r.kind === "loan");
  return {
    kind: "property", valueCents: value, monthsCovered, rentMonthlyCents: rentMonthly,
    // rendement brut = (12 × loyer mensuel) / valeur du bien
    grossYield: value && value > 0 && rentMonthly > 0 ? round((12 * rentMonthly) / value, 4) : null,
    netMonthlyCents: netMonthly, netYearCents: netMonthly * 12, windowNetCents: net,
    worksCents: amt(rs, "works"), totalCostCents: sum(Object.values(costByKind)),
    purchaseCents: typeof data.purchaseCents === "number" ? data.purchaseCents : 0,
    loanMonthlyCents: loans.length ? loans[loans.length - 1].amountCents ?? 0 : 0,
    monthly: [...months.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).slice(-24).map(([month, v]) => ({ month, rent: v.rent, out: v.out, net: v.rent - v.out })),
    costByKind, dues: dueItems(rs, today),
  };
}

export type AssetSummary = VehicleSummary | PetSummary | PropertySummary;
export function summarize(a: AssetRow, recs: RecordView[], today = new Date().toISOString().slice(0, 10)): AssetSummary {
  const data = parseData(a);
  return a.kind === "vehicle" ? vehicleSummary(data, recs, today) : a.kind === "pet" ? petSummary(data, recs, today) : propertySummary(data, recs, today);
}

// ---------- persistence helpers ----------
export function loadRecords(assetId: string): RecordView[] {
  return (db.prepare("SELECT * FROM asset_records WHERE asset_id = ? ORDER BY date DESC, created_at DESC LIMIT 5000").all(assetId) as RecordRow[]).map(recordView);
}
export function getAsset(spaceId: string, id: string): AssetRow | undefined {
  return db.prepare("SELECT * FROM assets WHERE id = ? AND space_id = ?").get(id, spaceId) as AssetRow | undefined;
}

/**
 * Échéances (relevés avec `due_date` dans [from, to], dates ISO) des actifs non archivés d'un espace.
 * Interface consommée par le calendrier Organisation. N'applique AUCUNE autorisation : l'appelant doit avoir
 * vérifié `canAccessSpace(user, space, module, "read")` ; `kinds` permet de ne demander que les types autorisés.
 */
export function assetDues(spaceId: string, from: string, to: string, kinds: AssetKind[] = ASSET_KINDS): { id: string; date: string; title: string; kind: string; assetId: string; assetName: string; recordKind: string }[] {
  if (kinds.length === 0) return [];
  const rows = db.prepare(
    `SELECT r.id, r.kind AS rkind, r.due_date, r.note, a.id AS asset_id, a.name, a.kind AS akind FROM asset_records r JOIN assets a ON a.id = r.asset_id
     WHERE a.space_id = ? AND a.archived_at IS NULL AND r.due_date IS NOT NULL AND r.done_at IS NULL AND r.due_date >= ? AND r.due_date <= ? AND a.kind IN (${kinds.map(() => "?").join(",")})
     ORDER BY r.due_date, a.name LIMIT 1000`
  ).all(spaceId, from, to, ...kinds) as { id: string; rkind: string; due_date: string; note: string; asset_id: string; name: string; akind: AssetKind }[];
  return rows.map((r) => ({ id: r.id, date: r.due_date, title: `${DUE_LABEL[r.akind][r.rkind] ?? r.rkind} — ${r.name}`, kind: r.akind, assetId: r.asset_id, assetName: r.name, recordKind: r.rkind }));
}

/** Calendar-month addition on ISO dates (clamps 31 Jan + 1 month to 28/29 Feb). */
export function addMonthsIso(iso: string, months: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(d, last));
  return t.toISOString().slice(0, 10);
}
