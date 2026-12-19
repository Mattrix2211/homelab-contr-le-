import { InfoButton } from "../components/InfoButton";
import { DiagnosticsPanel } from "../components/DiagnosticsPanel";
import { Fragment, useState, type CSSProperties } from "react";
import { useAuth } from "../store/auth";
import { ApiError } from "../api/client";
import {
  useUsersList,
  useCreateUser,
  useSetUserRole,
  useSetUserScope,
  useRevokeUserSessions,
  useHosts,
  useServices,
  useRemoveUserWithFinance,
  useQuickActionsList,
  useRemoveQuickAction,
  useCreateQuickAction,
  useAutomationRules,
  useCreateAutomationRule,
  useSetAutomationRuleEnabled,
  useRemoveAutomationRule,
  useNotificationChannels,
  useCreateNotificationChannel,
  useRemoveNotificationChannel,
  useTestNotificationChannel,
  useContainers,
  useProxmoxGuests,
  useBackups,
} from "../api/hooks";
import type { Role, ManagedUser, ResourceGrant, GrantLevel, TechScope } from "../api/types";
import { StatusBadge } from "../components/StatusBadge";
import { IntegrationsPanel } from "../components/IntegrationsPanel";
import { BackupPanel } from "../components/BackupPanel";
import { ConfirmModal } from "../components/ConfirmModal";
import { EmptyState } from "../components/EmptyState";
import { useToast } from "../store/toast";
import { mdiPlus } from "@mdi/js";
import { Card, Field, FormDialog, Icon, MenuButton, Segmented, Switch } from "../ds";
import type { TriggerKind, NotificationKind } from "../api/types";

// Single source of truth for action labels shown across both panels below,
// so a renamed action can't drift out of sync between the two forms.
const ACTION_LABELS: Record<string, string> = {
  "container.restart": "Redémarrer un conteneur",
  "container.start": "Démarrer un conteneur",
  "container.stop": "Arrêter un conteneur",
  "guest.reboot": "Redémarrer une VM/LXC",
  "guest.start": "Démarrer une VM/LXC",
  "homeassistant.restart": "Redémarrer Home Assistant",
  "backup.run": "Lancer une sauvegarde",
};

const TRIGGER_LABELS: Record<string, string> = {
  service_down: "Service arrêté",
  host_down: "Machine arrêtée",
};

const REMEDIATION_ACTION_KEYS = ["container.restart", "container.start", "guest.reboot", "guest.start", "homeassistant.restart"];

