// Supervision widgets (B3-05b). Each one reads a SHARED query (same key = one request for every card that needs it) and states what it does not know.
import { Link } from "react-router-dom";
import { useAdGuardStats, useDockerSummary, useDockerUsage, useHosts, useInfraSeries, useNpmCertificates, useProxmoxOverview, useUptimeKumaMonitors } from "../../api/hooks";
import { Kpi, KpiGrid } from "../../ds";
import { SeriesChart } from "../../components/SeriesChart";
import { StatusBadge } from "../../components/StatusBadge";
import { formatBytes, formatPercent, formatRelativeTime, formatUptime } from "../../lib/format";
import { PERIOD_LABEL, ageText, formatUnit, type Period } from "../../lib/series";
import { moreText } from "../../lib/plural";
import { useReportEmpty } from "../engine/WidgetState";
import { num, str, type WidgetProps } from "./types";

const calm = (t: string) => <div className="ds-calm"><span aria-hidden="true">✓</span>{t}</div>;
const unavailable = (t: string) => <div className="ds-note">{t}</div>;

export function DockerSummary({ format }: WidgetProps) {
  const { data, isLoading } = useDockerSummary();
  useReportEmpty(!isLoading && (data?.summary.total ?? 0) === 0, "Aucun conteneur remonté");
  if (isLoading) return <div className="ds-skel" aria-hidden="true"><i /><i /></div>;
  const s = data?.summary;
  if (!s || s.total === 0) return unavailable("Aucun conteneur remonté.");
  return (
    <>
      <KpiGrid cols={format === "compact" ? 2 : 3} compact>
        <Kpi label="Actifs" value={<>{s.running}<small className="ds-of"> / {s.total}</small></>} tone={s.running === s.total ? "ok" : "muted"} />
        <Kpi label="Arrêtés" value={s.stopped} tone="muted" />
        <Kpi label="En difficulté" value={s.degraded + s.restarting} tone={s.degraded + s.restarting > 0 ? "crit" : "ok"} />
        {format !== "compact" && <Kpi label="Redémarrage en boucle" value={s.restarting} tone={s.restarting ? "crit" : "ok"} />}
        {format !== "compact" && <Kpi label="Santé en échec" value={s.unhealthy} tone={s.unhealthy ? "warn" : "ok"} />}
        {format !== "compact" && <Kpi label="En pause" value={s.paused} tone="muted" />}
      </KpiGrid>
      <Link className="ds-more" to="/services">Tout voir</Link>
    </>
  );
}

const REASON: Record<string, string> = { restarting: "Redémarrage en boucle", unhealthy: "Santé en échec", ram_near_limit: "Mémoire proche de la limite", cpu_high: "Processeur très sollicité", stopped_unexpectedly: "Arrêt inattendu" };
const REASON_RANK: Record<string, number> = { restarting: 0, unhealthy: 1, stopped_unexpectedly: 2, ram_near_limit: 3, cpu_high: 4 };
export function ContainersAnomalies({ settings, format }: WidgetProps) {
  const { data, isLoading, isError } = useDockerSummary();
  const list = [...(data?.abnormal ?? [])].sort((a, b) => (REASON_RANK[a.reason] ?? 9) - (REASON_RANK[b.reason] ?? 9) || a.name.localeCompare(b.name));
  useReportEmpty(!isLoading && !isError && list.length === 0, "Aucun conteneur en anomalie");
  if (isLoading) return <div className="ds-skel" aria-hidden="true"><i /><i /></div>;
  if (isError) return unavailable("Anomalies des conteneurs indisponibles : ce n’est pas une absence d’anomalie.");
  if ((data?.summary.total ?? 0) === 0) return unavailable("Aucun conteneur remonté : source Docker indisponible ou rien d’autorisé pour ce compte.");
  if (list.length === 0) return calm("Aucun conteneur en anomalie");
  const shown = list.slice(0, num(settings.limit, format === "compact" ? 3 : format === "detail" ? 10 : 5));
  return (
    <div className="ds-list">
      {shown.map((a) => (
        <div className="ds-item" key={`${a.id}:${a.reason}`} style={{ gridTemplateColumns: "minmax(0,1fr) auto" }}>
          <span className="ds-item__main"><span className="ds-item__title">{a.name}</span>{format !== "compact" && <span className="ds-item__meta">{a.detail}</span>}</span>
          <span className={`status-badge status-badge--${a.reason === "restarting" || a.reason === "unhealthy" ? "offline" : "warning"}`}><span className="status-badge__dot" />{REASON[a.reason]}</span>
        </div>
      ))}
      {list.length > shown.length && <div className="ds-note">{moreText(list.length - shown.length)}</div>}
      <Link className="ds-more" to="/services">Tout voir</Link>
    </div>
  );
}

