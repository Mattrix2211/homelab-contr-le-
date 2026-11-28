import { InfoButton } from "../../components/InfoButton";
import { useState } from "react";
import { useFoodMutations, useFoodPlan, useFoodSuggestions } from "../../api/hooks";
import { useToast } from "../../store/toast";

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
function monday(d: Date) { const x = new Date(d); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); x.setHours(0, 0, 0, 0); return x; }
const SLOTS: [string, string][] = [["lunch", "Déjeuner"], ["dinner", "Dîner"]];

export function Plan({ h, canWrite }: { h: string; canWrite: boolean }) {
  const [week, setWeek] = useState(monday(new Date()));
  const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(week); d.setDate(d.getDate() + i); return d; });
  const start = iso(days[0]), end = iso(days[6]);
  const { data } = useFoodPlan(h, start, end);
  const { data: recipes } = useFoodSuggestions(h);
  const m = useFoodMutations(h);
  const { push } = useToast();
  const fail = (e: unknown) => push("error", e instanceof Error ? e.message : "Action impossible");
  const entries = data?.entries ?? [];
  const shift = (n: number) => { const d = new Date(week); d.setDate(d.getDate() + n * 7); setWeek(d); };

  return (
    <div className="card">
      <div className="page__header" style={{ marginBottom: 12 }}>
        <div className="section-title">Planning des repas</div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <button className="btn btn--sm btn--ghost" aria-label="Semaine précédente" onClick={() => shift(-1)}>‹</button>
          <span style={{ minWidth: 150, textAlign: "center" }}>Semaine du {days[0].toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}</span>
          <button className="btn btn--sm btn--ghost" aria-label="Semaine suivante" onClick={() => shift(1)}>›</button>
        </div>
      </div>
      <div className="plan-grid">
        {days.map((d) => (
          <div key={iso(d)} className="plan-day">
            <div className="plan-day__title">{d.toLocaleDateString("fr-FR", { weekday: "short", day: "numeric" })}</div>
            {SLOTS.map(([type, label]) => (
              <div key={type} className="plan-slot">
                <div className="plan-slot__label">{label}</div>
                {entries.filter((e) => e.date === iso(d) && e.entryType === type).map((e) => (
                  <div key={e.id} className="plan-entry">
                    <span>{e.name}</span>
                    {canWrite && <button className="btn btn--sm btn--ghost" aria-label={`Retirer ${e.name}`} onClick={() => m.removePlan.mutate(e.id, { onError: fail })}>×</button>}
                  </div>
                ))}
                {canWrite && (
                  <select aria-label={`Ajouter un repas ${label} ${iso(d)}`} value="" onChange={(ev) => ev.target.value && m.addPlan.mutate({ date: iso(d), entryType: type, recipeId: ev.target.value }, { onError: fail })}>
                    <option value="">+ Ajouter</option>
                    {(recipes?.suggestions ?? []).map((r) => <option key={r.id} value={r.id}>{r.name} ({r.covered}/{r.total})</option>)}
                  </select>
                )}
              </div>
            ))}
          </div>
        ))}
      </div>
      {canWrite && (
        <div style={{ marginTop: 14, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <button className="btn btn--primary btn--sm" disabled={entries.length === 0 || m.planToShopping.isPending} onClick={() => m.planToShopping.mutate({ start, end }, {
            onSuccess: (r) => push("success", r.added ? `${r.added} ingrédient(s) manquant(s) ajouté(s) aux courses` : "Tout est déjà en stock ou dans les courses"), onError: fail })}>
            Ajouter les ingrédients manquants aux courses
          </button>
          <InfoButton title="Liste de courses">Sans doublon : un ingrédient déjà listé n’est jamais ajouté deux fois.</InfoButton>
        </div>
      )}
    </div>
  );
}
