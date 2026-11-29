import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Modal } from "../components/Modal";
import { api } from "../api/client";
import { useHouseholdMutations } from "../api/hooks";
import { useToast } from "../store/toast";
import type { HouseholdInfo, HouseholdMember } from "../api/types";

const useFail = () => { const { push } = useToast(); return (e: unknown) => push("error", e instanceof Error ? e.message : "Action impossible"); };

export function RenameHouseholdDialog({ household, onClose }: { household: HouseholdInfo; onClose: () => void }) {
  const m = useHouseholdMutations(household.id); const fail = useFail(); const { push } = useToast();
  const [name, setName] = useState(household.name);
  const busy = m.rename.isPending;
  const submit = () => { if (!busy) m.rename.mutate(name, { onSuccess: () => { push("success", "Foyer renommé"); onClose(); }, onError: fail }); };
  return (
    <Modal title="Renommer le foyer" onClose={onClose} actions={<>
      <button className="btn btn--ghost" onClick={onClose} disabled={busy}>Annuler</button>
      <button className="btn btn--primary" onClick={submit} disabled={busy || !name.trim() || name.trim() === household.name}>{busy ? "Enregistrement…" : "Renommer"}</button>
    </>}>
      <form onSubmit={(e) => { e.preventDefault(); submit(); }}><label className="field">Nom<input autoFocus value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></label></form>
    </Modal>
  );
}

export function TransferDialog({ household, members, selfId, onClose }: { household: HouseholdInfo; members: HouseholdMember[]; selfId: string; onClose: () => void }) {
  const m = useHouseholdMutations(household.id); const fail = useFail(); const { push } = useToast();
  const [to, setTo] = useState("");
  const others = members.filter((x) => x.id !== selfId);
  const busy = m.transfer.isPending;
  return (
    <Modal title="Transférer la propriété" onClose={onClose} actions={<>
      <button className="btn btn--ghost" onClick={onClose} disabled={busy}>Annuler</button>
      <button className="btn btn--primary" disabled={busy || !to} onClick={() => m.transfer.mutate(to, { onSuccess: () => { push("success", "Propriété transférée"); onClose(); }, onError: fail })}>{busy ? "Transfert…" : "Transférer"}</button>
    </>}>
      <label className="field">Nouveau responsable
        <select value={to} onChange={(e) => setTo(e.target.value)}><option value="">—</option>{others.map((x) => <option key={x.id} value={x.id}>{x.displayName}</option>)}</select>
      </label>
      <div className="text-tertiary" style={{ fontSize: 12 }}>Vous deviendrez simple membre. Pour partager la responsabilité sans la perdre, passez plutôt l’autre membre « copropriétaire ».</div>
    </Modal>
  );
}

interface Check { members: number; enabledModules: string[]; rows: Record<string, number>; deletable: boolean }
export function DeleteHouseholdDialog({ household, onClose }: { household: HouseholdInfo; onClose: () => void }) {
  const m = useHouseholdMutations(household.id); const fail = useFail(); const { push } = useToast();
  const { data } = useQuery({ queryKey: ["households", household.id, "deletion-check"], queryFn: () => api.get<Check>(`/households/${household.id}/deletion-check`) });
  const [text, setText] = useState("");
  const busy = m.deleteHousehold.isPending;
  return (
    <Modal title="Supprimer le foyer" onClose={onClose} actions={<>
      <button className="btn btn--ghost" onClick={onClose} disabled={busy}>Annuler</button>
      <button className="btn btn--danger" disabled={busy || !data?.deletable || text.trim() !== household.name.trim()} onClick={() => m.deleteHousehold.mutate(text, { onSuccess: () => { push("success", "Foyer supprimé"); onClose(); }, onError: fail })}>{busy ? "Suppression…" : "Supprimer définitivement"}</button>
    </>}>
      {data && !data.deletable && (
        <div role="alert" className="card" style={{ borderColor: "var(--color-amber)" }}>
          <strong>Ce foyer n’est pas vide.</strong>
          <ul style={{ margin: "6px 0 0 18px" }}>
            {data.members > 1 && <li>{data.members} membres : retirez-les d’abord.</li>}
            {data.enabledModules.length > 0 && <li>Modules activés : {data.enabledModules.join(", ")}.</li>}
            {Object.entries(data.rows).map(([t, n]) => <li key={t}>{n} enregistrement(s) dans « {t} ».</li>)}
          </ul>
        </div>
      )}
      <div style={{ color: "var(--color-red)" }}>Seul un foyer vide peut être supprimé ; aucune donnée n’est jamais effacée en même temps.</div>
      <label className="field">Saisissez « {household.name} » pour confirmer<input value={text} onChange={(e) => setText(e.target.value)} disabled={!data?.deletable} /></label>
    </Modal>
  );
}
