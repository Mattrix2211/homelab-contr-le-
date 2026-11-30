import { InfoButton } from "../../components/InfoButton";
import { useMemo, useState } from "react";
import { mdiChevronLeft, mdiChevronRight, mdiPlus } from "@mdi/js";
import { Card, DateQuick, Field, FormDialog, Icon, IconButton, Kpi, KpiGrid, MenuButton, ProgressBar, Segmented } from "../../ds";
import {
  useFinanceAccounts, useFinanceCategories, useFinanceGoals, useFinanceMutations, useFinanceMutations2, useFinanceRules, useFinanceSchedules,
  useFinanceTransactions, type FinanceTx, type LoanGoal, type SavingsGoal, type ScheduleKind,
} from "../../api/hooks";
import { ConfirmModal } from "../../components/ConfirmModal";
import { AccountManagerDialog, NewAccountDialog } from "./AccountManager";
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
  const [f, setF] = useState({ payee: tx.payee, date: tx.date, amount: (tx.amount / 100).toString().replace(".", ","), notes: tx.notes, categoryId: tx.category ?? "" });
  const catName = useMemo(() => new Map((cats?.groups ?? []).flatMap((g) => g.categories.map((c) => [c.id, c.name] as const))), [cats]);

  const label = tx.starting ? "Solde initial" : tx.transfer ? `Virement · ${tx.payee || ""}` : tx.payee || "—";
  const note = tx.starting ? "hors revenus" : tx.transfer ? "hors dépenses" : tx.category ? catName.get(tx.category) ?? "" : "";
  return (
    <div className="ds-item" style={{ gridTemplateColumns: "56px minmax(0,1fr) auto auto" }}>
      <span className="ds-item__meta">{formatDay(tx.date)}</span>
      <div className="ds-item__main">
        <span className="ds-item__title">{label}</span>
        <span className="ds-item__meta">{[note || (tx.starting || tx.transfer ? "" : "Non catégorisée"), tx.notes].filter(Boolean).join(" · ")}</span>
      </div>
      <span className={`num ${tx.amount < 0 ? "tone-crit" : tx.amount > 0 ? "tone-ok" : ""}`} style={{ textAlign: "right" }}>{formatEuro(tx.amount)}</span>
      {canWrite && !tx.starting ? (
        <MenuButton label={`Actions pour ${tx.payee || "la transaction"}`} items={[
          { label: "Modifier", onSelect: () => setEditing(true) },
          { label: "Supprimer", danger: true, onSelect: () => setConfirm(true) },
        ]} />
      ) : <span style={{ width: 36 }} />}
      {editing && (
        <FormDialog title="Modifier la transaction" onClose={() => setEditing(false)}
          onSubmit={async () => {
            const cents = parseEuro(f.amount);
            if (cents === null) return fail(new Error("Montant invalide"));
            await m.updateTx.mutateAsync({ id: tx.id, patch: { payee: f.payee, date: f.date, amount: cents, notes: f.notes, categoryId: f.categoryId || null } }).then(() => setEditing(false), fail);
          }}>
          <Field label="Libellé"><input value={f.payee} onChange={(e) => setF({ ...f, payee: e.target.value })} maxLength={120} /></Field>
          <Field label="Montant (€)"><input inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
          <Field label="Date" group><DateQuick label="Date" value={f.date} onChange={(v) => setF({ ...f, date: v || f.date })} /></Field>
          <Field label="Catégorie"><CategorySelect spaceId={spaceId} label="Catégorie" value={f.categoryId} onChange={(v) => setF({ ...f, categoryId: v })} /></Field>
          <Field label="Note"><input value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
        </FormDialog>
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
  const [dialog, setDialog] = useState<"new" | "manage" | null>(null);
  const [txDialog, setTxDialog] = useState<"tx" | "transfer" | null>(null);
  const [form, setForm] = useState({ date: today(), payee: "", amount: "", kind: "expense", categoryId: "" });
  const [tr, setTr] = useState({ to: "", amount: "", date: today() });
  const total = accounts.filter((a) => !a.offbudget).reduce((s, a) => s + a.balance, 0);
  const savings = accounts.filter((a) => a.offbudget).reduce((s, a) => s + a.balance, 0);

  const yr = new Date().getFullYear();
  return (
    <>
      <Card title="Comptes" actions={<>
        {canWrite && <button className="btn btn--sm btn--primary" onClick={() => setDialog("new")}><Icon path={mdiPlus} size={16} /> Compte</button>}
        {canWrite && accounts.length > 0 && <button className="btn btn--sm btn--ghost" onClick={() => setDialog("manage")}>Gérer</button>}
      </>}>
        {accounts.length > 0 && (
          <KpiGrid>
            <Kpi label="Budget" value={formatEuro(total)} tone={total < 0 ? "crit" : undefined} />
            {accounts.some((a) => a.offbudget) && <Kpi label="Épargne" value={formatEuro(savings)} />}
          </KpiGrid>
        )}
        {accounts.length === 0 ? <EmptyState title="Aucun compte" description={canWrite ? "Ajoutez un compte, ou importez un relevé." : "Aucun compte dans cet espace."} /> : (
          <div className="ds-accts" role="listbox" aria-label="Comptes">
            {accounts.map((a) => (
              <button key={a.id} role="option" aria-selected={current?.id === a.id} className="ds-acct" onClick={() => setSelected(a.id)}>
                <span className="ds-acct__name">{a.name}{a.offbudget && <span className="ds-pill">Épargne</span>}</span>
                <span className={`ds-acct__bal num${a.balance < 0 ? " tone-crit" : ""}`}>{formatEuro(a.balance)}</span>
              </button>
            ))}
          </div>
        )}
        {dialog === "new" && <NewAccountDialog spaceId={spaceId} onClose={() => setDialog(null)} />}
        {dialog === "manage" && <AccountManagerDialog spaceId={spaceId} onClose={() => setDialog(null)} />}
      </Card>

      {current && (
        <Card title={current.name} actions={<>
          <IconButton path={mdiChevronLeft} label="Mois précédent" onClick={() => setMonth(shiftMonth(month, -1))} />
          <span style={{ minWidth: 120, textAlign: "center", textTransform: "capitalize", fontWeight: 600 }}>{monthLabel(month)}</span>
          <IconButton path={mdiChevronRight} label="Mois suivant" onClick={() => setMonth(shiftMonth(month, 1))} />
          {canWrite && <button className="btn btn--sm btn--primary" onClick={() => setTxDialog("tx")}><Icon path={mdiPlus} size={16} /> Transaction</button>}
          <MenuButton label="Plus d’actions" items={[
            ...(canWrite && accounts.length > 1 ? [{ label: "Virement depuis ce compte…", onSelect: () => setTxDialog("transfer") }] : []),
            { label: `Exporter en CSV · ${monthLabel(month)}`, onSelect: () => { window.location.href = `/api/finance/${spaceId}/export?from=${monthBounds(month).from}&to=${monthBounds(month).to}`; } },
            { label: `Exporter en CSV · année ${yr}`, onSelect: () => { window.location.href = `/api/finance/${spaceId}/export?from=${yr}-01-01&to=${yr}-12-31`; } },
          ]} />
        </>}>
          {(tx?.transactions ?? []).length === 0 ? <EmptyState title="Aucune transaction ce mois-ci" /> : (
            <div className="row-list">
              {[...(tx?.transactions ?? [])].sort((a, b) => b.date.localeCompare(a.date)).map((t) => <TxRow key={t.id} spaceId={spaceId} tx={t} canWrite={canWrite} />)}
            </div>
          )}
        </Card>
      )}

      {current && txDialog === "tx" && (
        <FormDialog title="Nouvelle transaction" submitLabel="Enregistrer" onClose={() => setTxDialog(null)} disabled={!form.amount}
          onSubmit={async () => {
            const cents = parseEuro(form.amount);
            if (cents === null || cents === 0) return fail(new Error("Montant invalide"));
            await m.addTransaction.mutateAsync({ accountId: current.id, date: form.date, amount: form.kind === "expense" ? -Math.abs(cents) : Math.abs(cents), payee: form.payee, categoryId: form.categoryId || null }).then(() => { setForm({ ...form, payee: "", amount: "" }); setTxDialog(null); }, fail);
          }}>
          <Field label="Type" group><Segmented label="Type" value={form.kind} onChange={(v) => setForm({ ...form, kind: v })} options={[{ value: "expense", label: "Dépense" }, { value: "income", label: "Revenu" }]} /></Field>
          <Field label="Montant (€)"><input required inputMode="decimal" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} placeholder="0,00" /></Field>
          <Field label="Libellé"><input value={form.payee} onChange={(e) => setForm({ ...form, payee: e.target.value })} maxLength={120} /></Field>
          <Field label="Date" group><DateQuick label="Date" value={form.date} onChange={(v) => setForm({ ...form, date: v || today() })} /></Field>
          <Field label="Catégorie"><CategorySelect spaceId={spaceId} label="Catégorie" value={form.categoryId} onChange={(v) => setForm({ ...form, categoryId: v })} /></Field>
        </FormDialog>
      )}
      {current && txDialog === "transfer" && (
        <FormDialog title={`Virement depuis ${current.name}`} submitLabel="Virer" onClose={() => setTxDialog(null)} disabled={!tr.to || !tr.amount}
          onSubmit={async () => {
            const cents = parseEuro(tr.amount);
            if (cents === null || cents <= 0 || !tr.to) return fail(new Error("Virement invalide"));
            await m2.transfer.mutateAsync({ fromAccountId: current.id, toAccountId: tr.to, date: tr.date, amount: cents }).then(() => { setTr({ ...tr, amount: "" }); setTxDialog(null); }, fail);
          }}>
          <Field label="Vers"><select value={tr.to} onChange={(e) => setTr({ ...tr, to: e.target.value })} required><option value="">Choisir un compte</option>{accounts.filter((a) => a.id !== current.id).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>
          <Field label="Montant (€)"><input inputMode="decimal" value={tr.amount} onChange={(e) => setTr({ ...tr, amount: e.target.value })} required placeholder="0,00" /></Field>
          <Field label="Date" group><DateQuick label="Date du virement" value={tr.date} onChange={(v) => setTr({ ...tr, date: v || today() })} /></Field>
        </FormDialog>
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
  const [adding, setAdding] = useState(false);
  const [del, setDel] = useState<{ id: string; name: string } | null>(null);
  const [f, setF] = useState({ name: "", amount: "", kind: "subscription" as ScheduleKind, frequency: "monthly", interval: "1", start: today(), accountId: "" });
  const accounts = (acc?.accounts ?? []).filter((a) => !a.offbudget);
  const list = data?.schedules ?? [];
  return (
    <>
      <Card title="Abonnements, contrats et revenus récurrents"
        actions={<>{data && <span className="ds-pill" title="Engagements récurrents mensuels">≈ {formatEuro(data.monthlyCommitmentsCents)} / mois</span>}{canWrite && <button className="btn btn--sm btn--primary" onClick={() => setAdding(true)}><Icon path={mdiPlus} size={16} /> Ajouter</button>}</>}>
        {list.length === 0 ? <EmptyState title="Aucun élément récurrent" description="Ajoutez vos abonnements, loyers, assurances et salaires : ils alimentent la prévision du solde." /> : (
          <div className="ds-list">
            {list.map((s) => (
              <div className="ds-item" key={s.id} style={{ gridTemplateColumns: "minmax(0,1fr) auto auto" }}>
                <div className="ds-item__main">
                  <span className="ds-item__title">{s.name}</span>
                  <span className="ds-item__meta">{KIND_LABEL[s.kind]} · tous les {s.interval > 1 ? `${s.interval} ` : ""}{FREQ[s.frequency]} · prochaine le {formatDay(s.nextDate)} · {s.account}{s.amount < 0 ? ` · ${formatEuro(s.yearlyCostCents)} / an` : ""}</span>
                </div>
                <span className={`num ${s.amount < 0 ? "tone-crit" : "tone-ok"}`}>{formatEuro(s.amount)}</span>
                {canWrite ? <MenuButton label={`Actions pour ${s.name}`} items={[{ label: "Supprimer…", danger: true, onSelect: () => setDel({ id: s.id, name: s.name }) }]} /> : <span />}
              </div>
            ))}
          </div>
        )}
      </Card>
      {adding && (
        <FormDialog title="Nouveau récurrent" submitLabel="Ajouter" wide disabled={!f.name.trim() || !f.amount} onClose={() => setAdding(false)}
          onSubmit={async () => {
            const cents = parseEuro(f.amount);
            const account = f.accountId || accounts[0]?.id;
            if (cents === null || cents === 0 || !account) return fail(new Error("Montant ou compte invalide"));
            const signed = f.kind === "income" ? Math.abs(cents) : -Math.abs(cents);
            await m.createSchedule.mutateAsync({ name: f.name, accountId: account, amount: signed, start: f.start, frequency: f.frequency, interval: Number(f.interval), kind: f.kind }).then(() => { setF({ ...f, name: "", amount: "" }); setAdding(false); }, fail);
          }}>
          <Field label="Nom"><input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={80} /></Field>
          <Field label="Type"><select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as ScheduleKind })}>{(Object.keys(KIND_LABEL) as ScheduleKind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}</select></Field>
          <Field label="Montant (€)"><input required inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} placeholder="0,00" /></Field>
          <Field label="Fréquence" group><Segmented label="Fréquence" value={f.frequency} onChange={(v) => setF({ ...f, frequency: v })} options={[{ value: "weekly", label: "Hebdomadaire" }, { value: "monthly", label: "Mensuelle" }, { value: "yearly", label: "Annuelle" }]} /></Field>
          <Field label="Tous les (périodes)"><input type="number" min={1} max={24} value={f.interval} onChange={(e) => setF({ ...f, interval: e.target.value })} /></Field>
          <Field label="Prochaine date" group><DateQuick label="Prochaine date" value={f.start} onChange={(v) => setF({ ...f, start: v || today() })} /></Field>
          <Field label="Compte"><select value={f.accountId} onChange={(e) => setF({ ...f, accountId: e.target.value })}>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>
        </FormDialog>
      )}
      {del && <ConfirmModal title="Supprimer ce récurrent ?" body={del.name} confirmLabel="Supprimer" critical onCancel={() => setDel(null)} onConfirm={() => m.deleteSchedule.mutate(del.id, { onSuccess: () => setDel(null), onError: fail })} />}
    </>
  );
}

export function Goals({ spaceId, canWrite }: { spaceId: string; canWrite: boolean }) {
  const { data } = useFinanceGoals(spaceId);
  const { data: acc } = useFinanceAccounts(spaceId);
  const m = useFinanceMutations2(spaceId);
  const fail = useFail();
  const [dlg, setDlg] = useState<"savings" | "loan" | null>(null);
  const [del, setDel] = useState<{ id: string; name: string } | null>(null);
  const [sv, setSv] = useState({ name: "", target: "", accountId: "", deadline: "" });
  const [ln, setLn] = useState({ name: "", principal: "", rate: "", months: "", start: today() });
  const goals = data?.goals ?? [];
  const savings = goals.filter((g): g is SavingsGoal => g.kind === "savings");
  const loans = goals.filter((g): g is LoanGoal => g.kind === "loan");
  const savingsAccounts = (acc?.accounts ?? []);
  const menu = (id: string, name: string) => canWrite ? <MenuButton label={`Actions pour ${name}`} items={[{ label: "Supprimer…", danger: true, onSelect: () => setDel({ id, name }) }]} /> : null;
  return (
    <>
      <Card title="Objectifs d’épargne" actions={canWrite && <button className="btn btn--sm btn--primary" onClick={() => setDlg("savings")}><Icon path={mdiPlus} size={16} /> Objectif</button>}>
        {savings.length === 0 ? <EmptyState title="Aucun objectif" description="Ex. vacances, apport, fonds d’urgence : suivez la progression d’un compte d’épargne." /> : (
          <div style={{ display: "grid", gap: 16 }}>
            {savings.map((g) => (
              <div key={g.id} style={{ display: "grid", gap: 6 }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center" }}>
                  <strong>{g.name}</strong><span style={{ display: "flex", gap: 8, alignItems: "center" }}><span className="num">{formatEuro(g.currentCents)} / {formatEuro(g.targetCents)} · {g.pct} %</span>{menu(g.id, g.name)}</span>
                </div>
                <ProgressBar value={g.pct} label={`Progression de ${g.name}`} tone={g.pct >= 100 ? "ok" : "accent"} />
                <div className="ds-item__meta" style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
                  <span>Reste {formatEuro(g.missingCents)}</span>
                  {g.monthlyNeededCents !== null && <span>≈ {formatEuro(g.monthlyNeededCents)} / mois pour le {g.deadline}</span>}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card title="Crédits" actions={canWrite && <button className="btn btn--sm btn--primary" onClick={() => setDlg("loan")}><Icon path={mdiPlus} size={16} /> Crédit</button>}>
        {loans.length === 0 ? <EmptyState title="Aucun crédit" description="Saisissez capital, taux et durée : mensualité, coût total et capital restant sont calculés." /> : (
          <div style={{ display: "grid", gap: 16 }}>
            {loans.map((g) => {
              const pct = Math.round((g.paymentsDone / g.months) * 100);
              return (
                <div key={g.id} style={{ display: "grid", gap: 6 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    <strong>{g.name}</strong><span style={{ display: "flex", gap: 8, alignItems: "center" }}><span className="num">{formatEuro(g.monthlyPaymentCents)} / mois</span>{menu(g.id, g.name)}</span>
                  </div>
                  <ProgressBar value={pct} label={`Remboursement de ${g.name}`} />
                  <div className="ds-item__meta" style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
                    <span>{g.paymentsDone}/{g.months} mensualités</span><span>Reste dû {formatEuro(g.remainingCents)}</span><span>Intérêts totaux {formatEuro(g.totalInterestCents)}</span><span>Fin {g.endDate}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {dlg === "savings" && (
        <FormDialog title="Nouvel objectif d’épargne" submitLabel="Ajouter" disabled={!sv.name.trim() || !sv.target} onClose={() => setDlg(null)}
          onSubmit={async () => {
            const t = parseEuro(sv.target);
            const accountId = sv.accountId || savingsAccounts.find((a) => a.offbudget)?.id || savingsAccounts[0]?.id;
            if (!t || t <= 0 || !accountId) return fail(new Error("Objectif invalide (compte requis)"));
            await m.createGoal.mutateAsync({ kind: "savings", name: sv.name, targetCents: t, accountId, deadline: sv.deadline || null }).then(() => { setSv({ name: "", target: "", accountId: "", deadline: "" }); setDlg(null); }, fail);
          }}>
          <Field label="Nom"><input required value={sv.name} onChange={(e) => setSv({ ...sv, name: e.target.value })} /></Field>
          <Field label="Objectif (€)"><input required inputMode="decimal" value={sv.target} onChange={(e) => setSv({ ...sv, target: e.target.value })} placeholder="0,00" /></Field>
          <Field label="Compte suivi"><select value={sv.accountId} onChange={(e) => setSv({ ...sv, accountId: e.target.value })}>{savingsAccounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>
          <Field label="Échéance" group><DateQuick label="Échéance" value={sv.deadline} onChange={(v) => setSv({ ...sv, deadline: v })} /></Field>
        </FormDialog>
      )}
      {dlg === "loan" && (
        <FormDialog title="Nouveau crédit" submitLabel="Ajouter" disabled={!ln.name.trim() || !ln.principal || !ln.rate || !ln.months} onClose={() => setDlg(null)}
          onSubmit={async () => {
            const p = parseEuro(ln.principal);
            const rate = Number(ln.rate.replace(",", "."));
            const months = Number(ln.months);
            if (!p || p <= 0 || !Number.isFinite(rate) || !Number.isInteger(months) || months < 1) return fail(new Error("Crédit invalide"));
            await m.createGoal.mutateAsync({ kind: "loan", name: ln.name, principalCents: p, annualRatePct: rate, months, startDate: ln.start }).then(() => { setLn({ ...ln, name: "", principal: "", rate: "", months: "" }); setDlg(null); }, fail);
          }}>
          <Field label="Nom"><input required value={ln.name} onChange={(e) => setLn({ ...ln, name: e.target.value })} /></Field>
          <Field label="Capital (€)"><input required inputMode="decimal" value={ln.principal} onChange={(e) => setLn({ ...ln, principal: e.target.value })} placeholder="0,00" /></Field>
          <Field label="Taux annuel (%)"><input required inputMode="decimal" value={ln.rate} onChange={(e) => setLn({ ...ln, rate: e.target.value })} /></Field>
          <Field label="Durée (mois)"><input required type="number" min={1} max={600} value={ln.months} onChange={(e) => setLn({ ...ln, months: e.target.value })} /></Field>
          <Field label="1ʳᵉ mensualité" group><DateQuick label="Première mensualité" value={ln.start} onChange={(v) => setLn({ ...ln, start: v || today() })} /></Field>
        </FormDialog>
      )}
      {del && <ConfirmModal title="Supprimer cet élément ?" body={del.name} confirmLabel="Supprimer" critical onCancel={() => setDel(null)} onConfirm={() => m.deleteGoal.mutate(del.id, { onSuccess: () => setDel(null), onError: fail })} />}
    </>
  );
}

export function Rules({ spaceId, canWrite }: { spaceId: string; canWrite: boolean }) {
  const { data } = useFinanceRules(spaceId);
  const { data: cats } = useFinanceCategories(spaceId);
  const m = useFinanceMutations2(spaceId);
  const { push } = useToast();
  const fail = useFail();
  const [adding, setAdding] = useState(false);
  const [del, setDel] = useState<{ id: string; name: string } | null>(null);
  const [contains, setContains] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const catName = new Map((cats?.groups ?? []).flatMap((g) => g.categories.map((c) => [c.id, c.name] as const)));
  return (
    <>
      <Card title={<>Règles de catégorisation<InfoButton title="Règles de catégorisation">Quand le libellé d’une transaction contient le texte indiqué, la catégorie est attribuée automatiquement, y compris à l’import.</InfoButton></>}
        actions={canWrite && <>
          <button className="btn btn--sm btn--ghost" disabled={m.applyRules.isPending} onClick={() => m.applyRules.mutate(undefined, { onSuccess: (r) => push("success", `${r.updated} transaction(s) catégorisée(s)`), onError: fail })}>Appliquer aux transactions existantes</button>
          <button className="btn btn--sm btn--primary" onClick={() => setAdding(true)}><Icon path={mdiPlus} size={16} /> Règle</button>
        </>}>
        {(data?.rules ?? []).length === 0 ? <EmptyState title="Aucune règle" /> : (
          <div className="ds-list">
            {data!.rules.map((r) => (
              <div className="ds-item" key={r.id} style={{ gridTemplateColumns: "minmax(0,1fr) auto auto" }}>
                <span className="ds-item__title">Si le libellé contient « {r.value} »</span>
                <span className="ds-pill">→ {catName.get(r.categoryId) ?? "?"}</span>
                {canWrite ? <MenuButton label={`Actions pour la règle ${r.value}`} items={[{ label: "Supprimer…", danger: true, onSelect: () => setDel({ id: r.id, name: r.value }) }]} /> : <span />}
              </div>
            ))}
          </div>
        )}
      </Card>
      {adding && (
        <FormDialog title="Nouvelle règle de catégorisation" submitLabel="Ajouter la règle" disabled={contains.trim().length < 2 || !categoryId} onClose={() => setAdding(false)}
          onSubmit={async () => { await m.createRule.mutateAsync({ contains: contains.trim(), categoryId }).then(() => { setContains(""); setAdding(false); }, fail); }}>
          <Field label="Le libellé contient"><input required minLength={2} value={contains} onChange={(e) => setContains(e.target.value)} maxLength={80} /></Field>
          <Field label="Catégorie"><CategorySelect spaceId={spaceId} label="Catégorie de la règle" value={categoryId} onChange={setCategoryId} /></Field>
        </FormDialog>
      )}
      {del && <ConfirmModal title="Supprimer cette règle ?" body={`Libellé contenant « ${del.name} »`} confirmLabel="Supprimer" critical onCancel={() => setDel(null)} onConfirm={() => m.deleteRule.mutate(del.id, { onSuccess: () => setDel(null), onError: fail })} />}
    </>
  );
}
