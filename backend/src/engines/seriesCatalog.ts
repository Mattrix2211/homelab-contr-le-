// Server-side catalogue of history queries (B3-05b). The browser never sends PromQL for a resource sheet: it names a resource and a period,
// the server builds the queries from the resource's own identity, shares one cached result between every viewer/widget, and reports what was
// REALLY returned (sample times, min/max/avg of the real points). A missing series is "no data", never a zero or an estimate.
import { prometheusAvailable, prometheusLastError, queryRange, type RangeSample } from "../integrations/prometheus.js";

export const PERIODS = { "1h": 3600, "6h": 6 * 3600, "24h": 24 * 3600, "7d": 7 * 86400, "30d": 30 * 86400 } as const;
export type Period = keyof typeof PERIODS;
export const isPeriod = (p: unknown): p is Period => typeof p === "string" && p in PERIODS;

export type Unit = "percent" | "bytes" | "bytesPerSec" | "celsius" | "load" | "cores";
export interface SeriesDef { key: string; label: string; unit: Unit; query: (id: string) => string }

// PromQL label values: only characters that cannot break out of the string are allowed (no quote, backslash, brace, newline).
export const safeLabel = (v: string): string | null => (/^[\w.:\-/@ ]{1,120}$/.test(v) ? v : null);
const NET = `device!~"lo|veth.*|docker.*|br-.*|virbr.*|tap.*|fwbr.*|fwpr.*|fwln.*"`;

export const HOST_SERIES: SeriesDef[] = [
  { key: "cpu", label: "Processeur", unit: "percent", query: (i) => `100 - (avg(rate(node_cpu_seconds_total{instance="${i}",mode="idle"}[5m])) * 100)` },
  { key: "load", label: "Charge (1 min)", unit: "load", query: (i) => `node_load1{instance="${i}"}` },
  { key: "ram", label: "Mémoire utilisée", unit: "percent", query: (i) => `100 * (1 - (node_memory_MemAvailable_bytes{instance="${i}"} / node_memory_MemTotal_bytes{instance="${i}"}))` },
  { key: "ramBytes", label: "Mémoire utilisée (octets)", unit: "bytes", query: (i) => `node_memory_MemTotal_bytes{instance="${i}"} - node_memory_MemAvailable_bytes{instance="${i}"}` },
  { key: "swap", label: "Swap utilisé", unit: "percent", query: (i) => `100 * (1 - (node_memory_SwapFree_bytes{instance="${i}"} / (node_memory_SwapTotal_bytes{instance="${i}"} > 0)))` },
  { key: "temp", label: "Température", unit: "celsius", query: (i) => `max(node_hwmon_temp_celsius{instance="${i}"})` },
  { key: "disk", label: "Stockage racine utilisé", unit: "percent", query: (i) => `100 * (1 - (node_filesystem_avail_bytes{instance="${i}",mountpoint="/",fstype!~"tmpfs|overlay"} / node_filesystem_size_bytes{instance="${i}",mountpoint="/",fstype!~"tmpfs|overlay"}))` },
  { key: "diskRead", label: "Lecture disque", unit: "bytesPerSec", query: (i) => `sum(rate(node_disk_read_bytes_total{instance="${i}"}[5m]))` },
  { key: "diskWrite", label: "Écriture disque", unit: "bytesPerSec", query: (i) => `sum(rate(node_disk_written_bytes_total{instance="${i}"}[5m]))` },
  { key: "netRx", label: "Réseau reçu", unit: "bytesPerSec", query: (i) => `sum(rate(node_network_receive_bytes_total{instance="${i}",${NET}}[5m]))` },
  { key: "netTx", label: "Réseau émis", unit: "bytesPerSec", query: (i) => `sum(rate(node_network_transmit_bytes_total{instance="${i}",${NET}}[5m]))` },
];
export const CONTAINER_SERIES: SeriesDef[] = [
  { key: "cpu", label: "Processeur", unit: "cores", query: (n) => `sum(rate(container_cpu_usage_seconds_total{name="${n}"}[5m]))` },
  { key: "ramBytes", label: "Mémoire", unit: "bytes", query: (n) => `sum(container_memory_working_set_bytes{name="${n}"})` },
  { key: "netRx", label: "Réseau reçu", unit: "bytesPerSec", query: (n) => `sum(rate(container_network_receive_bytes_total{name="${n}"}[5m]))` },
  { key: "netTx", label: "Réseau émis", unit: "bytesPerSec", query: (n) => `sum(rate(container_network_transmit_bytes_total{name="${n}"}[5m]))` },
  { key: "diskRead", label: "Lecture disque", unit: "bytesPerSec", query: (n) => `sum(rate(container_fs_reads_bytes_total{name="${n}"}[5m]))` },
  { key: "diskWrite", label: "Écriture disque", unit: "bytesPerSec", query: (n) => `sum(rate(container_fs_writes_bytes_total{name="${n}"}[5m]))` },
];