function AutomationRulesPanel() {
  const { data } = useAutomationRules();
  const createRule = useCreateAutomationRule();
  const setEnabled = useSetAutomationRuleEnabled();
  const removeRule = useRemoveAutomationRule();
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<{ id: string; name: string } | null>(null);
  const [f, setF] = useState({ name: "", triggerKind: "service_down" as TriggerKind, triggerTarget: "", triggerMinutes: 5, actionKey: REMEDIATION_ACTION_KEYS[0], actionTarget: "", cooldownMinutes: 30 });
  const { push } = useToast();
  const rules = data?.rules ?? [];
  const valid = !!f.name.trim() && !!f.triggerTarget.trim() && !!f.actionTarget.trim() && f.triggerMinutes >= 1 && f.cooldownMinutes >= 1;

  return (
    <Card title={<>Règles d’automatisation<InfoButton title="Règles d’automatisation">« Si un service ou une machine reste arrêté pendant N minutes, exécuter une action. » Les règles s’exécutent avec les droits actuels de leur auteur ; un refus désactive la règle et est journalisé.</InfoButton></>}
      actions={<button className="btn btn--sm btn--primary" onClick={() => setAdding(true)}><Icon path={mdiPlus} size={16} /> Ajouter une règle</button>}>
      {rules.length === 0 ? (
        <EmptyState title="Aucune règle d’automatisation" />
      ) : (
        <div className="ds-list">
          {rules.map((r) => (
            <div className="ds-item" key={r.id} style={{ gridTemplateColumns: "minmax(0,1fr) auto auto" }}>
              <div className="ds-item__main">
                <span className="ds-item__title">{r.name}</span>
                <span className="ds-item__meta">{TRIGGER_LABELS[r.trigger_kind] ?? r.trigger_kind} · {r.trigger_target} ≥ {r.trigger_minutes} min → {ACTION_LABELS[r.action_key] ?? r.action_key} sur {r.action_target}</span>
              </div>
              <Switch checked={!!r.enabled} onChange={(v) => setEnabled.mutate({ id: r.id, enabled: v })} label={`${r.enabled ? "Désactiver" : "Activer"} la règle ${r.name}`} />
              <MenuButton label={`Actions pour ${r.name}`} items={[{ label: "Supprimer…", danger: true, onSelect: () => setRemoving({ id: r.id, name: r.name }) }]} />
            </div>
          ))}
        </div>
      )}
      {adding && (
        <FormDialog title="Nouvelle règle d’automatisation" submitLabel="Enregistrer la règle" wide disabled={!valid} onClose={() => setAdding(false)}
          onSubmit={() => createRule.mutateAsync({ name: f.name.trim(), triggerKind: f.triggerKind, triggerTarget: f.triggerTarget.trim(), triggerMinutes: f.triggerMinutes, actionKey: f.actionKey, actionTarget: f.actionTarget.trim(), cooldownMinutes: f.cooldownMinutes })
            .then(() => { push("success", "Règle d’automatisation créée"); setAdding(false); setF({ ...f, name: "", triggerTarget: "", actionTarget: "" }); }, (err) => push("error", err instanceof Error ? err.message : "Impossible de créer la règle"))}>
          <Field label="Nom de la règle"><input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={80} /></Field>
          <Field label="Déclencheur" group><Segmented label="Déclencheur" value={f.triggerKind} onChange={(v) => setF({ ...f, triggerKind: v })} options={[{ value: "service_down", label: "Service arrêté" }, { value: "host_down", label: "Machine arrêtée" }]} /></Field>
          <Field label="Cible du déclencheur" hint="Identifiant du service ou de la machine"><input required value={f.triggerTarget} onChange={(e) => setF({ ...f, triggerTarget: e.target.value })} /></Field>
          <Field label="Arrêt d’affilée (minutes)"><input type="number" min={1} value={f.triggerMinutes} onChange={(e) => setF({ ...f, triggerMinutes: Number(e.target.value) })} /></Field>
          <Field label="Action"><select value={f.actionKey} onChange={(e) => setF({ ...f, actionKey: e.target.value })}>{REMEDIATION_ACTION_KEYS.map((key) => <option key={key} value={key}>{ACTION_LABELS[key]}</option>)}</select></Field>
          <Field label="Cible de l’action" hint="Identifiant de conteneur, qemu:100 ou lxc:100"><input required value={f.actionTarget} onChange={(e) => setF({ ...f, actionTarget: e.target.value })} /></Field>
          <Field label="Délai entre deux exécutions (minutes)"><input type="number" min={1} value={f.cooldownMinutes} onChange={(e) => setF({ ...f, cooldownMinutes: Number(e.target.value) })} /></Field>
        </FormDialog>
      )}
      {removing && <ConfirmModal title="Supprimer cette règle ?" body={removing.name} confirmLabel="Supprimer" critical onCancel={() => setRemoving(null)} onConfirm={() => removeRule.mutate(removing.id, { onSuccess: () => setRemoving(null) })} />}
    </Card>
  );
}

