import { useState } from "react";
import { useBatches, useBatchMutations } from "../../api/batch";
import { useFoodSuggestions } from "../../api/hooks";
import { EmptyState } from "../../components/EmptyState";
import { formatDay } from "../../lib/money";
import { useToast } from "../../store/toast";

const STATUS = { expired: { label: "Périmé", css: "offline" }, soon: { label: "À consommer", css: "warning" }, ok: { label: "OK", css: "online" } } as const;
const todayIso = () => new Date().toISOString().slice(0, 10);

export function Batch({ h, canWrite }: { h: string; canWrite: boolean }) {
  const { data } = useBatches(h);
  const { data: rec } = useFoodSuggestions(h);
  const m = useBatchMutations(h);
  const { push } = useToast();
  const fail = (e: unknown) => push("error", e instanceof Error ? e.message : "Action impossible");
  const [f, setF] = useState({ name: "", slug: "", location: "fridge", count: "4", preparedOn: todayIso() });
  const batches = data?.batches ?? [];
  const total = batches.reduce((t, b) => t + b.count, 0);
  return (
    <>
      <div className="card">
        <div className="page__header" style={{ marginBottom: 8 }}>
          <div className="section-title">Plats préparés d’avance · {total} portion(s)</div>
        </div>
        {batches.length === 0 ? <EmptyState title="Aucun plat en stock" description="Cuisinez en grande quantité (batch cooking) et suivez ici vos plats du frigo et du congélateur : le plus ancien est pris en premier." /> : (
          <div className="row-list">
            {batches.map((b) => {
              const st = STATUS[b.status];
              return (
                <div className="row stock-row" key={b.id}>
                  <span className="row__primary stock-row__name">{b.name}<div className="row__secondary">{b.location === "fridge" ? "Frigo" : "Congélateur"} · préparé le {formatDay(b.preparedOn)} · à consommer avant le {formatDay(b.expiresOn)}{b.location === "freezer" && b.status === "soon" ? " · pensez à le sortir la veille" : ""}</div></span>
                  <span className={`status-badge status-badge--${st.css}`}><span className="status-badge__dot" />{st.label}</span>
                  <span className="mono stock-row__qty">{b.count} plat(s)</span>
                  {canWrite && (
                    <span style={{ display: "flex", gap: 6 }}>
                      <button className="btn btn--sm btn--primary" disabled={m.take.isPending} aria-label={`Prendre un plat ${b.name}`} onClick={() => m.take.mutate({ batchId: b.id }, { onSuccess: () => push("success", `${b.name} : 1 plat pris`), onError: fail })}>−1</button>
                      <button className="btn btn--sm btn--ghost" aria-label={`Retirer ${b.name}`} onClick={() => m.remove.mutate(b.id, { onError: fail })}>Retirer</button>
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
      {canWrite && (
        <div className="card">
          <div className="section-title" style={{ marginBottom: 8 }}>Ajouter une préparation</div>
          <form style={{ display: "flex", gap: 8, flexWrap: "wrap" }} onSubmit={(e) => {
            e.preventDefault();
            const r = rec?.suggestions.find((x) => x.slug === f.slug);
            m.add.mutate({ name: r?.name ?? f.name, recipeSlug: r?.slug ?? null, location: f.location, count: Number(f.count), preparedOn: f.preparedOn }, { onSuccess: () => { setF({ ...f, name: "", slug: "" }); push("success", "Préparation ajoutée"); }, onError: fail });
          }}>
            <label className="field" style={{ flex: 1, minWidth: 180 }}>Recette (Mealie)
              <select value={f.slug} onChange={(e) => setF({ ...f, slug: e.target.value })}><option value="">— autre plat —</option>{(rec?.suggestions ?? []).map((r) => <option key={r.id} value={r.slug}>{r.name}</option>)}</select></label>
            {!f.slug && <label className="field" style={{ flex: 1, minWidth: 160 }}>Nom du plat<input required maxLength={120} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>}
            <label className="field">Où<select value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })}><option value="fridge">Frigo (3 j)</option><option value="freezer">Congélateur (90 j)</option></select></label>
            <label className="field" style={{ width: 90 }}>Plats<input type="number" min={1} max={200} required value={f.count} onChange={(e) => setF({ ...f, count: e.target.value })} /></label>
            <label className="field">Préparé le<input type="date" required value={f.preparedOn} onChange={(e) => setF({ ...f, preparedOn: e.target.value })} /></label>
            <button className="btn btn--sm btn--primary" type="submit" style={{ alignSelf: "end" }}>Ajouter</button>
          </form>
        </div>
      )}
    </>
  );
}
