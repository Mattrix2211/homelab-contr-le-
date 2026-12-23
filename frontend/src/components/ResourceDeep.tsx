import { useContainerDetail, useDockerSummary, useDockerUsage, useProxmoxOverview } from "../api/hooks";
import type { InfraNode } from "../api/types";
import { DrawerMetricRow } from "./ResourceDrawer";
import { EmptyState } from "./EmptyState";
import { formatBytes, formatImage, formatPercent, formatRelativeTime, formatUptime } from "../lib/format";

/** Docker: what the engine itself reports about one container (restarts, health, limits, image, volumes, networks). Nothing is derived. */
export function ContainerDeep({ node }: { node: InfraNode }) {
  const ref = (node.meta?.containerNames as string[] | undefined)?.[0] ?? node.name;
  const { data, isLoading } = useContainerDetail(ref);
  if (isLoading) return null;
  if (!data?.available || !data.detail) return <div className="drawer__section"><div className="section-title" style={{ marginBottom: 8 }}>Conteneur</div><div className="ds-note">{data?.reason ?? "Détail indisponible."}</div></div>;
  const d = data.detail;
  return (
    <div className="drawer__section" aria-label="Détail du conteneur">
      <div className="section-title" style={{ marginBottom: 8 }}>Conteneur</div>
      <DrawerMetricRow label="Image" value={formatImage(d.image)} />
      <DrawerMetricRow label="Redémarrages" value={`${d.restartCount}${d.restartPolicy ? ` · politique « ${d.restartPolicy} »` : ""}`} />
      <DrawerMetricRow label="Santé" value={d.health ? `${d.health.status}${d.health.failingStreak ? ` · ${d.health.failingStreak} échec(s) de suite` : ""}` : "Aucune sonde de santé"} />
      <DrawerMetricRow label="Démarré" value={d.startedAt ? formatRelativeTime(d.startedAt) : "—"} />
      {d.exitCode !== null && <DrawerMetricRow label="Code de sortie" value={`${d.exitCode}${d.oomKilled ? " · arrêté faute de mémoire" : ""}`} />}
      <DrawerMetricRow label="Limite mémoire" value={d.memoryLimitMb ? `${d.memoryLimitMb} Mo` : "Aucune"} />
      <DrawerMetricRow label="Limite CPU" value={d.cpuLimitCores ? `${d.cpuLimitCores} cœur(s)` : "Aucune"} />
      {d.ports && d.ports.length > 0 && <DrawerMetricRow label="Ports" value={d.ports.join(", ")} />}
      {d.networks && d.networks.length > 0 && <DrawerMetricRow label="Réseaux" value={d.networks.map((n) => n.name).join(", ")} />}
      {d.mounts && d.mounts.length > 0 && <DrawerMetricRow label="Volumes" value={d.mounts.map((m) => `${m.name ?? m.type} → ${m.destination}${m.rw ? "" : " (lecture seule)"}`).join(" ; ")} />}
    </div>
  );
}

/** Docker host: counters + reclaimable-space ESTIMATE (never deletes anything). */
export function DockerHostDeep() {
  const { data: sum } = useDockerSummary(); const { data: use } = useDockerUsage();
  const s = sum?.summary;
  return (
    <div className="drawer__section" aria-label="Docker">
      <div className="section-title" style={{ marginBottom: 8 }}>Docker</div>
      {s ? <>
        <DrawerMetricRow label="Actifs / total" value={`${s.running} / ${s.total}`} />
        <DrawerMetricRow label="Arrêtés" value={String(s.stopped)} />
        <DrawerMetricRow label="En difficulté" value={`${s.degraded} · redémarrage en boucle : ${s.restarting}`} />
        {(sum?.abnormal.length ?? 0) > 0 && <div className="row-list" style={{ marginTop: 8 }}>{sum!.abnormal.map((a) => <div className="row" key={`${a.id}:${a.reason}`}><span className="row__primary">{a.name}</span><span className="text-tertiary" style={{ fontSize: 12 }}>{a.detail}</span></div>)}</div>}
      </> : <div className="ds-note">Compteurs indisponibles.</div>}
      {use?.available && use.usage
        ? <><DrawerMetricRow label="Images inutilisées" value={`${use.usage.images.unusedCount} · ${formatBytes(use.usage.images.reclaimableBytes)}`} />
            <DrawerMetricRow label="Cache de build récupérable" value={formatBytes(use.usage.buildCache.reclaimableBytes)} />
            <DrawerMetricRow label="Volumes non utilisés" value={`${use.usage.volumes.unusedCount} · ${formatBytes(use.usage.volumes.reclaimableBytes)}`} />
            <div className="ds-note">Estimation du moteur Docker, mesurée {formatRelativeTime(use.usage.measuredAt)}. Rien n’est supprimé automatiquement.</div></>
        : <div className="ds-note">{use?.reason ?? "Estimation de l’espace récupérable indisponible."}</div>}
    </div>
  );
}

