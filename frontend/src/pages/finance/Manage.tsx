import { InfoButton } from "../../components/InfoButton";
import { useMemo, useState } from "react";
import {
  useFinanceAccounts, useFinanceCategories, useFinanceGoals, useFinanceMutations, useFinanceMutations2, useFinanceRules, useFinanceSchedules,
  useFinanceTransactions, type FinanceTx, type LoanGoal, type SavingsGoal, type ScheduleKind,
} from "../../api/hooks";
import { ConfirmModal } from "../../components/ConfirmModal";
import { EmptyState } from "../../components/EmptyState";
import { formatDay, formatEuro, monthBounds, monthKey, monthLabel, parseEuro, shiftMonth } from "../../lib/money";
import { useToast } from "../../store/toast";

const tone = (c: number) => (c < 0 ? "var(--color-red)" : c > 0 ? "var(--color-green-tech)" : undefined);
const today = () => new Date().toISOString().slice(0, 10);
const useFail = () => { const { push } = useToast(); return (e: unknown) => push("error", e instanceof Error ? e.message : "Action impossible"); };

function CategorySelect({ spaceId, value, onChange, label }: { spaceId: string; value: string; onChange: (v: string) => void; label: string }) {
  const { data } = useFinanceCategories(spaceId);
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Non catégorisée</option>
      {(data?.groups ?? []).filter((g) => !g.isIncome).map((g) => (
        <optgroup key={g.id} label={g.name}>{g.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>
      ))}
    </select>
  );
}

function TxRow({ spaceId, tx, canWrite }: { spaceId: string; tx: FinanceTx; canWrite: boolean }) {
  const m = useFinanceMutations2(spaceId);
  const { data: cats } = useFinanceCategories(spaceId);
  const fail = useFail();
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [f, setF] = useState({ payee: tx.payee, date: tx.date, amount: (tx.amount / 100).toString().replace(".", ","), notes: tx.notes });
  const catName = useMemo(() => new Map((cats?.groups ?? []).flatMap((g) => g.categories.map((c) => [c.id, c.name] as const))), [cats]);

  if (editing) {
    return (
      <form className="row" style={{ flexWrap: "wrap", gap: 8 }} onSubmit={(e) => {
        e.preventDefault();
        const cents = parseEuro(f.amount);
        if (cents === null) return fail(new Error("Montant invalide"));
        m.updateTx.mutate({ id: tx.id, patch: { payee: f.payee, date: f.date, amount: cents, notes: f.notes } }, { onSuccess: () => setEditing(false), onError: fail });
      }}>
        <input type="date" aria-label="Date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} required />
        <input aria-label="Libellé" value={f.payee} onChange={(e) => setF({ ...f, payee: e.target.value })} style={{ flex: 1, minWidth: 120 }} />
        <input aria-label="Montant" inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} style={{ width: 100 }} />
        <button className="btn btn--sm btn--primary" type="submit">Enregistrer</button>
        <button className="btn btn--sm btn--ghost" type="button" onClick={() => setEditing(false)}>Annuler</button>
      </form>
    );
  }
  return (
    <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
      <span className="num" style={{ width: 64, fontSize: 12 }}>{formatDay(tx.date)}</span>
      <span className="row__primary">
        {tx.starting ? "Solde initial" : tx.transfer ? `Virement · ${tx.payee || ""}` : tx.payee || "—"}
        {tx.notes && <div className="row__secondary">{tx.notes}</div>}
      </span>
      {tx.starting || tx.transfer ? (
        <span className="text-tertiary" style={{ fontSize: 12 }}>{tx.starting ? "hors revenus" : "hors dépenses"}</span>
      ) : canWrite ? (
        <CategorySelect spaceId={spaceId} label={`Catégorie de ${tx.payee || "la transaction"}`} value={tx.category ?? ""} onChange={(v) => m.updateTx.mutate({ id: tx.id, patch: { categoryId: v || null } }, { onError: fail })} />
      ) : (
        <span className="text-tertiary" style={{ fontSize: 12 }}>{tx.category ? catName.get(tx.category) : "Non catégorisée"}</span>
      )}
      <span className="num" style={{ minWidth: 90, textAlign: "right", color: tone(tx.amount) }}>{formatEuro(tx.amount)}</span>
      {canWrite && !tx.starting && (
        <>
          <button className="btn btn--sm btn--ghost" aria-label={`Modifier ${tx.payee}`} onClick={() => setEditing(true)}>Modifier</button>
          <button className="btn btn--sm btn--ghost" aria-label={`Supprimer ${tx.payee}`} onClick={() => setConfirm(true)}>Supprimer</button>
        </>
      )}
      {confirm && (
        <ConfirmModal title="Supprimer cette transaction ?" body={`${tx.payee || "Transaction"} · ${formatEuro(tx.amount)} du ${tx.date}. Cette action est définitive.`} confirmLabel="Supprimer" critical
          onCancel={() => setConfirm(false)} onConfirm={() => m.deleteTx.mutate(tx.id, { onSuccess: () => setConfirm(false), onError: fail })} />
      )}
    </div>
  );
}