export function DockerDisk({ format }: WidgetProps) {
  const { data, isLoading } = useDockerUsage();
  useReportEmpty(!isLoading && !data?.available, "Estimation indisponible");
  if (isLoading) return <div className="ds-skel" aria-hidden="true"><i /><i /></div>;
  if (!data?.available || !data.usage) return unavailable(data?.reason ?? "Estimation indisponible.");
  const u = data.usage; const total = u.images.reclaimableBytes + u.buildCache.reclaimableBytes + u.volumes.reclaimableBytes;
  return (
    <>
      <KpiGrid cols={2} compact>
        <Kpi label="Récupérable (estimation)" value={formatBytes(total)} tone="muted" />
        {format !== "compact" && <Kpi label="Images inutilisées" value={`${u.images.unusedCount} · ${formatBytes(u.images.reclaimableBytes)}`} />}
        {format !== "compact" && <Kpi label="Cache de build" value={formatBytes(u.buildCache.reclaimableBytes)} />}
        {format === "detail" && <Kpi label="Volumes non utilisés" value={`${u.volumes.unusedCount} · ${formatBytes(u.volumes.reclaimableBytes)}`} />}
      </KpiGrid>
      <div className="ds-note">Mesuré {formatRelativeTime(u.measuredAt)} · rien n’est supprimé automatiquement.</div>
    </>
  );
}

export function ProxmoxSummary({ format }: WidgetProps) {
  const { data, isLoading } = useProxmoxOverview();
  useReportEmpty(!isLoading && !data?.available, "Proxmox non configuré");
  if (isLoading) return <div className="ds-skel" aria-hidden="true"><i /><i /></div>;
  if (!data?.available) return unavailable(data?.reason ?? "Proxmox indisponible.");
  const gs = data.guests ?? [], running = gs.filter((g) => g.status === "running").length, locked = gs.filter((g) => g.lock).length;
  const failed = data.tasks?.ok ? data.tasks.items.filter((t) => t.failed).length : null;
  const alloc = gs.reduce((a, g) => a + (g.allocated.memBytes ?? 0), 0), used = gs.reduce((a, g) => a + g.consumed.memBytes, 0);
  return (
    <KpiGrid cols={format === "compact" ? 2 : 3} compact>
      <Kpi label="Invités actifs" value={<>{running}<small className="ds-of"> / {gs.length}</small></>} tone={gs.length && running === gs.length ? "ok" : "muted"} />
      <Kpi label="Verrouillés" value={locked} tone={locked ? "warn" : "ok"} />
      <Kpi label="Tâches en échec" value={failed === null ? "—" : failed} tone={failed ? "warn" : failed === 0 ? "ok" : "muted"} />
      {format !== "compact" && <Kpi label="Mémoire allouée" value={formatBytes(alloc)} />}
      {format !== "compact" && <Kpi label="Mémoire consommée" value={formatBytes(used)} />}
      {format !== "compact" && data.node && <Kpi label="Mémoire de l’hôte" value={formatPercent((data.node.memory.used / data.node.memory.total) * 100)} />}
    </KpiGrid>
  );
}

