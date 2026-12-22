import { type HostDef, type ServiceDef } from "../config/registry.js";
import { db } from "../db/client.js";
import { activeHostDefs, activeServiceDefs, dockerHostId, isExpectedStopped, getNode, containerCandidates, guestCandidates, reconcileDiscovery } from "./infra.js";
import { deriveState, isDeliberate } from "./health/resourceState.js";
import { dockerAvailable, dockerLastError, listContainers } from "../integrations/docker.js";
import { getNodeStatus, listGuests, proxmoxAvailable, proxmoxLastError } from "../integrations/proxmox.js";
import { promInstanceFor, promMetrics, prometheusAvailable } from "../integrations/prometheus.js";
import { refreshPromView } from "./promResolver.js";
import { truenasAvailable, truenasLastError, listPools } from "../integrations/truenas.js";
import { getStatus as getHaStatus, homeAssistantAvailable, homeAssistantLastError } from "../integrations/homeassistant.js";
import { eventsRepo } from "../db/repo.js";
import { incidentsTick } from "./incidents.js";
import { containerGuards } from "./protection.js";
import { predecessorsOf, containerMatches } from "./lifecycle.js";
import type { ContainerInfo, HostStatus, ResourceTimestamps, ServiceStatus, Status } from "../types.js";

export interface Snapshot {
  hosts: HostStatus[];
  services: ServiceStatus[];
  containers: ContainerInfo[];
  generatedAt: string;
}

let snapshot: Snapshot = { hosts: [], services: [], containers: [], generatedAt: new Date(0).toISOString() };
let lastGoodContainers: ContainerInfo[] = [];
let lastGoodContainersAt = 0;

export function findContainer(containers: ContainerInfo[], names: string[] | undefined): ContainerInfo | undefined {
  if (!names) return undefined;
  const hit = (c: ContainerInfo) => names.some((n) => containerMatches(c.name, n));
  // exact name first, then a running match, then the rest: "adguardhome-old" (stopped leftover) must never answer for the service "adguardhome"
  const lower = names.map((n) => n.toLowerCase());
  return containers.find((c) => lower.includes(c.name.toLowerCase()))
    ?? containers.find((c) => hit(c) && c.state === "running")
    ?? containers.find((c) => hit(c) && !c.replacedBy)
    ?? containers.find(hit);
}

// For a host, its own management API (Proxmox node API, TrueNAS API, Home
// Assistant API) IS the liveness check - there is no separate ping. So
// "configured but the call failed" means the host itself is down
// (status: offline, drives the System Map rollup and host_down automation
// rules), while "not configured at all" is the genuinely unknown case.
// This is deliberately different from a service/app-level integration
// (e.g. AdGuard unreachable doesn't mean its container is down).
// Fallback for hosts whose native integration (Proxmox/TrueNAS/Home Assistant)
// isn't configured: derive state from the node_exporter scrape target instead of
// leaving the host "unknown". A down target is reported as "degraded", not
// "offline" - a stopped node_exporter doesn't prove the machine is down, and
// "offline" would raise a critical alert and drive the host_down automation.
async function buildHostStatusFromPrometheus(host: HostDef, reason: string): Promise<HostStatus> {
  const base = { id: host.id, name: host.name, role: host.role, ip: host.ip, kind: host.kind };
  if (!prometheusAvailable()) return { ...base, status: "unknown", reasonCode: "not_configured", unavailableReason: reason };

  const instance = promInstanceFor(host);
  const up = await promMetrics.up(instance);
  if (up === null) return { ...base, status: "unknown", reasonCode: "no_data", unavailableReason: `${reason ? reason + " ; " : ""}aucune cible Prometheus « ${instance} »` };
  if (up < 1) {
    return { ...base, status: "degraded", reasonCode: "unreachable", unavailableReason: `La cible Prometheus « ${instance} » est arrêtée (node_exporter injoignable)` };
  }

  const [cpu, ram, temp, uptime] = await Promise.all([
    promMetrics.cpuPercent(instance),
    promMetrics.ramPercent(instance),
    promMetrics.tempC(instance),
    promMetrics.uptimeSeconds(instance),
  ]);
  return {
    ...base,
    status: "online",
    // Prometheus gives a value but not WHEN it was sampled: the status is "up" at query time, the measures' age is unknown (A-17).
    freshness: "unverified" as const,
    cpuPercent: cpu === null ? undefined : Math.round(cpu * 10) / 10,
    ramPercent: ram === null ? undefined : Math.round(ram * 10) / 10,
    tempC: temp === null ? undefined : temp,
    uptimeSeconds: uptime === null ? undefined : uptime,
  };
}

