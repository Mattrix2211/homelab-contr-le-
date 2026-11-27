// Finance engine worker (Increment 2). Hosts ONE Actual Budget engine
// (@actual-app/api, MIT) for ONE space. The SDK is a per-process singleton
// that owns a local data directory, so isolation = one worker process per
// space, spawned by the backend over IPC. The worker has no network, no
// credentials and no notion of users: authorization happens in the backend
// before any message is sent. Qualified locally (no sync server): create,
// persist across restarts, import with `imported_id` de-duplication, budget
// months. Bank sync (GoCardless etc.) is deliberately NOT used.

import * as actual from "@actual-app/api";

type Msg = { id: number; op: string; params?: any };
const dataDir = process.env.FINANCE_DATA_DIR;
if (!dataDir || !process.send) {
  console.error("finance-worker must be forked with FINANCE_DATA_DIR");
  process.exit(1);
}

const DEFAULT_GROUPS: Record<string, string[]> = {
  Logement: ["Loyer / crédit", "Énergie", "Assurance habitation"],
  "Vie courante": ["Courses", "Restaurants", "Santé", "Vêtements"],
  Transport: ["Carburant", "Entretien véhicule", "Transports"],
  Loisirs: ["Sorties", "Abonnements", "Vacances"],
  Épargne: ["Épargne", "Projets"],
};

let ready: Promise<void> | null = null;
function open(): Promise<void> {
  ready ??= (async () => {
    await actual.init({ dataDir: dataDir! });
    const budgets = await actual.getBudgets();
    if (budgets.length === 0) {
      await actual.runImport("Espace", async () => {
        for (const [group, cats] of Object.entries(DEFAULT_GROUPS)) {
          const gid = await actual.createCategoryGroup({ name: group });
          for (const c of cats) await actual.createCategory({ name: c, group_id: gid });
        }
      });
    } else {
      await actual.loadBudget(budgets[0].id!);
    }
  })();
  return ready;
}

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const int = (v: unknown) => {
  if (!Number.isInteger(v)) throw new Error("invalid_amount");
  return v as number;
};

const ops: Record<string, (p: any) => Promise<unknown>> = {
  async accounts() {
    const accounts = await actual.getAccounts();
    return Promise.all(accounts.filter((a: any) => !a.closed).map(async (a: any) => ({ id: a.id, name: a.name, offbudget: !!a.offbudget, balance: await actual.getAccountBalance(a.id) })));
  },
  async createAccount(p) {
    const id = await actual.createAccount({ name: String(p.name).slice(0, 80), offbudget: !!p.offbudget }, int(p.openingBalance ?? 0));
    return { id };
  },
  async categories() {
    const groups = await actual.getCategoryGroups();
    return groups.map((g: any) => ({ id: g.id, name: g.name, isIncome: !!g.is_income, categories: (g.categories ?? []).map((c: any) => ({ id: c.id, name: c.name })) }));
  },
  async createCategory(p) {
    const groups = await actual.getCategoryGroups();
    let gid = groups.find((g: any) => g.name === p.group && !g.is_income)?.id;
    if (!gid) gid = await actual.createCategoryGroup({ name: String(p.group).slice(0, 60) });
    return { id: await actual.createCategory({ name: String(p.name).slice(0, 60), group_id: gid }) };
  },
  async transactions(p) {
    if (!DATE.test(p.from) || !DATE.test(p.to)) throw new Error("invalid_date");
    const tx = await actual.getTransactions(p.accountId, p.from, p.to);
    const payees = new Map((await actual.getPayees()).map((x: any) => [x.id, x.name]));
    return tx.map((t: any) => ({ id: t.id, date: t.date, amount: t.amount, payee: payees.get(t.payee) ?? t.imported_payee ?? "", category: t.category ?? null, notes: t.notes ?? "" }));
  },
  async addTransaction(p) {
    if (!DATE.test(p.date)) throw new Error("invalid_date");
    await actual.addTransactions(p.accountId, [{ date: p.date, amount: int(p.amount), payee_name: String(p.payee ?? "").slice(0, 120), category: p.categoryId ?? undefined, notes: String(p.notes ?? "").slice(0, 300) }], { runTransfers: false });
    return { ok: true };
  },
  async importTransactions(p) {
    const rows = (p.rows as any[]).map((r) => {
      if (!DATE.test(r.date)) throw new Error("invalid_date");
      return { account: p.accountId, date: r.date, amount: int(r.amount), payee_name: String(r.payee ?? "").slice(0, 120), imported_id: String(r.importedId), ...(r.notes ? { notes: String(r.notes).slice(0, 300) } : {}) };
    });
    const res: any = await actual.importTransactions(p.accountId, rows);
    if (res.errors?.length) throw new Error("import_failed");
    // Rows whose imported_id already exists come back as `updatedPreview` entries flagged `ignored` (nothing changed).
    const ignored = (res.updatedPreview ?? []).filter((u: any) => u.ignored).length;
    return { added: res.added.length, duplicates: ignored, updated: res.updated.length };
  },
  async budgetMonth(p) {
    if (!MONTH.test(p.month)) throw new Error("invalid_month");
    const m: any = await actual.getBudgetMonth(p.month);
    return {
      month: m.month, toBudget: m.toBudget, totalBudgeted: m.totalBudgeted, totalIncome: m.totalIncome, totalSpent: m.totalSpent,
      groups: m.categoryGroups.filter((g: any) => !g.is_income).map((g: any) => ({
        id: g.id, name: g.name,
        categories: g.categories.map((c: any) => ({ id: c.id, name: c.name, budgeted: c.budgeted, spent: c.spent, balance: c.balance })),
      })),
    };
  },
  async setBudget(p) {
    if (!MONTH.test(p.month)) throw new Error("invalid_month");
    await actual.setBudgetAmount(p.month, p.categoryId, int(p.amount));
    return { ok: true };
  },
  async ping() {
    return { ok: true };
  },
};

process.on("message", async (msg: Msg) => {
  try {
    await open();
    const fn = ops[msg.op];
    if (!fn) throw new Error("unknown_op");
    const result = await fn(msg.params ?? {});
    process.send!({ id: msg.id, ok: true, result });
  } catch (err) {
    process.send!({ id: msg.id, ok: false, error: err instanceof Error ? err.message : "worker_error" });
  }
});
process.on("disconnect", async () => {
  try {
    await actual.shutdown();
  } finally {
    process.exit(0);
  }
});
