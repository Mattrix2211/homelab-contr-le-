import { useState } from "react";
import { mdiArrowDown, mdiArrowUp } from "@mdi/js";
import { Modal } from "../../components/Modal";
import { ConfirmModal } from "../../components/ConfirmModal";
import { Chips, IconButton, MenuButton, Segmented, Field } from "../../ds";
import { useToast } from "../../store/toast";
import { useCreateDashboard, useDeleteDashboard, useDuplicateDashboard, useReorderDashboards, useSaveDashboard, useSetDefaultDashboard, useTemplates } from "../api";
import type { DashboardSummary, Target } from "../types";

/** Manage the user's dashboards: create (empty or copy), rename, duplicate, default, reorder, delete (never the last one). */
export function ManageModal({ target, list, activeId, limit, onSelect, onClose }: { target: Target; list: DashboardSummary[]; activeId: string; limit: number; onSelect: (id: string) => void; onClose: () => void }) {
  const { push } = useToast();
  const create = useCreateDashboard(), dup = useDuplicateDashboard(), def = useSetDefaultDashboard(), del = useDeleteDashboard(), reorder = useReorderDashboards(), save = useSaveDashboard();
  const [name, setName] = useState(""), [from, setFrom] = useState<"empty" | "copy" | "template">("empty"), [tpl, setTpl] = useState("");
  const templates = useTemplates(target);
  const [toDelete, setToDelete] = useState<DashboardSummary | null>(null);
  const err = (e: unknown) => push("error", e instanceof Error ? e.message : "Action impossible");
  const move = (i: number, d: -1 | 1) => { const ids = list.map((x) => x.id); [ids[i], ids[i + d]] = [ids[i + d], ids[i]]; reorder.mutate({ target, ids }, { onError: err }); };
  const full = list.length >= limit;
  return (
    <Modal title="Tableaux de bord" onClose={onClose}>
      <ul className="dash-manage ds-form" aria-label="Mes tableaux">
        {list.map((d, i) => (
          <li key={d.id} className={d.id === activeId ? "is-active" : ""}>
            <input aria-label={`Nom du tableau ${d.name}`} defaultValue={d.name} maxLength={40}
              onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== d.name) save.mutate({ id: d.id, version: d.version, name: v }, { onError: err }); else e.target.value = d.name; }} />
            {d.isDefault && <span className="ds-pill">Par défaut</span>}
            <IconButton path={mdiArrowUp} label={`Monter ${d.name}`} disabled={i === 0} onClick={() => move(i, -1)} />
            <IconButton path={mdiArrowDown} label={`Descendre ${d.name}`} disabled={i === list.length - 1} onClick={() => move(i, 1)} />
            <MenuButton label={`Actions pour ${d.name}`} items={[
              { label: "Ouvrir", onSelect: () => { onSelect(d.id); onClose(); } },
              { label: "Dupliquer", disabled: full, onSelect: () => dup.mutate(d.id, { onError: err, onSuccess: (r) => { push("success", "Tableau dupliqué"); onSelect(r.dashboard.id); } }) },
              { label: "Définir par défaut", disabled: d.isDefault, onSelect: () => def.mutate(d.id, { onError: err }) },
              { label: "Supprimer", danger: true, disabled: list.length === 1, onSelect: () => setToDelete(d) },
            ]} />
          </li>
        ))}
      </ul>
      <form className="dash-manage__new ds-form" onSubmit={(e) => { e.preventDefault(); create.mutate({ target, name: name.trim(), copyFrom: from === "copy" ? activeId : undefined, template: from === "template" ? tpl : undefined }, { onError: err, onSuccess: (r) => { setName(""); onSelect(r.dashboard.id); onClose(); } }); }}>
        <Field label="Nouveau tableau"><input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="Nom" disabled={full} /></Field>
        <Field label="Contenu" group><Segmented label="Contenu" value={from} onChange={(v) => { setFrom(v); if (v === "template" && !tpl) setTpl(templates.data?.templates[0]?.id ?? ""); }} options={[{ value: "empty", label: "Vide" }, { value: "copy", label: "Copie" }, { value: "template", label: "Modèle" }]} /></Field>
        {from === "template" && (
          <Field label="Modèle" group>
            {(templates.data?.templates.length ?? 0) === 0
              ? <div className="ds-note">{templates.isLoading ? "Chargement…" : "Aucun modèle disponible pour votre compte."}</div>
              : <Chips label="Modèle" value={tpl ? [tpl] : []} onChange={(v) => setTpl(v[0] ?? tpl)} options={templates.data!.templates.map((t) => ({ value: t.id, label: t.title }))} />}
            {templates.data?.templates.find((t) => t.id === tpl) && <span className="ds-field__hint">{templates.data.templates.find((t) => t.id === tpl)!.description} Modifiable ensuite, widget par widget.</span>}
          </Field>
        )}
        <button type="submit" className="btn btn--primary" disabled={!name.trim() || full || create.isPending || (from === "template" && !tpl)}>Créer</button>
        {full && <div className="ds-note tone-warn" role="status">Limite atteinte : {limit} tableaux.</div>}
      </form>
      {toDelete && <ConfirmModal title="Supprimer ce tableau ?" body={`« ${toDelete.name} » et sa disposition seront supprimés. Les données affichées ne sont pas concernées.`} confirmLabel="Supprimer" critical
        onCancel={() => setToDelete(null)} onConfirm={() => { const d = toDelete; setToDelete(null); del.mutate(d.id, { onError: err, onSuccess: () => { if (d.id === activeId) onSelect(list.find((x) => x.id !== d.id)!.id); push("success", "Tableau supprimé"); } }); }} />}
    </Modal>
  );
}