async function buildHostStatus(host: HostDef, containers: ContainerInfo[]): Promise<HostStatus> {
  if (host.kind === "proxmox") {
    if (!proxmoxAvailable()) return buildHostStatusFromPrometheus(host, "Intégration Proxmox non configurée");
    const node = await getNodeStatus();
    if (!node) {
      return {
        id: host.id,
        name: host.name,
        role: host.role,
        ip: host.ip,
        kind: host.kind,
        status: "offline",
        reasonCode: "unreachable" as const,
        unavailableReason: proxmoxLastError() ?? "API Proxmox injoignable",
      };
    }
    return {
      id: host.id,
      name: host.name,
      role: host.role,
      ip: host.ip,
      kind: host.kind,
      status: "online",
      cpuPercent: Math.round(node.cpu * 10) / 10,
      ramPercent: Math.round((node.memory.used / node.memory.total) * 1000) / 10,
      uptimeSeconds: node.uptime,
    };
  }

  if (host.kind === "truenas") {
    if (!truenasAvailable()) return buildHostStatusFromPrometheus(host, "Intégration TrueNAS non configurée");
    const pools = await listPools();
    if (pools.length === 0) {
      // Either the API call failed (real error set) or it succeeded with a
      // genuinely empty pool list; only the former means the host is down.
      const error = truenasLastError();
      return {
        id: host.id,
        name: host.name,
        role: host.role,
        ip: host.ip,
        kind: host.kind,
        status: error ? "offline" : "unknown",
        reasonCode: (error ? "unreachable" : "no_data") as "unreachable" | "no_data",
        unavailableReason: error ?? "Aucun pool remonté",
      };
    }
    const healthy = pools.every((p) => p.healthy);
    return {
      id: host.id,
      name: host.name,
      role: host.role,
      ip: host.ip,
      kind: host.kind,
      status: healthy ? "online" : "degraded",
    };
  }

  // standalone (Raspberry Pi / Home Assistant host)
  if (homeAssistantAvailable()) {
    // Home Assistant decides up/down; node_exporter (if scraped) supplies the
    // CPU/RAM/temp/uptime figures HA doesn't report.
    const [ha, prom] = await Promise.all([getHaStatus(), buildHostStatusFromPrometheus(host, "")]);
    return {
      id: host.id,
      name: host.name,
      role: host.role,
      ip: host.ip,
      kind: host.kind,
      cpuPercent: prom.cpuPercent,
      ramPercent: prom.ramPercent,
      tempC: prom.tempC,
      uptimeSeconds: prom.uptimeSeconds,
      status: ha ? "online" : "offline",
      reasonCode: ha ? undefined : ("unreachable" as const),
      unavailableReason: ha ? undefined : (homeAssistantLastError() ?? "Home Assistant injoignable"),
    };
  }

  return buildHostStatusFromPrometheus(host, "Aucune intégration configurée pour cette machine");
}

function buildServiceStatus(svc: ServiceDef, containers: ContainerInfo[]): ServiceStatus {
  const base = {
    id: svc.id,
    name: svc.name,
    category: svc.category,
    hostId: svc.hostId,
    critical: svc.critical,
    dependsOn: svc.dependsOn,
  };

  if (dockerHostId() && svc.hostId === dockerHostId() && svc.containerNames) {
    if (!dockerAvailable()) {
      return { ...base, status: "unknown", reasonCode: "not_configured", unavailableReason: "Intégration Docker non configurée" };
    }
    const fetchError = dockerLastError();
    if (fetchError) {
      return { ...base, status: "unknown", reasonCode: "unreachable", unavailableReason: fetchError };
    }
    const container = findContainer(containers, svc.containerNames);
    if (!container) {
      return { ...base, status: "unknown", reasonCode: "no_data", unavailableReason: "Conteneur introuvable" };
    }
    return {
      ...base,
      status: container.status,
      cpuPercent: container.cpuPercent,
      ramMb: container.ramMb,
      uptimeSeconds: container.uptimeSeconds,
      containerName: container.name,
    };
  }

  if (svc.id === "home-assistant") {
    return { ...base, status: homeAssistantAvailable() ? "online" : "unknown", reasonCode: homeAssistantAvailable() ? undefined : "not_configured" as const, unavailableReason: homeAssistantAvailable() ? undefined : "Intégration Home Assistant non configurée" };
  }

  if (svc.id === "truenas") {
    return { ...base, status: truenasAvailable() ? "online" : "unknown", reasonCode: truenasAvailable() ? undefined : "not_configured" as const, unavailableReason: truenasAvailable() ? undefined : "Intégration TrueNAS non configurée" };
  }

  return { ...base, status: "unknown", reasonCode: "not_configured", unavailableReason: "Aucune source de données en direct associée" };
}

