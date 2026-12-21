import { useState } from "react";
import { usePromAssociation, usePromTargets, type PromResourceView } from "../api/hooks";
import { useToast } from "../store/toast";
import { nombreFr } from "../lib/plural";
import { Card, FormDialog, Field } from "../ds/layout";
import { EmptyState } from "./EmptyState";
import { InfoButton } from "./InfoButton";

// B3-05e lot 2: which Prometheus target measures which resource. Automatic matches are shown, ambiguities are explained, an administrator confirms.
const STATUS: Record<PromResourceView["status"], { label: string; cls: string }> = {
  confirmed: { label: "Confirmée", cls: "status-badge--online" }, automatic: { label: "Automatique", cls: "status-badge--online" },
  proposed: { label: "À confirmer", cls: "status-badge--warning" }, ambiguous: { label: "Ambiguë", cls: "status-badge--warning" }, none: { label: "Sans cible", cls: "status-badge--neutral" },
};
const VIA: Record<string, string> = { address: "adresse collectée identique", dns: "nom DNS proche", job: "nom du job proche", manual: "association confirmée", env: "réglage d’environnement" };

export function PrometheusPanel({ canEdit }: { canEdit: boolean }) {
  const { data, isLoading } = usePromTargets(); const { associate, dissociate } = usePromAssociation(); const { push } = useToast();
  const [pick, setPick] = useState<PromResourceView | null>(null); const [instance, setInstance] = useState("");
  if (isLoading || !data) return <Card title="Prometheus"><div className="ds-skel" aria-hidden="true"><i /></div></Card>;
  if (!data.readable) return <Card title="Prometheus"><EmptyState title="Prometheus illisible" description="L’état des cibles est inconnu : ce n’est pas la même chose qu’une machine sans cible. Vérifiez l’adresse dans Administration › Intégrations." /></Card>;
  const open = (r: PromResourceView) => { setPick(r); setInstance(r.instance ?? r.candidates[0]?.instance ?? ""); };
  const unassoc = data.resources.filter((r) => r.status === "none" || r.status === "ambiguous" || r.status === "proposed").length;
  return (
    <>
      <Card title="Cibles Prometheus" actions={<InfoButton title="Cibles Prometheus">Squale lit la liste réelle des cibles de Prometheus (/api/v1/targets) et associe chaque machine à la cible dont l’adresse collectée est identique. Une association automatique n’a pas besoin d’être confirmée ; une proposition ou une ambiguïté doit l’être par un administrateur. Les étiquettes « instance » personnalisées sont prises en charge.</InfoButton>}>
        <div className="ds-note">{nombreFr(data.targets.length, "cible active", "cibles actives")} · {nombreFr(data.resources.length, "ressource")}{unassoc ? ` · ${unassoc} à traiter` : ""}</div>
        <div className="row-list">
          {data.resources.map((r) => (
            <div className="row" key={r.id} data-testid="prom-row">
              <span className="row__primary">{r.name}<div className="row__secondary">{r.instance ? <span className="mono">{r.instance}</span> : r.reason}</div></span>
              <span className={`status-badge ${STATUS[r.status].cls}`}><span className="status-badge__dot" />{STATUS[r.status].label}</span>
              <span className="text-tertiary" style={{ fontSize: 12.5 }}>{r.targetStateLabel}</span>
              {canEdit && <button className="btn btn--sm btn--ghost" onClick={() => open(r)}>{r.status === "none" ? "Associer" : "Modifier"}</button>}
            </div>
          ))}
        </div>
      </Card>
      {pick && (
        <FormDialog title={`Cible de ${pick.name}`} submitLabel="Confirmer l’association" disabled={!instance} onClose={() => setPick(null)}
          onSubmit={async () => { try { await associate.mutateAsync({ id: pick.id, instance }); push("success", "Association enregistrée"); setPick(null); } catch (e) { push("error", e instanceof Error ? e.message : "Échec"); } }}>
          {pick.reason && <div className="ds-note" role="status">{pick.reason}</div>}
          <Field label="Cible Prometheus">
            <select value={instance} onChange={(e) => setInstance(e.target.value)} data-autofocus>
              <option value="">— choisir —</option>
              {pick.candidates.length > 0 && <optgroup label="Propositions">{pick.candidates.map((c) => <option key={c.instance} value={c.instance}>{c.instance} · {c.job} ({VIA[c.via] ?? c.via})</option>)}</optgroup>}
              <optgroup label="Toutes les cibles">{data.targets.map((t) => <option key={`${t.job}${t.instance}`} value={t.instance}>{t.instance} · {t.job} · {t.health === "up" ? "collectée" : "en échec"}</option>)}</optgroup>
            </select>
          </Field>
          {pick.siblings.length > 0 && <div className="ds-note">Autres exporters à la même adresse : {pick.siblings.map((s) => s.job).join(", ")} (informatif, ils ne fournissent pas les mesures de la machine).</div>}
          {pick.status === "confirmed" && <button type="button" className="btn btn--sm btn--ghost" onClick={async () => { try { await dissociate.mutateAsync(pick.id); push("success", "Association retirée"); setPick(null); } catch (e) { push("error", e instanceof Error ? e.message : "Échec"); } }}>Retirer l’association confirmée</button>}
        </FormDialog>
      )}
    </>
  );
}
