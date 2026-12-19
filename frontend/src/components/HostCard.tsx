import type { HostStatus } from "../api/types";
import { formatPercent, formatUptime } from "../lib/format";
import { loadTone, useDisplaySettings } from "../lib/displaySettings";
import { StateBadge } from "./StatusBadge";

export function HostCard({ host, onClick }: { host: HostStatus; onClick?: () => void }) {
  const display = useDisplaySettings();
  return (
    <div className={`card card--interactive card--status-${host.state === "stopped" || host.state === "maintenance" ? "unknown" : host.status}`} onClick={onClick}>
      <div className="host-card__header">
        <div>
          <div className="host-card__name">{host.name}</div>
          <div className="host-card__role">{host.role}</div>
        </div>
        <StateBadge state={host.state} status={host.status} confirmed={host.confirmed} expected={host.expected} />
      </div>

      {(host.status !== "online" || host.confirmed === false) && (host.stateReason ?? host.unavailableReason) ? (
        <div className="text-tertiary" style={{ fontSize: 12 }}>
          {host.stateReason ?? host.unavailableReason}
          {host.lastSeenAt && <div>Dernière remontée : {new Date(host.lastSeenAt).toLocaleString("fr-FR")}</div>}
        </div>
      ) : (
        <div className="host-card__metrics">
          <div className="metric-row">
            <span className="metric-row__label">CPU</span>
            <span className={`metric-row__value ${loadTone(host.cpuPercent, display)}`}>{formatPercent(host.cpuPercent)}</span>
          </div>
          <div className="metric-row">
            <span className="metric-row__label">RAM</span>
            <span className={`metric-row__value ${loadTone(host.ramPercent, display)}`}>{formatPercent(host.ramPercent)}</span>
          </div>
          {host.tempC !== undefined && (
            <div className="metric-row">
              <span className="metric-row__label">Temp.</span>
              <span className="metric-row__value">{Math.round(host.tempC)}°C</span>
            </div>
          )}
          <div className="metric-row">
            <span className="metric-row__label">Actif depuis</span>
            <span className="metric-row__value">{formatUptime(host.uptimeSeconds)}</span>
          </div>
        </div>
      )}
      <div className="text-tertiary mono" style={{ fontSize: 11, marginTop: 12 }}>
        {host.ip}
      </div>
    </div>
  );
}