// A single failed poll is a connector error, not a confirmed outage: it must
// not raise a critical alert or drive host_down automations. A host is only
// reported "offline" after OFFLINE_CONFIRM_TICKS consecutive failed polls;
// until then it is "unknown" with the reason and the failure count.
export const OFFLINE_CONFIRM_TICKS = 3;
const failStreak = new Map<string, number>();

export function confirmHostStatuses(hosts: HostStatus[]): HostStatus[] {
  return hosts.map((h) => {
    if (h.status !== "offline") {
      failStreak.delete(h.id);
      return h;
    }
    const n = (failStreak.get(h.id) ?? 0) + 1;
    failStreak.set(h.id, n);
    if (n >= OFFLINE_CONFIRM_TICKS) return h;
    return {
      ...h,
      status: "unknown" as Status,
      reasonCode: "unconfirmed" as const,
      unavailableReason: `${h.unavailableReason ?? "Injoignable"} — échec ${n}/${OFFLINE_CONFIRM_TICKS}, panne non confirmée`,
    };
  });
}

// Services that only mirror their host's management API (Home Assistant,
// TrueNAS) inherit the *host's* confirmed state instead of claiming "online"
// merely because an integration is configured.
export function inheritHostState(services: ServiceStatus[], hosts: HostStatus[]): ServiceStatus[] {
  return services.map((s) => {
    if (s.id !== "home-assistant" && s.id !== "truenas") return s;
    const host = hosts.find((h) => h.id === s.hostId);
    if (!host || s.status === "unknown") return s; // not configured: keep the explicit reason
    return { ...s, status: host.status, reasonCode: host.status === "online" ? undefined : host.reasonCode, unavailableReason: host.status === "online" ? undefined : host.unavailableReason };
  });
}

let dockerFailTicks = 0;

const CRITICAL_STATUSES: Status[] = ["offline"];
const WARNING_STATUSES: Status[] = ["degraded", "warning"];

// Set by the notification engine (section 25/44) so a brand-new alert can
// be dispatched to Discord/Home Assistant without this module depending on
// it directly.
type AlertListener = (input: { severity: "warning" | "critical"; source: string; message: string }) => void;
let onNewAlert: AlertListener | null = null;
export function setAlertListener(fn: AlertListener) {
  onNewAlert = fn;
}

// Exported so other engines (e.g. anomaly detection) raise alerts through
// the same dedupe/listener path instead of writing to `events` directly.
export function raiseAlert(source: string, severity: "warning" | "critical", message: string) {
  if (!eventsRepo.hasActiveAlert(source, message)) {
    eventsRepo.resolveAlertsBySource(source); // clear any stale differently-worded alert for this source first
    eventsRepo.record({ category: "alert", severity, source, message });
    onNewAlert?.({ severity, source, message });
  }
}

