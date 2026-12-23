// B3-05e / lot 2 (I/O half): reads /api/v1/targets, applies the pure matcher of promTargets.ts, remembers confirmed associations.
// One shared read per 10 s for every consumer (monitoring loop, diagnostic, routes). A Prometheus that does not answer keeps the LAST GOOD
// resolution for a bounded time (so a short outage does not blank every history) and is reported as unreadable, never as "no target".
import { scheduledOffNow } from "./schedules.js";
import { db } from "../db/client.js";
import { env } from "../config/env.js";
import { listTargets, setInstanceResolver, type PromTarget } from "../integrations/prometheus.js";
import { listNodes } from "./infra.js";
import { resolveTargets, targetState, type Association, type Resolution, type ResHost, type TargetState } from "./promTargets.js";

const TTL_MS = 10_000;
const KEEP_LAST_GOOD_MS = 10 * 60_000;
export interface PromView { at: number; readable: boolean; error: string | null; targets: PromTarget[]; hosts: ResHost[]; resolutions: Resolution[] }
let view: PromView = { at: 0, readable: false, error: "Pas encore lu", targets: [], hosts: [], resolutions: [] };
let lastGood: PromView | null = null;
let inflight: Promise<PromView> | null = null;

/** resources that can own machine metrics: hosts, and the guests / Docker hosts / VMs the topology knows with an address */
export function metricResources(): ResHost[] {
  return listNodes().filter((n) => n.type === "host" || (n.type === "device" && ["lxc", "vm", "docker-host"].includes(n.kind)))
    .map((n) => ({ id: n.id, name: n.name, address: n.address, expected: (n.expected === "stopped" || scheduledOffNow(n.id) ? "stopped" : "running") as typeof n.expected }));
}
export function storedAssociations(): Association[] {
  return (db.prepare("SELECT resource_id, instance FROM prom_target_map").all() as { resource_id: string; instance: string }[]).map((r) => ({ resourceId: r.resource_id, instance: r.instance, origin: "manual" as const }));
}
function envAssociations(hosts: ResHost[]): Association[] {
  const out: Association[] = []; const nodeMeta = new Map(listNodes().map((n) => [n.id, n.meta as Record<string, unknown>]));
  for (const h of hosts) {
    const key = `PROMETHEUS_INSTANCE_${h.id.toUpperCase().replace(/[^A-Z0-9]/g, "_")}`;
    // an explicit label typed by the user on the node (meta.promInstance) counts like the environment: it is never overridden by guessing
    const v = env.prometheus.instances[h.id] || process.env[key] || (nodeMeta.get(h.id)?.promInstance as string | undefined);
    if (v) out.push({ resourceId: h.id, instance: v, origin: "env" });
  }
  return out;
}

async function compute(): Promise<PromView> {
  const hosts = metricResources();
  const r = await listTargets();
  if (!r.ok) {
    if (lastGood && Date.now() - lastGood.at < KEEP_LAST_GOOD_MS) return { ...lastGood, hosts, readable: false, error: r.error, at: Date.now() };
    return { at: Date.now(), readable: false, error: r.error, targets: [], hosts, resolutions: [] };
  }
  // a stored (manual) association wins over the environment, which wins over automatic matching
  const manual = storedAssociations();
  const assoc = [...manual, ...envAssociations(hosts).filter((e) => !manual.some((m) => m.resourceId === e.resourceId))];
  const v: PromView = { at: Date.now(), readable: true, error: null, targets: r.targets, hosts, resolutions: resolveTargets(hosts, r.targets, assoc) };
  lastGood = v;
  return v;
}

export async function refreshPromView(force = false): Promise<PromView> {
  if (!force && Date.now() - view.at < TTL_MS) return view;
  if (!inflight) inflight = compute().then((v) => { view = v; return v; }).finally(() => { inflight = null; });
  return inflight;
}
export const currentPromView = (): PromView => view;
/** tests only */
export function resetPromViewForTests() { view = { at: 0, readable: false, error: "Pas encore lu", targets: [], hosts: [], resolutions: [] }; lastGood = null; inflight = null; }

/** the instance to query for a resource: confirmed or automatically matched only (a proposal or an ambiguity is never used for data) */
export function resolvedInstance(resourceId: string): string | null {
  const r = view.resolutions.find((x) => x.resourceId === resourceId);
  return r && (r.status === "confirmed" || r.status === "automatic") ? r.instance : null;
}
setInstanceResolver(resolvedInstance);

export function targetStateOf(resourceId: string, now = Date.now()): TargetState | null {
  const r = view.resolutions.find((x) => x.resourceId === resourceId), h = view.hosts.find((x) => x.id === resourceId);
  return r && h ? targetState(r, h, view.readable, now) : null;
}

let epoch = 0;
/** Bumped on every association change so a cached reading derived from the old association is never served. */
export const associationEpoch = () => epoch;
/** The raw resolution status of a resource (none / proposed / ambiguous / automatic / confirmed): "no target at all" is not "a target to confirm". */
export function resolutionStatusOf(resourceId: string): string | null { return view.resolutions.find((x) => x.resourceId === resourceId)?.status ?? null; }

export function setAssociation(resourceId: string, instance: string, by: string) {
  db.prepare("INSERT INTO prom_target_map (resource_id, instance, created_by) VALUES (?, ?, ?) ON CONFLICT(resource_id) DO UPDATE SET instance = excluded.instance, created_by = excluded.created_by, created_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')").run(resourceId, instance, by);
  view.at = 0; epoch++;   // next read recomputes
}
export function clearAssociation(resourceId: string): boolean {
  const ok = db.prepare("DELETE FROM prom_target_map WHERE resource_id = ?").run(resourceId).changes > 0; view.at = 0; epoch++; return ok;
}
