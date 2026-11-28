import { InfoButton } from "../../components/InfoButton";
import { useState } from "react";
import { useHomeBreaches, useHomeEntities, useHomeMutations, useHomeRules } from "../../api/homeenergy";
import { EmptyState } from "../../components/EmptyState";
import { useToast } from "../../store/toast";
import { fmtNum } from "./Dashboard";

const SENSORS = ["temperature", "humidity", "power", "energy", "sensor"];

export function Alerts({ h, canWrite }: { h: string; canWrite: boolean }) {
  const { data: rules } = useHomeRules(h);
  const { data: ents } = useHomeEntities(h);
  const { data: breaches, error } = useHomeBreaches(h);
  const m = useHomeMutations(h);
  const { push } = useToast();
  const sensors = (ents?.entities ?? []).filter((e) => SENSORS.includes(e.kind));
  const label = (id: string) => { const e = (ents?.entities ?? []).find((x) => x.entityId === id); return e ? `${e.room ? `${e.room} · ` : ""}${e.label}` : id; };
  const [entityId, setEntityId] = useState("");
  const [op, setOp] = useState<"lt" | "gt">("lt");
  const [thr, setThr] = useState("");
  const n = Number(thr.replace(",", "."));
  const valid = (entityId || sensors[0]?.entityId) && thr.trim() !== "" && Number.isFinite(n);
  const fail = (e: unknown) => push("error", e instanceof Error ? e.message : "Action impossible");
  const list = rules?.rules ?? [];
  const active = breaches?.breaches ?? [];

  return (
    <>
      <div className="card">
        <div className="section-title">Seuils dépassés en ce moment</div>
        {error ? <p className="text-tertiary">Évaluation impossible : Home Assistant ne répond pas.</p>
          : active.length === 0 ? <p className="text-tertiary" role="status">Aucun seuil dépassé.</p>
          : active.map((a) => <div className="row" key={a.ruleId}><span className="row__primary">{label(a.entityId)}</span><span className="mono">{fmtNum(a.value)} {a.unit} {a.op === "lt" ? "<" : ">"} {fmtNum(a.threshold)}</span></div>)}
        <InfoButton title="Alertes">Les alertes sont visibles ici et sur le tableau de bord ; elles n’envoient pas de notification.</InfoButton>
      </div>
      <div className="card">
        <div className="section-title">Règles de seuil</div>
        {list.length === 0 ? <EmptyState title="Aucune règle" description="Ex. température du salon inférieure à 12 °C, puissance supérieure à 3000 W." /> : (
          <div className="row-list">
            {list.map((r) => (
              <div className="row" key={r.id} style={{ opacity: r.enabled ? 1 : 0.6 }}>
                <span className="row__primary">{label(r.entityId)}<div className="row__secondary">{r.op === "lt" ? "inférieur à" : "supérieur à"} {fmtNum(r.threshold)}</div></span>
                {canWrite && <button className="btn btn--sm btn--ghost" aria-label={`${r.enabled ? "Désactiver" : "Activer"} la règle ${label(r.entityId)}`} onClick={() => m.setRule.mutate({ id: r.id, enabled: !r.enabled }, { onError: fail })}>{r.enabled ? "Désactiver" : "Activer"}</button>}
                {canWrite && <button className="btn btn--sm btn--ghost" aria-label={`Supprimer la règle ${label(r.entityId)}`} onClick={() => m.deleteRule.mutate(r.id, { onError: fail })}>Supprimer</button>}
              </div>
            ))}
          </div>
        )}
        {canWrite && (
          sensors.length === 0 ? <p className="text-tertiary" style={{ fontSize: 12.5 }}>Sélectionnez d’abord des capteurs dans l’onglet Entités.</p> : (
            <div className="home-form" style={{ marginTop: 12 }}>
              <label className="field">Capteur
                <select value={entityId || sensors[0].entityId} onChange={(e) => setEntityId(e.target.value)}>{sensors.map((s) => <option key={s.entityId} value={s.entityId}>{s.room ? `${s.room} · ` : ""}{s.label}</option>)}</select>
              </label>
              <label className="field">Condition
                <select value={op} onChange={(e) => setOp(e.target.value as "lt" | "gt")}><option value="lt">inférieur à</option><option value="gt">supérieur à</option></select>
              </label>
              <label className="field">Seuil<input inputMode="decimal" value={thr} onChange={(e) => setThr(e.target.value)} placeholder="ex. 12" /></label>
              <button className="btn btn--primary" disabled={!valid || m.addRule.isPending} onClick={() => m.addRule.mutate({ entityId: entityId || sensors[0].entityId, op, threshold: n }, { onSuccess: () => { setThr(""); push("success", "Règle ajoutée"); }, onError: fail })}>Ajouter la règle</button>
            </div>
          )
        )}
      </div>
    </>
  );
}