// System Map correlation (section 40): when a critical host is down, its
// dependent services necessarily go dark too. Rather than raise one alert
// per affected service, roll them into the single host-level alert so a
// single physical failure reads as one actionable item, not ten.
export function reconcileAlerts(hosts: HostStatus[], services: ServiceStatus[]) {
  const downHostIds = new Set<string>();

  for (const h of hosts) {
    const source = `host:${h.id}`;
    const def = activeHostDefs().find((x) => x.id === h.id);
    if (isDeliberate(h.state)) { logSuppressed(source, h.name, h.state!, h.stateReason, h.status); eventsRepo.resolveAlertsBySource(source); continue; } // voluntary stop / maintenance: never an incident
    if (def?.critical && CRITICAL_STATUSES.includes(h.status)) {
      downHostIds.add(h.id);
      const affected = services.filter((s) => s.hostId === h.id && s.critical).map((s) => s.name);
      const message =
        affected.length > 0
          ? `${h.name} est hors ligne — ${affected.length} ${affected.length > 1 ? "services dépendants touchés" : "service dépendant touché"} : ${affected.join(", ")}`
          : `${h.name} est hors ligne`;
      raiseAlert(source, "critical", message);
    } else {
      eventsRepo.resolveAlertsBySource(source);
    }
  }

  // Docker daemon unreachable on its host, independent of the host itself
  // being up (e.g. the LXC is up but the Docker service inside it crashed):
  // also rolls all Docker-hosted critical services into one alert.
  const dockerHost = hosts.find((h) => h.id === dockerHostId());
  const dockerDown = !downHostIds.has(dockerHostId()) && dockerAvailable() && !!dockerLastError() && dockerFailTicks >= OFFLINE_CONFIRM_TICKS;
  const dockerSource = "integration:docker";
  if (dockerDown) {
    const affected = services.filter((s) => !!dockerHostId() && s.hostId === dockerHostId() && s.critical).map((s) => s.name);
    const message =
      affected.length > 0
        ? `Docker injoignable sur ${dockerHost?.name ?? (dockerHostId() || "l’hôte Docker")} — ${affected.length} ${affected.length > 1 ? "services touchés" : "service touché"} : ${affected.join(", ")}`
        : `Docker injoignable sur ${dockerHost?.name ?? (dockerHostId() || "l’hôte Docker")}`;
    raiseAlert(dockerSource, "critical", message);
  } else {
    eventsRepo.resolveAlertsBySource(dockerSource);
  }

  for (const s of services) {
    const source = `service:${s.id}`;
    if (isDeliberate(s.state)) { logSuppressed(source, s.name, s.state!, s.stateReason, s.status); eventsRepo.resolveAlertsBySource(source); continue; }
    const suppressed = downHostIds.has(s.hostId) || (dockerDown && !!dockerHostId() && s.hostId === dockerHostId());
    if (suppressed) {
      // Already covered by the host/docker rollup alert above.
      eventsRepo.resolveAlertsBySource(source);
    } else if (s.critical && CRITICAL_STATUSES.includes(s.status)) {
      raiseAlert(source, "critical", `${s.name} est hors ligne`);
    } else if (s.critical && WARNING_STATUSES.includes(s.status)) {
      raiseAlert(source, "warning", `${s.name} est dégradé`);
    } else {
      eventsRepo.resolveAlertsBySource(source);
    }
  }
}

// Last time each resource was seen online (kept in memory: a restart simply starts "never seen", which is displayed as such).
const lastSeen = new Map<string, number>();        // last confirmation that the resource was up
const lastSuccess = new Map<string, number>();     // last request that returned data (online / degraded)
const lastState = new Map<string, { state: string; at: number }>();   // last state change

