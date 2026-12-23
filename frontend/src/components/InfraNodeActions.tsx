import { useState } from "react";
import { useMergeInfraNode, usePatchInfraNode } from "../api/hooks";
import type { InfraNode } from "../api/types";
import { useToast } from "../store/toast";
import { kindLabel } from "../lib/topology";
import { FormDialog, Field } from "../ds/layout";
import { Switch } from "../ds/controls";

const toLocalInput = (iso?: string | null) => (iso ? new Date(iso).toISOString().slice(0, 16) : "");
type Dlg = null | "edit" | "maintenance" | "merge";

/** Administration of one resource, as actions: no permanent form. Each change opens its own dialog; the voluntary stop is a switch. Admin only (the server enforces it). */
export function InfraNodeActions({ node, all, onDone }: { node: InfraNode; all: InfraNode[]; onDone: () => void }) {
  const patch = usePatchInfraNode(), merge = useMergeInfraNode();
  const { push } = useToast();
  const [dlg, setDlg] = useState<Dlg>(null);
  const [f, setF] = useState({ name: node.name, group: node.groupName ?? "", role: node.role, parentId: node.parentId ?? "", until: toLocalInput(node.maintenanceUntil), reason: node.maintenanceReason ?? "", mergeInto: "" });
  const set = (k: keyof typeof f, v: string) => setF((s) => ({ ...s, [k]: v }));
  const run = async (p: Parameters<typeof patch.mutateAsync>[0]["patch"], ok: string, close = false) => {
    try { await patch.mutateAsync({ id: node.id, patch: p }); push("success", ok); setDlg(null); if (close) onDone(); }
    catch (e) { push("error", e instanceof Error ? e.message : "Impossible d’enregistrer"); throw e; }
  };
  const targets = all.filter((n) => n.id !== node.id && n.review !== "proposed");
  const inMaintenance = !!node.maintenanceUntil && new Date(node.maintenanceUntil).getTime() > Date.now();
  const open = (d: Dlg) => { setF({ name: node.name, group: node.groupName ?? "", role: node.role, parentId: node.parentId ?? "", until: toLocalInput(node.maintenanceUntil), reason: node.maintenanceReason ?? "", mergeInto: "" }); setDlg(d); };

  return (
    <div className="drawer__section" aria-label="Administration de la ressource">
      <div className="section-title" style={{ marginBottom: 8 }}>Administration</div>
      <div className="infra-actions">
        <button className="btn btn--sm" onClick={() => open("edit")}>Modifier</button>
        <button className="btn btn--sm" onClick={() => open("maintenance")}>{inMaintenance ? "Modifier la maintenance" : "Planifier une maintenance"}</button>
        {inMaintenance && <button className="btn btn--sm btn--ghost" onClick={() => run({ maintenanceUntil: null }, "Maintenance terminée")}>Terminer la maintenance</button>}
        {node.review === "accepted"
          ? <><button className="btn btn--sm btn--ghost" onClick={() => run({ review: "hidden" }, "Ressource masquée", true)}>Masquer</button>
              <button className="btn btn--sm btn--ghost" onClick={() => run({ review: "archived" }, "Ressource archivée", true)}>Archiver</button></>
          : <button className="btn btn--sm btn--primary" onClick={() => run({ review: "accepted" }, node.review === "proposed" ? "Ressource validée" : "Ressource rétablie")}>{node.review === "proposed" ? "Valider la proposition" : "Rétablir"}</button>}
        <button className="btn btn--sm btn--ghost" onClick={() => open("merge")}>Doublon…</button>
      </div>
      <div style={{ marginTop: 12 }}>
        <div className="ds-switchrow"><span id="vol-stop-l">Arrêt volontaire</span>
        <Switch label="Arrêt volontaire" checked={node.expected === "stopped"} onChange={(v) => void run(v ? { expected: "stopped" } : { expected: "running" }, v ? "Arrêt volontaire enregistré" : "Reprise de la supervision").catch(() => undefined)} /></div>
        <div className="ds-note">Une ressource arrêtée volontairement n’est jamais comptée comme une panne.</div>
      </div>

      {dlg === "edit" && (
        <FormDialog title={`Modifier ${node.name}`} onClose={() => setDlg(null)} disabled={!f.name.trim()} onSubmit={() => run({ name: f.name, groupName: f.group || null, role: f.role, parentId: f.parentId || null }, "Ressource enregistrée").catch(() => undefined)}>
          <Field label="Nom"><input value={f.name} maxLength={80} onChange={(e) => set("name", e.target.value)} /></Field>
          <Field label="Groupe"><input value={f.group} maxLength={60} placeholder="Aucun" onChange={(e) => set("group", e.target.value)} /></Field>
          <Field label="Rôle"><input value={f.role} maxLength={80} onChange={(e) => set("role", e.target.value)} /></Field>
          <Field label="Hébergé par">
            <select value={f.parentId} onChange={(e) => set("parentId", e.target.value)}>
              <option value="">Aucun</option>{targets.map((t) => <option key={t.id} value={t.id}>{t.name} · {kindLabel(t)}</option>)}
            </select>
          </Field>
        </FormDialog>
      )}
      {dlg === "maintenance" && (
        <FormDialog title={`Maintenance de ${node.name}`} onClose={() => setDlg(null)} submitLabel="Planifier la maintenance" disabled={!f.until || !f.reason.trim()}
          onSubmit={() => run({ maintenanceUntil: new Date(f.until).toISOString(), maintenanceReason: f.reason.trim() }, "Maintenance planifiée").catch(() => undefined)}>
          <Field label="Maintenance jusqu’au"><input type="datetime-local" value={f.until} onChange={(e) => set("until", e.target.value)} /></Field>
          <Field label="Motif" hint="Obligatoire : il apparaît dans l’historique."><input value={f.reason} maxLength={200} onChange={(e) => set("reason", e.target.value)} /></Field>
        </FormDialog>
      )}
      {dlg === "merge" && (
        <FormDialog title={`Doublon : ${node.name}`} onClose={() => setDlg(null)} submitLabel="Fusionner" disabled={!f.mergeInto}
          onSubmit={async () => { try { await merge.mutateAsync({ id: node.id, into: f.mergeInto }); push("success", "Doublon fusionné"); setDlg(null); onDone(); } catch (e) { push("error", e instanceof Error ? e.message : "Fusion impossible"); } }}>
          <Field label="Ressource à conserver">
            <select value={f.mergeInto} onChange={(e) => set("mergeInto", e.target.value)}>
              <option value="">C’est un doublon de…</option>{targets.map((t) => <option key={t.id} value={t.id}>{t.name} · {kindLabel(t)}</option>)}
            </select>
          </Field>
        </FormDialog>
      )}
    </div>
  );
}
