import { useRef, useState } from "react";
import { Modal } from "../../components/Modal";
import { EmptyState } from "../../components/EmptyState";
import { MenuButton, Segmented } from "../../ds";
import { useAccountDuplicates, useAccountReview, useFinanceAccountsAll, useFinanceMutations } from "../../api/hooks";
import { formatEuro, parseEuro } from "../../lib/money";
import { useToast } from "../../store/toast";

const useFail = () => { const { push } = useToast(); return (e: unknown) => push("error", e instanceof Error ? e.message : "Action impossible"); };

// "Nouveau compte": a dialog, not a permanent form. The idempotency key lives as long as the dialog is open, so a double click
// or a retry after a network error can never create a second account.
export function NewAccountDialog({ spaceId, onClose }: { spaceId: string; onClose: () => void }) {
  const m = useFinanceMutations(spaceId); const fail = useFail(); const { push } = useToast();
  const key = useRef(crypto.randomUUID());
  const [name, setName] = useState(""); const [opening, setOpening] = useState("0"); const [savings, setSavings] = useState(false);
  const busy = m.createAccount.isPending;
  function submit() {
    if (busy) return;
    const cents = parseEuro(opening);
    if (cents === null) return fail(new Error("Solde initial invalide"));
    m.createAccount.mutate({ name, openingBalance: cents, offbudget: savings, key: key.current }, { onSuccess: () => { push("success", "Compte créé"); onClose(); }, onError: fail });
  }
  return (
    <Modal title="Nouveau compte" onClose={onClose} actions={<>
      <button className="btn btn--ghost" onClick={onClose} disabled={busy}>Annuler</button>
      <button className="btn btn--primary" onClick={submit} disabled={busy || !name.trim()}>{busy ? "Création…" : "Créer le compte"}</button>
    </>}>
      <form onSubmit={(e) => { e.preventDefault(); submit(); }} style={{ display: "grid", gap: 12 }}>
        <label className="field">Nom<input required autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={80} /></label>
        <label className="field">Solde initial (€)<input inputMode="decimal" value={opening} onChange={(e) => setOpening(e.target.value)} /></label>
        <Segmented label="Type de compte" value={savings ? "savings" : "budget"} onChange={(v) => setSavings(v === "savings")} options={[{ value: "budget", label: "Budget" }, { value: "savings", label: "Épargne" }]} />
      </form>
    </Modal>
  );
}

type Action = { kind: "rename" | "close" | "delete"; id: string } | null;

