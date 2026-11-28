import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useHouseholds } from "../api/hooks";
import { useFlowCatalog, useFlowMutations, useFlows, type ActionDef, type Flow, type ParamDef, type TriggerDef } from "../api/flows";
import { ConfirmModal } from "../components/ConfirmModal";
import { EmptyState } from "../components/EmptyState";
import { useToast } from "../store/toast";

const MODULE_LABEL: Record<string, string> = { food: "Alimentation", finance: "Finances", organization: "Organisation", vehicles: "Véhicules", pets: "Animaux", property: "Immobilier", home: "Maison" };
const COOLDOWNS: [number, string][] = [[1, "1 heure"], [6, "6 heures"], [24, "1 jour"], [168, "1 semaine"]];

function ParamFields({ defs, values, onChange }: { defs: ParamDef[]; values: Record<string, string | number>; onChange: (v: Record<string, string | number>) => void }) {
  return <>{defs.map((p) => (
    <label className="field" key={p.key}>{p.label}
      {p.kind === "select" ? (
        <select value={String(values[p.key] ?? p.default ?? "")} onChange={(e) => onChange({ ...values, [p.key]: e.target.value })}>{p.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
      ) : (
        <input type={p.kind === "number" ? "number" : "text"} min={p.min} max={p.max} value={String(values[p.key] ?? p.default ?? "")} onChange={(e) => onChange({ ...values, [p.key]: p.kind === "number" ? Number(e.target.value) : e.target.value })} />
      )}
    </label>
  ))}</>;
}

function Builder({ onClose }: { onClose: () => void }) {
  const { data: cat } = useFlowCatalog();
  const { data: hh } = useHouseholds();
  const m = useFlowMutations();
  const { push } = useToast();
  const spaces = (hh?.households ?? []).flatMap((h) => h.spaces.map((s) => ({ ...s, household: h.name, modules: new Set(h.modules.filter((x) => x.enabled && x.level !== "none").map((x) => x.id)) })));
  const [spaceId, setSpaceId] = useState("");
  const space = spaces.find((s) => s.id === spaceId) ?? spaces.find((s) => s.kind === "common") ?? spaces[0];
  const triggers = (cat?.triggers ?? []).filter((t) => space?.modules.has(t.module));
  const [tk, setTk] = useState("");
  const trigger: TriggerDef | undefined = triggers.find((t) => t.id === tk) ?? triggers[0];
  const actions = (cat?.actions ?? []).filter((a) => space?.modules.has(a.module) && (a.needs !== "product" || trigger?.produces === "product"));
  const [ak, setAk] = useState("");
  const action: ActionDef | undefined = actions.find((a) => a.id === ak) ?? actions[0];
  const [tp, setTp] = useState<Record<string, string | number>>({});
  const [ap, setAp] = useState<Record<string, string | number>>({});
  const [name, setName] = useState("");
  const [cool, setCool] = useState(24);
  const defaults = (defs: ParamDef[], v: Record<string, string | number>) => Object.fromEntries(defs.map((p) => [p.key, v[p.key] ?? p.default ?? ""]));

  return (
    <div className="overlay" onClick={onClose}>
      <form className="modal" role="dialog" aria-modal="true" aria-label="Nouvelle automatisation" style={{ maxWidth: 560, width: "94vw", maxHeight: "90vh", overflow: "auto" }} onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          if (!space || !trigger || !action) return;
          m.create.mutate({ spaceId: space.id, name: name || `${trigger.label} → ${action.label}`, trigger: { kind: trigger.id, params: defaults(trigger.params, tp) }, action: { kind: action.id, params: defaults(action.params, ap) }, cooldownHours: cool },
            { onSuccess: () => { push("success", "Automatisation créée"); onClose(); }, onError: (err) => push("error", err instanceof Error ? err.message : "Création impossible") });
        }}>
        <div className="modal__title">Nouvelle automatisation</div>
        <div className="modal__body" style={{ display: "grid", gap: 12 }}>
          <label className="field">Nom (facultatif)<input value={name} maxLength={100} onChange={(e) => setName(e.target.value)} placeholder="Ex. Courses automatiques" /></label>
          <label className="field">Espace<select value={space?.id ?? ""} onChange={(e) => { setSpaceId(e.target.value); setTk(""); setAk(""); }}>{spaces.map((s) => <option key={s.id} value={s.id}>{s.kind === "private" ? "Personnel" : "Commun"} · {s.household}</option>)}</select></label>
          <div className="card" style={{ display: "grid", gap: 8 }}>
            <strong>SI…</strong>
            {triggers.length === 0 ? <span className="text-tertiary" style={{ fontSize: 12 }}>Aucun déclencheur : activez des modules dans « Foyer ».</span> : (
              <>
                <label className="field">Déclencheur<select value={trigger?.id} onChange={(e) => { setTk(e.target.value); setAk(""); setTp({}); }}>{triggers.map((t) => <option key={t.id} value={t.id}>{MODULE_LABEL[t.module]} · {t.label}</option>)}</select></label>
                <span className="text-tertiary" style={{ fontSize: 12 }}>{trigger?.description}</span>
                {trigger && <ParamFields defs={trigger.params} values={tp} onChange={setTp} />}
              </>
            )}
          </div>
          <div className="card" style={{ display: "grid", gap: 8 }}>
            <strong>ALORS…</strong>
            {actions.length === 0 ? <span className="text-tertiary" style={{ fontSize: 12 }}>Aucune action disponible pour ce déclencheur.</span> : (
              <>
                <label className="field">Action<select value={action?.id} onChange={(e) => { setAk(e.target.value); setAp({}); }}>{actions.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}</select></label>
                <span className="text-tertiary" style={{ fontSize: 12 }}>{action?.description}</span>
                {action && <ParamFields defs={action.params} values={ap} onChange={setAp} />}
                <span className="text-tertiary" style={{ fontSize: 12 }}>Variables utilisables dans les textes : {"{name}"}, {"{date}"}, {"{amount}"}, {"{unit}"}…</span>
              </>
            )}
          </div>
          <label className="field">Ne pas répéter pour un même élément avant<select value={cool} onChange={(e) => setCool(Number(e.target.value))}>{COOLDOWNS.map(([h, l]) => <option key={h} value={h}>{l}</option>)}</select></label>
          <p className="text-tertiary" style={{ fontSize: 12 }}>Cette automatisation s’exécute avec vos droits actuels : si vous perdez l’accès à un module, elle se désactive.</p>
        </div>
        <div className="modal__actions">
          <button type="button" className="btn btn--ghost" onClick={onClose}>Annuler</button>
          <button type="submit" className="btn btn--primary" disabled={!trigger || !action || m.create.isPending}>Créer</button>
        </div>
      </form>
    </div>
  );
}