const BACKUP_STALE_DAYS = 7;
export function Backups({ settings, format }: WidgetProps) {
  const { data, isLoading } = useProxmoxOverview();
  const gs = data?.guests ?? [];
  const known = gs.length > 0 && gs.every((g) => g.backupsKnown);
  useReportEmpty(!isLoading && !data?.available, "Sauvegardes indisponibles");
  if (isLoading) return <div className="ds-skel" aria-hidden="true"><i /><i /></div>;
  if (!data?.available) return unavailable(data?.reason ?? "Proxmox indisponible.");
  if (!known) return unavailable("Les sauvegardes n’ont pas pu être lues.");
  const never = gs.filter((g) => !g.lastBackupAt), old = gs.filter((g) => g.lastBackupAt && Date.now() - new Date(g.lastBackupAt).getTime() > BACKUP_STALE_DAYS * 86400_000);
  const list = [...never.map((g) => ({ g, text: "Aucune sauvegarde" })), ...old.map((g) => ({ g, text: `Dernière ${formatRelativeTime(g.lastBackupAt!)}` }))].slice(0, num(settings.limit, format === "detail" ? 10 : 4));
  if (list.length === 0) return calm(`Toutes les sauvegardes datent de moins de ${BACKUP_STALE_DAYS} jours`);
  return <><div className="ds-list">{list.map(({ g, text }) => <div className="ds-item" key={g.vmid} style={{ gridTemplateColumns: "minmax(0,1fr) auto" }}><span className="ds-item__title">{g.name}</span><span className="status-badge status-badge--warning"><span className="status-badge__dot" />{text}</span></div>)}</div><div className="ds-note">{gs.length - never.length - old.length} / {gs.length} invités sauvegardés depuis moins de {BACKUP_STALE_DAYS} jours</div></>;
}

export function Certificates({ settings, format }: WidgetProps) {
  const { data, isLoading } = useNpmCertificates();
  useReportEmpty(!isLoading && !data?.available, "Certificats indisponibles");
  if (isLoading) return <div className="ds-skel" aria-hidden="true"><i /><i /></div>;
  if (!data?.available) return unavailable("Nginx Proxy Manager n’est pas configuré.");
  const days = num(settings.withinDays, 30);
  const soon = data.certificates.filter((c) => c.expiresAt).map((c) => ({ c, left: Math.floor((new Date(c.expiresAt!).getTime() - Date.now()) / 86400_000) })).filter((x) => x.left <= days).sort((a, b) => a.left - b.left);
  const unknown = data.certificates.filter((c) => !c.expiresAt).length;
  if (soon.length === 0) return <>{calm(`Aucun certificat n’expire dans ${days} jours`)}{unknown > 0 && <div className="ds-note">{unknown} sans date d’expiration connue.</div>}</>;
  return <div className="ds-list">{soon.slice(0, format === "compact" ? 3 : 6).map(({ c, left }) => <div className="ds-item" key={c.id} style={{ gridTemplateColumns: "minmax(0,1fr) auto" }}><span className="ds-item__title">{c.niceName || c.domainNames[0]}</span><span className={`status-badge status-badge--${left < 0 ? "offline" : left <= 7 ? "offline" : "warning"}`}><span className="status-badge__dot" />{left < 0 ? "Expiré" : `${left} j`}</span></div>)}</div>;
}

export function AdguardSummary({ format }: WidgetProps) {
  const { data, isLoading } = useAdGuardStats();
  useReportEmpty(!isLoading && !data?.available, "AdGuard indisponible");
  if (isLoading) return <div className="ds-skel" aria-hidden="true"><i /><i /></div>;
  if (!data?.available || !data.stats) return unavailable("AdGuard Home n’est pas configuré ou ne répond pas.");
  const s = data.stats;
  return (
    <KpiGrid cols={format === "compact" ? 2 : 3} compact>
      <Kpi label="Requêtes DNS" value={s.numDnsQueries.toLocaleString("fr-FR")} />
      <Kpi label="Bloquées" value={`${Math.round(s.blockedPercent)} %`} />
      <Kpi label="Protection" value={s.protectionEnabled ? "Active" : "Désactivée"} tone={s.protectionEnabled ? "ok" : "warn"} />
    </KpiGrid>
  );
}