export function Transactions({ spaceId, canWrite }: { spaceId: string; canWrite: boolean }) {
  const { data: acc } = useFinanceAccounts(spaceId);
  const m = useFinanceMutations(spaceId);
  const m2 = useFinanceMutations2(spaceId);
  const fail = useFail();
  const accounts = acc?.accounts ?? [];
  const [selected, setSelected] = useState<string | undefined>();
  const [month, setMonth] = useState(monthKey(new Date()));
  const current = accounts.find((a) => a.id === selected) ?? accounts[0];
  const { from, to } = monthBounds(month);
  const { data: tx } = useFinanceTransactions(spaceId, current?.id, from, to);
  const [name, setName] = useState("");
  const [opening, setOpening] = useState("0");
  const [offbudget, setOffbudget] = useState(false);
  const [form, setForm] = useState({ date: today(), payee: "", amount: "", kind: "expense", categoryId: "" });
  const [tr, setTr] = useState({ to: "", amount: "", date: today() });
  const total = accounts.filter((a) => !a.offbudget).reduce((s, a) => s + a.balance, 0);
  const savings = accounts.filter((a) => a.offbudget).reduce((s, a) => s + a.balance, 0);

  return (
    <>
      <div className="card">
        <div className="page__header" style={{ marginBottom: 8 }}>
          <div className="section-title">Comptes</div>
          <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
            <span><span className="stat__label">Budget </span><strong className="num">{formatEuro(total)}</strong></span>
            {accounts.some((a) => a.offbudget) && <span><span className="stat__label">Épargne </span><strong className="num">{formatEuro(savings)}</strong></span>}
          </div>
        </div>
        {accounts.length === 0 ? <EmptyState title="Aucun compte" description={canWrite ? "Ajoutez un compte ci-dessous, ou importez un relevé." : "Aucun compte dans cet espace."} /> : (
          <div className="row-list">
            {accounts.map((a) => (
              <button key={a.id} className="row" style={{ textAlign: "left", cursor: "pointer", background: current?.id === a.id ? "var(--tint-signal)" : undefined }} onClick={() => setSelected(a.id)}>
                <span className="row__primary">{a.name}{a.offbudget ? " · épargne" : ""}</span>
                <span className="num" style={{ color: tone(a.balance) }}>{formatEuro(a.balance)}</span>
              </button>
            ))}
          </div>
        )}
        {canWrite && (
          <form style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }} onSubmit={(e) => {
            e.preventDefault();
            const cents = parseEuro(opening);
            if (cents === null) return fail(new Error("Solde initial invalide"));
            m.createAccount.mutate({ name, openingBalance: cents, offbudget }, { onSuccess: () => { setName(""); setOpening("0"); setOffbudget(false); }, onError: fail });
          }}>
            <label className="field" style={{ flex: 1, minWidth: 160 }}>Nouveau compte<input required value={name} onChange={(e) => setName(e.target.value)} maxLength={80} /></label>
            <label className="field" style={{ width: 140 }}>Solde initial (€)<input inputMode="decimal" value={opening} onChange={(e) => setOpening(e.target.value)} /></label>
            <label className="field" style={{ alignSelf: "end" }}><span><input type="checkbox" checked={offbudget} onChange={(e) => setOffbudget(e.target.checked)} /> Compte d’épargne</span></label>
            <button className="btn btn--sm btn--primary" type="submit" style={{ alignSelf: "end" }}>Ajouter</button>
          </form>
        )}
      </div>

      {current && (
        <div className="card">
          <div className="page__header" style={{ marginBottom: 8 }}>
            <div className="section-title">{current.name}</div>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <button className="btn btn--sm btn--ghost" aria-label="Mois précédent" onClick={() => setMonth(shiftMonth(month, -1))}>‹</button>
              <span style={{ minWidth: 130, textAlign: "center", textTransform: "capitalize" }}>{monthLabel(month)}</span>
              <button className="btn btn--sm btn--ghost" aria-label="Mois suivant" onClick={() => setMonth(shiftMonth(month, 1))}>›</button>
            </div>
          </div>
          {canWrite && (
            <form style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }} onSubmit={(e) => {
              e.preventDefault();
              const cents = parseEuro(form.amount);
              if (cents === null || cents === 0) return fail(new Error("Montant invalide"));
              m.addTransaction.mutate({ accountId: current.id, date: form.date, amount: form.kind === "expense" ? -Math.abs(cents) : Math.abs(cents), payee: form.payee, categoryId: form.categoryId || null }, { onSuccess: () => setForm((f) => ({ ...f, payee: "", amount: "" })), onError: fail });
            }}>
              <label className="field">Date<input type="date" required value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></label>
              <label className="field" style={{ flex: 1, minWidth: 140 }}>Libellé<input value={form.payee} onChange={(e) => setForm({ ...form, payee: e.target.value })} maxLength={120} /></label>
              <label className="field">Type<select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}><option value="expense">Dépense</option><option value="income">Revenu</option></select></label>
              <label className="field" style={{ width: 110 }}>Montant (€)<input required inputMode="decimal" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></label>
              <label className="field">Catégorie<CategorySelect spaceId={spaceId} label="Catégorie" value={form.categoryId} onChange={(v) => setForm({ ...form, categoryId: v })} /></label>
              <button className="btn btn--sm btn--primary" type="submit" style={{ alignSelf: "end" }}>Enregistrer</button>
            </form>
          )}
          {(tx?.transactions ?? []).length === 0 ? <EmptyState title="Aucune transaction ce mois-ci" /> : (
            <div className="row-list">
              {[...(tx?.transactions ?? [])].sort((a, b) => b.date.localeCompare(a.date)).map((t) => <TxRow key={t.id} spaceId={spaceId} tx={t} canWrite={canWrite} />)}
            </div>
          )}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginTop: 16, paddingTop: 12, borderTop: "1px solid var(--color-border)" }}>
            <span className="section-title">Exporter tous les comptes</span>
            <a className="btn btn--sm btn--ghost" href={`/api/finance/${spaceId}/export?from=${monthBounds(month).from}&to=${monthBounds(month).to}`}>CSV · {monthLabel(month)}</a>
            <a className="btn btn--sm btn--ghost" href={`/api/finance/${spaceId}/export?from=${new Date().getFullYear()}-01-01&to=${new Date().getFullYear()}-12-31`}>CSV · année {new Date().getFullYear()}</a>
          </div>
          {canWrite && accounts.length > 1 && (
            <form style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 16, paddingTop: 12, borderTop: "1px solid var(--color-border)" }} onSubmit={(e) => {
              e.preventDefault();
              const cents = parseEuro(tr.amount);
              if (cents === null || cents <= 0 || !tr.to) return fail(new Error("Virement invalide"));
              m2.transfer.mutate({ fromAccountId: current.id, toAccountId: tr.to, date: tr.date, amount: cents }, { onSuccess: () => setTr({ ...tr, amount: "" }), onError: fail });
            }}>
              <span className="section-title" style={{ alignSelf: "center" }}>Virement depuis ce compte</span>
              <label className="field">Vers<select value={tr.to} onChange={(e) => setTr({ ...tr, to: e.target.value })} required><option value="">—</option>{accounts.filter((a) => a.id !== current.id).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
              <label className="field" style={{ width: 110 }}>Montant (€)<input inputMode="decimal" value={tr.amount} onChange={(e) => setTr({ ...tr, amount: e.target.value })} required /></label>
              <label className="field">Date<input type="date" value={tr.date} onChange={(e) => setTr({ ...tr, date: e.target.value })} required /></label>
              <button className="btn btn--sm btn--ghost" type="submit" style={{ alignSelf: "end" }}>Virer</button>
            </form>
          )}
        </div>
      )}
    </>
  );
}

