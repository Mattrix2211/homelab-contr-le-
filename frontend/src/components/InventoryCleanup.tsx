import { useMemo, useState } from "react";
import { useLifecycle, useLifecycleActions, useMerges, useResumeRule, type LifecycleImpact, type LifecycleKey, type MergePlanView } from "../api/hooks";
import { kindFr, lifecycleCount, nombreFr } from "../lib/plural";
import { useToast } from "../store/toast";
import { Card, FormDialog, Field } from "../ds/layout";
import { Segmented } from "../ds/controls";
import { EmptyState } from "./EmptyState";
import { InfoButton } from "./InfoButton";

// B3-05e lots 3 and 5: inventory life cycle (nothing is ever deleted: archiving hides, restoring brings back) and the resume rule after a voluntary stop.
const FILTERS: { value: "todo" | "all" | LifecycleKey; label: string }[] = [
  { value: "todo", label: "À traiter" }, { value: "temporarily_absent", label: "Absentes" }, { value: "obsolete", label: "Obsolètes" }, { value: "proposed", label: "Proposées" }, { value: "archived", label: "Archivées" }, { value: "all", label: "Toutes" },
];
export function InventoryCleanup({ canEdit }: { canEdit: boolean }) {
  const { data, isLoading } = useLifecycle(); const act = useLifecycleActions(); const { push } = useToast(); const resume = useResumeRule();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["value"]>("todo"); const [sel, setSel] = useState<Set<string>>(new Set());
  const [plan, setPlan] = useState<{ action: "archive" | "restore"; items: LifecycleImpact[] } | null>(null); const [grace, setGrace] = useState<string | null>(null);
  const [mergeFor, setMergeFor] = useState<{ dup: string; into: string; plan: MergePlanView } | null>(null); const [resumeOpen, setResumeOpen] = useState(false); const merges = useMerges(canEdit);
  const startMerge = async (ids: string[]) => { const [into, dup] = [...ids].sort((a, b) => Number(/^[0-9a-f]{12}_/.test(names.get(a) ?? "")) - Number(/^[0-9a-f]{12}_/.test(names.get(b) ?? ""))); try { setMergeFor({ dup, into, plan: await act.mergePreview.mutateAsync({ id: dup, into }) }); } catch (e) { push("error", e instanceof Error ? e.message : "Échec"); } };
  const names = new Map((data?.items ?? []).map((i) => [i.id, i.name]));
  const items = useMemo(() => (data?.items ?? []).filter((i) => filter === "all" ? true : filter === "todo" ? ["temporarily_absent", "obsolete", "proposed", "discovered"].includes(i.lifecycle) : i.lifecycle === filter), [data, filter]);
  if (isLoading || !data) return <Card title="Inventaire"><div className="ds-skel" aria-hidden="true"><i /></div></Card>;
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const preview = async (action: "archive" | "restore") => { try { const r = await act.preview.mutateAsync({ action, ids: [...sel] }); setPlan({ action, items: r.items }); } catch (e) { push("error", e instanceof Error ? e.message : "Échec"); } };
  return (
    <>
      <Card title="Inventaire" actions={<InfoButton title="Cycle de vie">Découverte, proposée, confirmée, active, arrêt volontaire, absente temporairement, obsolète, archivée. Une ressource devient absente quand une collecte saine ne la voit plus, et obsolète après {data.obsoleteAfterHours} h d’absence. Une panne du collecteur ne rend jamais rien absent. Archiver masque la ressource ; rien n’est supprimé et la restauration est toujours possible.</InfoButton>}>
        <div className="ds-note">{Object.entries(data.counts).map(([k, n]) => lifecycleCount(k, n)).join(" · ")}</div>
        <Segmented label="Filtre" value={filter} onChange={(v) => { setFilter(v); setSel(new Set()); }} options={FILTERS.map((f) => ({ value: f.value, label: f.label }))} />
        {items.length === 0 ? <EmptyState title="Rien à traiter" description="Aucune ressource ne correspond à ce filtre." /> : (
          <div className="row-list">
            {items.map((i) => (
              <label className="row" key={i.id} data-testid="life-row">
                {canEdit && <input type="checkbox" checked={sel.has(i.id)} onChange={() => toggle(i.id)} aria-label={`Sélectionner ${i.name}`} />}
                <span className="row__primary">{i.name}<div className="row__secondary"><span title={i.kind}>{kindFr(i.kind)}</span> · {i.label}{i.absentSince ? ` depuis le ${new Date(i.absentSince).toLocaleDateString("fr-FR")}` : ""}</div></span>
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
              {canEdit && d.ids.length === 2 && <button className="btn btn--sm btn--ghost" onClick={() => startMerge(d.ids)}>Fusionner…</button>}
            </div>))}</div>
        </Card>
      )}
      {canEdit && (
        <Card title="Réglages">
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button className="btn btn--sm btn--ghost" onClick={() => { setGrace(null); setResumeOpen(true); }}>Règle de reprise après arrêt volontaire…</button>
          </div>
          {(merges.data?.merges ?? []).filter((m) => !m.undoneAt).length > 0 && (
            <div data-testid="merge-journal" style={{ marginTop: 12 }}>
              <div className="text-tertiary" style={{ fontSize: 12.5, marginBottom: 4 }}>Fusions récentes</div>
              <div className="row-list">{merges.data!.merges.filter((m) => !m.undoneAt).slice(0, 5).map((m) => (
                <div className="row" key={m.id}><span className="row__primary">{m.dupName} → {m.intoName}<div className="row__secondary">{new Date(m.createdAt + "Z").toLocaleString("fr-FR")}</div></span>
                  <button className="btn btn--sm btn--ghost" onClick={async () => { try { await act.undoMerge.mutateAsync(m.id); push("success", "Fusion annulée"); } catch (e) { push("error", e instanceof Error ? e.message : "Échec"); } }}>Annuler la fusion</button></div>))}</div>
            </div>
          )}
        </Card>
      )}
      {resumeOpen && (
        <FormDialog title="Reprise après arrêt volontaire" submitLabel="Enregistrer" disabled={grace === null || resume.save.isPending} onClose={() => setResumeOpen(false)}
          onSubmit={async () => { try { await resume.save.mutateAsync(Number(grace)); push("success", "Règle enregistrée"); setResumeOpen(false); } catch (e) { push("error", e instanceof Error ? e.message : "Valeur refusée"); } }}>
          <label className="field">Délai avant reprise (minutes)<input type="number" min={0} max={1440} value={grace ?? String(resume.rule.data?.graceMinutes ?? 10)} onChange={(e) => setGrace(e.target.value)} /></label>
          <div className="ds-note">0 = reprise immédiate. Pendant ce délai aucune alerte n’est envoyée.</div>
        </FormDialog>
      )}
      {mergeFor && (
        <FormDialog title="Fusionner : conséquences" submitLabel="Fusionner" disabled={!mergeFor.plan.ok || act.merge.isPending} onClose={() => setMergeFor(null)}
          onSubmit={async () => { try { await act.merge.mutateAsync({ id: mergeFor.dup, into: mergeFor.into, acknowledge: true }); push("success", "Fusion effectuée, annulable depuis les réglages"); setMergeFor(null); } catch (e) { push("error", e instanceof Error ? e.message : "Fusion refusée"); } }}>
          <div className="ds-note">« {names.get(mergeFor.dup)} » est fusionnée dans « {names.get(mergeFor.into)} » (conservée).</div>
          {mergeFor.plan.blockers.map((x) => <div className="ds-note" role="alert" key={x}>{x}</div>)}
          {mergeFor.plan.risks.map((x) => <div className="ds-note" role="status" key={x}>{x}</div>)}
          <div className="row-list" data-testid="merge-impact">{mergeFor.plan.impact.map((i) => <div className="row" key={i.key}><span className="row__primary">{i.label}<div className="row__secondary">{i.detail}</div></span>{i.count !== null && <span className="mono">{i.count}</span>}</div>)}</div>
        </FormDialog>
      )}
      {plan && (
        <FormDialog title={plan.action === "archive" ? "Archiver : aperçu de l’impact" : "Restaurer : aperçu"} submitLabel={plan.action === "archive" ? "Archiver" : "Restaurer"} disabled={!plan.items.some((i) => i.ok)} onClose={() => setPlan(null)}
          onSubmit={async () => { try { const r = await act.apply.mutateAsync({ action: plan.action, ids: plan.items.filter((i) => i.ok).map((i) => i.id) }); push("success", `${nombreFr(r.applied, "ressource traitée", "ressources traitées")}${r.refused ? `, ${nombreFr(r.refused, "refusée")}` : ""}`); setPlan(null); setSel(new Set()); } catch (e) { push("error", e instanceof Error ? e.message : "Échec"); } }}>
          <div className="row-list">{plan.items.map((i) => (
            <div className="row" key={i.id}><span className="row__primary">{i.name ?? i.id}<div className="row__secondary">{i.ok ? (i.impact ? `${nombreFr(i.impact.children, "élément hébergé", "éléments hébergés")} · ${nombreFr(i.impact.relations, "relation")} · ${nombreFr(i.impact.permissions, "permission")} · ${nombreFr(i.impact.incidents, "incident")}${i.impact.prometheusAssociation ? " · association Prometheus conservée" : ""}` : "") : i.reason}</div></span>
              <span className={`status-badge ${i.ok ? "status-badge--online" : "status-badge--warning"}`}>{i.ok ? "Possible" : "Refusée"}</span></div>))}</div>
        </FormDialog>
      )}
    </>
  );
}
