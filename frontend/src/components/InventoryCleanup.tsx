import { useMemo, useState } from "react";
import { useLifecycle, useLifecycleActions, useResumeRule, type LifecycleImpact, type LifecycleKey } from "../api/hooks";
import { useToast } from "../store/toast";
import { Card, FormDialog, Field } from "../ds/layout";
import { Segmented } from "../ds/controls";
import { EmptyState } from "./EmptyState";
import { InfoButton } from "./InfoButton";

const STATE_FR: Record<string, string> = { discovered: "Découvertes", proposed: "Proposées", confirmed: "Confirmées", active: "Actives", voluntary_stop: "En arrêt volontaire", temporarily_absent: "Absentes temporairement", obsolete: "Obsolètes", archived: "Archivées" };
// B3-05e lots 3 and 5: inventory life cycle (nothing is ever deleted: archiving hides, restoring brings back) and the resume rule after a voluntary stop.
const FILTERS: { value: "todo" | "all" | LifecycleKey; label: string }[] = [
  { value: "todo", label: "À traiter" }, { value: "temporarily_absent", label: "Absentes" }, { value: "obsolete", label: "Obsolètes" }, { value: "proposed", label: "Proposées" }, { value: "archived", label: "Archivées" }, { value: "all", label: "Toutes" },
];
export function InventoryCleanup({ canEdit }: { canEdit: boolean }) {
  const { data, isLoading } = useLifecycle(); const act = useLifecycleActions(); const { push } = useToast(); const resume = useResumeRule();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["value"]>("todo"); const [sel, setSel] = useState<Set<string>>(new Set());
  const [plan, setPlan] = useState<{ action: "archive" | "restore"; items: LifecycleImpact[] } | null>(null); const [grace, setGrace] = useState<string | null>(null);
  const items = useMemo(() => (data?.items ?? []).filter((i) => filter === "all" ? true : filter === "todo" ? ["temporarily_absent", "obsolete", "proposed", "discovered"].includes(i.lifecycle) : i.lifecycle === filter), [data, filter]);
  if (isLoading || !data) return <Card title="Inventaire"><div className="ds-skel" aria-hidden="true"><i /></div></Card>;
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const preview = async (action: "archive" | "restore") => { try { const r = await act.preview.mutateAsync({ action, ids: [...sel] }); setPlan({ action, items: r.items }); } catch (e) { push("error", e instanceof Error ? e.message : "Échec"); } };
  const names = new Map(data.items.map((i) => [i.id, i.name]));
  return (
    <>
      <Card title="Inventaire" actions={<InfoButton title="Cycle de vie">Découverte, proposée, confirmée, active, arrêt volontaire, absente temporairement, obsolète, archivée. Une ressource devient absente quand une collecte saine ne la voit plus, et obsolète après {data.obsoleteAfterHours} h d’absence. Une panne du collecteur ne rend jamais rien absent. Archiver masque la ressource ; rien n’est supprimé et la restauration est toujours possible.</InfoButton>}>
        <div className="ds-note">{Object.entries(data.counts).map(([k, n]) => `${n} ${(STATE_FR[k] ?? k.replace(/_/g, " ")).toLowerCase()}`).join(" · ")}</div>
        <Segmented label="Filtre" value={filter} onChange={(v) => { setFilter(v); setSel(new Set()); }} options={FILTERS.map((f) => ({ value: f.value, label: f.label }))} />
        {items.length === 0 ? <EmptyState title="Rien à traiter" description="Aucune ressource ne correspond à ce filtre." /> : (
          <div className="row-list">
            {items.map((i) => (
              <label className="row" key={i.id} data-testid="life-row">
                {canEdit && <input type="checkbox" checked={sel.has(i.id)} onChange={() => toggle(i.id)} aria-label={`Sélectionner ${i.name}`} />}
                <span className="row__primary">{i.name}<div className="row__secondary">{i.kind} · {i.label}{i.absentSince ? ` depuis le ${new Date(i.absentSince).toLocaleDateString("fr-FR")}` : ""}</div></span>
              </label>
            ))}
          </div>
        )}
        {canEdit && <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
          <button className="btn btn--sm btn--primary" disabled={!sel.size} onClick={() => preview("archive")}>Archiver ({sel.size})</button>
          <button className="btn btn--sm btn--ghost" disabled={!sel.size} onClick={() => preview("restore")}>Restaurer ({sel.size})</button>
        </div>}
      </Card>
      {data.duplicates.length > 0 && (
        <Card title="Doublons suspectés">
          <div className="row-list">{data.duplicates.map((d, k) => (
            <div className="row" key={k}><span className="row__primary">{d.ids.map((id) => names.get(id) ?? id).join(" · ")}<div className="row__secondary">{d.reason}</div></span>
              {canEdit && d.ids.length === 2 && <button className="btn btn--sm btn--ghost" onClick={async () => { try { await act.merge.mutateAsync({ id: d.ids[1], into: d.ids[0] }); push("success", "Doublon fusionné"); } catch (e) { push("error", e instanceof Error ? e.message : "Échec"); } }}>Fusionner dans « {names.get(d.ids[0])} »</button>}
            </div>))}</div>
        </Card>
      )}
      {canEdit && (
        <Card title="Reprise après arrêt volontaire" actions={<InfoButton title="Règle de reprise">Quand une ressource arrêtée volontairement est rallumée, la supervision reprend après ce délai (0 = immédiatement). Pendant ce délai aucune alerte n’est envoyée et la période est exclue de la disponibilité. L’historique est conservé.</InfoButton>}>
          <label className="field" style={{ width: 200 }}>Délai avant reprise (minutes)<input type="number" min={0} max={1440} value={grace ?? String(resume.rule.data?.graceMinutes ?? 10)} onChange={(e) => setGrace(e.target.value)} /></label>
          <button className="btn btn--sm btn--primary" disabled={grace === null || resume.save.isPending} onClick={async () => { try { await resume.save.mutateAsync(Number(grace)); push("success", "Règle enregistrée"); setGrace(null); } catch (e) { push("error", e instanceof Error ? e.message : "Valeur invalide"); } }}>Enregistrer</button>
        </Card>
      )}
      {plan && (
        <FormDialog title={plan.action === "archive" ? "Archiver : aperçu de l’impact" : "Restaurer : aperçu"} submitLabel={plan.action === "archive" ? "Archiver" : "Restaurer"} disabled={!plan.items.some((i) => i.ok)} onClose={() => setPlan(null)}
          onSubmit={async () => { try { const r = await act.apply.mutateAsync({ action: plan.action, ids: plan.items.filter((i) => i.ok).map((i) => i.id) }); push("success", `${r.applied} traitée(s)${r.refused ? `, ${r.refused} refusée(s)` : ""}`); setPlan(null); setSel(new Set()); } catch (e) { push("error", e instanceof Error ? e.message : "Échec"); } }}>
          <div className="row-list">{plan.items.map((i) => (
            <div className="row" key={i.id}><span className="row__primary">{i.name ?? i.id}<div className="row__secondary">{i.ok ? (i.impact ? `${i.impact.children} enfant(s) · ${i.impact.relations} relation(s) · ${i.impact.permissions} permission(s) · ${i.impact.incidents} incident(s)${i.impact.prometheusAssociation ? " · association Prometheus conservée" : ""}` : "") : i.reason}</div></span>
              <span className={`status-badge ${i.ok ? "status-badge--online" : "status-badge--warning"}`}>{i.ok ? "Possible" : "Refusée"}</span></div>))}</div>
        </FormDialog>
      )}
    </>
  );
}
