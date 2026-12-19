import type { ServiceStatus } from "../api/types";
import { cpuCoresHint, formatCategory, formatMb, formatPercent, formatUptime } from "../lib/format";
import { StateBadge } from "./StatusBadge";

export function ServiceCard({ service, onClick }: { service: ServiceStatus; onClick?: () => void }) {
  return (
    <div className={`card card--interactive card--status-${service.state === "stopped" || service.state === "maintenance" ? "unknown" : service.status}`} onClick={onClick}>
      <div className="host-card__header">
        <div>
          <div className="host-card__name">{service.name}</div>
          <div className="host-card__role">{formatCategory(service.category)}</div>
        </div>
        <StateBadge state={service.state} status={service.status} confirmed={service.confirmed} expected={service.expected} />
      </div>

      {(service.status !== "online" || service.confirmed === false) && (service.stateReason ?? service.unavailableReason) ? (
        <div className="text-tertiary" style={{ fontSize: 12 }}>
          {service.stateReason ?? service.unavailableReason}
          {service.lastSeenAt && <div>Dernière remontée : {new Date(service.lastSeenAt).toLocaleString("fr-FR")}</div>}
        </div>
      ) : (
        <div className="host-card__metrics">
          <div className="metric-row">
            <span className="metric-row__label">CPU</span>
            <span className="metric-row__value" title="CPU Docker : 100 % = un cœur complet">
              {formatPercent(service.cpuPercent)}
              {cpuCoresHint(service.cpuPercent) && <span className="metric-row__hint">{cpuCoresHint(service.cpuPercent)}</span>}
            </span>
          </div>
          <div className="metric-row">
            <span className="metric-row__label">RAM</span>
            <span className="metric-row__value">{formatMb(service.ramMb)}</span>
          </div>
          <div className="metric-row">
            <span className="metric-row__label">Actif depuis</span>
            <span className="metric-row__value">{formatUptime(service.uptimeSeconds)}</span>
          </div>
        </div>
      )}
    </div>
  );
}