function NotificationChannelsPanel() {
  const { data } = useNotificationChannels();
  const createChannel = useCreateNotificationChannel();
  const removeChannel = useRemoveNotificationChannel();
  const testChannel = useTestNotificationChannel();
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<{ id: string; label: string } | null>(null);
  const [f, setF] = useState({ kind: "discord" as NotificationKind, target: "", minSeverity: "warning" as "info" | "warning" | "critical" });
  const { push } = useToast();
  const channels = data?.channels ?? [];

  async function handleTest(id: string) {
    try {
      await testChannel.mutateAsync(id);
      push("success", "Notification de test envoyée");
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Échec du test");
    }
  }

  return (
    <Card title="Canaux de notification" actions={<button className="btn btn--sm btn--primary" onClick={() => setAdding(true)}><Icon path={mdiPlus} size={16} /> Ajouter un canal</button>}>
      {channels.length === 0 ? (
        <EmptyState title="Aucun canal de notification" description="Ajoutez Discord ou Home Assistant pour être alerté en dehors du cockpit." />
      ) : (
        <div className="ds-list">
          {channels.map((c) => (
            <div className="ds-item" key={c.id} style={{ gridTemplateColumns: "minmax(0,1fr) auto auto auto" }}>
              <div className="ds-item__main"><span className="ds-item__title">{c.kind === "discord" ? "Discord" : "Home Assistant"}</span><span className="ds-item__meta">{c.target}</span></div>
              <span className="ds-pill">{c.min_severity === "critical" ? "Critique" : c.min_severity === "warning" ? "Avertissement +" : "Info +"}</span>
              <button className="btn btn--sm btn--ghost" onClick={() => handleTest(c.id)}>Tester</button>
              <MenuButton label={`Actions pour le canal ${c.kind}`} items={[{ label: "Supprimer…", danger: true, onSelect: () => setRemoving({ id: c.id, label: c.kind === "discord" ? "Discord" : "Home Assistant" }) }]} />
            </div>
          ))}
        </div>
      )}
      {adding && (
        <FormDialog title="Nouveau canal de notification" submitLabel="Enregistrer" disabled={!f.target.trim()} onClose={() => setAdding(false)}
          onSubmit={() => createChannel.mutateAsync({ kind: f.kind, target: f.target.trim(), minSeverity: f.minSeverity }).then(() => { setF({ ...f, target: "" }); setAdding(false); }, (err) => push("error", err instanceof Error ? err.message : "Impossible d’ajouter le canal"))}>
          <Field label="Type" group><Segmented label="Type" value={f.kind} onChange={(v) => setF({ ...f, kind: v })} options={[{ value: "discord", label: "Discord" }, { value: "homeassistant", label: "Home Assistant" }]} /></Field>
          <Field label={f.kind === "discord" ? "Adresse du webhook" : "Service notify"} hint={f.kind === "discord" ? undefined : "Service notify de l’application mobile, ex. mobile_app_…"}><input required value={f.target} onChange={(e) => setF({ ...f, target: e.target.value })} autoComplete="off" /></Field>
          <Field label="Gravité minimale" group><Segmented label="Gravité minimale" value={f.minSeverity} onChange={(v) => setF({ ...f, minSeverity: v })} options={[{ value: "info", label: "Info +" }, { value: "warning", label: "Avertissement +" }, { value: "critical", label: "Critique" }]} /></Field>
        </FormDialog>
      )}
      {removing && <ConfirmModal title="Supprimer ce canal ?" body={removing.label} confirmLabel="Supprimer" critical onCancel={() => setRemoving(null)} onConfirm={() => removeChannel.mutate(removing.id, { onSuccess: () => setRemoving(null) })} />}
    </Card>
  );
}

const QUICK_ACTION_KEYS = ["container.restart", "container.start", "container.stop", "guest.reboot", "guest.start", "homeassistant.restart", "backup.run"];

