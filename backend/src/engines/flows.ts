// Automation flows: TRIGGER (find occurrences in a module) -> ACTION (do something in a module).
// Modules extend the editor by registering triggers/actions (registerTrigger / registerAction).
// Rules of the engine:
//  - identity: the flow runs with the CURRENT rights of its author; if they lost access, the flow is disabled and audited;
//  - idempotence: flow_runs(key = flow:occurrence:bucket) is claimed BEFORE the action, so a retry/restart/double tick never repeats it;
//  - cooldown: the same occurrence is not re-triggered before `cooldown_hours`;
//  - dry run: `simulate` returns what would happen without any side effect.
import { randomUUID } from "node:crypto";
import { db } from "../db/client.js";
import { auditRepo } from "../db/repo.js";
import { canAccessSpace, getSpace } from "./households.js";
import * as food from "./food.js";
import { financeEngine } from "./finance/pool.js";
import { createTask } from "./organization.js";
import { notify } from "./userNotify.js";
import { deliver } from "./userNotify.js";

export interface Occurrence { key: string; title: string; vars: Record<string, string | number>; productId?: number }
export interface TriggerCtx { spaceId: string; householdId: string; params: Record<string, any>; today: string }
export interface TriggerDef { id: string; label: string; description: string; module: string; params: ParamDef[]; produces: "product" | "generic"; evaluate: (c: TriggerCtx) => Promise<Occurrence[]> }
export interface ActionCtx { spaceId: string; householdId: string; authorId: string; params: Record<string, any>; occ: Occurrence }
export interface ActionDef { id: string; label: string; description: string; module: string; needs?: "product"; params: ParamDef[]; run: (c: ActionCtx) => Promise<string> }
export interface ParamDef { key: string; label: string; kind: "number" | "text" | "select"; default?: string | number; options?: { value: string; label: string }[]; min?: number; max?: number }

const triggers = new Map<string, TriggerDef>();
const actions = new Map<string, ActionDef>();
export const registerTrigger = (t: TriggerDef) => triggers.set(t.id, t);
export const registerAction = (a: ActionDef) => actions.set(a.id, a);
export const catalog = () => ({
  triggers: [...triggers.values()].map(({ evaluate: _e, ...t }) => t),
  actions: [...actions.values()].map(({ run: _r, ...a }) => a),
});

const render = (tpl: string, vars: Record<string, string | number>) => tpl.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ""));
const addDays = (iso: string, n: number) => new Date(Date.parse(iso) + n * 86400000).toISOString().slice(0, 10);
const num = (v: unknown, d: number) => (Number.isFinite(Number(v)) ? Number(v) : d);

// ---------- triggers ----------
registerTrigger({
  id: "stock_low", label: "Un produit passe sous son seuil de stock", description: "Alimentation : produit épuisé ou sous le stock minimum.", module: "food", params: [], produces: "product",
  evaluate: async () => (await food.listStock()).filter((s) => s.status === "low" || s.status === "out").map((s) => ({ key: `p${s.productId}`, title: s.name, productId: s.productId, vars: { name: s.name, amount: s.amount, unit: s.unit } })),
});
registerTrigger({
  id: "food_due_soon", label: "Un aliment arrive à échéance", description: "Alimentation : date limite dans les N prochains jours.", module: "food", produces: "product",
  params: [{ key: "days", label: "Jours avant la date limite", kind: "number", default: 3, min: 0, max: 30 }],
  evaluate: async ({ params, today }) => {
    const limit = addDays(today, num(params.days, 3));
    return (await food.listStock()).filter((s) => s.bestBefore && s.bestBefore <= limit && s.amount > 0).map((s) => ({ key: `p${s.productId}:${s.bestBefore}`, title: s.name, productId: s.productId, vars: { name: s.name, date: s.bestBefore!, amount: s.amount, unit: s.unit } }));
  },
});
registerTrigger({
  id: "task_overdue", label: "Une tâche est en retard", description: "Organisation : échéance dépassée depuis N jours.", module: "organization", produces: "generic",
  params: [{ key: "days", label: "Jours de retard", kind: "number", default: 1, min: 1, max: 60 }],
  evaluate: async ({ spaceId, params, today }) =>
    (db.prepare("SELECT id, title, due_date FROM org_tasks WHERE space_id = ? AND done_at IS NULL AND due_date IS NOT NULL AND due_date <= ?").all(spaceId, addDays(today, -num(params.days, 1))) as any[])
      .map((t) => ({ key: `t${t.id}:${t.due_date}`, title: t.title, vars: { name: t.title, date: t.due_date } })),
});
registerTrigger({
  id: "budget_exceeded", label: "Un budget de catégorie est dépassé", description: "Finances : dépenses du mois supérieures au budget de la catégorie.", module: "finance", produces: "generic",
  params: [{ key: "percent", label: "Seuil (% du budget)", kind: "number", default: 100, min: 50, max: 300 }],
  evaluate: async ({ spaceId, params, today }) => {
    const m = await financeEngine().call<any>(spaceId, "budgetMonth", { month: today.slice(0, 7) });
    const pct = num(params.percent, 100) / 100;
    return m.groups.flatMap((g: any) => g.categories).filter((c: any) => c.budgeted > 0 && Math.abs(c.spent) > c.budgeted * pct)
      .map((c: any) => ({ key: `c${c.id}:${today.slice(0, 7)}`, title: c.name, vars: { name: c.name, spent: (Math.abs(c.spent) / 100).toFixed(2), budget: (c.budgeted / 100).toFixed(2) } }));
  },
});
registerTrigger({
  id: "schedule_due", label: "Un abonnement ou contrat approche de son échéance", description: "Finances : prochaine échéance récurrente dans les N prochains jours.", module: "finance", produces: "generic",
  params: [{ key: "days", label: "Jours avant l’échéance", kind: "number", default: 14, min: 1, max: 90 }],
  evaluate: async ({ spaceId, params, today }) => {
    const limit = addDays(today, num(params.days, 14));
    return (await financeEngine().call<any[]>(spaceId, "schedules")).filter((s) => s.nextDate >= today && s.nextDate <= limit)
      .map((s) => ({ key: `s${s.id}:${s.nextDate}`, title: s.name, vars: { name: s.name, date: s.nextDate, amount: (Math.abs(s.amount) / 100).toFixed(2) } }));
  },
});

