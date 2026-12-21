import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { mdiLockOutline } from "@mdi/js";
import { useAdminChanges, useAdminMutations, useAdminOverview, useContainers, useLinks, useUpdates } from "../api/hooks";
import type { PermissionKey } from "../api/types";
import { useAuth } from "../store/auth";
import { useToast } from "../store/toast";
import { Card, FormDialog, Field, PageHeader } from "../ds/layout";
import { Icon, Segmented, Switch } from "../ds/controls";
import { ContainerRow } from "../components/ContainerRow";
import { EmptyState } from "../components/EmptyState";
import { InfoButton } from "../components/InfoButton";
import { PrometheusPanel } from "../components/PrometheusPanel";
import { InventoryCleanup } from "../components/InventoryCleanup";

type Tab = "containers" | "maintenance" | "updates" | "protections" | "permissions" | "changes" | "links" | "prometheus" | "inventory";
const LINK_LABELS: Record<string, string> = { proxmox: "Proxmox", truenas: "TrueNAS", homeAssistant: "Home Assistant", portainer: "Portainer", adguard: "AdGuard Home", npm: "Nginx Proxy Manager", grafana: "Grafana", prometheus: "Prometheus", frigate: "Frigate", uptimeKuma: "Uptime Kuma", zigbee2mqtt: "Zigbee2MQTT" };

/** Centralised administration of the Homelab: act on containers, plan maintenance, see updates, protect what must never stop, grant dedicated permissions.
 *  Everything here is the existing, audited, role-checked mechanism — no deletion, no purge, no terminal. */
export function AdminCenter() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const [tab, setTab] = useState<Tab>("containers");
  const ov = useAdminOverview(isAdmin);
  if (!isAdmin) return <div className="page"><PageHeader title="Centre d’administration" /><EmptyState title="Accès administrateur requis" description="Ce centre est réservé aux administrateurs." /></div>;
  return (
    <div className="page">
      <PageHeader title="Centre d’administration" actions={<InfoButton title="Centre d’administration">Actions sur les conteneurs, maintenance, mises à jour, protections et permissions dédiées. Rien n’est supprimé ni purgé, et aucune commande libre n’est possible.</InfoButton>} />
      <Segmented label="Sections" value={tab} onChange={setTab} options={[
        { value: "containers", label: "Conteneurs" }, { value: "maintenance", label: "Maintenance", count: (ov.data?.maintenance.length ?? 0) || undefined }, { value: "updates", label: "Mises à jour" },
        { value: "protections", label: "Protections", count: ov.data?.protections.length || undefined }, { value: "permissions", label: "Permissions" }, { value: "changes", label: "Changements" }, { value: "links", label: "Interfaces natives" }, { value: "prometheus", label: "Prometheus" }, { value: "inventory", label: "Inventaire" }]} />
      {tab === "containers" && <ContainersSection />}
      {tab === "maintenance" && <MaintenanceSection />}
      {tab === "updates" && <UpdatesSection />}
      {tab === "protections" && <ProtectionsSection />}
      {tab === "permissions" && <PermissionsSection />}
      {tab === "changes" && <ChangesSection />}
      {tab === "links" && <LinksSection />}
      {tab === "prometheus" && <PrometheusPanel canEdit />}
      {tab === "inventory" && <InventoryCleanup canEdit />}
    </div>
  );
}

function ContainersSection() {
  const { data } = useContainers(); const [q, setQ] = useState("");
  const list = (data?.containers ?? []).filter((c) => !q || c.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <Card title="Conteneurs" actions={<input aria-label="Filtrer les conteneurs" placeholder="Filtrer" value={q} onChange={(e) => setQ(e.target.value)} />}>
      {list.length === 0 ? <EmptyState title="Aucun conteneur" description="Aucun conteneur ne correspond, ou l’agent Docker n’est pas joignable." /> :
        <div className="row-list">{list.map((c) => <ContainerRow key={c.id} container={c} onOpen={() => undefined} />)}</div>}
    </Card>
  );
}

