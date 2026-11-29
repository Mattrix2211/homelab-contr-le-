import { useRef, useState } from "react";
import { Modal } from "../../components/Modal";
import { EmptyState } from "../../components/EmptyState";
import { useAccountDuplicates, useFinanceAccountsAll, useFinanceMutations } from "../../api/hooks";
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
        <div className="seg" role="group" aria-label="Type de compte">
          <button type="button" aria-pressed={!savings} onClick={() => setSavings(false)}>Budget</button>
          <button type="button" aria-pressed={savings} onClick={() => setSavings(true)}>Épargne</button>
        </div>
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
        <div className="card" role="alert" style={{ borderColor: "var(--color-amber)" }}>
          <strong>Doublons détectés</strong>
          {dups!.duplicates.map((g) => (
            <div key={g.name} style={{ marginTop: 8 }}>
              « {g.name} » existe {g.accounts.length} fois :
              <ul style={{ margin: "4px 0 0 18px" }}>
                {g.accounts.map((a) => (
                  <li key={a.id}>{formatEuro(a.balance)} · {a.usage.userTransactions} opération(s){a.usage.userTransactions === 0 && a.links.length === 0 ? " · vide : supprimable" : a.links.length ? ` · utilisé par ${a.links.join(", ")}` : ""}</li>
                ))}
              </ul>
            </div>
          ))}
          <div className="text-tertiary" style={{ fontSize: 12, marginTop: 8 }}>Supprimez le doublon vide, ou renommez-le puis clôturez-le s’il contient des opérations.</div>
        </div>
      )}
      {accounts.length === 0 ? <EmptyState title="Aucun compte" /> : (
        <div className="row-list">
          {accounts.map((a) => (
            <div key={a.id} className="row" style={{ opacity: a.closed ? 0.65 : 1 }}>
              <span className="row__primary">{a.name}{a.offbudget ? " · épargne" : ""}{a.closed ? " · clôturé" : ""}</span>
              <span className="num">{formatEuro(a.balance)}</span>
              <button className="btn btn--sm btn--ghost" disabled={busy} onClick={() => { setAction({ kind: "rename", id: a.id }); setText(a.name); }}>Renommer</button>
              {a.closed
                ? <button className="btn btn--sm btn--ghost" disabled={busy} onClick={() => m.reopenAccount.mutate(a.id, { onSuccess: done("Compte rouvert"), onError: fail })}>Rouvrir</button>
                : <button className="btn btn--sm btn--ghost" disabled={busy} onClick={() => { setAction({ kind: "close", id: a.id }); setTarget(""); }}>Clôturer</button>}
              <button className="btn btn--sm btn--ghost" disabled={busy} onClick={() => { setAction({ kind: "delete", id: a.id }); setText(""); }}>Supprimer</button>
            </div>
          ))}
        </div>
      )}

      {action && cur && (
        <div className="card" style={{ display: "grid", gap: 10 }}>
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
          {action.kind === "delete" && (<>
            <div style={{ color: "var(--color-red)" }}><strong>Suppression définitive.</strong> Réservée à un compte créé par erreur (aucune opération autre que son solde initial). Pour garder l’historique, clôturez-le.</div>
            <label className="field">Saisissez « {cur.name} » pour confirmer<input autoFocus value={text} onChange={(e) => setText(e.target.value)} /></label>
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <button className="btn btn--sm btn--ghost" onClick={() => setAction(null)}>Annuler</button>
              <button className="btn btn--sm btn--danger" disabled={busy || text.trim() !== cur.name.trim()} onClick={() => m.deleteAccount.mutate({ id: cur.id, confirmName: text }, { onSuccess: done("Compte supprimé"), onError: fail })}>Supprimer définitivement</button>
            </div>
          </>)}
        </div>
      )}
    </Modal>
  );
}