export function AccountManagerDialog({ spaceId, onClose }: { spaceId: string; onClose: () => void }) {
  const { data } = useFinanceAccountsAll(spaceId); const m = useFinanceMutations(spaceId); const fail = useFail(); const { push } = useToast();
  const { data: dups } = useAccountDuplicates(spaceId);
  const [action, setAction] = useState<Action>(null);
  const [text, setText] = useState(""); const [target, setTarget] = useState("");
  const accounts = data?.accounts ?? [];
  const open = accounts.filter((a) => !a.closed);
  const busy = m.updateAccount.isPending || m.closeAccount.isPending || m.reopenAccount.isPending || m.deleteAccount.isPending;
  const done = (msg: string) => () => { push("success", msg); setAction(null); setText(""); setTarget(""); };
  const cur = accounts.find((a) => a.id === action?.id);

  return (
    <Modal title="Gérer les comptes" onClose={onClose} wide>
      {(dups?.duplicates.length ?? 0) > 0 && (
        <div className="ds-review__block" role="alert" style={{ borderColor: "var(--tone-warn)", background: "var(--tint-warning)" }}>
          <strong>Doublons détectés</strong>
          {dups!.duplicates.map((g) => (
            <div key={g.name} style={{ marginTop: 8 }}>
              « {g.name} » existe {g.accounts.length} fois :
              <ul style={{ margin: "4px 0 0 18px" }}>
                {g.accounts.map((a) => (
                  <li key={a.id}>{formatEuro(a.balance)} · {a.usage.userTransactions} opération(s){a.usage.userTransactions === 0 && a.links.length === 0 ? " · solde initial seul : suppression possible après revue" : a.links.length ? ` · utilisé par ${a.links.join(", ")}` : ""}</li>
                ))}
              </ul>
            </div>
          ))}
          <div className="text-tertiary" style={{ fontSize: 12, marginTop: 8 }}>Un doublon qui ne contient que son solde initial se supprime après revue (sans virement) ; un compte avec de vraies opérations se renomme puis se clôture.</div>
        </div>
      )}
      {!(action && cur) && (accounts.length === 0 ? <EmptyState title="Aucun compte" /> : (
        <div className="ds-list">
          {accounts.map((a) => (
            <div key={a.id} className="ds-item" style={{ gridTemplateColumns: "minmax(0,1fr) auto auto", opacity: a.closed ? 0.65 : 1 }}>
              <div className="ds-item__main"><span className="ds-item__title">{a.name}</span><span className="ds-item__meta">{[a.offbudget ? "Épargne" : "Budget", a.closed ? "clôturé" : ""].filter(Boolean).join(" · ")}</span></div>
              <span className="num">{formatEuro(a.balance)}</span>
              <MenuButton label={`Actions pour ${a.name}`} items={[
                { label: "Renommer", disabled: busy, onSelect: () => { setAction({ kind: "rename", id: a.id }); setText(a.name); } },
                a.closed ? { label: "Rouvrir", disabled: busy, onSelect: () => m.reopenAccount.mutate(a.id, { onSuccess: done("Compte rouvert"), onError: fail }) }
                         : { label: "Clôturer", disabled: busy, onSelect: () => { setAction({ kind: "close", id: a.id }); setTarget(""); } },
                { label: "Supprimer…", danger: true, disabled: busy, onSelect: () => { setAction({ kind: "delete", id: a.id }); setText(""); } },
              ]} />
            </div>
          ))}
        </div>
      ))}

      {action && cur && (
        <div style={{ display: "grid", gap: 12 }}>
          <button className="btn btn--sm btn--ghost" style={{ justifySelf: "start" }} onClick={() => setAction(null)}>← Retour aux comptes</button>
          {action.kind === "rename" && (<>
            <label className="field">Nouveau nom<input autoFocus value={text} maxLength={80} onChange={(e) => setText(e.target.value)} /></label>
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <button className="btn btn--sm btn--ghost" onClick={() => setAction(null)}>Annuler</button>
              <button className="btn btn--sm btn--primary" disabled={busy || !text.trim() || text.trim() === cur.name} onClick={() => m.updateAccount.mutate({ id: cur.id, name: text }, { onSuccess: done("Compte renommé"), onError: fail })}>Renommer</button>
            </div>
          </>)}
          {action.kind === "close" && (<>
            <div>Clôturer « {cur.name} » : l’historique est conservé.{cur.balance !== 0 ? ` Son solde (${formatEuro(cur.balance)}) doit être transféré.` : ""}</div>
            {cur.balance !== 0 && (
              <label className="field">Transférer le solde vers
                <select value={target} onChange={(e) => setTarget(e.target.value)}><option value="">—</option>{open.filter((a) => a.id !== cur.id).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
              </label>
            )}
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <button className="btn btn--sm btn--ghost" onClick={() => setAction(null)}>Annuler</button>
              <button className="btn btn--sm btn--primary" disabled={busy || (cur.balance !== 0 && !target)} onClick={() => m.closeAccount.mutate({ id: cur.id, transferAccountId: target || undefined }, { onSuccess: done("Compte clôturé"), onError: fail })}>Clôturer</button>
            </div>
          </>)}
          {action.kind === "delete" && <DeletePanel spaceId={spaceId} account={cur} text={text} setText={setText} busy={busy} onCancel={() => setAction(null)}
            onConfirm={(startingCents) => m.deleteAccount.mutate({ id: cur.id, confirmName: text, startingCents }, { onSuccess: done("Compte supprimé"), onError: fail })} />}
        </div>
      )}
    </Modal>
  );
}

// Correction of an account created by mistake: shows every entry (starting balance vs real operations), the effect on the totals and
// asks for an explicit confirmation. Only an account holding nothing but its starting balance can be removed; otherwise: close it.
function DeletePanel({ spaceId, account, text, setText, busy, onCancel, onConfirm }: { spaceId: string; account: { id: string; name: string }; text: string; setText: (v: string) => void; busy: boolean; onCancel: () => void; onConfirm: (startingCents: number) => void }) {
  const { data: r, isLoading, isError } = useAccountReview(spaceId, account.id);
  const [ack, setAck] = useState(false);
  if (isLoading) return <div role="status">Analyse du compte…</div>;
  if (isError || !r) return <div role="alert" style={{ color: "var(--color-red)" }}>Analyse impossible : rien n’a été modifié.</div>;
  const KIND = { starting: "Solde initial", operation: "Opération", transfer: "Virement" } as const;
  const count = (k: keyof typeof KIND) => r.entries.filter((e) => e.kind === k).length;
  const deps = [...r.reasons, ...(r.links.length ? [`Lié à : ${r.links.join(", ")}`] : []), ...(r.schedules ? [`${r.schedules} récurrent(s) rattaché(s)`] : [])];
  const impact = r.budgetTotalAfter - r.budgetTotalBefore;
  return (<div className="ds-review">
    <div className="ds-review__head">
      <strong>Revue de « {account.name} » avant suppression</strong>
      <span className={`ds-pill ${r.eligible ? "tone-warn" : "tone-crit"}`}>{r.eligible ? "Suppression possible" : "Suppression impossible"}</span>
    </div>
    <div className="ds-review__summary" aria-label="Résumé de la revue">
      {(["starting", "operation", "transfer"] as const).map((k) => <div key={k}><b className="num">{count(k)}</b><span>{KIND[k]}{count(k) > 1 ? "s" : ""}</span></div>)}
      <div><b className={`num${impact < 0 ? " tone-crit" : ""}`}>{impact === 0 ? "Aucun" : formatEuro(impact)}</b><span>effet sur le budget</span></div>
    </div>
    <div className="ds-review__budget">Solde du budget : <strong className="num">{formatEuro(r.budgetTotalBefore)}</strong> → <strong className="num">{formatEuro(r.budgetTotalAfter)}</strong></div>
    {deps.length > 0 && (
      <div role="alert" className="ds-review__block">
        <strong>Dépendances bloquantes</strong>
        <ul>{deps.map((d) => <li key={d}>{d}</li>)}</ul>
      </div>
    )}
    <details className="ds-review__details">
      <summary>Détail des écritures ({r.entries.length})</summary>
      <div className="ds-list">
        {r.entries.length === 0 && <div className="ds-item" style={{ gridTemplateColumns: "1fr" }}><span className="ds-item__meta">Aucune écriture</span></div>}
        {r.entries.map((e) => (
          <div key={e.id} className="ds-item" style={{ gridTemplateColumns: "minmax(0,1fr) auto" }}>
            <div className="ds-item__main"><span className="ds-item__title">{KIND[e.kind]}{e.payee && e.kind !== "starting" ? ` · ${e.payee}` : ""}</span><span className="ds-item__meta">{e.date}</span></div>
            <span className="num">{formatEuro(e.amount)}</span>
          </div>
        ))}
      </div>
    </details>
    <div className="ds-review__actions" role="group" aria-label="Confirmation de la suppression">
      {!r.eligible ? (
        <div role="alert" className="tone-crit">Un compte contenant de vraies opérations ne se supprime jamais automatiquement : clôturez-le pour conserver son historique.</div>
      ) : (<>
        <div className="tone-crit" id="del-warn"><strong>Suppression définitive.</strong> Le solde initial de {formatEuro(r.startingCents)} disparaît avec le compte ; aucun virement n’est créé.</div>
        <label className="ds-review__ack"><input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} aria-describedby="del-warn" />Je confirme que ce solde initial de {formatEuro(r.startingCents)} est une duplication erronée</label>
        <label className="ds-field"><span className="ds-field__label">Saisissez « {account.name} » pour confirmer</span><input className="ds-inline-input" style={{ borderRadius: "var(--radius-md)" }} value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" /></label>
      </>)}
      <div className="ds-review__buttons">
        <button className="btn btn--ghost" onClick={onCancel}>Annuler</button>
        {r.eligible && <button className="btn btn--danger" disabled={busy || !ack || text.trim() !== account.name.trim()} onClick={() => onConfirm(r.startingCents)}>Supprimer définitivement</button>}
      </div>
    </div>
  </div>);
}
