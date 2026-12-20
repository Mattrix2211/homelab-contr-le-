// Capacity view built ONLY from collectors already in place (Prometheus: node_exporter + cAdvisor; the Docker agent snapshot).
// No new service, no persistence of time series (they stay in Prometheus). Every figure says where it comes from and how sure it is.
import { activeHostDefs } from "./infra.js";
import { getSetting, setSetting } from "./permissions.js";
import { prometheusAvailable, promInstanceFor, queryRangeSeries, queryVector } from "../integrations/prometheus.js";
import { getSnapshot, raiseAlert } from "./monitoring.js";
import { eventsRepo } from "../db/repo.js";
import { consumptionTrend, forecastFill, type Forecast } from "./capacityMath.js";

export interface CapacityThresholds { diskWarnPercent: number; diskCritPercent: number; forecastWarnDays: number; minHistoryDays: number }
const DEFAULTS: CapacityThresholds = { diskWarnPercent: 80, diskCritPercent: 90, forecastWarnDays: 30, minHistoryDays: 7 };
const KEYS: Record<keyof CapacityThresholds, string> = { diskWarnPercent: "capacity.disk.warn", diskCritPercent: "capacity.disk.crit", forecastWarnDays: "capacity.forecast.warnDays", minHistoryDays: "capacity.minHistoryDays" };

export function capacityThresholds(): CapacityThresholds {
  const out = { ...DEFAULTS };
  for (const k of Object.keys(KEYS) as (keyof CapacityThresholds)[]) { const n = Number(getSetting(KEYS[k], "")); if (getSetting(KEYS[k], "") !== "" && Number.isFinite(n)) out[k] = n; }
  return out;
}
export function setCapacityThresholds(t: Partial<CapacityThresholds>, by: string): CapacityThresholds {
  const cur = { ...capacityThresholds(), ...t };
  if (!(cur.diskWarnPercent > 0 && cur.diskWarnPercent < cur.diskCritPercent && cur.diskCritPercent <= 100)) throw new Error("invalid_thresholds");
  if (!(cur.forecastWarnDays >= 1 && cur.forecastWarnDays <= 365) || !(cur.minHistoryDays >= 3 && cur.minHistoryDays <= 60)) throw new Error("invalid_thresholds");
  for (const k of Object.keys(KEYS) as (keyof CapacityThresholds)[]) setSetting(KEYS[k], String(cur[k]), by);
  cache = null;
  return cur;
}

export interface DiskCapacity { hostId: string; hostName: string; mountpoint: string; usedPercent: number | null; forecast: Forecast; trend: ReturnType<typeof consumptionTrend>; level: "ok" | "warning" | "critical" }
export interface Consumer { name: string; value: number }
export interface CapacityView {
  checkedAt: string; thresholds: CapacityThresholds;
  available: boolean; reason: string | null;
  disks: DiskCapacity[];
  hostTrends: { hostId: string; hostName: string; metric: "cpu" | "ram"; trend: NonNullable<ReturnType<typeof consumptionTrend>> }[];
  topCpu: { source: "cadvisor" | "agent" | "none"; items: Consumer[] };
  topRam: { source: "cadvisor" | "agent" | "none"; items: Consumer[] };
  topStorage: { measurable: false; reason: string };
}

let cache: { at: number; view: CapacityView } | null = null;
const TTL = 5 * 60_000;
const FS = `fstype!~"tmpfs|overlay|squashfs|ramfs|devtmpfs|fuse.*|nsfs|proc|sysfs"`;

export async function getCapacity(force = false): Promise<CapacityView> {
  if (!force && cache && Date.now() - cache.at < TTL) return cache.view;
  const view = await compute();
  cache = { at: Date.now(), view };
  return view;
}

