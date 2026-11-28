import { InfoButton } from "../../components/InfoButton";
import { useState } from "react";
import { idemKey, useFoodMutations, useFoodShopping, useFoodStock, type ShoppingItem } from "../../api/hooks";
import { EmptyState } from "../../components/EmptyState";
import { useToast } from "../../store/toast";
import { fmtAmount } from "./Stock";

export function Shopping({ h, canWrite }: { h: string; canWrite: boolean }) {
  const { data } = useFoodShopping(h);
  const { data: stock } = useFoodStock(h);
  const m = useFoodMutations(h);
  const { push } = useToast();
  const fail = (e: unknown) => push("error", e instanceof Error ? e.message : "Action impossible");
  const [text, setText] = useState("");
  const [receipt, setReceipt] = useState<{ id: string; lines: Record<number, { amount: string; bestBefore: string }> } | null>(null);
  const items = data?.items ?? [];
  const todo = items.filter((i) => !i.done);
  const done = items.filter((i) => i.done);
  const receivable = done.filter((i) => i.productId);

  function openReceipt() {
    // The receipt id stays the same until the receipt succeeds, so a retry can never count a line twice.
    setReceipt({ id: idemKey(), lines: Object.fromEntries(receivable.map((i) => [i.id, { amount: fmtAmount(i.amount), bestBefore: "" }])) });
  }
  const row = (i: ShoppingItem) => (
    <div className="row" key={i.id} style={{ opacity: i.done ? 0.65 : 1 }}>
      <label className="row__primary" style={{ display: "flex", gap: 10, alignItems: "center", textDecoration: i.done ? "line-through" : undefined }}>
        <input type="checkbox" checked={i.done} disabled={!canWrite} onChange={(e) => m.setDone.mutate({ id: i.id, done: e.target.checked }, { onError: fail })} aria-label={`${i.name} acheté`} />
        <span>{i.name}{!i.productId && <div className="row__secondary">Hors catalogue</div>}</span>
      </label>
      <span className="mono">{fmtAmount(i.amount)} {i.unit}</span>
      {canWrite && <button className="btn btn--sm btn--ghost" aria-label={`Retirer ${i.name}`} onClick={() => m.removeShopping.mutate(i.id, { onError: fail })}>Retirer</button>}
    </div>
  );

  return (
    <>
      <div className="card">
        <div className="page__header" style={{ marginBottom: 8 }}>
          <div className="section-title">Liste de courses · {todo.length} à acheter</div>
          {canWrite && <button className="btn btn--sm btn--ghost" disabled={m.addMissing.isPending} onClick={() => m.addMissing.mutate(undefined, { onSuccess: (r) => push("success", r.added ? `${r.added} produit(s) sous le seuil ajouté(s)` : "Rien à ajouter : tout est déjà listé ou en stock"), onError: fail })}>Ajouter les produits sous le seuil</button>}
        </div>
        {canWrite && (
          <form style={{ display: "flex", gap: 8, marginBottom: 12 }} onSubmit={(e) => {
            e.preventDefault();
            const p = stock?.items.find((s) => s.name.toLowerCase() === text.trim().toLowerCase());
            m.addShopping.mutate(p ? { productId: p.productId, amount: 1 } : { note: text.trim(), amount: 1 }, { onSuccess: (r) => { setText(""); if (r.alreadyListed) push("info", "Déjà dans la liste"); }, onError: fail });
          }}>
            <label className="field" style={{ flex: 1 }}>Ajouter un article<input required list="stock-names" value={text} onChange={(e) => setText(e.target.value)} maxLength={120} />
              <datalist id="stock-names">{stock?.items.map((s) => <option key={s.productId} value={s.name} />)}</datalist></label>
            <button className="btn btn--sm btn--primary" type="submit" style={{ alignSelf: "end" }}>Ajouter</button>
          </form>
        )}
        {items.length === 0 ? <EmptyState title="Liste vide" description="Ajoutez des articles, les produits sous le seuil ou les ingrédients du planning." /> : (
          <div className="row-list">{todo.map(row)}{done.length > 0 && <div className="text-tertiary" style={{ fontSize: 12, padding: "8px 12px" }}>Dans le panier</div>}{done.map(row)}</div>
        )}
        {canWrite && receivable.length > 0 && (
          <div style={{ marginTop: 12 }}>
            <button className="btn btn--primary btn--sm" onClick={openReceipt}>Réceptionner les courses ({receivable.length})</button>
            <InfoButton title="Réception des courses">Les articles cochés entrent en stock et sortent de la liste.</InfoButton>
          </div>
        )}
      </div>
      {receipt && (
        <div className="overlay" onClick={() => setReceipt(null)}>
          <div role="dialog" aria-modal="true" aria-labelledby="receipt-title" className="modal" style={{ maxWidth: 560, width: "94vw" }} onClick={(e) => e.stopPropagation()}>
            <div id="receipt-title" className="modal__title">Réceptionner les courses</div>
            <div className="modal__body">
              <p style={{ marginBottom: 10 }}>{receivable.length} article(s) entrent en stock, une seule fois même en cas de nouvel essai. Ajustez les quantités achetées si besoin.</p>
              <div style={{ maxHeight: "45vh", overflow: "auto", display: "grid", gap: 8 }}>
                {receivable.map((i) => (
                  <div key={i.id} style={{ display: "flex", gap: 8, alignItems: "end", flexWrap: "wrap" }}>
                    <span style={{ flex: 1, minWidth: 120 }}>{i.name}</span>
                    <label className="field" style={{ width: 80 }}>Qté<input inputMode="decimal" value={receipt.lines[i.id].amount} onChange={(e) => setReceipt({ ...receipt, lines: { ...receipt.lines, [i.id]: { ...receipt.lines[i.id], amount: e.target.value } } })} /></label>
                    <label className="field">Date limite<input type="date" value={receipt.lines[i.id].bestBefore} onChange={(e) => setReceipt({ ...receipt, lines: { ...receipt.lines, [i.id]: { ...receipt.lines[i.id], bestBefore: e.target.value } } })} /></label>
                  </div>
                ))}
              </div>
            </div>
            <div className="modal__actions">
              <button className="btn btn--ghost" onClick={() => setReceipt(null)} disabled={m.receive.isPending}>Annuler</button>
              <button className="btn btn--primary" disabled={m.receive.isPending} onClick={() => m.receive.mutate({
                receiptId: receipt.id,
                lines: receivable.map((i) => ({ itemId: i.id, amount: Number(receipt.lines[i.id].amount.replace(",", ".")) || i.amount, bestBefore: receipt.lines[i.id].bestBefore || undefined })),
              }, {
                onSuccess: (r) => { if (r.failed.length === 0) { setReceipt(null); push("success", `${r.received} article(s) ajouté(s) au stock`); } else push("error", `${r.failed.length} ligne(s) en échec : réessayez, les autres ne seront pas recomptées`); },
                onError: fail,
              })}>{m.receive.isPending ? "En cours…" : "Ajouter au stock"}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
