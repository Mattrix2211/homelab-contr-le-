import { mdiPlus } from "@mdi/js";
import { Card, Field, FormDialog, Icon, MenuButton, PageHeader, Segmented } from "../ds";
import { ConfirmModal } from "../components/ConfirmModal";
import { useState } from "react";
import {
  useHosts,
  usePools,
  useDatasets,
  useDisks,
  useSnapshots,
  useCreateSnapshot,
  useRunScrub,
  useTruenasAvailable,
  useBackups,
  useCreateBackup,
  useRunBackup,
  useRemoveBackup,
} from "../api/hooks";
import { StorageCard } from "../components/StorageCard";
import { CapacityPanel } from "../components/CapacityPanel";
import { HostCard } from "../components/HostCard";
import { DiskCard } from "../components/DiskCard";
import { OpenLinkButton } from "../components/OpenLinkButton";
import { ActionButton } from "../components/ActionButton";
import { StatusBadge } from "../components/StatusBadge";
import { EmptyState } from "../components/EmptyState";
import { SkeletonGrid } from "../components/Skeleton";
import { formatBytes, formatRelativeTime } from "../lib/format";
import { useToast } from "../store/toast";
import { useAuth } from "../store/auth";
import type { BackupKind } from "../api/types";

function SnapshotsPanel() {
  const { data } = useSnapshots();
  const createSnapshot = useCreateSnapshot();
  const [dataset, setDataset] = useState("");
  const [name, setName] = useState("");
  const { push } = useToast();

  async function handleCreate() {
    if (!dataset || !name) return;
    try {
      await createSnapshot.mutateAsync({ dataset, name });
      push("success", `Snapshot ${name} créé`);
      setName("");
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Échec du snapshot");
    }
  }

  const snapshots = data?.snapshots ?? [];

  return (
    <div className="card">
      <div className="section-title" style={{ marginBottom: 12 }}>Snapshots</div>
      <div style={{ display: "flex", gap: 8, marginBottom: 16, flexWrap: "wrap" }}>
        <input
          placeholder="dataset (ex. main/homeassistant)"
          value={dataset}
          onChange={(e) => setDataset(e.target.value)}
          style={{ background: "var(--color-background)", border: "1px solid var(--color-border)", borderRadius: "var(--radius-sm)", padding: "6px 10px", color: "var(--color-text-primary)", flex: 1, minWidth: 160 }}
        />
        <input
          placeholder="nom du snapshot"
          value={name}
          onChange={(e) => setName(e.target.value)}
          style={{ background: "var(--color-background)", border: "1px solid var(--color-border)", borderRadius: "var(--radius-sm)", padding: "6px 10px", color: "var(--color-text-primary)", flex: 1, minWidth: 160 }}
        />
        <button className="btn btn--sm btn--primary" onClick={handleCreate} disabled={createSnapshot.isPending}>
          Créer un snapshot
        </button>
      </div>
      {snapshots.length === 0 ? (
        <EmptyState title="Aucun snapshot" />
      ) : (
        <div className="row-list">
          {snapshots.slice(0, 30).map((s) => (
            <div className="row" key={s.id}>
              <span className="row__primary">
                {s.name}
                <div className="row__secondary mono">{s.dataset}</div>
              </span>
              <span className="mono text-tertiary" style={{ width: 90 }}>{formatBytes(s.usedBytes)}</span>
              <span className="mono text-tertiary" style={{ width: 110, textAlign: "right" }}>
                {s.createdAt ? formatRelativeTime(s.createdAt) : "—"}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function BackupsPanel() {
  const { data } = useBackups();
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const canRun = user?.role === "operator" || user?.role === "admin";
  const runBackup = useRunBackup();
  const removeBackup = useRemoveBackup();
  const createBackup = useCreateBackup();
  const [showForm, setShowForm] = useState(false);
  const [label, setLabel] = useState("");
  const [kind, setKind] = useState<BackupKind>("custom");
  const [targetRef, setTargetRef] = useState("");
  const [triggerUrl, setTriggerUrl] = useState("");
  const { push } = useToast();

  const backups = data?.backups ?? [];

  async function handleCreate() {
    if (!label.trim()) return;
    try {
      await createBackup.mutateAsync({
        label,
        kind,
        targetRef: kind !== "custom" ? targetRef || undefined : undefined,
        triggerUrl: kind === "custom" ? triggerUrl || undefined : undefined,
      });
      setLabel("");
      setTargetRef("");
      setTriggerUrl("");
      setShowForm(false);
    } catch (err) {
      push("error", err instanceof Error ? err.message : "Impossible de créer la sauvegarde");
    }
  }

  const [removing, setRemoving] = useState<{ id: string; label: string } | null>(null);
  return (
    <Card title="Sauvegardes (3-2-1)" actions={isAdmin && <button className="btn btn--sm btn--primary" onClick={() => setShowForm(true)}><Icon path={mdiPlus} size={16} /> Ajouter une sauvegarde</button>}>
      {backups.length === 0 ? (
        <EmptyState title="Aucune sauvegarde suivie pour l’instant" description="Un administrateur peut ajouter Home Assistant, TrueNAS ou un lanceur de sauvegarde personnalisé." />
      ) : (
        <div className="ds-list">
          {backups.map((b) => (
            <div className="ds-item" key={b.id} style={{ gridTemplateColumns: "minmax(0,1fr) auto auto auto" }}>
              <div className="ds-item__main"><span className="ds-item__title">{b.label}</span><span className="ds-item__meta">{b.last_run_at ? `Dernière sauvegarde : ${formatRelativeTime(b.last_run_at)}` : "Jamais exécutée"}</span></div>
              <StatusBadge status={b.last_status === "success" ? "online" : b.last_status === "error" ? "offline" : "unknown"} label={b.last_status === "success" ? "Succès" : b.last_status === "error" ? "Échec" : "En attente"} />
              {canRun ? <ActionButton label="Lancer" level={1} onRun={() => runBackup.mutateAsync(b.id)} /> : <span />}
              {isAdmin ? <MenuButton label={`Actions pour ${b.label}`} items={[{ label: "Supprimer…", danger: true, onSelect: () => setRemoving({ id: b.id, label: b.label }) }]} /> : <span />}
            </div>
          ))}
        </div>
      )}
      {isAdmin && showForm && (
        <FormDialog title="Nouvelle sauvegarde suivie" submitLabel="Enregistrer" disabled={!label.trim() || (kind === "custom" && !triggerUrl.trim())} onClose={() => setShowForm(false)} onSubmit={handleCreate}>
          <Field label="Nom"><input required value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Ex. Home Assistant" maxLength={80} /></Field>
          <Field label="Type" group><Segmented label="Type" value={kind} onChange={setKind} options={[{ value: "homeassistant", label: "Home Assistant" }, { value: "truenas-snapshot", label: "TrueNAS" }, { value: "custom", label: "Webhook" }]} /></Field>
          {kind === "custom"
            ? <Field label="Adresse de déclenchement"><input required type="url" value={triggerUrl} onChange={(e) => setTriggerUrl(e.target.value)} placeholder="https://…" /></Field>
            : <Field label="Référence de la cible"><input value={targetRef} onChange={(e) => setTargetRef(e.target.value)} /></Field>}
        </FormDialog>
      )}
      {removing && <ConfirmModal title="Ne plus suivre cette sauvegarde ?" body={removing.label} confirmLabel="Supprimer" critical onCancel={() => setRemoving(null)} onConfirm={() => removeBackup.mutate(removing.id, { onSuccess: () => setRemoving(null) })} />}
    </Card>
  );
}

export function Storage() {
  const { data: hostsData, isLoading: hostLoading } = useHosts();
  const { data: available } = useTruenasAvailable();
  const { data: poolsData } = usePools();
  const { data: datasetsData } = useDatasets();
  const { data: disksData } = useDisks();
  const runScrub = useRunScrub();
  const { push } = useToast();

  const storageHosts = (hostsData?.hosts ?? []).filter((h) => h.kind === "truenas");
  const pools = poolsData?.pools ?? [];
  const datasets = datasetsData?.datasets ?? [];
  const disks = disksData?.disks ?? [];

  return (
    <div className="page">
      <PageHeader title="Stockage" actions={<>
          <OpenLinkButton linkKey="truenas" label="Ouvrir TrueNAS" />
        </>} />

      {hostLoading ? (
        <SkeletonGrid count={1} />
      ) : storageHosts.length > 0 ? (
        <div className="grid grid--hosts">
          {storageHosts.map((h) => <HostCard key={h.id} host={h} />)}
        </div>
      ) : null}

      {/* the disks of the machines Squale really measures (M83, Raspberry Pi…): the same figures and forecasts as Supervision, not a second computation */}
      <CapacityPanel />

      {available?.available === false ? (
        <EmptyState
          title="API TrueNAS non configurée"
          help="Activez l’intégration TrueNAS dans Administration › Intégrations (adresse et identifiants). Réglages d’environnement équivalents : TRUENAS_ENABLED, TRUENAS_URL, TRUENAS_API_KEY."
        />
      ) : (
        <>
          <div>
            <div className="section-title" style={{ marginBottom: 12 }}>Pools</div>
            {pools.length === 0 ? (
              <EmptyState title="Aucun pool remonté" />
            ) : (
              <div className="grid grid--hosts">
                {pools.map((p) => (
                  <StorageCard
                    key={p.id}
                    pool={p}
                    onScrub={() =>
                      runScrub
                        .mutateAsync(p.id)
                        .then(() => push("success", `Scrub lancé sur ${p.name}`))
                        .catch((err) => push("error", err instanceof Error ? err.message : "Échec du scrub"))
                    }
                  />
                ))}
              </div>
            )}
          </div>

          {datasets.length > 0 && (
            <div className="card">
              <div className="section-title" style={{ marginBottom: 12 }}>Datasets</div>
              <div className="row-list">
                {datasets.map((d) => (
                  <div className="row" key={d.id}>
                    <span className="row__primary mono">{d.name}</span>
                    <span className="mono text-tertiary" style={{ width: 100 }}>{formatBytes(d.usedBytes)}</span>
                    <span className="mono text-tertiary" style={{ width: 100, textAlign: "right" }}>{formatBytes(d.availableBytes)} libres</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div>
            <div className="section-title" style={{ marginBottom: 12 }}>Disques</div>
            {disks.length === 0 ? (
              <EmptyState title="Aucune donnée de disque" />
            ) : (
              <div className="grid grid--hosts">
                {disks.map((d) => (
                  <DiskCard key={d.name} disk={d} />
                ))}
              </div>
            )}
          </div>

          <SnapshotsPanel />
        </>
      )}

      <BackupsPanel />
    </div>
  );
}