function MaintenanceSection() {
  const ov = useAdminOverview();
  const m = ov.data?.maintenance ?? [], v = ov.data?.voluntary ?? [];
  return (
    <>
      <Card title="Maintenances en cours">
        {m.length === 0 ? <div className="ds-note">Aucune maintenance en cours.</div> : <div className="row-list">{m.map((n) => (
          <Link key={n.id} className="row" to={`/infrastructure/${encodeURIComponent(n.id)}`}><span className="row__primary">{n.name} <span className="text-tertiary">{n.reason}</span></span><span className="text-tertiary mono" style={{ fontSize: 12 }}>jusqu’au {new Date(n.until).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}</span></Link>))}</div>}
      </Card>
      <Card title="Arrêts volontaires">
        {v.length === 0 ? <div className="ds-note">Aucune ressource arrêtée volontairement.</div> : <div className="row-list">{v.map((n) => <Link key={n.id} className="row" to={`/infrastructure/${encodeURIComponent(n.id)}`}><span className="row__primary">{n.name}</span><span className="text-tertiary" style={{ fontSize: 12 }}>Ouvrir la fiche</span></Link>)}</div>}
        <div className="ds-note">Une maintenance se planifie depuis la fiche de la ressource (motif obligatoire). Elle n’est jamais comptée comme une panne.</div>
      </Card>
    </>
  );
}

function UpdatesSection() {
  const { data } = useUpdates();
  const avail = (data?.updates ?? []).filter((u) => u.updateAvailable === true), unknown = (data?.updates ?? []).filter((u) => u.updateAvailable === null);
  return (
    <Card title="Mises à jour disponibles">
      {!data?.checkedAt ? <div className="ds-note">Aucune vérification effectuée pour l’instant.</div> : avail.length === 0 ? <div className="ds-note">Toutes les images vérifiées sont à jour.</div> :
        <div className="row-list">{avail.map((u) => <div className="row" key={u.containerId}><span className="row__primary">{u.containerName} <span className="text-tertiary mono">{u.image}</span></span></div>)}</div>}
      {unknown.length > 0 && <div className="ds-note">{unknown.length} image(s) n’ont pas pu être vérifiées : ce n’est pas la preuve qu’elles sont à jour.</div>}
      <div className="ds-note">Squale signale les mises à jour mais ne les applique jamais seul.</div>
    </Card>
  );
}