// Adds the presented state, the voluntary-stop / maintenance flags and the five dates (cycle, last success, last sample, last change,
// last confirmed up). Pure with respect to its arguments (except the in-memory bookkeeping maps).
export function applyStates<T extends { id: string; status: Status; reasonCode?: any; unavailableReason?: string; dataAge?: number; freshness?: "live" | "unverified"; sampleAt?: string | null }>(
  items: T[], opts: { hostOf?: (x: T) => string | undefined; hostState?: Map<string, string>; now?: number } = {}
): (T & { state: any; stateReason?: string; confirmed?: boolean; timestamps: ResourceTimestamps; lastSeenAt: string | null; expected: "running" | "stopped" })[] {
  const now = opts.now ?? Date.now();
  const iso = (n: number | undefined) => (n ? new Date(n).toISOString() : null);
  return items.map((x) => {
    if (x.status === "online") lastSeen.set(x.id, now);
    if (x.status === "online" || x.status === "degraded" || x.status === "warning") lastSuccess.set(x.id, now);
    const node = getNode(x.id);
    const maintenance = !!node?.maintenanceUntil && new Date(node.maintenanceUntil).getTime() > now;
    const hostSt = opts.hostOf ? opts.hostState?.get(opts.hostOf(x) ?? "") : undefined;
    const hostStopped = hostSt === "stopped" || hostSt === "maintenance";
    const hostMaint = hostSt === "maintenance";
    const expectedStopped = isExpectedStopped(x.id, now) || hostStopped;
    const maint = maintenance || hostMaint;
    const motif = maintenance ? `Maintenance${node?.maintenanceReason ? ` : ${node.maintenanceReason}` : ""} (jusqu'au ${new Date(node!.maintenanceUntil!).toLocaleString("fr-FR")})` : hostMaint ? "Hôte en maintenance" : undefined;
    const st = deriveState({ status: x.status, reasonCode: x.reasonCode, reason: maint ? motif : x.unavailableReason, expectedStopped, maintenance: maint, freshness: x.status === "online" ? (x.freshness ?? "live") : undefined, dataAgeMs: x.dataAge });
    const prev = lastState.get(x.id);
    if (!prev || prev.state !== st.state) lastState.set(x.id, { state: st.state, at: now });
    const timestamps: ResourceTimestamps = {
      collectedAt: new Date(now).toISOString(), lastSuccessAt: iso(lastSuccess.get(x.id)), lastSampleAt: x.sampleAt ?? null,
      lastChangeAt: iso(lastState.get(x.id)?.at), lastConfirmedUpAt: iso(lastSeen.get(x.id)),
    };
    return { ...x, state: st.state, stateReason: hostStopped && !maint ? "Hôte arrêté volontairement" : st.stateReason, confirmed: st.confirmed, timestamps,
      lastSeenAt: timestamps.lastConfirmedUpAt, expected: node?.expected ?? "running" };
  });
}

// A deliberately absent resource raises no alert; the suppression itself stays consultable (history) with its reason.
function logSuppressed(source: string, name: string, state: string, reason: string | undefined, status: Status) {
  if (status === "online") return;
  const message = `Alerte non levée pour ${name} : ${reason ?? state}`;
  const last = db.prepare("SELECT message FROM events WHERE source = ? ORDER BY created_at DESC LIMIT 1").get(`suppressed:${source}`) as { message: string } | undefined;
  if (last?.message === message) return;
  eventsRepo.record({ category: "system", severity: "info", source: `suppressed:${source}`, message, metadata: { state, reason } });
}

/**
 * Several callers refresh concurrently (the 10 s loop, a container action that wants the post-action state, a manual refresh). Each call takes a
 * sequence number when it STARTS; whatever it fetched is applied only if no call that started later has already been applied. A slow, older
 * observation therefore never replaces a more recent one (it is discarded, and the caller simply gets the current snapshot).
 */
let refreshSeq = 0;
let appliedSeq = 0;
let discardedStale = 0;
/** how many outdated observations were discarded (diagnostic, exposed in the recette state and tests) */
export function staleDiscardCount(): number { return discardedStale; }
/**
 * Recette/test seam: when set, refreshSnapshot() returns what this provider returns (a SYNTHETIC world) instead of polling the integrations.
 * Production never sets it. It exists so that a route that triggers a refresh cannot silently swap a staged scenario for live data.
 */
let refreshOverride: (() => Snapshot | Promise<Snapshot>) | null = null;
export function setRefreshOverride(fn: (() => Snapshot | Promise<Snapshot>) | null) { refreshOverride = fn; }
/** Recette/test seam: install a staged snapshot as THE snapshot (same variable getSnapshot() returns). */
export function installSnapshot(s: Snapshot) { snapshot = s; appliedSeq = ++refreshSeq; }

