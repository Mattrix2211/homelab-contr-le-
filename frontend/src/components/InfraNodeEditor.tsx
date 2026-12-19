import { useState } from "react";
import { useMergeInfraNode, usePatchInfraNode } from "../api/hooks";
import type { InfraNode } from "../api/types";
import { useToast } from "../store/toast";
import { kindLabel } from "../lib/topology";

const inputStyle = { background: "var(--color-background)", border: "1px solid var(--color-border)", borderRadius: "var(--radius-sm)", padding: "6px 10px", color: "var(--color-text-primary)", width: "100%", minWidth: 0 } as const;
const toLocalInput = (iso?: string | null) => (iso ? new Date(iso).toISOString().slice(0, 16) : "");

/** Administration of one resource: rename, group, voluntary stop, maintenance, visibility, duplicate merge. Admin only (the server enforces it). */
export function InfraNodeEditor({ node, all, onDone }: { node: InfraNode; all: InfraNode[]; onDone: () => void }) {
  const patch = usePatchInfraNode(), merge = useMergeInfraNode();
  const { push } = useToast();
  const [name, setName] = useState(node.name);
  const [group, setGroup] = useState(node.groupName ?? "");
  const [role, setRole] = useState(node.role);
  const [parentId, setParentId] = useState(node.parentId ?? "");
  const [until, setUntil] = useState(toLocalInput(node.maintenanceUntil));
  const [reason, setReason] = useState(node.maintenanceReason ?? "");
  const [mergeInto, setMergeInto] = useState("");

  const run = async (p: Parameters<typeof patch.mutateAsync>[0]["patch"], ok: string, close = false) => {
    try { await patch.mutateAsync({ id: node.id, patch: p }); push("success", ok); if (close) onDone(); }
    catch (e) { push("error", e instanceof Error ? e.message : "Impossible d’enregistrer"); }
  };
  const targets = all.filter((n) => n.id !== node.id && n.review !== "proposed");
  const inMaintenance = !!node.maintenanceUntil && new Date(node.maintenanceUntil).getTime() > Date.now();

  return (
    <div className="drawer__section" aria-label="Administration de la ressource">
      <div className="section-title" style={{ marginBottom: 8 }}>Administration</div>
      <div style={{ display: "grid", gap: 8 }}>
        <label>Nom<input style={inputStyle} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></label>
        <label>Groupe<input style={inputStyle} value={group} maxLength={60} placeholder="Aucun" onChange={(e) => setGroup(e.target.value)} /></label>
        <label>Rôle<input style={inputStyle} value={role} maxLength={80} onChange={(e) => setRole(e.target.value)} /></label>
        <label>Hébergé par
          <select style={inputStyle} value={parentId} onChange={(e) => setParentId(e.target.value)}>
            <option value="">Aucun</option>
            {targets.map((t) => <option key={t.id} value={t.id}>{t.name} · {kindLabel(t)}</option>)}
          </select>
        </label>
        <div><button className="btn btn--sm btn--primary" disabled={patch.isPending || !name.trim()} onClick={() => run({ name, groupName: group || null, role, parentId: parentId || null }, "Ressource enregistrée")}>Enregistrer</button></div>
      </div>

      <div className="section-title" style={{ margin: "16px 0 8px" }}>État attendu</div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {node.expected === "stopped"
          ? <button className="btn btn--sm" onClick={() => run({ expected: "running" }, "Reprise de la supervision")}>Reprendre la supervision</button>
          : <button className="btn btn--sm" onClick={() => run({ expected: "stopped" }, "Arrêt volontaire enregistré")}>Marquer comme arrêtée volontairement</button>}
      </div>
      <div style={{ display: "grid", gap: 8, marginTop: 10 }}>
        <label>Maintenance jusqu’au<input type="datetime-local" style={inputStyle} value={until} onChange={(e) => setUntil(e.target.value)} /></label>
        <label>Motif<input style={inputStyle} value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} /></label>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button className="btn btn--sm" disabled={!until || !reason.trim() || patch.isPending} onClick={() => run({ maintenanceUntil: new Date(until).toISOString(), maintenanceReason: reason.trim() }, "Maintenance planifiée")}>Planifier la maintenance</button>
          {inMaintenance && <button className="btn btn--sm btn--ghost" onClick={() => run({ maintenanceUntil: null }, "Maintenance terminée")}>Terminer la maintenance</button>}
        </div>
      </div>

      <div className="section-title" style={{ margin: "16px 0 8px" }}>Visibilité</div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {node.review === "accepted"
          ? <><button className="btn btn--sm btn--ghost" onClick={() => run({ review: "hidden" }, "Ressource masquée", true)}>Masquer</button>
              <button className="btn btn--sm btn--ghost" onClick={() => run({ review: "archived" }, "Ressource archivée", true)}>Archiver</button></>
          : <button className="btn btn--sm btn--primary" onClick={() => run({ review: "accepted" }, node.review === "proposed" ? "Ressource validée" : "Ressource rétablie")}>{node.review === "proposed" ? "Valider la proposition" : "Rétablir"}</button>}
      </div>

      <div className="section-title" style={{ margin: "16px 0 8px" }}>Doublon</div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <select style={{ ...inputStyle, flex: 1 }} aria-label="Ressource à conserver" value={mergeInto} onChange={(e) => setMergeInto(e.target.value)}>
          <option value="">C’est un doublon de…</option>
          {targets.map((t) => <option key={t.id} value={t.id}>{t.name} · {kindLabel(t)}</option>)}
        </select>
        <button className="btn btn--sm" disabled={!mergeInto || merge.isPending} onClick={async () => { try { await merge.mutateAsync({ id: node.id, into: mergeInto }); push("success", "Doublon fusionné"); onDone(); } catch (e) { push("error", e instanceof Error ? e.message : "Fusion impossible"); } }}>Fusionner</button>
      </div>
    </div>
  );
}
