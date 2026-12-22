import { InfoButton } from "../../components/InfoButton";
import { useState } from "react";
import { ModalLayer } from "../../components/ModalLayer";
import { useFoodMutations, useFoodStock, useFoodSuggestions, useFoodUnmapped, type FoodRecipe } from "../../api/hooks";
import { EmptyState, ErrorState, Skeleton } from "../../components/EmptyState";
import { useToast } from "../../store/toast";

export function Coverage({ r }: { r: FoodRecipe }) {
  const pct = Math.round((r.covered / Math.max(1, r.total)) * 100);
  return (
    <div>
      <div role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Ingrédients disponibles" style={{ height: 6, background: "var(--color-border)", borderRadius: 3, overflow: "hidden" }}>
        <div style={{ width: `${pct}%`, height: "100%", background: pct === 100 ? "var(--color-green-tech)" : "var(--accent)" }} />
      </div>
      <div className="text-tertiary" style={{ fontSize: 12, marginTop: 4 }}>{r.covered}/{r.total} ingrédients en stock{r.usesExpiring > 0 ? ` · utilise ${r.usesExpiring} produit(s) à consommer` : ""}</div>
    </div>
  );
}

export function Recipes({ h, canWrite }: { h: string; canWrite: boolean }) {
  const { data, isLoading, isError, refetch } = useFoodSuggestions(h);
  const { data: stock } = useFoodStock(h);
  const { data: unmapped } = useFoodUnmapped(h);
  const m = useFoodMutations(h);
  const { push } = useToast();
  const fail = (e: unknown) => push("error", e instanceof Error ? e.message : "Action impossible");
  const [open, setOpen] = useState<FoodRecipe | null>(null);
  const [q, setQ] = useState("");
  const list = (data?.suggestions ?? []).filter((r) => r.name.toLowerCase().includes(q.toLowerCase()));
  const best = list.filter((r) => r.covered === r.total && r.total > 0);

  return (
    <>
      <div className="card">
        <div className="page__header" style={{ marginBottom: 8 }}>
          <div className="section-title">Recettes · classées selon votre stock</div>
        </div>
        {best.length > 0 && <p style={{ fontSize: 13, marginBottom: 10 }}>🍽️ <strong>{best.length}</strong> recette(s) réalisable(s) tout de suite : {best.slice(0, 3).map((r) => r.name).join(", ")}.</p>}
        <label className="field" style={{ marginBottom: 12 }}>Rechercher<input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Recette…" /></label>
        {isLoading ? <Skeleton rows={5} /> : isError ? <ErrorState onRetry={() => refetch()} /> : list.length === 0 ? <EmptyState title="Aucune recette" description="Ajoutez des recettes dans Mealie : elles apparaissent ici automatiquement." /> : (
          <div className="grid grid--two">
            {list.map((r) => (
              <button key={r.id} className="card card--interactive" style={{ textAlign: "left", display: "grid", gap: 8 }} onClick={() => setOpen(r)}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><strong>{r.name}</strong><span className="text-tertiary" style={{ fontSize: 12 }}>{r.totalTime ?? ""}</span></div>
                <Coverage r={r} />
                {r.missing.length > 0 && <div className="text-secondary" style={{ fontSize: 12 }}>Manque : {r.missing.slice(0, 4).join(", ")}{r.missing.length > 4 ? "…" : ""}</div>}
              </button>
            ))}
          </div>
        )}
      </div>

      {unmapped && unmapped.ingredients.length > 0 && canWrite && (
        <div className="card">
          <div className="section-title" style={{ marginBottom: 4 }}>Ingrédients à associer<InfoButton title="Association aux produits">Associez les ingrédients de vos recettes à un produit du stock pour que la disponibilité soit calculée.</InfoButton></div>
          <div className="row-list">
            {unmapped.ingredients.slice(0, 8).map((ing) => (
              <div className="row" key={ing}>
                <span className="row__primary">{ing}</span>
                <select aria-label={`Produit pour ${ing}`} defaultValue="" onChange={(e) => e.target.value && m.setMapping.mutate({ ingredient: ing, productId: Number(e.target.value) }, { onSuccess: () => push("success", "Association enregistrée"), onError: fail })}>
                  <option value="">Choisir un produit…</option>
                  {(stock?.items ?? []).map((s) => <option key={s.productId} value={s.productId}>{s.name}</option>)}
                </select>
              </div>
            ))}
          </div>
        </div>
      )}

      {open && (
        <ModalLayer onClose={() => setOpen(null)}>
          <div role="dialog" aria-modal="true" aria-label={open.name} className="modal" style={{ maxWidth: 520, width: "94vw" }}>
            <div className="modal__title">{open.name}</div>
            <div className="modal__body">
              <Coverage r={open} />
              <div className="row-list" style={{ marginTop: 10, maxHeight: "40vh", overflow: "auto" }}>
                {open.ingredients.map((i, k) => (
                  <div className="row" key={k}>
                    <span style={{ color: i.inStock ? "var(--color-green-tech)" : "var(--color-red)" }} aria-label={i.inStock ? "En stock" : "Manquant"}>{i.inStock ? "✓" : "✗"}</span>
                    <span className="row__primary">{i.display}{i.dueSoon && <div className="row__secondary">À consommer bientôt</div>}{i.enough === "partial" && <div className="row__secondary" style={{ color: "var(--color-amber)" }}>Stock insuffisant : {i.have} sur {i.need}</div>}</span>
                    {!i.inStock && canWrite && <button className="btn btn--sm btn--ghost" onClick={() => m.addShopping.mutate(i.productId ? { productId: i.productId, amount: 1 } : { note: i.name, amount: 1 }, { onSuccess: (r) => push("success", r.alreadyListed ? "Déjà dans les courses" : "Ajouté aux courses"), onError: fail })}>+ Courses</button>}
                  </div>
                ))}
              </div>
            </div>
            <div className="modal__actions"><button className="btn btn--ghost" onClick={() => setOpen(null)}>Fermer</button></div>
          </div>
        </ModalLayer>
      )}
    </>
  );
}