const KIND_LABEL: Record<ScheduleKind, string> = { subscription: "Abonnement", contract: "Contrat", income: "Revenu récurrent", loan: "Remboursement de crédit", other: "Autre" };
const FREQ: Record<string, string> = { weekly: "semaine", monthly: "mois", yearly: "an" };

export function Recurring({ spaceId, canWrite }: { spaceId: string; canWrite: boolean }) {
  const { data } = useFinanceSchedules(spaceId);
  const { data: acc } = useFinanceAccounts(spaceId);
  const m = useFinanceMutations2(spaceId);
  const fail = useFail();
  const [f, setF] = useState({ name: "", amount: "", kind: "subscription" as ScheduleKind, frequency: "monthly", interval: "1", start: today(), accountId: "" });
  const accounts = (acc?.accounts ?? []).filter((a) => !a.offbudget);
  const list = data?.schedules ?? [];
  return (
    <>
      <div className="card">
        <div className="page__header" style={{ marginBottom: 8 }}>
          <div className="section-title">Abonnements, contrats et revenus récurrents</div>
          {data && <span className="num" style={{ fontSize: 13 }}>≈ {formatEuro(data.monthlyCommitmentsCents)} / mois</span>}
        </div>
        {list.length === 0 ? <EmptyState title="Aucun élément récurrent" description="Ajoutez vos abonnements, loyers, assurances et salaires : ils alimentent la prévision du solde." /> : (
          <div className="row-list">
            {list.map((s) => (
              <div className="row" key={s.id} style={{ flexWrap: "wrap", gap: 8 }}>
                <span className="row__primary">{s.name}<div className="row__secondary">{KIND_LABEL[s.kind]} · tous les {s.interval > 1 ? `${s.interval} ` : ""}{FREQ[s.frequency]} · prochaine le {formatDay(s.nextDate)} · {s.account}</div></span>
                <span className="num" style={{ color: tone(s.amount) }}>{formatEuro(s.amount)}</span>
                {s.amount < 0 && <span className="text-tertiary mono" style={{ fontSize: 12 }}>{formatEuro(s.yearlyCostCents)} / an</span>}
                {canWrite && <button className="btn btn--sm btn--ghost" aria-label={`Supprimer ${s.name}`} onClick={() => m.deleteSchedule.mutate(s.id, { onError: fail })}>Supprimer</button>}
              </div>
            ))}
          </div>
        )}
      </div>
      {canWrite && (
        <div className="card">
          <div className="section-title" style={{ marginBottom: 8 }}>Ajouter</div>
          <form style={{ display: "flex", gap: 8, flexWrap: "wrap" }} onSubmit={(e) => {
            e.preventDefault();
            const cents = parseEuro(f.amount);
            const account = f.accountId || accounts[0]?.id;
            if (cents === null || cents === 0 || !account) return fail(new Error("Montant ou compte invalide"));
            const signed = f.kind === "income" ? Math.abs(cents) : -Math.abs(cents);
            m.createSchedule.mutate({ name: f.name, accountId: account, amount: signed, start: f.start, frequency: f.frequency, interval: Number(f.interval), kind: f.kind }, { onSuccess: () => setF({ ...f, name: "", amount: "" }), onError: fail });
          }}>
            <label className="field" style={{ flex: 1, minWidth: 150 }}>Nom<input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={80} /></label>
            <label className="field">Type<select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as ScheduleKind })}>{(Object.keys(KIND_LABEL) as ScheduleKind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}</select></label>
            <label className="field" style={{ width: 110 }}>Montant (€)<input required inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></label>
            <label className="field">Fréquence<select value={f.frequency} onChange={(e) => setF({ ...f, frequency: e.target.value })}><option value="weekly">Hebdomadaire</option><option value="monthly">Mensuelle</option><option value="yearly">Annuelle</option></select></label>
            <label className="field" style={{ width: 80 }}>Tous les<input type="number" min={1} max={24} value={f.interval} onChange={(e) => setF({ ...f, interval: e.target.value })} /></label>
            <label className="field">Prochaine date<input type="date" required value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /></label>
            <label className="field">Compte<select value={f.accountId} onChange={(e) => setF({ ...f, accountId: e.target.value })}>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
            <button className="btn btn--sm btn--primary" type="submit" style={{ alignSelf: "end" }}>Ajouter</button>
          </form>
        </div>
      )}
    </>
  );
}

