// Capacity view built ONLY from collectors already in place (Prometheus: node_exporter + cAdvisor; the Docker agent snapshot).
// No new service, no persistence of time series (they stay in Prometheus). Every figure says where it comes from and how sure it is.
import { scheduledOffNow } from "./schedules.js";
import { activeHostDefs } from "./infra.js";
import { getSetting, setSetting } from "./permissions.js";
import { prometheusAvailable, promInstanceFor, queryRangeSeries, queryVector } from "../integrations/prometheus.js";
import { getSnapshot, raiseAlert } from "./monitoring.js";
import { eventsRepo } from "../db/repo.js";
import { db } from "../db/client.js";
import { consumptionTrend, forecastDisk, unavailableForecast, type Forecast } from "./capacityMath.js";
import { listNodes } from "./infra.js";
import { classifyFs, dedupeByDevice, mergeSameFs, fsDisplayName, type StorageLayer } from "./storageLayers.js";
import { targetStateOf, resolutionStatusOf, associationEpoch, refreshPromView } from "./promResolver.js";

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

/** A disk measure is LIVE (fresh sample) or HISTORICAL (last sample older than the freshness window, or machine voluntarily stopped): a historical figure is dated, never alerts, never forecasts. */
export interface DiskCapacity { hostId: string; hostName: string; mountpoint: string; /** file system → device → what the device is (physical partition, logical volume, pool, share…) */ layer: StorageLayer; alsoMountedAt: string[]; /** measured by node_exporter (Prometheus); null = not reported, never zero */ sizeBytes: number | null; usedBytes: number | null; availBytes: number | null; source: string; usedPercent: number | null; forecast: Forecast; trend: ReturnType<typeof consumptionTrend>; level: "ok" | "warning" | "critical";
  freshness: "live" | "historical"; lastSampleAt: string | null; voluntaryStop: boolean }
/** A machine for which no capacity can be shown, and why (no Prometheus target, voluntary stop, unreadable source…) — never a blank, never zero. */
export interface Unmeasured { hostId: string; hostName: string; reason: string; code: "no_target" | "target_down" | "voluntary_stop" | "no_series" | "unreadable" | "stale" }
export interface Consumer { name: string; value: number }
export interface CapacityView {
  checkedAt: string; thresholds: CapacityThresholds;
  available: boolean; reason: string | null;
  disks: DiskCapacity[];
  unmeasured: Unmeasured[];
  hostTrends: { hostId: string; hostName: string; metric: "cpu" | "ram"; trend: NonNullable<ReturnType<typeof consumptionTrend>> }[];
  topCpu: { source: "cadvisor" | "agent" | "none"; items: Consumer[] };
  topRam: { source: "cadvisor" | "agent" | "none"; items: Consumer[] };
  topStorage: { measurable: false; reason: string };
}

let cache: { at: number; view: CapacityView; epoch: number; sig: string } | null = null;
const TTL = 5 * 60_000;
/** hourly steps: a sample older than this is no longer a live measure */
const FRESH_SECONDS = 2.5 * 3600;
/** last time the filesystem size changed by more than 1 % between two samples (a resize, a new volume): the history before it is not comparable */
function lastSizeChange(samples?: { t: number; v: number }[]): number | null {
  if (!samples) return null; let at: number | null = null;
  for (let i = 1; i < samples.length; i++) if (samples[i - 1].v > 0 && Math.abs(samples[i].v - samples[i - 1].v) / samples[i - 1].v > 0.01) at = samples[i].t;
  return at;
}
const FS = `fstype!~"tmpfs|overlay|squashfs|ramfs|devtmpfs|fuse.*|nsfs|proc|sysfs"`;

/** What the cached reading depends on besides the associations: which machines exist, which are stopped on purpose, and whether Prometheus answers at all. */
const worldSig = () => { const ex = new Map(listNodes().map((n) => [n.id, n.expected])); return `${prometheusAvailable()}|${activeHostDefs().map((h) => `${h.id}:${ex.get(h.id) ?? ""}:${h.ip}`).join(",")}`; };
/** A degraded reading (Prometheus unreadable, nothing measured) is kept only a few seconds: a recovery must show at once, never five minutes later. */
const degraded = (v: CapacityView) => !v.available || v.reason !== null || v.disks.length + v.unmeasured.length === 0;