// ---------- actions ----------
registerAction({
  id: "notify", label: "M’envoyer une notification", description: "Cloche + vos canaux personnels (jamais un canal partagé).", module: "organization",
  params: [{ key: "title", label: "Message", kind: "text", default: "{name}" }],
  run: async ({ authorId, params, occ }) => {
    const title = render(String(params.title ?? "{name}"), occ.vars).slice(0, 200);
    notify(authorId, { title, link: "/automatisations" });
    const res = await deliver(authorId, title, "");
    const failed = res.filter((r) => !r.ok).length;
    return failed ? `notifié (${failed} canal en échec)` : "notifié";
  },
});
registerAction({
  id: "create_task", label: "Créer une tâche", description: "Ajoute une tâche à l’espace (une seule fois par occurrence).", module: "organization",
  params: [{ key: "title", label: "Titre de la tâche", kind: "text", default: "{name}" }, { key: "dueInDays", label: "Échéance dans (jours)", kind: "number", default: 3, min: 0, max: 90 }],
  run: async ({ spaceId, authorId, params, occ }) => {
    const due = addDays(new Date().toISOString().slice(0, 10), num(params.dueInDays, 3));
    createTask(spaceId, authorId, { title: render(String(params.title ?? "{name}"), occ.vars).slice(0, 200), dueDate: due, remindDays: 1 });
    return "tâche créée";
  },
});
registerAction({
  id: "add_shopping", label: "Ajouter à la liste de courses", description: "Liste Grocy (jamais deux fois le même produit).", module: "food", needs: "product", params: [],
  run: async ({ occ }) => {
    const r = await food.addShopping({ productId: occ.productId, amount: 1 });
    return r.alreadyListed ? "déjà dans les courses" : "ajouté aux courses";
  },
});

// ---------- execution ----------
interface FlowRow { id: string; household_id: string; space_id: string; name: string; enabled: number; trigger_kind: string; trigger_params: string; action_kind: string; action_params: string; cooldown_hours: number; created_by: string | null }

export function validateFlow(spaceId: string, authorId: string, t: string, a: string): string | null {
  const T = triggers.get(t), A = actions.get(a);
  if (!T || !A) return "unknown_kind";
  if (A.needs === "product" && T.produces !== "product") return "incompatible_action";
  if (!getSpace(spaceId)) return "invalid_space";
  if (!canAccessSpace(authorId, spaceId, T.module, "read")) return "trigger_not_permitted";
  if (!canAccessSpace(authorId, spaceId, A.module, A.module === "organization" && A.id === "notify" ? "read" : "write")) return "action_not_permitted";
  return null;
}