function ProtectionsSection() {
  const ov = useAdminOverview(); const { removeProtection, addProtection } = useAdminMutations(); const { push } = useToast();
  const [dlg, setDlg] = useState(false); const [f, setF] = useState({ kind: "container" as "container" | "guest", ref: "", reason: "" });
  const list = ov.data?.protections ?? [];
  const mandatory = list.filter((p) => p.mandatory), custom = list.filter((p) => !p.mandatory);
  const names = useMemo(() => (ov.data?.containers ?? []).map((c) => c.name).filter((n) => !list.some((p) => p.kind === "container" && p.ref.toLowerCase() === n.toLowerCase())), [ov.data, list]);
  const row = (p: (typeof list)[number]) => (
    <div className="row" key={p.id}>
      <span className="row__primary"><Icon path={mdiLockOutline} size={14} /> {p.label} <span className="text-tertiary">{p.kind === "guest" ? "machine" : "conteneur"}</span><div className="row__secondary">{p.reason}</div></span>
      {p.mandatory ? <span className="status-badge status-badge--neutral"><span className="status-badge__dot" />Obligatoire</span>
        : <button className="btn btn--sm btn--ghost" onClick={() => removeProtection.mutate(p.id, { onSuccess: () => push("success", "Protection retirée"), onError: (e) => push("error", e instanceof Error ? e.message : "Échec") })}>Retirer</button>}
    </div>
  );
  return (
    <>
      {ov.data?.identity && (
        <Card title="Reconnaissance de Squale" actions={<InfoButton title="Reconnaissance de Squale">Squale se reconnaît par plusieurs indices indépendants : l’identifiant de son propre conteneur, l’étiquette com.squale.role posée par le fichier Compose, la pile à laquelle appartient l’agent Docker. Si aucun ne suffit, il refuse par précaution tout arrêt ou redémarrage de conteneur.</InfoButton>}>
          <div className="row"><span className="row__primary" data-testid="identity-status">{ov.data.identity.label}{ov.data.identity.signals.length > 0 && <div className="row__secondary">Indices : {ov.data.identity.signals.join(" · ")}</div>}{ov.data.identity.advice && <div className="row__secondary">{ov.data.identity.advice}</div>}</span>
            <span className={`status-badge status-badge--${ov.data.identity.status === "identified" || ov.data.identity.status === "not_containerised" ? "online" : ov.data.identity.status === "stack" ? "warning" : "offline"}`}><span className="status-badge__dot" />{ov.data.identity.status === "identified" ? "Certaine" : ov.data.identity.status === "stack" ? "Partielle" : ov.data.identity.status === "not_containerised" ? "Sans objet" : "Précaution"}</span></div>
        </Card>
      )}
      <Card title="Protections obligatoires" actions={<InfoButton title="Protections obligatoires">Squale, son agent Docker, le proxy et le DNS nécessaires, la machine qui héberge Docker et leurs dépendances indispensables ne peuvent jamais être arrêtés depuis Squale. Elles sont calculées et ne peuvent pas être retirées ici.</InfoButton>}>
        {mandatory.length === 0 ? <div className="ds-note">Aucune ressource obligatoire n’a été identifiée : vérifiez que l’agent Docker et la topologie sont à jour.</div> : <div className="row-list">{mandatory.map(row)}</div>}
      </Card>
      <Card title="Protections ajoutées" actions={<button className="btn btn--sm btn--primary" onClick={() => { setF({ kind: "container", ref: "", reason: "" }); setDlg(true); }}>Protéger…</button>}>
        {custom.length === 0 ? <div className="ds-note">Aucune protection personnalisée.</div> : <div className="row-list">{custom.map(row)}</div>}
      </Card>
      {dlg && (
        <FormDialog title="Protéger une ressource" onClose={() => setDlg(false)} submitLabel="Protéger" disabled={!f.ref.trim()}
          onSubmit={async () => { try { await addProtection.mutateAsync({ kind: f.kind, ref: f.ref.trim(), reason: f.reason.trim() }); push("success", "Ressource protégée"); setDlg(false); } catch (e) { push("error", e instanceof Error ? e.message : "Échec"); } }}>
          <Field label="Type"><Segmented label="Type" value={f.kind} onChange={(kind) => setF({ ...f, kind, ref: "" })} options={[{ value: "container", label: "Conteneur" }, { value: "guest", label: "Machine (Proxmox)" }]} /></Field>
          <Field label={f.kind === "container" ? "Conteneur" : "Machine"} hint={f.kind === "guest" ? "Format lxc/100 ou qemu/200" : undefined}>
            {f.kind === "container" ? <select value={f.ref} onChange={(e) => setF({ ...f, ref: e.target.value })}><option value="">Choisir…</option>{names.map((n) => <option key={n}>{n}</option>)}</select>
              : <input value={f.ref} placeholder="lxc/100" onChange={(e) => setF({ ...f, ref: e.target.value })} />}
          </Field>
          <Field label="Motif"><input value={f.reason} maxLength={200} onChange={(e) => setF({ ...f, reason: e.target.value })} /></Field>
        </FormDialog>
      )}
    </>
  );
}