function Bar({ pct }: { pct: number }) {
  return <div style={{ height: 8, background: "var(--color-border)", borderRadius: 4, overflow: "hidden" }} role="progressbar" aria-label="Progression" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><div style={{ width: `${pct}%`, height: "100%", background: "var(--accent)" }} /></div>;
}

export function Goals({ spaceId, canWrite }: { spaceId: string; canWrite: boolean }) {
  const { data } = useFinanceGoals(spaceId);
  const { data: acc } = useFinanceAccounts(spaceId);
  const m = useFinanceMutations2(spaceId);
  const fail = useFail();
  const [sv, setSv] = useState({ name: "", target: "", accountId: "", deadline: "" });
  const [ln, setLn] = useState({ name: "", principal: "", rate: "", months: "", start: today() });
  const goals = data?.goals ?? [];
  const savings = goals.filter((g): g is SavingsGoal => g.kind === "savings");
  const loans = goals.filter((g): g is LoanGoal => g.kind === "loan");
  const savingsAccounts = (acc?.accounts ?? []);
  return (
    <>
      <div className="card">
        <div className="section-title" style={{ marginBottom: 12 }}>Objectifs d’épargne</div>
        {savings.length === 0 ? <EmptyState title="Aucun objectif" description="Ex. vacances, apport, fonds d’urgence : suivez la progression d’un compte d’épargne." /> : (
          <div style={{ display: "grid", gap: 14 }}>
            {savings.map((g) => (
              <div key={g.id}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8, marginBottom: 4 }}>
                  <strong>{g.name}</strong><span className="num">{formatEuro(g.currentCents)} / {formatEuro(g.targetCents)} · {g.pct} %</span>
                </div>
                <Bar pct={g.pct} />
                <div className="text-tertiary" style={{ fontSize: 12, marginTop: 4, display: "flex", gap: 12 }}>
                  <span>Reste {formatEuro(g.missingCents)}</span>
                  {g.monthlyNeededCents !== null && <span>≈ {formatEuro(g.monthlyNeededCents)} / mois pour le {g.deadline}</span>}
                  {canWrite && <button className="btn btn--sm btn--ghost" onClick={() => m.deleteGoal.mutate(g.id, { onError: fail })}>Supprimer</button>}
                </div>
              </div>
            ))}
          </div>
        )}
        {canWrite && (
          <form style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 14 }} onSubmit={(e) => {
            e.preventDefault();
            const t = parseEuro(sv.target);
            const accountId = sv.accountId || savingsAccounts.find((a) => a.offbudget)?.id || savingsAccounts[0]?.id;
            if (!t || t <= 0 || !accountId) return fail(new Error("Objectif invalide (compte requis)"));
            m.createGoal.mutate({ kind: "savings", name: sv.name, targetCents: t, accountId, deadline: sv.deadline || null }, { onSuccess: () => setSv({ name: "", target: "", accountId: "", deadline: "" }), onError: fail });
          }}>
            <label className="field" style={{ flex: 1, minWidth: 140 }}>Nom<input required value={sv.name} onChange={(e) => setSv({ ...sv, name: e.target.value })} /></label>
            <label className="field" style={{ width: 120 }}>Objectif (€)<input required inputMode="decimal" value={sv.target} onChange={(e) => setSv({ ...sv, target: e.target.value })} /></label>
            <label className="field">Compte suivi<select value={sv.accountId} onChange={(e) => setSv({ ...sv, accountId: e.target.value })}>{savingsAccounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
            <label className="field">Échéance<input type="date" value={sv.deadline} onChange={(e) => setSv({ ...sv, deadline: e.target.value })} /></label>
            <button className="btn btn--sm btn--primary" type="submit" style={{ alignSelf: "end" }}>Ajouter</button>
          </form>
        )}
      </div>

      <div className="card">
        <div className="section-title" style={{ marginBottom: 12 }}>Crédits</div>
        {loans.length === 0 ? <EmptyState title="Aucun crédit" description="Saisissez capital, taux et durée : mensualité, coût total et capital restant sont calculés." /> : (
          <div style={{ display: "grid", gap: 14 }}>
            {loans.map((g) => {
              const pct = Math.round((g.paymentsDone / g.months) * 100);
              return (
                <div key={g.id}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8, marginBottom: 4, flexWrap: "wrap" }}>
                    <strong>{g.name}</strong><span className="num">{formatEuro(g.monthlyPaymentCents)} / mois</span>
                  </div>
                  <Bar pct={pct} />
                  <div className="text-tertiary" style={{ fontSize: 12, marginTop: 4, display: "flex", gap: 12, flexWrap: "wrap" }}>
                    <span>{g.paymentsDone}/{g.months} mensualités</span><span>Reste dû {formatEuro(g.remainingCents)}</span><span>Intérêts totaux {formatEuro(g.totalInterestCents)}</span><span>Fin {g.endDate}</span>
                    {canWrite && <button className="btn btn--sm btn--ghost" onClick={() => m.deleteGoal.mutate(g.id, { onError: fail })}>Supprimer</button>}
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {canWrite && (
          <form style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 14 }} onSubmit={(e) => {
            e.preventDefault();
            const p = parseEuro(ln.principal);
            const rate = Number(ln.rate.replace(",", "."));
            const months = Number(ln.months);
            if (!p || p <= 0 || !Number.isFinite(rate) || !Number.isInteger(months) || months < 1) return fail(new Error("Crédit invalide"));
            m.createGoal.mutate({ kind: "loan", name: ln.name, principalCents: p, annualRatePct: rate, months, startDate: ln.start }, { onSuccess: () => setLn({ ...ln, name: "", principal: "", rate: "", months: "" }), onError: fail });
          }}>
            <label className="field" style={{ flex: 1, minWidth: 140 }}>Nom<input required value={ln.name} onChange={(e) => setLn({ ...ln, name: e.target.value })} /></label>
            <label className="field" style={{ width: 120 }}>Capital (€)<input required inputMode="decimal" value={ln.principal} onChange={(e) => setLn({ ...ln, principal: e.target.value })} /></label>
            <label className="field" style={{ width: 90 }}>Taux (%/an)<input required inputMode="decimal" value={ln.rate} onChange={(e) => setLn({ ...ln, rate: e.target.value })} /></label>
            <label className="field" style={{ width: 100 }}>Durée (mois)<input required type="number" min={1} max={600} value={ln.months} onChange={(e) => setLn({ ...ln, months: e.target.value })} /></label>
            <label className="field">1ʳᵉ mensualité<input type="date" required value={ln.start} onChange={(e) => setLn({ ...ln, start: e.target.value })} /></label>
            <button className="btn btn--sm btn--primary" type="submit" style={{ alignSelf: "end" }}>Ajouter</button>
          </form>
        )}
      </div>
    </>
  );
}

