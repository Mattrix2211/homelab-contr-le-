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
// B3-05e: the instance label is now RESOLVED from Prometheus' own target list (engines/promResolver.ts registers itself here): a stored/forced
// association, else the one target scraped at the resource's address. The "<ip>:9100" convention stays as the last resort only.
let instanceResolver: ((resourceId: string) => string | null) | null = null;
export function setInstanceResolver(fn: (resourceId: string) => string | null) { instanceResolver = fn; }
export function promInstanceFor(host: { id: string; ip: string }): string {
  // PROMETHEUS_INSTANCE_<ID> works for any resource id (non-alphanumerics become "_"), not only a fixed list of machines.
  const key = `PROMETHEUS_INSTANCE_${host.id.toUpperCase().replace(/[^A-Z0-9]/g, "_")}`;
  return env.prometheus.instances[host.id] || process.env[key] || instanceResolver?.(host.id) || (host.ip && host.ip !== "unknown" ? `${host.ip}:9100` : host.id);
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

// ---- B3-05e: native Prometheus metadata (/api/v1/targets). Never throws; an unreadable answer is NOT an empty answer.
export interface PromTarget {
  job: string;
  instance: string;            // the `instance` label as Prometheus stores it (what `up{instance=…}` is keyed on)
  address: string;             // host:port actually scraped (__address__ or the scrape URL authority)
  scrapeUrl: string;
  health: "up" | "down" | "unknown";
  lastScrape: string | null;
  scrapeIntervalSec: number | null;
  lastError: string;
}
export type PromTargetsResult = { ok: true; targets: PromTarget[] } | { ok: false; error: string };

/** Pure: shape the /api/v1/targets payload. Targets without a usable identity are dropped, nothing is invented. */
export function parseTargets(body: any): PromTarget[] {
  const active = body?.data?.activeTargets;
  if (!Array.isArray(active)) return [];
  const out: PromTarget[] = [];
  for (const t of active) {
    const labels = t?.labels ?? {}; const discovered = t?.discoveredLabels ?? {};
    const instance = String(labels.instance ?? "").trim(); const job = String(labels.job ?? t?.scrapePool ?? "").trim();
    let scrapeUrl = String(t?.scrapeUrl ?? "");
    let address = String(discovered.__address__ ?? "").trim();
    if (!address) { try { address = new URL(scrapeUrl).host; } catch { address = ""; } }
    if (!instance && !address) continue;
    const interval = Number.parseFloat(String(t?.scrapeInterval ?? "")); // "15s" → 15
    out.push({ job, instance: instance || address, address: address || instance, scrapeUrl, health: t?.health === "up" ? "up" : t?.health === "down" ? "down" : "unknown",
      lastScrape: typeof t?.lastScrape === "string" && !t.lastScrape.startsWith("0001") ? t.lastScrape : null, scrapeIntervalSec: Number.isFinite(interval) ? interval : null, lastError: String(t?.lastError ?? "") });
  }
  return out;
}

export async function listTargets(): Promise<PromTargetsResult> {
  if (!prometheusAvailable()) return { ok: false, error: "Prometheus non configuré" };
  try {
    const url = new URL("/api/v1/targets", env.prometheus.baseUrl);
    url.searchParams.set("state", "active");
    const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
    if (!res.ok) throw new Error(`prometheus http ${res.status}`);
    const body = (await res.json()) as any;
    if (body?.status !== "success") throw new Error(String(body?.error ?? "réponse inattendue"));
    lastError = null;
    return { ok: true, targets: parseTargets(body) };
  } catch (err) {
    lastError = err instanceof Error ? err.message : String(err);
    return { ok: false, error: lastError };
  }
}

/** Distinguishes "the series does not exist" (empty) from "Prometheus did not answer" (error): the first says something about the infrastructure, the second does not. */
export type DetailedValue = { state: "ok"; value: number; sampledAt: number | null } | { state: "empty" } | { state: "error"; error: string };
export async function queryDetailed(promql: string): Promise<DetailedValue> {
  if (!prometheusAvailable()) return { state: "error", error: "Prometheus non configuré" };
  try {
    const url = new URL("/api/v1/query", env.prometheus.baseUrl);
    url.searchParams.set("query", promql);
    const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) throw new Error(`prometheus http ${res.status}`);
    const body = (await res.json()) as any;
    if (body?.status !== "success") throw new Error(String(body?.error ?? "réponse inattendue"));
    const r = body?.data?.result?.[0];
    if (!r?.value) return { state: "empty" };
    const v = Number(r.value[1]); if (!Number.isFinite(v)) return { state: "empty" };
    return { state: "ok", value: v, sampledAt: typeof r.value[0] === "number" ? r.value[0] : null };
  } catch (err) { return { state: "error", error: err instanceof Error ? err.message : String(err) }; }
}