function QuickActionsAdminPanel() {
  const { data } = useQuickActionsList();
  const removeQuickAction = useRemoveQuickAction();
  const createQuickAction = useCreateQuickAction();
  const { data: containersData } = useContainers();
  const { data: guestsData } = useProxmoxGuests();
  const { data: backupsData } = useBackups();

  const [showForm, setShowForm] = useState(false);
  const [label, setLabel] = useState("");
  const [actionKey, setActionKey] = useState(QUICK_ACTION_KEYS[0]);
  const [target, setTarget] = useState("");
  const { push } = useToast();

  const quickActions = data?.quickActions ?? [];
  const containers = containersData?.containers ?? [];
  const guests = guestsData?.guests ?? [];
  const backups = backupsData?.backups ?? [];
  const needsTarget = actionKey !== "homeassistant.restart";

  async function handleCreate() {
    if (!label.trim() || (needsTarget && !target)) return;
    try {
      await createQuickAction.mutateAsync({ label: label.trim(), actionKey, target: needsTarget ? target : "home-assistant" });
      push("success", "Action rapide épinglée");
      setShowForm(false);
      setLabel("");
      setTarget("");
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Impossible d’épingler l’action rapide");
    }
  }

  const [removing, setRemoving] = useState<{ id: string; label: string } | null>(null);
  const valid = !!label.trim() && (!needsTarget || !!target);
  const selectTarget = (placeholder: string, options: { value: string; label: string }[]) => (
    <Field label="Cible"><select required value={target} onChange={(e) => setTarget(e.target.value)}><option value="">{placeholder}</option>{options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></Field>
  );

  return (
    <Card title="Actions rapides" actions={<button className="btn btn--sm btn--primary" onClick={() => setShowForm(true)}><Icon path={mdiPlus} size={16} /> Épingler une action</button>}>
      {quickActions.length === 0 ? (
        <EmptyState title="Aucune action rapide épinglée" description="Épinglez une action pour la voir sur le Cockpit." />
      ) : (
        <div className="ds-list">
          {quickActions.map((qa) => (
            <div className="ds-item" key={qa.id} style={{ gridTemplateColumns: "minmax(0,1fr) auto" }}>
              <div className="ds-item__main"><span className="ds-item__title">{qa.label}</span><span className="ds-item__meta">{ACTION_LABELS[qa.action_key] ?? qa.action_key} → {qa.target}</span></div>
              <MenuButton label={`Actions pour ${qa.label}`} items={[{ label: "Retirer…", danger: true, onSelect: () => setRemoving({ id: qa.id, label: qa.label }) }]} />
            </div>
          ))}
        </div>
      )}
      {showForm && (
        <FormDialog title="Épingler une action rapide" submitLabel="Épingler" disabled={!valid} onClose={() => setShowForm(false)} onSubmit={handleCreate}>
          <Field label="Nom"><input required value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Ex. Redémarrer les caméras" maxLength={80} /></Field>
          <Field label="Action"><select value={actionKey} onChange={(e) => { setActionKey(e.target.value); setTarget(""); }}>{QUICK_ACTION_KEYS.map((key) => <option key={key} value={key}>{ACTION_LABELS[key]}</option>)}</select></Field>
          {needsTarget && actionKey.startsWith("container.") && selectTarget("Choisir un conteneur…", containers.map((c) => ({ value: c.id, label: c.name })))}
          {needsTarget && actionKey.startsWith("guest.") && selectTarget("Choisir une VM/LXC…", guests.map((g) => ({ value: `${g.type}:${g.vmid}`, label: `${g.name} (${g.type} ${g.vmid})` })))}
          {needsTarget && actionKey === "backup.run" && selectTarget("Choisir une sauvegarde…", backups.map((b) => ({ value: b.id, label: b.label })))}
        </FormDialog>
      )}
      {removing && <ConfirmModal title="Retirer cette action rapide ?" body={removing.label} confirmLabel="Retirer" critical onCancel={() => setRemoving(null)} onConfirm={() => removeQuickAction.mutate(removing.id, { onSuccess: () => setRemoving(null) })} />}
    </Card>
  );
}

function UsersPanel() {
  const { user: currentUser } = useAuth();
  const { data } = useUsersList(true);
  const createUser = useCreateUser();
  const setRole = useSetUserRole();
  const removeUser = useRemoveUserWithFinance();
  const [financeChoice, setFinanceChoice] = useState<string | null>(null);
  const [removingUser, setRemovingUser] = useState<{ id: string; name: string } | null>(null);
  const revoke = useRevokeUserSessions();
  const [editing, setEditing] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [role, setRoleField] = useState<Role>("viewer");
  const { push } = useToast();

  const users = data?.users ?? [];

  async function handleCreate() {
    if (!email || !password || !displayName) return;
    try {
      await createUser.mutateAsync({ email, password, role, displayName });
      push("success", `${displayName} créé`);
      setEmail("");
      setPassword("");
      setDisplayName("");
      setRoleField("viewer");
      setShowForm(false);
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Impossible de créer l’utilisateur");
    }
  }

  async function handleRoleChange(id: string, newRole: Role) {
    try {
      await setRole.mutateAsync({ id, role: newRole });
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Impossible de changer le rôle");
    }
  }

  async function handleRemove(id: string, finance?: "archive" | "purge") {
    try {
      await removeUser.mutateAsync({ id, finance });
      setFinanceChoice(null);
    } catch (err) {
      // The server refuses to drop private finance data silently: ask what to do with it.
      if (err instanceof ApiError && err.status === 409) setFinanceChoice(id);
      else push("error", err instanceof Error ? err.message : "Impossible de supprimer l’utilisateur");
    }
  }

  return (
    <div className="card">
      <div className="ds-card__head">
        <h2 className="ds-card__title">Utilisateurs<InfoButton title="Accès des nouveaux comptes">Les comptes non administrateurs démarrent sans accès : ouvrez « Accès » pour leur donner des machines ou des services précis. Un compte ne voit jamais les espaces métier d’un autre utilisateur, quel que soit son rôle.</InfoButton></h2>
        <button className="btn btn--sm btn--primary" onClick={() => setShowForm(true)}><Icon path={mdiPlus} size={16} /> Ajouter un utilisateur</button>
      </div>

      {showForm && (
        <FormDialog title="Nouvel utilisateur" submitLabel="Créer le compte" disabled={!email || password.length < 8 || !displayName.trim()} onClose={() => setShowForm(false)} onSubmit={handleCreate}>
          <Field label="Nom affiché"><input required value={displayName} onChange={(e) => setDisplayName(e.target.value)} maxLength={80} autoComplete="off" /></Field>
          <Field label="E-mail"><input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" /></Field>
          <Field label="Mot de passe" hint="8 caractères minimum"><input required type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" minLength={8} /></Field>
          <Field label="Rôle" group><Segmented label="Rôle" value={role} onChange={setRoleField} options={[{ value: "viewer", label: "Lecteur" }, { value: "operator", label: "Opérateur" }, { value: "admin", label: "Admin" }]} /></Field>
        </FormDialog>
      )}

      {removingUser && <ConfirmModal title="Supprimer cet utilisateur ?" body={`${removingUser.name} perdra l’accès. Ses données privées ne sont jamais supprimées sans votre choix explicite.`} confirmLabel="Supprimer" critical onCancel={() => setRemovingUser(null)} onConfirm={() => { const id = removingUser.id; setRemovingUser(null); handleRemove(id); }} />}
      {financeChoice && (
        <ConfirmModal
          title="Ce compte possède des données financières privées"
          body="Archiver les conserve sur le serveur (récupérables par un administrateur, supprimables ensuite explicitement). Les supprimer les détruit immédiatement. Cliquez sur « Archiver » pour continuer sans perte."
          confirmLabel="Archiver"
          onCancel={() => setFinanceChoice(null)}
          onConfirm={() => handleRemove(financeChoice, "archive")}
        />
      )}
      <div className="row-list">
        {users.map((u) => (
          <Fragment key={u.id}>
          <div className="row">
            <span className="row__primary">
              {u.displayName}
              <div className="row__secondary">{u.email}</div>
            </span>
            <select
              aria-label={`Rôle de ${u.displayName}`}
              value={u.role}
              onChange={(e) => handleRoleChange(u.id, e.target.value as Role)}
              disabled={u.id === currentUser?.id}
              style={{ ...selectStyle, fontSize: 12 }}
            >
              <option value="viewer">Lecteur</option>
              <option value="operator">Opérateur</option>
              <option value="admin">Admin</option>
            </select>
            <button
              className="btn btn--sm btn--ghost"
              onClick={() => setRemovingUser({ id: u.id, name: u.displayName })}
              disabled={u.id === currentUser?.id}
            >
              Supprimer
            </button>
            {u.role !== "admin" && (
              <button className="btn btn--sm btn--ghost" onClick={() => setEditing(editing === u.id ? null : u.id)}>
                Accès{u.techScope === "restricted" ? ` (${u.grants.length})` : " : tout"}
              </button>
            )}
            <button
              className="btn btn--sm btn--ghost"
              disabled={u.id === currentUser?.id}
              onClick={async () => {
                try {
                  const r = await revoke.mutateAsync(u.id);
                  push("success", `${r.revoked} session(s) fermée(s)`);
                } catch (err) {
                  push("error", err instanceof Error ? err.message : "Échec");
                }
              }}
            >
              Déconnecter
            </button>
          </div>
          {editing === u.id && <AccessEditor user={u} onDone={() => setEditing(null)} />}
          </Fragment>
        ))}
      </div>
    </div>
  );
}

// Per-resource technical access for one account (deny by default when restricted).
function AccessEditor({ user, onDone }: { user: ManagedUser; onDone: () => void }) {
  const { data: hosts } = useHosts();
  const { data: services } = useServices();
  const save = useSetUserScope();
  const { push } = useToast();
  const [scope, setScope] = useState<TechScope>(user.techScope);
  const [alertsView, setAlertsView] = useState<boolean>(!!user.alertsView);
  const [levels, setLevels] = useState<Record<string, GrantLevel | "">>(() => {
    const m: Record<string, GrantLevel | ""> = {};
    for (const g of user.grants) m[`${g.resourceType}:${g.resourceId}`] = g.level;
    return m;
  });

  const items = [
    ...(hosts?.hosts ?? []).map((h) => ({ key: `host:${h.id}`, label: `Machine · ${h.name}` })),
    ...(services?.services ?? []).map((s) => ({ key: `service:${s.id}`, label: `Service · ${s.name}` })),
  ];

  async function submit() {
    const grants: ResourceGrant[] = Object.entries(levels)
      .filter(([, lvl]) => lvl)
      .map(([key, lvl]) => {
        const [resourceType, ...rest] = key.split(":");
        return { resourceType: resourceType as ResourceGrant["resourceType"], resourceId: rest.join(":"), level: lvl as GrantLevel };
      });
    try {
      await save.mutateAsync({ id: user.id, techScope: scope, grants: scope === "all" ? [] : grants, alertsView: scope === "restricted" && alertsView });
      push("success", "Accès enregistrés");
      onDone();
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Impossible d’enregistrer");
    }
  }

  return (
    <div style={{ padding: "8px 12px 16px", borderLeft: "2px solid var(--color-border)", marginLeft: 8 }}>
      <label style={{ display: "block", marginBottom: 8, fontSize: 13 }}>
        Périmètre technique{" "}
        <select value={scope} onChange={(e) => setScope(e.target.value as TechScope)} style={selectStyle}>
          <option value="restricted">Restreint (uniquement ce qui est coché)</option>
          <option value="all">Complet (toute l’infrastructure)</option>
        </select>
      </label>
      {scope === "restricted" && (
        <div className="row-list" style={{ maxHeight: 260, overflow: "auto" }}>
          {items.length === 0 && <div className="text-tertiary" style={{ fontSize: 12 }}>Aucune machine ni service détecté.</div>}
          {items.map((it) => (
            <div className="row" key={it.key}>
              <span className="row__primary">{it.label}</span>
              <select
                value={levels[it.key] ?? ""}
                onChange={(e) => setLevels((m) => ({ ...m, [it.key]: e.target.value as GrantLevel | "" }))}
                style={{ ...selectStyle, fontSize: 12 }}
              >
                <option value="">Aucun accès</option>
                <option value="view">Lecture</option>
                <option value="operate">Contrôle</option>
              </select>
            </div>
          ))}
        </div>
      )}
      {scope === "restricted" && (
        <label style={{ display: "flex", gap: 8, alignItems: "center", margin: "8px 0", fontSize: 13 }}>
          <input type="checkbox" checked={alertsView} onChange={(e) => setAlertsView(e.target.checked)} />
          Voir les alertes des ressources autorisées
        </label>
      )}
      <p className="text-tertiary" style={{ fontSize: 12 }}>
        « Contrôle » permet d’agir uniquement si le rôle est Opérateur. Une machine accordée couvre ses services et conteneurs.
      </p>
      <div style={{ display: "flex", gap: 8 }}>
        <button className="btn btn--sm btn--primary" onClick={submit} disabled={save.isPending}>Enregistrer</button>
        <button className="btn btn--sm btn--ghost" onClick={onDone}>Annuler</button>
      </div>
    </div>
  );
}

const inputStyle: CSSProperties = {
  background: "var(--color-background)",
  border: "1px solid var(--color-border)",
  borderRadius: "var(--radius-sm)",
  padding: "6px 10px",
  color: "var(--color-text-primary)",
};

const selectStyle: CSSProperties = { ...inputStyle };

export function Administration() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";

  return (
    <div className="page">
      <div className="page__header">
        <div>
          <div className="page__title">Administration</div>
        </div>
      </div>

      {!isAdmin ? (
        <EmptyState title="Accès administrateur requis" description="Connectez-vous avec un compte administrateur pour gérer les intégrations et les utilisateurs." />
      ) : (
        <>
          <IntegrationsPanel />
      <DiagnosticsPanel />
          <BackupPanel />

          <UsersPanel />

          <AutomationRulesPanel />
          <NotificationChannelsPanel />
          <QuickActionsAdminPanel />
        </>
      )}
    </div>
  );
}