export function Rules({ spaceId, canWrite }: { spaceId: string; canWrite: boolean }) {
  const { data } = useFinanceRules(spaceId);
  const { data: cats } = useFinanceCategories(spaceId);
  const m = useFinanceMutations2(spaceId);
  const { push } = useToast();
  const fail = useFail();
  const [contains, setContains] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const catName = new Map((cats?.groups ?? []).flatMap((g) => g.categories.map((c) => [c.id, c.name] as const)));
  return (
    <div className="card">
      <div className="page__header" style={{ marginBottom: 8 }}>
        <div className="section-title">Règles de catégorisation<InfoButton title="Règles de catégorisation">Quand le libellé d’une transaction contient le texte indiqué, la catégorie est attribuée automatiquement, y compris à l’import.</InfoButton></div>
        {canWrite && <button className="btn btn--sm btn--ghost" disabled={m.applyRules.isPending} onClick={() => m.applyRules.mutate(undefined, { onSuccess: (r) => push("success", `${r.updated} transaction(s) catégorisée(s)`), onError: fail })}>Appliquer aux transactions non catégorisées</button>}
      </div>
      {(data?.rules ?? []).length === 0 ? <EmptyState title="Aucune règle" /> : (
        <div className="row-list">
          {data!.rules.map((r) => (
            <div className="row" key={r.id}>
              <span className="row__primary">Si le libellé contient « {r.value} »</span>
              <span className="text-secondary" style={{ fontSize: 13 }}>→ {catName.get(r.categoryId) ?? "?"}</span>
              {canWrite && <button className="btn btn--sm btn--ghost" aria-label={`Supprimer la règle ${r.value}`} onClick={() => m.deleteRule.mutate(r.id, { onError: fail })}>Supprimer</button>}
            </div>
          ))}
        </div>
      )}
      {canWrite && (
        <form style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }} onSubmit={(e) => {
          e.preventDefault();
          if (!categoryId) return fail(new Error("Choisissez une catégorie"));
          m.createRule.mutate({ contains, categoryId }, { onSuccess: () => setContains(""), onError: fail });
        }}>
          <label className="field" style={{ flex: 1, minWidth: 160 }}>Le libellé contient<input required minLength={2} value={contains} onChange={(e) => setContains(e.target.value)} maxLength={80} /></label>
          <label className="field">Catégorie<CategorySelect spaceId={spaceId} label="Catégorie de la règle" value={categoryId} onChange={setCategoryId} /></label>
          <button className="btn btn--sm btn--primary" type="submit" style={{ alignSelf: "end" }}>Ajouter la règle</button>
        </form>
      )}
    </div>
  );
}