function PermissionsSection() {
  const ov = useAdminOverview(); const { setPermission, setSettings } = useAdminMutations(); const { push } = useToast();
  const d = ov.data; if (!d) return null;
  const toggle = (userId: string, permission: PermissionKey, granted: boolean) => setPermission.mutate({ userId, permission, granted }, { onSuccess: () => push("success", "Permission enregistrée"), onError: (e) => push("error", e instanceof Error ? e.message : "Échec") });
  return (
    <>
      <Card title="Actions Proxmox" actions={<InfoButton title="Actions Proxmox">Désactivées par défaut. Les activer n’élargit jamais les droits du jeton Proxmox : si le jeton est en lecture seule, Proxmox refusera l’action.</InfoButton>}>
        <Switch label="Autoriser le démarrage, l’arrêt et le redémarrage des VM et LXC" checked={d.settings.proxmoxActionsEnabled} onChange={(v) => setSettings.mutate({ proxmoxActionsEnabled: v }, { onSuccess: () => push("success", v ? "Actions Proxmox activées" : "Actions Proxmox désactivées") })} />
      </Card>
      <Card title="Permissions dédiées" flush>
        <div className="row-list">{d.users.map((u) => (
          <div className="row" key={u.id} style={{ flexWrap: "wrap", gap: 12 }}>
            <span className="row__primary">{u.name} <span className="text-tertiary">{u.role}</span></span>
            <span style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>{d.permissions.map((p) => <Switch key={p.key} label={`${p.label} — ${u.name}`} checked={u.permissions[p.key]} onChange={(v) => toggle(u.id, p.key, v)} />)}</span>
          </div>))}</div>
      </Card>
    </>
  );
}

function LinksSection() {
  const { data } = useLinks(); const entries = Object.entries(data?.links ?? {}).filter(([, v]) => v);
  return (
    <Card title="Interfaces natives">
      {entries.length === 0 ? <EmptyState title="Aucun lien configuré" description="Renseignez les variables LINK_*_URL pour retrouver ici les interfaces d’origine." /> :
        <div className="row-list">{entries.map(([k, url]) => <a key={k} className="row" href={url} target="_blank" rel="noreferrer noopener"><span className="row__primary">{LINK_LABELS[k] ?? k}</span><span className="text-tertiary" style={{ fontSize: 12 }}>Ouvrir ↗</span></a>)}</div>}
    </Card>
  );
}

const ACTION_LABELS: Record<string, string> = {
  "container.start": "Démarrage d’un conteneur", "container.stop": "Arrêt d’un conteneur", "container.restart": "Redémarrage d’un conteneur", "container.pause": "Pause d’un conteneur", "container.unpause": "Reprise d’un conteneur",
  "guest.start": "Démarrage d’une machine", "guest.shutdown": "Arrêt d’une machine", "guest.reboot": "Redémarrage d’une machine", "incident.acknowledge": "Incident pris en compte",
  "admin.permission.set": "Permission modifiée", "admin.setting.set": "Réglage modifié", "admin.protection.add": "Protection ajoutée", "admin.protection.remove": "Protection retirée", "infra.node.update": "Ressource modifiée",
};
function ChangesSection() {
  const { data } = useAdminChanges(); const list = data?.changes ?? [];
  return (
    <Card title="Historique des changements">
      {list.length === 0 ? <div className="ds-note">Aucun changement enregistré.</div> : <div className="row-list">{list.map((c) => (
        <div className="row" key={c.id}>
          <span className="row__primary">{ACTION_LABELS[c.action] ?? c.action} <span className="text-tertiary mono">{c.target}</span>
            {c.result !== "success" && <span className="status-badge status-badge--warning" style={{ marginLeft: 8 }}><span className="status-badge__dot" />{c.result === "denied" ? "Refusé" : "Échec"}</span>}
            <div className="row__secondary">{c.by}</div></span>
          <span className="text-tertiary mono" style={{ fontSize: 12 }}>{new Date(c.at.replace(" ", "T") + (c.at.includes("Z") ? "" : "Z")).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}</span>
        </div>))}</div>}
    </Card>
  );
}
