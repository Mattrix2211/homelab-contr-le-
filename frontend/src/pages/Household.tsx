import { mdiPlus } from "@mdi/js";
import { Field, FormDialog, Icon, MenuButton, PageHeader, Segmented, Switch } from "../ds";
import { ConfirmModal } from "../components/ConfirmModal";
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
  const [addOpen, setAddOpen] = useState(false);
  const [removeMember, setRemoveMember] = useState<{ id: string; name: string } | null>(null);
  const owner = household.role === "owner";
  const enabledModules = household.modules.filter((x) => x.enabled);
  const fail = (e: unknown) => push("error", e instanceof Error ? e.message : "Action impossible");

  return (
    <div className="card">
      <div className="section-title" style={{ marginBottom: 12, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}><span>Membres</span><InfoButton title="Espaces privé et commun">Chaque membre dispose d’un espace personnel privé : personne d’autre, pas même un administrateur technique, n’y accède. L’espace commun est partagé selon les accès de chaque membre.</InfoButton><span style={{ marginLeft: "auto", display: "flex", gap: 8, flexWrap: "wrap" }}>{owner && (data?.members.length ?? 0) > 1 && <button className="btn btn--sm btn--ghost" onClick={() => setTransfer(true)}>Transférer la propriété</button>}{owner && <button className="btn btn--sm btn--primary" onClick={() => setAddOpen(true)}><Icon path={mdiPlus} size={16} /> Membre</button>}</span></div>
      <div className="row-list">
        {data?.members.map((member) => (
          <div className="row" key={member.id} style={{ flexWrap: "wrap", gap: 8 }}>
            <span className="row__primary" style={{ minWidth: 200, overflowWrap: "anywhere" }}>
              {member.displayName}
              <div className="row__secondary">{member.role === "owner" ? "Responsable du foyer" : "Membre"}{member.email ? ` · ${member.email}` : ""}</div>
            </span>
            {owner && member.permissions && (
              <div className="ds-perms">
                {enabledModules.map((mod) => (
                  <div key={mod.id} className="ds-perm">
                    <span>{mod.label}</span>
                    <Segmented size="sm" label={`Accès de ${member.displayName} à ${mod.label}`} value={member.permissions![mod.id] ?? "none"}
                      onChange={(level) => m.setPermission.mutate({ userId: member.id, moduleId: mod.id, level }, { onError: fail })}
                      options={[{ value: "none", label: "Aucun" }, { value: "read", label: "Lecture" }, { value: "write", label: "Écriture" }] as { value: "none" | "read" | "write"; label: string }[]} />
                  </div>
                ))}
              </div>
            )}
            {owner && (
              <MenuButton label={`Actions pour ${member.displayName}`} items={[
                ...(member.id !== user?.id ? [{ label: member.role === "owner" ? "Retirer la co-responsabilité" : "Nommer copropriétaire", disabled: m.setRole.isPending, onSelect: () => m.setRole.mutate({ userId: member.id, role: member.role === "owner" ? "member" : "owner" }, { onError: fail }) }] : []),
                { label: "Retirer du foyer…", danger: true, onSelect: () => setRemoveMember({ id: member.id, name: member.displayName }) },
              ]} />
            )}
          </div>
        ))}
      </div>
      {transfer && user && data && <TransferDialog household={household} members={data.members} selfId={user.id} onClose={() => setTransfer(false)} />}
      {addOpen && (
        <FormDialog title="Ajouter un membre" submitLabel="Ajouter" disabled={!email} onClose={() => setAddOpen(false)}
          onSubmit={() => m.addMember.mutateAsync(email).then(() => { setEmail(""); setAddOpen(false); push("success", "Membre ajouté"); }, fail)}>
          <Field label="E-mail d’un compte existant"><input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" /></Field>
        </FormDialog>
      )}
      {removeMember && <ConfirmModal title="Retirer ce membre ?" body={`${removeMember.name} perdra l’accès aux espaces communs du foyer. Son espace personnel reste privé.`} confirmLabel="Retirer" critical onCancel={() => setRemoveMember(null)} onConfirm={() => m.removeMember.mutate(removeMember.id, { onSuccess: () => setRemoveMember(null), onError: fail })} />}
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
      <PageHeader title="Foyer" />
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
          {owner && <span style={{ marginLeft: "auto" }}><MenuButton label={`Actions pour le foyer ${household.name}`} items={[{ label: "Renommer", onSelect: () => setDialog("rename") }, { label: "Supprimer…", danger: true, onSelect: () => setDialog("delete") }]} /></span>}
        </div>
        {dialog === "rename" && <RenameHouseholdDialog household={household} onClose={() => setDialog(null)} />}
        {dialog === "delete" && <DeleteHouseholdDialog household={household} onClose={() => setDialog(null)} />}
        <div className="ds-list">
          {household.modules.map((mod) => (
            <div className="ds-item" key={mod.id} style={{ gridTemplateColumns: "minmax(0,1fr) auto" }}>
              <div className="ds-item__main"><span className="ds-item__title">{mod.label}</span><span className="ds-item__meta">{mod.description}</span></div>
              {mod.implemented
                ? <Switch checked={mod.enabled} disabled={!owner} label={`${mod.enabled ? "Désactiver" : "Activer"} le module ${mod.label}`} onChange={(v) => m.setModule.mutate({ moduleId: mod.id, enabled: v }, { onError: (err) => push("error", err instanceof Error ? err.message : "Impossible") })} />
                : <span className="ds-pill">Bientôt disponible</span>}
            </div>
          ))}
        </div>
        {!owner && <p className="text-tertiary" style={{ fontSize: 12, marginTop: 8 }}>Seul le responsable du foyer peut activer des modules.</p>}
      </div>
      <Members household={household} />
    </>
  );
}