function FlowCard({ f, triggers, actions }: { f: Flow; triggers: TriggerDef[]; actions: ActionDef[] }) {
  const m = useFlowMutations();
  const { push } = useToast();
  const [del, setDel] = useState(false);
  const fail = (e: unknown) => push("error", e instanceof Error ? e.message : "Action impossible");
  const t = triggers.find((x) => x.id === f.trigger.kind), a = actions.find((x) => x.id === f.action.kind);
  return (
    <div className="card" style={{ display: "grid", gap: 8, opacity: f.enabled ? 1 : 0.7 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
        <strong>{f.name}<div className="row__secondary">{f.spaceKind === "private" ? "Personnel" : "Commun"}{f.mine ? " · créée par vous" : ""}</div></strong>
        <label style={{ fontSize: 12, display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" checked={f.enabled} disabled={!f.editable} onChange={(e) => m.toggle.mutate({ id: f.id, enabled: e.target.checked }, { onError: fail })} /> Active</label>
      </div>
      <div style={{ fontSize: 13 }}><span className="mono" style={{ color: "var(--accent)" }}>SI</span> {t?.label ?? f.trigger.kind}{Object.keys(f.trigger.params).length ? ` (${Object.values(f.trigger.params).join(", ")})` : ""}<br /><span className="mono" style={{ color: "var(--accent)" }}>ALORS</span> {a?.label ?? f.action.kind}</div>
      {f.lastStatus && <div className="text-tertiary" style={{ fontSize: 12 }}>Dernière exécution : {f.lastStatus}</div>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button className="btn btn--sm btn--ghost" disabled={m.simulate.isPending} onClick={() => m.simulate.mutate(f.id, { onSuccess: (r) => push("info", r.wouldRun ? `Simulation : ${r.wouldRun} exécution(s) (ex. ${r.sample.slice(0, 2).join(", ")}). Rien n’a été modifié.` : "Simulation : rien à faire pour l’instant."), onError: fail })}>Tester (sans effet)</button>
        {f.editable && <button className="btn btn--sm btn--ghost" disabled={m.run.isPending} onClick={() => m.run.mutate(f.id, { onSuccess: (r) => push(r.error ? "error" : "success", r.error ? `Erreur : ${r.error}` : `${r.ran} exécution(s), ${r.skipped} déjà traitée(s)`), onError: fail })}>Exécuter maintenant</button>}
        {f.editable && <button className="btn btn--sm btn--ghost" onClick={() => setDel(true)}>Supprimer</button>}
      </div>
      {f.recent.length > 0 && <details><summary className="text-tertiary" style={{ fontSize: 12, cursor: "pointer" }}>Historique récent</summary><div className="row-list">{f.recent.map((r, i) => <div className="row" key={i}><span className="row__primary">{r.message || r.status}</span><span className="mono" style={{ fontSize: 11 }}>{r.at}</span></div>)}</div></details>}
      {del && <ConfirmModal title="Supprimer cette automatisation ?" body={f.name} confirmLabel="Supprimer" critical onCancel={() => setDel(false)} onConfirm={() => m.remove.mutate(f.id, { onSuccess: () => setDel(false), onError: fail })} />}
    </div>
  );
}

export function Automations() {
  const { data, isLoading } = useFlows();
  const { data: cat } = useFlowCatalog();
  const { data: hh } = useHouseholds();
  const [open, setOpen] = useState(false);
  const flows = data?.flows ?? [];
  const hasHousehold = (hh?.households ?? []).length > 0;
  const triggers = useMemo(() => cat?.triggers ?? [], [cat]);
  return (
    <div className="page">
      <div className="page__header">
        <div><div className="page__title">Automatisations</div><div className="page__subtitle">Faites travailler vos modules ensemble : si… alors…</div></div>
        {hasHousehold && <button className="btn btn--primary btn--sm" onClick={() => setOpen(true)}>Nouvelle automatisation</button>}
      </div>
      {!isLoading && !hasHousehold && <div className="card"><EmptyState title="Aucun foyer" description="Créez ou rejoignez un foyer pour utiliser les automatisations." /><p style={{ textAlign: "center" }}><Link to="/foyer">Ouvrir le foyer</Link></p></div>}
      {hasHousehold && flows.length === 0 && <div className="card"><EmptyState title="Aucune automatisation" description="Ex. : quand un produit passe sous son seuil, l’ajouter aux courses ; quand une tâche est en retard, me prévenir." /></div>}
      <div className="grid grid--two">{flows.map((f) => <FlowCard key={f.id} f={f} triggers={triggers} actions={cat?.actions ?? []} />)}</div>
      {open && <Builder onClose={() => setOpen(false)} />}
    </div>
  );
}