const bucket = (cooldownHours: number, now: Date) => Math.floor(now.getTime() / (Math.max(1, cooldownHours) * 3600_000));

export async function simulate(flow: FlowRow, today = new Date().toISOString().slice(0, 10)) {
  const T = triggers.get(flow.trigger_kind)!;
  const occ = await T.evaluate({ spaceId: flow.space_id, householdId: flow.household_id, params: JSON.parse(flow.trigger_params), today });
  const pending = occ.filter((o) => !db.prepare("SELECT 1 FROM flow_runs WHERE key = ?").get(`${flow.id}:${o.key}:${bucket(flow.cooldown_hours, new Date())}`));
  return { occurrences: occ.length, wouldRun: pending.length, sample: pending.slice(0, 5).map((o) => o.title) };
}

export async function runFlow(flow: FlowRow, now = new Date()): Promise<{ ran: number; skipped: number; error?: string }> {
  const T = triggers.get(flow.trigger_kind), A = actions.get(flow.action_kind);
  const author = flow.created_by;
  // current rights of the author, re-checked on every run
  const denied = !T || !A || !author || validateFlow(flow.space_id, author, flow.trigger_kind, flow.action_kind);
  if (denied) {
    db.prepare("UPDATE flows SET enabled = 0, last_status = ? WHERE id = ?").run(`désactivée : droits insuffisants`, flow.id);
    auditRepo.record({ userId: null, userDisplayName: `Automatisation : ${flow.name}`, action: "flow.run", target: flow.id, result: "denied", error: typeof denied === "string" ? denied : "author_not_permitted" });
    return { ran: 0, skipped: 0, error: "not_permitted" };
  }
  let ran = 0, skipped = 0;
  try {
    const occs = await T.evaluate({ spaceId: flow.space_id, householdId: flow.household_id, params: JSON.parse(flow.trigger_params), today: now.toISOString().slice(0, 10) });
    for (const occ of occs.slice(0, 50)) {
      const key = `${flow.id}:${occ.key}:${bucket(flow.cooldown_hours, now)}`;
      try { db.prepare("INSERT INTO flow_runs (key, flow_id, status) VALUES (?, ?, 'claimed')").run(key, flow.id); } catch { skipped++; continue; } // already handled
      try {
        const message = await A.run({ spaceId: flow.space_id, householdId: flow.household_id, authorId: author, params: JSON.parse(flow.action_params), occ });
        db.prepare("UPDATE flow_runs SET status = 'done', message = ? WHERE key = ?").run(message, key);
        ran++;
      } catch (e) {
        db.prepare("UPDATE flow_runs SET status = 'error', message = ? WHERE key = ?").run(e instanceof Error ? e.message.slice(0, 200) : "error", key);
      }
    }
    db.prepare("UPDATE flows SET last_run_at = datetime('now'), last_status = ? WHERE id = ?").run(`${ran} exécution(s), ${skipped} déjà traitée(s)`, flow.id);
    if (ran > 0) auditRepo.record({ userId: author, userDisplayName: `Automatisation : ${flow.name}`, action: "flow.run", target: flow.id, params: { ran }, result: "success" });
    return { ran, skipped };
  } catch (e) {
    const m = e instanceof Error ? e.message : "error";
    db.prepare("UPDATE flows SET last_run_at = datetime('now'), last_status = ? WHERE id = ?").run(`erreur : ${m}`.slice(0, 200), flow.id); // an unreachable engine is an error, not "nothing to do"
    return { ran, skipped, error: m };
  }
}

export async function runAllFlows(now = new Date()) {
  for (const f of db.prepare("SELECT * FROM flows WHERE enabled = 1").all() as FlowRow[]) await runFlow(f, now);
}
export function startFlowLoop(): NodeJS.Timeout {
  const t = setInterval(() => runAllFlows().catch((e) => console.error("[flows]", e instanceof Error ? e.message : e)), 10 * 60_000);
  t.unref();
  return t;
}

export function createFlow(i: { householdId: string; spaceId: string; name: string; trigger: { kind: string; params: object }; action: { kind: string; params: object }; cooldownHours: number; authorId: string }) {
  const id = randomUUID();
  db.prepare("INSERT INTO flows (id, household_id, space_id, name, trigger_kind, trigger_params, action_kind, action_params, cooldown_hours, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .run(id, i.householdId, i.spaceId, i.name, i.trigger.kind, JSON.stringify(i.trigger.params), i.action.kind, JSON.stringify(i.action.params), i.cooldownHours, i.authorId);
  return id;
}
export type { FlowRow };