async function compute(): Promise<CapacityView> {
  const thresholds = capacityThresholds();
  const base: CapacityView = { checkedAt: new Date().toISOString(), thresholds, available: prometheusAvailable(), reason: null, disks: [], hostTrends: [],
    topCpu: { source: "none", items: [] }, topRam: { source: "none", items: [] },
    topStorage: { measurable: false, reason: "Squale ne peut pas mesurer l’espace occupé par conteneur avec les collecteurs actuels : il faudrait « docker system df -v » côté agent Docker (non ajouté ici : aucun nouveau service). Les volumes et l’occupation des disques machine restent suivis ci-dessus." } };
  const snap = getSnapshot();
  // Rankings: cAdvisor through Prometheus when scraped, otherwise what the Docker agent already reports.
  const agentRank = (f: (c: any) => number | undefined) => (snap?.containers ?? []).filter((c) => f(c) !== undefined && c.state === "running").sort((a, b) => (f(b) ?? 0) - (f(a) ?? 0)).slice(0, 5).map((c) => ({ name: c.name, value: Math.round((f(c) ?? 0) * 10) / 10 }));
  if (prometheusAvailable()) {
    const [cpu, ram] = await Promise.all([
      queryVector(`topk(5, sum by (name) (rate(container_cpu_usage_seconds_total{name!=""}[5m])) * 100)`),
      queryVector(`topk(5, max by (name) (container_memory_working_set_bytes{name!=""}))`),
    ]);
    if (cpu.length) base.topCpu = { source: "cadvisor", items: cpu.map((r) => ({ name: r.metric.name, value: Math.round(r.value * 10) / 10 })) };
    if (ram.length) base.topRam = { source: "cadvisor", items: ram.map((r) => ({ name: r.metric.name, value: Math.round(r.value / 1048576) })) };
  }
  if (base.topCpu.source === "none") { const items = agentRank((c) => c.cpuPercent); if (items.length) base.topCpu = { source: "agent", items }; }
  if (base.topRam.source === "none") { const items = agentRank((c) => c.ramMb); if (items.length) base.topRam = { source: "agent", items }; }
  if (!prometheusAvailable()) { base.reason = "Prometheus n’est pas configuré : pas d’historique, donc ni prévision ni tendance. Les classements de conteneurs utilisent l’agent Docker."; return base; }

  const end = Math.floor(Date.now() / 1000), start = end - 30 * 86400;
  const hosts = activeHostDefs().filter((h) => h.ip && h.ip !== "unknown");
  await Promise.all(hosts.map(async (h) => {
    const inst = promInstanceFor(h);
    const [fs, cpu, ram] = await Promise.all([
      queryRangeSeries(`100 * (1 - node_filesystem_avail_bytes{instance="${inst}",${FS}} / node_filesystem_size_bytes{instance="${inst}",${FS}})`, start, end, 3600),
      queryRangeSeries(`100 - (avg(rate(node_cpu_seconds_total{instance="${inst}",mode="idle"}[10m])) * 100)`, start, end, 3600),
      queryRangeSeries(`100 * (1 - node_memory_MemAvailable_bytes{instance="${inst}"} / node_memory_MemTotal_bytes{instance="${inst}"})`, start, end, 3600),
    ]);
    for (const s of fs.slice(0, 6)) {
      const last = s.samples.at(-1)?.v ?? null;
      const forecast = forecastFill(s.samples, { minHistoryDays: thresholds.minHistoryDays, minPoints: Math.max(24, thresholds.minHistoryDays * 6), stableSlopePerDay: 0.05, ceiling: 100 });
      const level = last === null ? "ok" : last >= thresholds.diskCritPercent ? "critical" : last >= thresholds.diskWarnPercent ? "warning" : "ok";
      base.disks.push({ hostId: h.id, hostName: h.name, mountpoint: s.metric.mountpoint ?? "?", usedPercent: last === null ? null : Math.round(last * 10) / 10, forecast, trend: consumptionTrend(s.samples), level });
    }
    for (const [metric, series] of [["cpu", cpu], ["ram", ram]] as const) { const t = series[0] ? consumptionTrend(series[0].samples) : null; if (t) base.hostTrends.push({ hostId: h.id, hostName: h.name, metric, trend: t }); }
  }));
  base.disks.sort((a, b) => (b.usedPercent ?? 0) - (a.usedPercent ?? 0));
  if (base.disks.length === 0) base.reason = "Aucune mesure d’occupation disque dans Prometheus (node_exporter : node_filesystem_*).";
  reconcileCapacityAlerts(base);
  return base;
}

/** Configurable alerts: threshold crossed, or a forecast that is both near AND trustworthy (never on a weak trend). */
function reconcileCapacityAlerts(v: CapacityView) {
  for (const d of v.disks) {
    const src = `capacity:${d.hostId}:${d.mountpoint}`;
    const near = d.forecast.kind === "growing" && d.forecast.confidence !== "faible" && d.forecast.daysToFullRange?.[0] != null && d.forecast.daysToFullRange[0] <= v.thresholds.forecastWarnDays;
    if (d.level === "critical") raiseAlert(src, "critical", `${d.hostName} : disque ${d.mountpoint} à ${d.usedPercent} % (seuil critique ${v.thresholds.diskCritPercent} %)`);
    else if (d.level === "warning") raiseAlert(src, "warning", `${d.hostName} : disque ${d.mountpoint} à ${d.usedPercent} % (seuil ${v.thresholds.diskWarnPercent} %)`);
    else if (near) raiseAlert(src, "warning", `${d.hostName} : disque ${d.mountpoint} saturé dans ${d.forecast.daysToFullRange![0]} à ${d.forecast.daysToFullRange![1] ?? "plus de"} jours si la tendance se poursuit (confiance ${d.forecast.confidence})`);
    else eventsRepo.resolveAlertsBySource(src);
  }
}

export function startCapacityLoop(): NodeJS.Timeout {
  const tick = () => getCapacity(true).catch((e) => console.error("[capacity] refresh failed", e));
  setTimeout(tick, 60_000);
  const t = setInterval(tick, 30 * 60_000); t.unref?.(); return t;
}
