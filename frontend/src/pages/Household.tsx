import { InfoButton } from "../components/InfoButton";
import { useState } from "react";
import { useHouseholdMembers, useHouseholdMutations, useHouseholds } from "../api/hooks";
import { api } from "../api/client";
import { useQueryClient } from "@tanstack/react-query";
import { EmptyState } from "../components/EmptyState";
import { useToast } from "../store/toast";
import type { HouseholdInfo } from "../api/types";
import { useAuth } from "../store/auth";
import { DeleteHouseholdDialog, RenameHouseholdDialog, TransferDialog } from "./HouseholdAdmin";

function Members({ household }: { household: HouseholdInfo }) {
  const { data } = useHouseholdMembers(household.id);
  const { user } = useAuth();
  const [transfer, setTransfer] = useState(false);
  const m = useHouseholdMutations(household.id);
  const { push } = useToast();
  const [email, setEmail] = useState("");
  const owner = household.role === "owner";
  const enabledModules = household.modules.filter((x) => x.enabled);
  const fail = (e: unknown) => push("error", e instanceof Error ? e.message : "Action impossible");

  return (
    <div className="card">
      <div className="section-title" style={{ marginBottom: 12, display: "flex", alignItems: "center", gap: 8 }}><span>Membres</span><InfoButton title="Espaces privé et commun">Chaque membre dispose d’un espace personnel privé : personne d’autre, pas même un administrateur technique, n’y accède. L’espace commun est partagé selon les accès de chaque membre.</InfoButton>{owner && (data?.members.length ?? 0) > 1 && <button className="btn btn--sm btn--ghost" style={{ marginLeft: "auto" }} onClick={() => setTransfer(true)}>Transférer la propriété</button>}</div>
      <div className="row-list">
        {data?.members.map((member) => (
          <div className="row" key={member.id} style={{ flexWrap: "wrap", gap: 8 }}>
            <span className="row__primary" style={{ minWidth: 200, overflowWrap: "anywhere" }}>
              {member.displayName}
              <div className="row__secondary">{member.role === "owner" ? "Responsable du foyer" : "Membre"}{member.email ? ` · ${member.email}` : ""}</div>
            </span>
            {owner && member.permissions && enabledModules.map((mod) => (
              <label key={mod.id} className="field" style={{ fontSize: 12 }}>
                {mod.label}
                <select
                  value={member.permissions![mod.id] ?? "none"}
                  onChange={(e) => m.setPermission.mutate({ userId: member.id, moduleId: mod.id, level: e.target.value as "none" | "read" | "write" }, { onError: fail })}
                >
                  <option value="none">Aucun accès</option>
                  <option value="read">Lecture</option>
                  <option value="write">Lecture et écriture</option>
                </select>
              </label>
            ))}
            {owner && member.id !== user?.id && (
              <button className="btn btn--sm btn--ghost" disabled={m.setRole.isPending} onClick={() => m.setRole.mutate({ userId: member.id, role: member.role === "owner" ? "member" : "owner" }, { onError: fail })}>
                {member.role === "owner" ? "Retirer la co-responsabilité" : "Copropriétaire"}
              </button>
            )}
            {owner && (
              <button className="btn btn--sm btn--ghost" onClick={() => m.removeMember.mutate(member.id, { onError: fail })}>Retirer</button>
            )}
          </div>
        ))}
      </div>
      {transfer && user && data && <TransferDialog household={household} members={data.members} selfId={user.id} onClose={() => setTransfer(false)} />}
      {owner && (
        <form
          style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}
          onSubmit={(e) => {
            e.preventDefault();
            m.addMember.mutate(email, { onSuccess: () => { setEmail(""); push("success", "Membre ajouté"); }, onError: fail });
          }}
        >
          <label className="field" style={{ flex: 1, minWidth: 220 }}>
            Ajouter un membre (e-mail d’un compte existant)
            <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <button className="btn btn--sm btn--primary" type="submit" style={{ alignSelf: "end" }}>Ajouter</button>
        </form>
      )}
    </div>
  );
}

export function Household() {
  const { data, isLoading } = useHouseholds();
  const qc = useQueryClient();
  const { push } = useToast();
  const [name, setName] = useState("Mon foyer");
  const [creating, setCreating] = useState(false);
  const households = data?.households ?? [];

  return (
    <div className="page">
      <div className="page__header">
        <div>
          <div className="page__title">Foyer</div>
        </div>
      </div>
      {!isLoading && households.length === 0 && (
        <div className="card">
          <EmptyState title="Vous ne faites partie d’aucun foyer" description="Créez-en un, ou demandez au responsable de votre foyer de vous ajouter avec votre e-mail." />
          <form
            style={{ display: "flex", gap: 8, justifyContent: "center", marginTop: 12 }}
            onSubmit={async (e) => {
              e.preventDefault();
              if (creating) return;
              setCreating(true);
              try {
                await api.post("/households", { name });
                await qc.invalidateQueries({ queryKey: ["households"] });
              } catch (err) {
                push("error", err instanceof Error ? err.message : "Création impossible");
              } finally { setCreating(false); }
            }}
          >
            <label className="field">Nom du foyer<input value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} /></label>
            <button className="btn btn--primary btn--sm" type="submit" disabled={creating} style={{ alignSelf: "end" }}>{creating ? "Création…" : "Créer le foyer"}</button>
          </form>
        </div>
      )}
      {households.map((h) => (
        <HouseholdSection key={h.id} household={h} />
      ))}
    </div>
  );
}

function HouseholdSection({ household }: { household: HouseholdInfo }) {
  const m = useHouseholdMutations(household.id);
  const { push } = useToast();
  const owner = household.role === "owner";
  const [dialog, setDialog] = useState<"rename" | "delete" | null>(null);
  return (
    <>
      <div className="card">
        <div className="section-title" style={{ marginBottom: 12, display: "flex", alignItems: "center", gap: 8 }}>
          <span>{household.name} · modules</span>
          {owner && <span style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
            <button className="btn btn--sm btn--ghost" onClick={() => setDialog("rename")}>Renommer</button>
            <button className="btn btn--sm btn--ghost" onClick={() => setDialog("delete")}>Supprimer</button>
          </span>}
        </div>
        {dialog === "rename" && <RenameHouseholdDialog household={household} onClose={() => setDialog(null)} />}
        {dialog === "delete" && <DeleteHouseholdDialog household={household} onClose={() => setDialog(null)} />}
        <div className="row-list">
          {household.modules.map((mod) => (
            <div className="row" key={mod.id}>
              <label className="row__primary" style={{ display: "flex", gap: 10, alignItems: "center" }}>
                <input
                  type="checkbox"
                  checked={mod.enabled}
                  disabled={!owner || !mod.implemented}
                  onChange={(e) => m.setModule.mutate({ moduleId: mod.id, enabled: e.target.checked }, { onError: (err) => push("error", err instanceof Error ? err.message : "Impossible") })}
                />
                <span>
                  {mod.label}
                  <div className="row__secondary">{mod.description}</div>
                </span>
              </label>
              {!mod.implemented && <span className="text-tertiary" style={{ fontSize: 12 }}>Bientôt disponible</span>}
            </div>
          ))}
        </div>
        {!owner && <p className="text-tertiary" style={{ fontSize: 12, marginTop: 8 }}>Seul le responsable du foyer peut activer des modules.</p>}
      </div>
      <Members household={household} />
    </>
  );
}