/** Hypervisor: allocated vs consumed per guest, storages, snapshots, backups, locks and the last failed tasks, each section with its own failure. */
export function ProxmoxDeep() {
  const { data, isLoading } = useProxmoxOverview();
  if (isLoading) return null;
  if (!data?.available) return <div className="drawer__section"><div className="section-title" style={{ marginBottom: 8 }}>Proxmox</div><EmptyState title="Proxmox indisponible" description={data?.reason ?? "Aucune donnée."} /></div>;
  const gs = data.guests ?? [];
  const failed = data.tasks?.ok ? data.tasks.items.filter((t) => t.failed).slice(0, 5) : [];
  return (
    <div className="drawer__section" aria-label="Proxmox">
      <div className="section-title" style={{ marginBottom: 8 }}>Proxmox</div>
      {data.node && <><DrawerMetricRow label="Mémoire de l’hôte" value={`${formatBytes(data.node.memory.used)} / ${formatBytes(data.node.memory.total)}`} /><DrawerMetricRow label="Actif depuis" value={formatUptime(data.node.uptime)} /></>}
      <div className="row-list" style={{ marginTop: 8 }}>
        {gs.map((g) => (
          <div className="row" key={`${g.type}:${g.vmid}`} style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) auto", gap: 4 }}>
            <span className="row__primary">{g.name} <span className="text-tertiary">{g.type === "lxc" ? "LXC" : "VM"} {g.vmid}</span></span>
            <span className="text-tertiary" style={{ fontSize: 12 }}>{g.status}{g.lock ? ` · verrou : ${g.lock}` : ""}</span>
            <span className="text-tertiary mono" style={{ fontSize: 11.5, gridColumn: "1 / -1" }}>
              CPU {formatPercent(g.consumed.cpuPercent)} · RAM {formatBytes(g.consumed.memBytes)} / alloué {g.allocated.memBytes ? formatBytes(g.allocated.memBytes) : "—"} · disque {formatBytes(g.consumed.diskBytes)} / {g.allocated.diskBytes ? formatBytes(g.allocated.diskBytes) : "—"}
              {" · "}instantanés {g.snapshots === null ? "inconnus" : g.snapshots}{" · "}sauvegarde {!g.backupsKnown ? "inconnue" : g.lastBackupAt ? formatRelativeTime(g.lastBackupAt) : "aucune"}
            </span>
          </div>
        ))}
      </div>
      <div className="section-title" style={{ margin: "12px 0 6px" }}>Stockages</div>
      {data.storages?.ok ? data.storages.items.map((s) => <DrawerMetricRow key={s.id} label={`${s.id} (${s.type})`} value={s.totalBytes ? `${formatBytes(s.usedBytes ?? undefined)} / ${formatBytes(s.totalBytes)}${s.active ? "" : " · inactif"}` : "—"} />) : <div className="ds-note">Stockages indisponibles : {data.storages?.error}</div>}
      <div className="section-title" style={{ margin: "12px 0 6px" }}>Tâches en échec</div>
      {data.tasks?.ok ? (failed.length ? failed.map((t) => <DrawerMetricRow key={t.upid} label={`${t.type} ${t.id}`} value={`${t.status ?? "échec"}${t.startedAt ? ` · ${formatRelativeTime(t.startedAt)}` : ""}`} />) : <div className="ds-note">Aucune tâche récente en échec.</div>) : <div className="ds-note">Tâches indisponibles : {data.tasks?.error}</div>}
    </div>
  );
}
