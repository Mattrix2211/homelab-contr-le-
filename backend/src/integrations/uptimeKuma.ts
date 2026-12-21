import { env } from "../config/env.js";
import { shared } from "../engines/sharedCache.js";

// Uptime Kuma has no conventional REST API for reading monitor status in
// the community edition - the stable, documented, key-authenticated read
// path is its built-in Prometheus exposition endpoint (Settings > API Keys
// to generate a key, then enable "Show Prometheus Metrics"). We scrape and
// parse that text format ourselves rather than depending on a websocket
// session, which is what the live dashboard actually uses internally.
//
// B3-05c: several instances can be read at once (the historical one + UPTIME_KUMA_2..4_*). Each one keeps its identity (id, label, vantage point),
// its own error and its own read time, so a probe is always attributed to the instance that made it. One shared 10 s read per instance.

export type KumaVantage = "internal" | "independent";
export type KumaStatus = "up" | "down" | "pending" | "maintenance";
export interface KumaInstance { id: string; label: string; vantage: KumaVantage; baseUrl: string; apiKey: string }
export interface UptimeKumaMonitor { name: string; up: boolean; status: KumaStatus; responseTimeMs: number | null }
export interface KumaReading { instance: Omit<KumaInstance, "apiKey" | "baseUrl">; available: boolean; error: string | null; checkedAt: string | null; monitors: UptimeKumaMonitor[] }

const errors = new Map<string, string | null>();

const vantageOf = (v: string): "internal" | "independent" => (v === "independent" ? "independent" : "internal");
export function kumaInstances(): KumaInstance[] {
  const out: KumaInstance[] = [];
  const k = env.uptimeKuma;
  if (k.enabled && k.baseUrl && k.apiKey) out.push({ id: "default", label: k.label || "Uptime Kuma", vantage: vantageOf(k.vantage), baseUrl: k.baseUrl, apiKey: k.apiKey });
  for (const x of env.uptimeKumaExtra) if (x.enabled && x.baseUrl && x.apiKey) out.push({ id: `kuma${x.n}`, label: x.label || `Uptime Kuma ${x.n}`, vantage: vantageOf(x.vantage), baseUrl: x.baseUrl, apiKey: x.apiKey });
  return out;
}
export function uptimeKumaAvailable(): boolean { return kumaInstances().length > 0; }
export function uptimeKumaLastError(): string | null { for (const e of errors.values()) if (e) return e; return null; }

function parseLabels(labelPart: string): Record<string, string> {
  const labels: Record<string, string> = {};
  const re = /(\w+)="((?:[^"\\]|\\.)*)"/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(labelPart))) labels[match[1]] = match[2].replace(/\\"/g, '"');
  return labels;
}
const STATUS: Record<number, KumaStatus> = { 0: "down", 1: "up", 2: "pending", 3: "maintenance" };

export function parseMetrics(text: string): UptimeKumaMonitor[] {
  const monitors = new Map<string, UptimeKumaMonitor>();
  const get = (name: string) => monitors.get(name) ?? { name, up: false, status: "pending" as KumaStatus, responseTimeMs: null };
  for (const line of text.split("\n")) {
    if (!line || line.startsWith("#")) continue;
    const statusMatch = line.match(/^monitor_status\{(.*)\}\s+([\d.]+)/);
    const responseMatch = line.match(/^monitor_response_time\{(.*)\}\s+(-?[\d.]+)/);
    if (statusMatch) {
      const name = parseLabels(statusMatch[1]).monitor_name ?? "unknown"; const m = get(name);
      m.status = STATUS[Number(statusMatch[2])] ?? "pending"; m.up = m.status === "up"; monitors.set(name, m);
    } else if (responseMatch) {
      const name = parseLabels(responseMatch[1]).monitor_name ?? "unknown"; const m = get(name);
      const v = Number(responseMatch[2]); m.responseTimeMs = v >= 0 ? v : null; monitors.set(name, m);   // Kuma exports -1 when there is no measure
    }
  }
  return [...monitors.values()];
}

async function readInstance(i: KumaInstance): Promise<KumaReading> {
  const meta = { id: i.id, label: i.label, vantage: i.vantage };
  try {
    const auth = Buffer.from(`:${i.apiKey}`).toString("base64");
    const res = await fetch(new URL("/metrics", i.baseUrl), { headers: { Authorization: `Basic ${auth}` }, signal: AbortSignal.timeout(5000) });
    if (!res.ok) throw new Error(`uptime kuma http ${res.status}`);
    const monitors = parseMetrics(await res.text());
    errors.set(i.id, null);
    return { instance: meta, available: true, error: null, checkedAt: new Date().toISOString(), monitors };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    errors.set(i.id, msg);
    return { instance: meta, available: false, error: msg, checkedAt: null, monitors: [] };
  }
}
/** Every configured instance, read in parallel (one shared read per instance). The base URL never leaves the integration. */
export async function readAllKuma(): Promise<KumaReading[]> {
  return Promise.all(kumaInstances().map(async (i) => (await shared(`kuma:${i.id}`, 10_000, () => readInstance(i))) ?? { instance: { id: i.id, label: i.label, vantage: i.vantage }, available: false, error: errors.get(i.id) ?? "lecture impossible", checkedAt: null, monitors: [] }));
}
/** Historical single-instance reading (the default instance, or the first one configured). */
export async function getMonitors(): Promise<UptimeKumaMonitor[]> {
  const first = kumaInstances()[0];
  if (!first) return [];
  return (await shared(`kuma:${first.id}`, 10_000, () => readInstance(first)))?.monitors ?? [];
}