export async function getCapacity(force = false): Promise<CapacityView> {
  const sig = worldSig();
  if (!force && cache && cache.sig === sig && cache.epoch === associationEpoch() && Date.now() - cache.at < (degraded(cache.view) ? 15_000 : TTL)) return cache.view;   // a changed association or world invalidates the cached reading at once
  const epoch = associationEpoch();
  const view = await compute();
  cache = { at: Date.now(), view, epoch, sig };
  return view;
}

async function compute(): Promise<CapacityView> {
  await refreshPromView().catch(() => undefined);   // the target of each machine must be known BEFORE we decide what is measurable (never depend on another page having loaded it first)
  const thresholds = capacityThresholds();
  const base: CapacityView = { checkedAt: new Date().toISOString(), thresholds, available: prometheusAvailable(), reason: null, disks: [], unmeasured: [], hostTrends: [],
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
  const sizes: Record<string, unknown> = {};
  const avails: Record<string, unknown> = {};
  const nodeById = new Map(listNodes().map((n) => [n.id, n]));
  const hosts = activeHostDefs().filter((h) => h.ip && h.ip !== "unknown");
  await Promise.all(hosts.map(async (h) => {
    const stopped = nodeById.get(h.id)?.expected === "stopped" || scheduledOffNow(h.id);
    const ts = targetStateOf(h.id);
    // a machine that has no Prometheus target of its own is NOT measured by a guessed address: its state comes from other sources and no capacity is shown
    if (ts === "absent" || ts === "unresolved") { base.unmeasured.push({ hostId: h.id, hostName: h.name, code: "no_target", reason: ts === "absent" || resolutionStatusOf(h.id) === "none" ? "Aucune cible Prometheus : pas de mesure de capacité (son état en ligne vient d’une autre source de supervision)." : "Cible Prometheus à confirmer : aucune mesure n’est utilisée tant que l’association n’est pas validée." }); return; }
    if (ts === "unreadable") { base.unmeasured.push({ hostId: h.id, hostName: h.name, code: "unreadable", reason: "Prometheus ne répond pas : capacité inconnue (jamais déduite d’une ancienne lecture)." }); return; }
    const inst = promInstanceFor(h);
    const [fs, cpu, ram] = await Promise.all([
      queryRangeSeries(`100 * (1 - node_filesystem_avail_bytes{instance="${inst}",${FS}} / node_filesystem_size_bytes{instance="${inst}",${FS}})`, start, end, 3600),
      queryRangeSeries(`100 - (avg(rate(node_cpu_seconds_total{instance="${inst}",mode="idle"}[10m])) * 100)`, start, end, 3600),
      queryRangeSeries(`100 * (1 - node_memory_MemAvailable_bytes{instance="${inst}"} / node_memory_MemTotal_bytes{instance="${inst}"})`, start, end, 3600),
      queryRangeSeries(`node_filesystem_size_bytes{instance="${inst}",${FS}}`, start, end, 3600),
      queryRangeSeries(`node_filesystem_avail_bytes{instance="${inst}",${FS}}`, end - 3 * 3600, end, 600),
    ]).then(([a, b, c, size, avail]) => { (sizes as any)[h.id] = size; (avails as any)[h.id] = avail; return [a, b, c] as const; });
    // nothing in the last 30 days for a stopped / down machine: look further back ONCE (daily steps) so the last known figure can still be shown, dated
    if (fs.length === 0 && (stopped || ts === "down" || ts === "stale" || ts === "voluntary_stop")) {
      const old = await queryRangeSeries(`100 * (1 - node_filesystem_avail_bytes{instance="${inst}",${FS}} / node_filesystem_size_bytes{instance="${inst}",${FS}})`, end - 365 * 86400, end, 86400);
      for (const s of old.slice(0, 6)) { const last = s.samples.at(-1); if (!last) continue;
        base.disks.push({ hostId: h.id, hostName: h.name, layer: classifyFs(s.metric), alsoMountedAt: [], sizeBytes: null, usedBytes: null, availBytes: null, source: "node_exporter (Prometheus), dernière mesure connue", mountpoint: s.metric.mountpoint ?? "?", usedPercent: Math.round(last.v * 10) / 10, forecast: unavailableForecast(stopped ? "Machine arrêtée volontairement : aucune prévision, dernière mesure connue seulement." : "Aucune mesure récente : aucune prévision, dernière mesure connue seulement."), trend: null, level: "ok", freshness: "historical", lastSampleAt: new Date(last.t * 1000).toISOString(), voluntaryStop: stopped }); }
      if (old.some((s) => s.samples.length)) return;
    }
    if (fs.length === 0) { base.unmeasured.push({ hostId: h.id, hostName: h.name, code: stopped ? "voluntary_stop" : ts === "down" || ts === "stale" ? "target_down" : "no_series", reason: stopped ? "Arrêt volontaire : aucune mesure sur la période." : ts === "down" || ts === "stale" ? "La cible Prometheus ne répond plus : aucune mesure de disque sur la période (si la machine est éteinte volontairement, déclarez-le dans Infrastructure)." : "La cible répond mais ne fournit aucune mesure de disque (node_filesystem_*)." }); return; }
    const now = Date.now() / 1000;
    const lastOf = (rows: unknown, m: Record<string, string>): number | null => { const r = (rows as { metric: Record<string, string>; samples: { t: number; v: number }[] }[] | undefined)?.find((x) => x.metric.mountpoint === m.mountpoint && x.metric.device === m.device); const v = r?.samples.at(-1)?.v; return typeof v === "number" && Number.isFinite(v) ? v : null; };
    const hostDisks: DiskCapacity[] = [];
    for (const { series: s, alsoMountedAt } of dedupeByDevice(fs).slice(0, 8)) {
      const layer = classifyFs(s.metric);
      const lastT = s.samples.at(-1)?.t ?? null, last = s.samples.at(-1)?.v ?? null;
      const historical = stopped || lastT === null || now - lastT > FRESH_SECONDS;
      const sizeSeries = ((sizes as any)[h.id] as { metric: Record<string, string>; samples: { t: number; v: number }[] }[] | undefined)?.find((x) => x.metric.mountpoint === s.metric.mountpoint && x.metric.device === (s.metric.device ?? x.metric.device));
      const forecast = historical ? unavailableForecast(stopped ? "Machine arrêtée volontairement : aucune prévision, mesure historique seulement." : "Dernière mesure ancienne : aucune prévision, mesure historique seulement.")
        : forecastDisk(s.samples, { minHistoryDays: thresholds.minHistoryDays, minPoints: Math.max(24, thresholds.minHistoryDays * 6), stableSlopePerDay: 0.05, ceiling: 100 }, lastSizeChange(sizeSeries?.samples));
      // one verdict for every page: the level counts the usage threshold AND a near, trustworthy forecast — the Cockpit alert and this badge can never disagree
      const level = historical || last === null ? "ok" : last >= thresholds.diskCritPercent ? "critical" : last >= thresholds.diskWarnPercent || nearForecast(forecast, thresholds.forecastWarnDays) ? "warning" : "ok";
      const sizeBytes = lastOf(sizes[h.id], s.metric), availBytes = lastOf(avails[h.id], s.metric);
      hostDisks.push({ hostId: h.id, hostName: h.name, layer, alsoMountedAt, sizeBytes, availBytes, usedBytes: sizeBytes !== null && availBytes !== null ? sizeBytes - availBytes : null, source: "node_exporter (Prometheus)", mountpoint: s.metric.mountpoint ?? "?", usedPercent: last === null ? null : Math.round(last * 10) / 10, forecast, trend: historical ? null : consumptionTrend(s.samples), level, freshness: historical ? "historical" : "live", lastSampleAt: lastT === null ? null : new Date(lastT * 1000).toISOString(), voluntaryStop: stopped });
    }
    base.disks.push(...mergeSameFs(hostDisks).slice(0, 6));
    for (const [metric, series] of [["cpu", cpu], ["ram", ram]] as const) { const t = series[0] ? consumptionTrend(series[0].samples) : null; if (t) base.hostTrends.push({ hostId: h.id, hostName: h.name, metric, trend: t }); }
  }));
  base.disks.sort((a, b) => (b.usedPercent ?? 0) - (a.usedPercent ?? 0));
  if (base.disks.length === 0) base.reason = "Aucune mesure d’occupation disque dans Prometheus (node_exporter : node_filesystem_*).";
  // a machine that cannot be measured (voluntary stop, no target, unreadable) keeps no capacity alert alive from an earlier measure
  for (const u of base.unmeasured) db.prepare("UPDATE events SET active = 0, resolved_at = datetime('now') WHERE category = 'alert' AND active = 1 AND source LIKE ?").run(`capacity:${u.hostId}:%`);
  reconcileCapacityAlerts(base);
  return base;
}

const nearForecast = (f: Forecast, warnDays: number) => f.kind === "growing" && f.confidence !== "faible" && f.daysToFullRange?.[0] != null && f.daysToFullRange[0] <= warnDays;
/** Whole days for a daily reading ("20 à 26 jours"); coarser when far away. Never a decimal in a message. */
const roundDays = (d: number) => (d >= 90 ? Math.round(d / 10) * 10 : Math.round(d));
export const daysPhrase = (range: [number | null, number | null]) => { const lo = roundDays(range[0] ?? 0), hi = range[1] == null ? null : roundDays(range[1]); return hi == null ? `plus de ${lo} jours` : hi <= lo ? `environ ${lo} jour${lo > 1 ? "s" : ""}` : `${lo} à ${hi} jours`; };

/** Configurable alerts: threshold crossed, or a forecast that is both near AND trustworthy (never on a weak trend). */
function reconcileCapacityAlerts(v: CapacityView) {
  // an alert whose file system is no longer a measured disk of its host (merged with another mount point, unmounted) must not stay raised forever
  const live = new Set(v.disks.map((d) => `capacity:${d.hostId}:${d.mountpoint}`)); const measured = new Set(v.disks.map((d) => d.hostId));
  for (const a of eventsRepo.activeAlertSources("capacity:")) { const host = a.split(":")[1]; if (measured.has(host) && !live.has(a)) eventsRepo.resolveAlertsBySource(a); }
  for (const d of v.disks) {
    const src = `capacity:${d.hostId}:${d.mountpoint}`;
    if (d.freshness === "historical") { eventsRepo.resolveAlertsBySource(src); continue; }   // an old measure never raises (and clears) nothing: it is only displayed, dated
    const near = nearForecast(d.forecast, v.thresholds.forecastWarnDays); const used = d.usedPercent ?? 0;
    if (used >= v.thresholds.diskCritPercent) raiseAlert(src, "critical", `${d.hostName} : disque ${fsDisplayName(d.mountpoint, d.layer)} à ${Math.round(used)} % (seuil critique ${v.thresholds.diskCritPercent} %)`);
    else if (used >= v.thresholds.diskWarnPercent) raiseAlert(src, "warning", `${d.hostName} : disque ${fsDisplayName(d.mountpoint, d.layer)} à ${Math.round(used)} % (seuil ${v.thresholds.diskWarnPercent} %)`);
    else if (near) raiseAlert(src, "warning", `${d.hostName} : saturation estimée dans ${daysPhrase(d.forecast.daysToFullRange!)} (disque ${fsDisplayName(d.mountpoint, d.layer)})`);
    else eventsRepo.resolveAlertsBySource(src);
  }
}

export function startCapacityLoop(): NodeJS.Timeout {
  const tick = () => getCapacity(true).catch((e) => console.error("[capacity] refresh failed", e));
  setTimeout(tick, 60_000);
  const t = setInterval(tick, 30 * 60_000); t.unref?.(); return t;
}