export async function refreshSnapshot(): Promise<Snapshot> {
  if (refreshOverride) return refreshOverride();
  const mine = ++refreshSeq;
  // listContainers() never throws - a failed fetch is signaled via
  // dockerLastError(), not an exception - so a failed tick is detected
  // that way rather than with try/catch, and holds the last-known-good
  // list instead of flipping every Docker-hosted service to "not found".
  const fetched = await listContainers();
  const fetchFailed = dockerAvailable() && !!dockerLastError();
  const containers = fetchFailed ? lastGoodContainers : fetched;
  if (!fetchFailed && mine > appliedSeq) {
    lastGoodContainers = fetched;
    lastGoodContainersAt = Date.now();
    // New containers become PROPOSALS in the topology (validated by an administrator); a container that disappears is never deleted.
    if (fetched.length) { try { reconcileDiscovery(containerCandidates(fetched, dockerHostId()), new Date().toISOString(), ["docker:", "stack:"]); } catch { /* discovery must never break monitoring */ } }
  }

  // B3-05e lot 4: Proxmox guests (LXC / VM) are PROPOSED automatically too, like containers — until now only the manual "Découvrir" did it, which is why a guest
  // that hosts Docker had no node of its own. Throttled; a failed or empty reading proposes nothing and marks nothing absent. Never validated automatically.
  if (proxmoxAvailable() && Date.now() - lastGuestDiscoveryAt > GUEST_DISCOVERY_EVERY_MS) {
    lastGuestDiscoveryAt = Date.now();
    try {
      const guests = await listGuests();
      if (guests.length && !proxmoxLastError()) reconcileDiscovery(guestCandidates(guests, "pve", getSnapshot().hosts.find((h) => h.kind === "proxmox")?.id ?? null), new Date().toISOString(), ["pve:"]);
    } catch { /* discovery must never break monitoring */ }
  }

  dockerFailTicks = fetchFailed ? dockerFailTicks + 1 : 0;
  // B3-05e: resolve which Prometheus target belongs to which machine BEFORE any host is measured (shared 10 s read; never throws).
  if (prometheusAvailable()) await refreshPromView().catch(() => undefined);
  const rawHosts = confirmHostStatuses(
    await Promise.all(activeHostDefs().map(async (h) => ({ ...(await buildHostStatus(h, containers)), promInstance: promInstanceFor(h) })))
  );
  const hosts = applyStates(rawHosts);
  const hostState = new Map(hosts.map((h) => [h.id, h.state as string]));
  const services = applyStates(inheritHostState(activeServiceDefs().map((s) => buildServiceStatus(s, containers)), rawHosts), { hostOf: (x) => (x as ServiceStatus).hostId, hostState });

  // A refresh that started later may have been applied while this one was waiting on slow integrations: drop this (older) observation.
  if (mine < appliedSeq) { discardedStale++; return snapshot; }
  // Incidents first: one grouped incident (and one notification) for a failure that took several resources down; the per-resource alerts below
  // are still recorded but no longer notify for what an incident already covers. Bounded in time: monitoring never waits on it.
  await Promise.race([incidentsTick({ hosts, services, containers }), new Promise<void>((r) => setTimeout(r, 8000))]);
  // incidentsTick awaited: re-check, a newer observation may have been applied meanwhile
  if (mine < appliedSeq) { discardedStale++; return snapshot; }
  // A voluntarily stopped resource (or one in maintenance) is not an incident: no alert, no automation.
  reconcileAlerts(hosts, services);

  // Which containers may be interrupted is decided HERE, server-side, once per snapshot: the browser only displays it.
  const preds = predecessorsOf(containers);
  let guarded = containers.map((c) => (preds.has(c.name) ? { ...c, replacedBy: preds.get(c.name) } : c));
  try {
    const g = containerGuards({ containers });
    guarded = guarded.map((c) => { const { guard: _drop, ...rest } = c; return g.has(c.name) ? { ...rest, guard: g.get(c.name)! } : rest; });
  } catch { /* a guard failure must never break monitoring: the action path (runAction) still enforces */ }

  appliedSeq = mine;
  snapshot = {
    hosts,
    services,
    containers: guarded,
    generatedAt: new Date().toISOString(),
  };
  return snapshot;
}

export function getSnapshot(): Snapshot {
  return snapshot;
}

const GUEST_DISCOVERY_EVERY_MS = 5 * 60_000; let lastGuestDiscoveryAt = 0;
export function startMonitoringLoop(intervalMs = 10_000, onUpdate?: (s: Snapshot) => void) {
  const tick = async () => {
    try {
      const s = await refreshSnapshot();
      onUpdate?.(s);
    } catch (err) {

      console.error("[monitoring] refresh failed", err);
    }
  };
  tick();
  return setInterval(tick, intervalMs);
}
