import { env } from "../config/env.js";

let lastError: string | null = null;

export function prometheusAvailable(): boolean {
  return env.prometheus.enabled && !!env.prometheus.baseUrl;
}

export function prometheusLastError(): string | null {
  return lastError;
}

async function query(promql: string): Promise<number | null> {
  if (!prometheusAvailable()) return null;
  try {
    const url = new URL("/api/v1/query", env.prometheus.baseUrl);
    url.searchParams.set("query", promql);
    const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) throw new Error(`prometheus http ${res.status}`);
    const body = (await res.json()) as any;
    const result = body?.data?.result?.[0];
    if (!result) return null;
    const value = result.value?.[1];
    lastError = null;
    return value !== undefined ? Number(value) : null;
  } catch (err) {
    lastError = err instanceof Error ? err.message : String(err);
    return null;
  }
}

export interface RangeSample {
  t: number;
  v: number;
}

export async function queryRange(
  promql: string,
  startSec: number,
  endSec: number,
  stepSec: number
): Promise<RangeSample[]> {
  if (!prometheusAvailable()) return [];
  try {
    const url = new URL("/api/v1/query_range", env.prometheus.baseUrl);
    url.searchParams.set("query", promql);
    url.searchParams.set("start", String(startSec));
    url.searchParams.set("end", String(endSec));
    url.searchParams.set("step", String(stepSec));
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`prometheus http ${res.status}`);
    const body = (await res.json()) as any;
    const result = body?.data?.result?.[0];
    lastError = null;
    if (!result) return [];
    return (result.values as [number, string][]).map(([t, v]) => ({ t, v: Number(v) }));
  } catch (err) {
    lastError = err instanceof Error ? err.message : String(err);
    return [];
  }
}

// The `instance` label a host's node_exporter series carries: the
// PROMETHEUS_INSTANCE_<HOST> override if set (scrape configs often relabel it
// to a friendly name), otherwise the default "<ip>:9100".
export function promInstanceFor(host: { id: string; ip: string }): string {
  // PROMETHEUS_INSTANCE_<ID> works for any resource id (non-alphanumerics become "_"), not only a fixed list of machines.
  const key = `PROMETHEUS_INSTANCE_${host.id.toUpperCase().replace(/[^A-Z0-9]/g, "_")}`;
  return env.prometheus.instances[host.id] || process.env[key] || (host.ip && host.ip !== "unknown" ? `${host.ip}:9100` : host.id);
}

// Best-effort node_exporter-style queries, keyed on the instance label above.
export const promMetrics = {
  cpuPercent: (instance: string) =>
    query(
      `100 - (avg by (instance) (rate(node_cpu_seconds_total{instance="${instance}",mode="idle"}[2m])) * 100)`
    ),
  ramPercent: (instance: string) =>
    query(
      `100 * (1 - (node_memory_MemAvailable_bytes{instance="${instance}"} / node_memory_MemTotal_bytes{instance="${instance}"}))`
    ),
  tempC: (instance: string) =>
    query(`node_hwmon_temp_celsius{instance="${instance}"}`),
  uptimeSeconds: (instance: string) =>
    query(`time() - node_boot_time_seconds{instance="${instance}"}`),
  // 1 = scrape target reachable, 0 = down, null = no such target / Prometheus unreachable
  up: (instance: string) => query(`up{instance="${instance}"}`),
};

export interface LabelledSeries { metric: Record<string, string>; samples: RangeSample[] }

/** All series of a range query (queryRange keeps only the first). Never throws: failures return []. */
export async function queryRangeSeries(promql: string, startSec: number, endSec: number, stepSec: number): Promise<LabelledSeries[]> {
  if (!prometheusAvailable()) return [];
  try {
    const url = new URL("/api/v1/query_range", env.prometheus.baseUrl);
    url.searchParams.set("query", promql); url.searchParams.set("start", String(startSec)); url.searchParams.set("end", String(endSec)); url.searchParams.set("step", String(stepSec));
    const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) throw new Error(`prometheus http ${res.status}`);
    const body = (await res.json()) as any;
    lastError = null;
    return ((body?.data?.result ?? []) as any[]).map((r) => ({ metric: r.metric ?? {}, samples: (r.values as [number, string][]).map(([t, v]) => ({ t, v: Number(v) })).filter((s) => Number.isFinite(s.v)) }));
  } catch (err) { lastError = err instanceof Error ? err.message : String(err); return []; }
}

/** Instant vector with labels (topk rankings). Never throws. */
export async function queryVector(promql: string): Promise<{ metric: Record<string, string>; value: number }[]> {
  if (!prometheusAvailable()) return [];
  try {
    const url = new URL("/api/v1/query", env.prometheus.baseUrl); url.searchParams.set("query", promql);
    const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
    if (!res.ok) throw new Error(`prometheus http ${res.status}`);
    const body = (await res.json()) as any; lastError = null;
    return ((body?.data?.result ?? []) as any[]).map((r) => ({ metric: r.metric ?? {}, value: Number(r.value?.[1]) })).filter((r) => Number.isFinite(r.value));
  } catch (err) { lastError = err instanceof Error ? err.message : String(err); return []; }
}
