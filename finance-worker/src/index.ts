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

const STARTING = "Starting Balance";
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

async function payeeId(name: string): Promise<string> {
  const found = ((await actual.getPayees()) as any[]).find((x) => x.name === name && !x.transfer_acct);
  return found ? found.id : ((await actual.createPayee({ name })) as string);
}

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const int = (v: unknown) => {
  if (!Number.isInteger(v)) throw new Error("invalid_amount");
  return v as number;
};

const ops: Record<string, (p: any) => Promise<unknown>> = {
  async accounts(p) {
    const accounts = await actual.getAccounts();
    return Promise.all(accounts.filter((a: any) => p?.includeClosed || !a.closed).map(async (a: any) => ({
      id: a.id, name: a.name, offbudget: !!a.offbudget, closed: !!a.closed, balance: await actual.getAccountBalance(a.id),
    })));
  },
  async createAccount(p) {
    const name = String(p.name).trim().slice(0, 80);
    // Server-side duplicate guard (ops are serialised, so two concurrent identical requests cannot both pass this check).
    const existing = (await actual.getAccounts()).find((a: any) => !a.closed && String(a.name).trim().toLowerCase() === name.toLowerCase());
    if (existing && !p.allowDuplicate) throw new Error(`account_exists:${existing.id}`);
    const id = await actual.createAccount({ name, offbudget: !!p.offbudget }, int(p.openingBalance ?? 0));
    return { id };
  },
  // Review of an account before a correction: every entry classified, so a starting balance is never mistaken for a real operation.
  async accountReview(p) {
    const accounts = await actual.getAccounts();
    const acc: any = accounts.find((a: any) => a.id === p.id);
    if (!acc) throw new Error("account_not_found");
    const tx: any[] = await actual.getTransactions(String(p.id), "1900-01-01", "2999-12-31");
    const payees = new Map((await actual.getPayees()).map((x: any) => [x.id, x.name]));
    const entries = tx.map((t) => ({
      id: t.id, date: t.date, amount: t.amount, payee: payees.get(t.payee) ?? t.imported_payee ?? "", notes: t.notes ?? "",
      kind: payees.get(t.payee) === STARTING ? "starting" : t.transfer_id ? "transfer" : "operation",
    }));
    const schedules = ((await actual.getSchedules?.().catch(() => [])) ?? []).filter((s: any) => (s._account ?? s.account) === p.id).length;
    const others = accounts.filter((a: any) => !a.closed && a.id !== p.id && !a.offbudget);
    const budgetTotal = (await Promise.all(others.map((a: any) => actual.getAccountBalance(a.id)))).reduce((x: number, y: number) => x + y, 0);
    return {
      id: acc.id, name: acc.name, offbudget: !!acc.offbudget, closed: !!acc.closed, balance: await actual.getAccountBalance(acc.id),
      entries, schedules, startingCents: entries.filter((e) => e.kind === "starting").reduce((x, e) => x + e.amount, 0),
      budgetTotalWithout: budgetTotal,   // what the on-budget total becomes without this account
    };
  },
  async accountUsage(p) {
    const tx = await actual.getTransactions(String(p.id), "1900-01-01", "2999-12-31");
    const payees = new Map((await actual.getPayees()).map((x: any) => [x.id, x.name]));
    const real = tx.filter((t: any) => payees.get(t.payee) !== STARTING);
    const schedules = (await actual.getSchedules?.().catch(() => [])) ?? [];
    return { transactions: tx.length, userTransactions: real.length, schedules: schedules.filter((s: any) => (s._account ?? s.account) === p.id).length };
  },
  async updateAccount(p) {
    const fields: Record<string, unknown> = {};
    if (p.name !== undefined) {
      const name = String(p.name).trim().slice(0, 80);
      if (!name) throw new Error("invalid_name");
      const clash = (await actual.getAccounts()).find((a: any) => a.id !== p.id && !a.closed && String(a.name).trim().toLowerCase() === name.toLowerCase());
      if (clash) throw new Error(`account_exists:${clash.id}`);
      fields.name = name;
    }
    if (p.offbudget !== undefined) fields.offbudget = !!p.offbudget;
    await actual.updateAccount(String(p.id), fields);
    return { ok: true };
  },
  // Closing keeps the whole history. A non-zero balance must be moved to another open account (Actual creates the transfer).
  async closeAccount(p) {
    const bal = await actual.getAccountBalance(String(p.id));
    if (bal !== 0 && !p.transferAccountId) throw new Error("invalid_transfer_required");
    await actual.closeAccount(String(p.id), p.transferAccountId ? String(p.transferAccountId) : undefined, p.transferCategoryId ? String(p.transferCategoryId) : undefined);
    return { ok: true };
  },
  async reopenAccount(p) { await actual.reopenAccount(String(p.id)); return { ok: true }; },
  // Permanent deletion is only for an account created by mistake: nothing but starting-balance entries may remain, and the caller must
  // echo the exact starting amount it reviewed (so a balance that changed in the meantime is never deleted blindly).
  async deleteAccount(p) {
    const tx = await actual.getTransactions(String(p.id), "1900-01-01", "2999-12-31");
    const payees = new Map((await actual.getPayees()).map((x: any) => [x.id, x.name]));
    if (tx.some((t: any) => payees.get(t.payee) !== STARTING)) throw new Error("account_has_transactions");
    const starting = tx.reduce((x: number, t: any) => x + t.amount, 0);
    if (starting !== int(p.startingCents ?? 0)) throw new Error("account_changed");
    const schedules = (await actual.getSchedules?.().catch(() => [])) ?? [];
    if (schedules.some((s: any) => (s._account ?? s.account) === p.id)) throw new Error("account_linked");
    await actual.deleteAccount(String(p.id));
    return { ok: true, removedStartingCents: starting };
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
    return tx.map((t: any) => ({
      id: t.id, date: t.date, amount: t.amount, payee: payees.get(t.payee) ?? t.imported_payee ?? "", category: t.category ?? null,
      notes: t.notes ?? "", transfer: !!t.transfer_id, starting: payees.get(t.payee) === STARTING,
    }));
  },
  async addTransaction(p) {
    if (!DATE.test(p.date)) throw new Error("invalid_date");
    await actual.addTransactions(p.accountId, [{ date: p.date, amount: int(p.amount), payee_name: String(p.payee ?? "").slice(0, 120), category: p.categoryId ?? undefined, notes: String(p.notes ?? "").slice(0, 300) }], { runTransfers: false });
    return { ok: true };
  },
  async importTransactions(p) {
    const rows = (p.rows as any[]).map((r) => {
      if (!DATE.test(r.date)) throw new Error("invalid_date");
      return { account: p.accountId, date: r.date, amount: int(r.amount), payee_name: String(r.payee ?? "").slice(0, 120), imported_id: String(r.importedId), ...(r.categoryId ? { category: String(r.categoryId) } : {}), ...(r.notes ? { notes: String(r.notes).slice(0, 300) } : {}) };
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

  async updateTransaction(p) {
    const patch: Record<string, unknown> = {};
    if (p.patch.categoryId !== undefined) patch.category = p.patch.categoryId;
    if (p.patch.notes !== undefined) patch.notes = String(p.patch.notes).slice(0, 300);
    if (p.patch.date !== undefined) { if (!DATE.test(p.patch.date)) throw new Error("invalid_date"); patch.date = p.patch.date; }
    if (p.patch.amount !== undefined) patch.amount = int(p.patch.amount);
    if (p.patch.payee !== undefined) patch.payee = await payeeId(String(p.patch.payee).slice(0, 120));
    await actual.updateTransaction(p.id, patch);
    return { ok: true };
  },
  async deleteTransaction(p) {
    await actual.deleteTransaction(p.id);
    return { ok: true };
  },
  async addTransfer(p) {
    if (!DATE.test(p.date)) throw new Error("invalid_date");
    if (p.fromAccountId === p.toAccountId) throw new Error("invalid_transfer");
    const amount = Math.abs(int(p.amount));
    const payees: any[] = await actual.getPayees();
    const tp = payees.find((x) => x.transfer_acct === p.toAccountId);
    if (!tp) throw new Error("invalid_transfer");
    await actual.addTransactions(p.fromAccountId, [{ date: p.date, amount: -amount, payee: tp.id, notes: String(p.notes ?? "").slice(0, 300) }], { runTransfers: true });
    return { ok: true };
  },
  // ---- categorisation rules (Actual's rule engine runs them on every import/add) ----
  async rules() {
    const rules: any[] = await actual.getRules();
    return rules
      .map((r) => {
        const cond = r.conditions?.[0];
        const act = r.actions?.find((a: any) => a.field === "category");
        if (!cond || !act || r.conditions.length !== 1) return null; // only the simple shape this UI creates
        return { id: r.id, field: cond.field, op: cond.op, value: String(cond.value), categoryId: act.value };
      })
      .filter(Boolean);
  },
  async createRule(p) {
    const value = String(p.contains ?? "").trim();
    if (value.length < 2) throw new Error("invalid_rule");
    const r: any = await actual.createRule({
      stage: null, conditionsOp: "and",
      conditions: [{ field: "imported_payee", op: "contains", value }],
      actions: [{ op: "set", field: "category", value: p.categoryId }],
    });
    return { id: r.id };
  },
  async deleteRule(p) {
    await actual.deleteRule(p.id);
    return { ok: true };
  },
  // Applies the current rules to transactions that are still uncategorised.
  async applyRules() {
    const rules = (await ops.rules({})) as { value: string; categoryId: string }[];
    if (rules.length === 0) return { updated: 0 };
    const payees = new Map((await actual.getPayees()).map((x: any) => [x.id, x.name as string]));
    let updated = 0;
    for (const a of await actual.getAccounts()) {
      for (const t of (await actual.getTransactions(a.id, "1970-01-01", "2100-01-01")) as any[]) {
        if (t.category || t.transfer_id || payees.get(t.payee) === STARTING) continue;
        const label = `${t.imported_payee ?? ""} ${payees.get(t.payee) ?? ""}`.toLowerCase();
        const hit = rules.find((r) => label.includes(r.value.toLowerCase()));
        if (hit) { await actual.updateTransaction(t.id, { category: hit.categoryId }); updated++; }
      }
    }
    return { updated };
  },
  // ---- recurring schedules (subscriptions, contracts, salary, loan payments) ----
  async schedules() {
    const accounts = new Map((await actual.getAccounts()).map((a: any) => [a.id, a.name as string]));
    const list: any[] = await actual.getSchedules();
    return list.filter((s) => !s.completed).map((s) => ({
      id: s.id, name: s.name, accountId: s.account, account: accounts.get(s.account) ?? "", amount: typeof s.amount === "number" ? s.amount : 0,
      nextDate: s.next_date, frequency: s.date?.frequency ?? "monthly", interval: s.date?.interval ?? 1,
    }));
  },
  async createSchedule(p) {
    if (!DATE.test(p.start)) throw new Error("invalid_date");
    if (!["weekly", "monthly", "yearly"].includes(p.frequency)) throw new Error("invalid_input");
    const id = await actual.createSchedule({
      name: String(p.name).slice(0, 80), account: p.accountId, amount: int(p.amount), amountOp: "is",
      date: { frequency: p.frequency, start: p.start, interval: Math.max(1, Math.min(24, int(p.interval ?? 1))), patterns: [], skipWeekend: false, weekendSolveMode: "after", endMode: "never" },
      posts_transaction: false,
    } as any);
    return { id };
  },
  async deleteSchedule(p) {
    await actual.deleteSchedule(p.id);
    return { ok: true };
  },
  // Income / expenses analysis. Starting balances and transfers are NOT income or
  // spending; transfers into off-budget accounts are reported as savings.
  async stats(p) {
    const months = Math.max(1, Math.min(24, int(p.months ?? 6)));
    if (!MONTH.test(p.endMonth)) throw new Error("invalid_month");
    const keys: string[] = [];
    const [ey, em] = p.endMonth.split("-").map(Number);
    for (let i = months - 1; i >= 0; i--) { const d = new Date(Date.UTC(ey, em - 1 - i, 1)); keys.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`); }
    const from = `${keys[0]}-01`, to = `${p.endMonth}-31`;
    const accounts: any[] = (await actual.getAccounts()).filter((a: any) => !a.closed);
    const offbudget = new Set(accounts.filter((a: any) => a.offbudget).map((a: any) => a.id));
    const catName = new Map((await actual.getCategories()).map((c: any) => [c.id, c.name as string]));
    const payees = new Map((await actual.getPayees()).map((x: any) => [x.id, x.name as string]));
    const rows: any[] = [];
    for (const a of accounts) for (const t of (await actual.getTransactions(a.id, from, to)) as any[]) rows.push({ ...t, _acct: a.id });
    const byId = new Map(rows.map((t) => [t.id, t]));
    const bucket = () => ({ startingBalances: 0, income: 0, expenses: 0, expensesUncategorized: 0, savings: 0, transfers: 0 });
    const byMonth = new Map(keys.map((k) => [k, bucket()]));
    const byCategory = new Map<string, number>();
    for (const t of rows) {
      const b = byMonth.get(String(t.date).slice(0, 7));
      if (!b) continue;
      if (payees.get(t.payee) === STARTING) { b.startingBalances += t.amount; continue; }
      if (t.transfer_id) {
        const other = byId.get(t.transfer_id);
        if (offbudget.has(t._acct)) continue; // counted once, from the budget-account side
        if (other && offbudget.has(other._acct)) b.savings += -t.amount; // net money moved into savings
        else b.transfers += Math.abs(t.amount) / 2; // budget<->budget: seen on both sides
        continue;
      }
      if (offbudget.has(t._acct)) continue; // off-budget account activity is not household budget flow
      if (t.amount > 0) { b.income += t.amount; continue; }
      b.expenses += -t.amount;
      if (!t.category) b.expensesUncategorized += -t.amount;
      if (String(t.date).slice(0, 7) === p.endMonth) {
        const n = t.category ? (catName.get(t.category) ?? "Autre") : "Non catégorisé";
        byCategory.set(n, (byCategory.get(n) ?? 0) + -t.amount);
      }
    }
    return {
      months: keys.map((k) => ({ month: k, ...byMonth.get(k)! })),
      categories: [...byCategory.entries()].map(([name, amount]) => ({ name, amount })).sort((a, b) => b.amount - a.amount),
    };
  },
  // Projected balance of budget accounts from today using the active schedules.
  async forecast(p) {
    const months = Math.max(1, Math.min(24, int(p.months ?? 6)));
    const today = new Date().toISOString().slice(0, 10);
    const end = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() + months + 1, 0)).toISOString().slice(0, 10);
    const accounts: any[] = (await actual.getAccounts()).filter((a: any) => !a.closed && !a.offbudget);
    const budgetIds = new Set(accounts.map((a: any) => a.id));
    let balance = 0;
    for (const a of accounts) balance += await actual.getAccountBalance(a.id);
    const events: { date: string; name: string; amount: number }[] = [];
    for (const s of (await actual.getSchedules()) as any[]) {
      if (s.completed || !budgetIds.has(s.account) || typeof s.amount !== "number") continue;
      const dates: string[] = (await actual.getScheduleDates(s.date, { start: today, end })) as any;
      for (const d of dates) events.push({ date: d, name: s.name, amount: s.amount });
    }
    events.sort((a, b) => a.date.localeCompare(b.date));
    const series: { month: string; balance: number }[] = [];
    let running = balance;
    for (let i = 0; i <= months; i++) {
      const d = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() + i + 1, 0));
      const key = d.toISOString().slice(0, 10);
      running = balance + events.filter((e) => e.date <= key).reduce((s, e) => s + e.amount, 0);
      series.push({ month: key.slice(0, 7), balance: running });
    }
    return { balance, series, upcoming: events.slice(0, 30) };
  },
  async ping() {
    return { ok: true };
  },
};

// Operations are strictly serialised: a check-then-write sequence (duplicate guard, deletion guard) can never interleave
// with another request on the same space, so a double click cannot create two accounts.
let queue: Promise<unknown> = Promise.resolve();
process.on("message", (msg: Msg) => {
  queue = queue.then(async () => {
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
});
process.on("disconnect", async () => {
  try {
    await actual.shutdown();
  } finally {
    process.exit(0);
  }
});