export interface SeriesOut {
  key: string; label: string; unit: Unit; points: RangeSample[]; compare?: RangeSample[];
  stats: { min: number; max: number; avg: number; last: number } | null;
  lastSampleAt: string | null; ageSeconds: number | null; stale: boolean;
}
export interface SeriesResult { available: boolean; reason?: string; period: Period; stepSeconds: number; generatedAt: string; series: SeriesOut[] }

const stepFor = (rangeSec: number) => Math.max(15, Math.ceil(rangeSec / 240 / 15) * 15);
// Cache lifetime grows with the period: a 30-day chart does not change within the minute. Concurrent identical requests share one call.
const TTL_MS: Record<Period, number> = { "1h": 20_000, "6h": 60_000, "24h": 120_000, "7d": 600_000, "30d": 900_000 };
const cache = new Map<string, { at: number; value: Promise<RangeSample[]> }>();
const MAX_CACHE = 400;
export const seriesCacheSize = () => cache.size;
export function clearSeriesCache() { cache.clear(); }
export const seriesCounters = { upstream: 0, hits: 0 };

function cached(promql: string, period: Period, offsetSec: number, step: number, now: number): Promise<RangeSample[]> {
  const k = `${period}|${offsetSec}|${step}|${promql}`;
  const hit = cache.get(k);
  if (hit && now - hit.at < TTL_MS[period]) { seriesCounters.hits++; return hit.value; }
  seriesCounters.upstream++;
  const end = Math.floor(now / 1000) - offsetSec;
  const value = queryRange(promql, end - PERIODS[period], end, step).then((pts) => pts.filter((p) => Number.isFinite(p.v)));
  cache.set(k, { at: now, value });
  if (cache.size > MAX_CACHE) for (const key of cache.keys()) { cache.delete(key); if (cache.size <= MAX_CACHE * 0.75) break; }
  return value;
}

export async function resourceSeries(defs: SeriesDef[], id: string, period: Period, compare: boolean, now = Date.now()): Promise<SeriesResult> {
  const base = { period, stepSeconds: stepFor(PERIODS[period]), generatedAt: new Date(now).toISOString() };
  if (!prometheusAvailable()) return { ...base, available: false, reason: "Prometheus n’est pas configuré", series: [] };
  const label = safeLabel(id);
  if (!label) return { ...base, available: false, reason: "Identifiant de ressource non valide pour une requête", series: [] };
  const step = base.stepSeconds;
  const out = await Promise.all(defs.map(async (d): Promise<SeriesOut> => {
    const [points, prev] = await Promise.all([cached(d.query(label), period, 0, step, now), compare ? cached(d.query(label), period, PERIODS[period], step, now) : Promise.resolve([] as RangeSample[])]);
    const vals = points.map((p) => p.v);
    const lastT = points.length ? points[points.length - 1].t : null;
    const age = lastT === null ? null : Math.max(0, Math.round(now / 1000 - lastT));
    return {
      key: d.key, label: d.label, unit: d.unit, points,
      compare: compare ? prev.map((p) => ({ t: p.t + PERIODS[period], v: p.v })) : undefined,
      stats: vals.length ? { min: Math.min(...vals), max: Math.max(...vals), avg: vals.reduce((a, b) => a + b, 0) / vals.length, last: vals[vals.length - 1] } : null,
      lastSampleAt: lastT === null ? null : new Date(lastT * 1000).toISOString(), ageSeconds: age,
      stale: age !== null && age > Math.max(3 * step, 120),   // the series stopped: its last real sample is too old to describe "now"
    };
  }));
  const err = prometheusLastError();
  const any = out.some((s) => s.points.length > 0);
  return { ...base, available: true, reason: !any ? (err ? `Prometheus a répondu par une erreur : ${err}` : "Aucune donnée pour cette ressource sur la période") : undefined, series: out };
}