export function UptimeKumaSummary({ format }: WidgetProps) {
  const { data, isLoading } = useUptimeKumaMonitors();
  useReportEmpty(!isLoading && !data?.available, "Uptime Kuma indisponible");
  if (isLoading) return <div className="ds-skel" aria-hidden="true"><i /><i /></div>;
  if (!data?.available) return unavailable("Uptime Kuma n’est pas configuré.");
  const m = data.monitors.filter((x) => x.status !== "maintenance" && x.status !== "pending"), down = m.filter((x) => x.status === "down");   // a monitor in maintenance or pending gives no verdict: neither up nor down
  if (m.length === 0) return unavailable("Aucune sonde remontée.");
  return (
    <>
      <KpiGrid cols={2} compact><Kpi label="Sondes en ligne" value={<>{m.length - down.length}<small className="ds-of"> / {m.length}</small></>} tone={down.length ? "crit" : "ok"} /><Kpi label="En panne" value={down.length} tone={down.length ? "crit" : "ok"} /></KpiGrid>
      {down.length > 0 && format !== "compact" && <div className="ds-list">{down.slice(0, 4).map((x) => <div className="ds-item" key={x.name} style={{ gridTemplateColumns: "minmax(0,1fr) auto" }}><span className="ds-item__title">{x.name}</span><StatusBadge status="offline" /></div>)}</div>}
    </>
  );
}

const METRICS: Record<string, { label: string; series?: string }> = { cpu: { label: "Processeur", series: "cpu" }, ram: { label: "Mémoire", series: "ram" }, temp: { label: "Température", series: "temp" }, disk: { label: "Stockage", series: "disk" }, net: { label: "Réseau reçu", series: "netRx" }, availability: { label: "Disponibilité" } };
/** One metric of one machine: current value, sparkline or chart over a period. The current value is the last REAL sample; its age is shown. */
export function HostHistory({ settings, format }: WidgetProps) {
  const hostId = str(settings.hostId), metric = METRICS[str(settings.metric) ?? "cpu"] ?? METRICS.cpu;
  const period = (str(settings.period) as Period) in PERIOD_LABEL ? (str(settings.period) as Period) : "24h";
  const { data: hosts } = useHosts();
  const host = (hosts?.hosts ?? []).find((h) => h.id === hostId);
  const { data, isLoading } = useInfraSeries(hostId ?? "", period, false, !!hostId && !!metric.series);
  useReportEmpty(!hostId, "Machine non choisie");
  if (!hostId) return unavailable("Choisissez une machine dans les réglages du widget.");
  if (!host) return unavailable("Machine indisponible pour le moment.");
  if (!metric.series) return (
    <>
      <div className="ds-res__head"><div className="ds-res__id"><strong>{host.name}</strong><span>{metric.label}</span></div><StatusBadge status={host.status} /></div>
      <KpiGrid cols={2} compact><Kpi label="Actif depuis" value={formatUptime(host.uptimeSeconds)} /><Kpi label="Dernière communication" value={host.lastSeenAt ? formatRelativeTime(host.lastSeenAt) : "—"} /></KpiGrid>
    </>
  );
  const s = data?.series.find((x) => x.key === metric.series);
  if (isLoading) return <div className="ds-skel" aria-hidden="true"><i /><i /></div>;
  if (!data?.available) return unavailable(data?.reason ?? "Historique indisponible (Prometheus).");
  if (!s || s.points.length === 0) return unavailable(`Aucune mesure « ${metric.label.toLowerCase()} » sur ${PERIOD_LABEL[period]}.`);
  return (
    <>
      <div className="ds-res__head"><div className="ds-res__id"><strong>{host.name}</strong><span>{metric.label} · {PERIOD_LABEL[period]}</span></div><span className="mono">{formatUnit(s.stats?.last, s.unit)}</span></div>
      {format !== "compact" && <SeriesChart label={`${metric.label} de ${host.name}`} unit={s.unit} points={s.points} period={period} stale={s.stale} />}
      <div className={s.stale ? "schart-card__age schart-card__age--stale" : "ds-note"}>{s.stale ? `Données anciennes : dernière mesure ${ageText(s.ageSeconds)}` : `Dernière mesure ${ageText(s.ageSeconds)}`}</div>
    </>
  );
}
