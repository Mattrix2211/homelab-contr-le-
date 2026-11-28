// Wires the independent modules together WITHOUT making them depend on each other:
//  - calendar agenda: vehicles / pets / property due dates (only for the modules the caller may read)
//  - reminders: the same due dates (recipients = members who can read the matching module)
//  - automation triggers: vehicle/pet/property due dates, Home Assistant signal thresholds
import { db } from "../db/client.js";
import { canAccessSpace } from "./households.js";
import { assetDues } from "./assets.js";
import { homeSignals } from "./home.js";
import { registerAgendaSource } from "./calendar.js";
import { registerDueSource } from "./reminders.js";
import { registerTrigger } from "./flows.js";
import { expiryOf } from "./batch.js";
import { getSpace, moduleEnabled } from "./households.js";
import { getPlan } from "./food.js";
import { mealieAvailable } from "../integrations/mealie.js";

const KIND_MODULE = { vehicle: "vehicles", pet: "pets", property: "property" } as const;
const KIND_LINK = { vehicle: "/vehicules", pet: "/animaux", property: "/immobilier" } as const;
type Kind = keyof typeof KIND_MODULE;
const addDays = (iso: string, n: number) => new Date(Date.parse(iso) + n * 86400000).toISOString().slice(0, 10);

registerAgendaSource("assets", ({ spaceId, userId, from, to }) => {
  const kinds = (Object.keys(KIND_MODULE) as Kind[]).filter((k) => canAccessSpace(userId, spaceId, KIND_MODULE[k], "read"));
  return assetDues(spaceId, from, to, kinds).map((d) => ({ id: `asset:${d.id}`, source: "asset" as const, title: d.title, start: d.date, end: null, allDay: true, ref: { assetId: d.assetId } }));
});

registerDueSource(() => {
  const today = new Date().toISOString().slice(0, 10);
  const rows = db.prepare(
    `SELECT r.id, r.kind AS rkind, r.due_date, a.space_id, a.name, a.kind AS akind FROM asset_records r JOIN assets a ON a.id = r.asset_id
     WHERE a.archived_at IS NULL AND r.due_date IS NOT NULL AND r.due_date BETWEEN ? AND ? LIMIT 2000`
  ).all(addDays(today, -60), addDays(today, 60)) as { id: string; rkind: string; due_date: string; space_id: string; name: string; akind: Kind }[];
  return rows.map((r) => ({ key: `asset:${r.id}`, spaceId: r.space_id, title: `${r.rkind} — ${r.name}`, dueDate: r.due_date, remindDays: 7, link: KIND_LINK[r.akind], module: KIND_MODULE[r.akind] }));
});

for (const kind of Object.keys(KIND_MODULE) as Kind[]) {
  const label = { vehicle: "Véhicules : une échéance approche (assurance, contrôle, entretien…)", pet: "Animaux : un soin ou rendez-vous approche (vaccin, vermifuge…)", property: "Immobilier : une échéance approche (travaux, taxe, entretien…)" }[kind];
  registerTrigger({
    id: `${kind}_due`, label, description: "Échéance saisie dans le module, dans les N prochains jours (ou dépassée).", module: KIND_MODULE[kind], produces: "generic",
    params: [{ key: "days", label: "Jours avant l’échéance", kind: "number", default: 14, min: 0, max: 120 }],
    evaluate: async ({ spaceId, params, today }) =>
      assetDues(spaceId, addDays(today, -30), addDays(today, Number(params.days ?? 14)), [kind]).map((d) => ({ key: `r${d.id}:${d.date}`, title: d.title, vars: { name: d.title, date: d.date, asset: d.assetName } })),
  });
}

registerTrigger({
  id: "home_threshold", label: "Un capteur de la maison dépasse un seuil", description: "Maison : température, humidité, puissance… d’une entité sélectionnée.", module: "home", produces: "generic",
  params: [
    { key: "entity", label: "Entité (identifiant Home Assistant)", kind: "text", default: "sensor.salon_temperature" },
    { key: "op", label: "Condition", kind: "select", default: "below", options: [{ value: "below", label: "est inférieure à" }, { value: "above", label: "est supérieure à" }] },
    { key: "threshold", label: "Seuil", kind: "number", default: 17 },
  ],
  evaluate: async ({ householdId, params, today }) => {
    const sig = (await homeSignals(householdId)).find((s) => s.entityId === String(params.entity));
    if (!sig || typeof sig.value !== "number") return []; // unknown/unavailable is never a breach
    const t = Number(params.threshold);
    const hit = params.op === "above" ? sig.value > t : sig.value < t;
    return hit ? [{ key: `e${sig.entityId}:${today}`, title: sig.label, vars: { name: sig.label, value: sig.value, unit: sig.unit } }] : [];
  },
});

// Batch cooking: expiry of prepared dishes (fridge/freezer) reminds the household members who can read the food module.
registerDueSource(() => {
  const rows = db.prepare("SELECT b.*, (SELECT id FROM spaces s WHERE s.household_id = b.household_id AND s.kind = 'common') AS space_id FROM food_batches b WHERE b.count > 0").all() as any[];
  return rows.filter((r) => r.space_id).map((r) => ({ key: `batch:${r.id}`, spaceId: r.space_id, title: `Plat préparé « ${r.name} » (${r.location === "fridge" ? "frigo" : "congélateur"})`, dueDate: expiryOf(r), remindDays: r.location === "fridge" ? 1 : 7, link: "/alimentation", module: "food" }));
});

// Meal plan (Mealie) in the shared calendar: only in the household's COMMON space, only for members who can read the food module.
const MEAL_LABEL: Record<string, string> = { breakfast: "Petit-déjeuner", lunch: "Déjeuner", dinner: "Dîner", side: "Accompagnement" };
registerAgendaSource("meals", async ({ spaceId, userId, from, to }) => {
  const space = getSpace(spaceId);
  if (!space || space.kind !== "common" || !mealieAvailable() || !moduleEnabled(space.household_id, "food") || !canAccessSpace(userId, spaceId, "food", "read")) return [];
  const plan = await getPlan(from, to);
  return plan.map((e) => ({ id: `meal:${e.id}`, source: "meal" as const, title: `${MEAL_LABEL[e.entryType] ?? "Repas"} · ${e.name}`, start: e.date, end: null, allDay: true }));
});
