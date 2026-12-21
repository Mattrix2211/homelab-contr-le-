import type { HostStatus, ServiceStatus } from "../api/types";
import { useMetricRange, usePrometheusAvailable } from "../api/hooks";
import { formatCategory, formatMb, formatRelativeTime, formatUptime } from "../lib/format";
import { loadTone, useDisplaySettings } from "../lib/displaySettings";
import { ResourceCard, type Tone } from "../ds";
import { StateBadge } from "./StatusBadge";

const CPU_Q = (i: string) => `100 - (avg by (instance) (rate(node_cpu_seconds_total{instance="${i}",mode="idle"}[2m])) * 100)`;
const deliberate = (s?: string) => s === "stopped" || s === "maintenance";   // a voluntary stop / planned maintenance is never drawn as a failure
const toneOf = (s: HostStatus["status"]): Tone | undefined => (s === "online" ? "ok" : s === "offline" ? "crit" : s === "unknown" ? undefined : "warn");
const load = (t: "" | "warn" | "crit"): Tone | undefined => (t === "crit" ? "crit" : t === "warn" ? "warn" : undefined);

/** Machine tile: metric bars with units (% for CPU/RAM, °C for temperature, never a made-up threshold), "—" without measure,
 *  24 h CPU mini-graph only when a time series exists, last sample time, state reason always visible. */
export function HostTile({ host, onClick }: { host: HostStatus; onClick?: () => void }) {
  const display = useDisplaySettings();
  const { data: avail } = usePrometheusAvailable();
  const measured = host.status !== "unknown" && host.state !== "unavailable";
  const instance = host.promInstance ?? (host.ip ? `${host.ip}:9100` : "");
  // the query only makes sense with a Prometheus and a measured, addressable machine; the fixture/real API decides the content
  const { data: range } = useMetricRange(CPU_Q(instance || host.id), 1440, 1800, !!avail?.available && measured);
  const spark = range?.samples?.map((s) => s.v);
  const reason = host.status !== "online" || host.confirmed === false ? host.stateReason ?? host.unavailableReason : undefined;
  const last = host.timestamps?.lastSampleAt ?? host.lastSeenAt;
  const foot = measured
    ? [last && Date.now() - Date.parse(last) > 10 * 60_000 ? `mesure ${formatRelativeTime(last)}` : "", host.uptimeSeconds !== undefined ? `actif ${formatUptime(host.uptimeSeconds)}` : ""].filter(Boolean).join(" · ")
    : host.lastSeenAt ? `Dernière remontée : ${new Date(host.lastSeenAt).toLocaleString("fr-FR")}` : undefined;
  return (
    <ResourceCard name={host.name} subtitle={host.role} tone={deliberate(host.state) ? undefined : toneOf(host.status)} dim={!measured}
      badge={<StateBadge state={host.state} status={host.status} confirmed={host.confirmed} expected={host.expected} />}
      gauges={measured ? [{ label: "CPU", value: host.cpuPercent, tone: load(loadTone(host.cpuPercent, display)) }, { label: "RAM", value: host.ramPercent, tone: load(loadTone(host.ramPercent, display)) }, ...(host.tempC !== undefined ? [{ label: "Temp.", value: host.tempC, unit: "°C" as const }] : [])] : undefined}
      spark={spark} sparkLabel={spark && spark.length > 1 ? "CPU · 24 h" : undefined}
      reason={reason} foot={foot} onClick={onClick} />
  );
}

export function ServiceTile({ service, onClick }: { service: ServiceStatus; onClick?: () => void }) {
  const ok = service.status === "online" && service.confirmed !== false;
  const reason = !ok ? service.stateReason ?? service.unavailableReason : undefined;
  const foot = ok ? [service.ramMb !== undefined ? formatMb(service.ramMb) : "", service.uptimeSeconds !== undefined ? `actif ${formatUptime(service.uptimeSeconds)}` : ""].filter(Boolean).join(" · ") : service.lastSeenAt ? `Dernière remontée : ${new Date(service.lastSeenAt).toLocaleString("fr-FR")}` : undefined;
  return (
    <ResourceCard name={service.name} subtitle={formatCategory(service.category)} tone={deliberate(service.state) ? undefined : toneOf(service.status)} dim={service.state === "unavailable" || service.state === "stopped"}
      badge={<StateBadge state={service.state} status={service.status} confirmed={service.confirmed} expected={service.expected} />} reason={reason} foot={foot} onClick={onClick} />
  );
}
