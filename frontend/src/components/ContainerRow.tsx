import type { ContainerInfo } from "../api/types";
import { formatImage, formatMb, formatPercent, formatUptime } from "../lib/format";
import { StatusBadge } from "./StatusBadge";
import { ActionButton } from "./ActionButton";
import { useContainerAction } from "../api/hooks";

export function ContainerRow({
  container,
  onOpen,
  hasUpdate,
}: {
  container: ContainerInfo;
  onOpen: () => void;
  hasUpdate?: boolean;
}) {
  const mutation = useContainerAction();
  // The server decides (snapshot.guard): protected resource, or conservative mode while Squale cannot tell what it is. Never decided in the browser.
  const guard = container.guard;
  const running = container.state === "running";

  return (
    <div className="row">
      <div className="row__primary" onClick={onOpen} style={{ cursor: "pointer" }}>
        {container.name}
        {hasUpdate && (
          <span className="status-badge status-badge--warning" style={{ marginLeft: 8 }}>
            <span className="status-badge__dot" />
            Mise à jour
          </span>
        )}
        <div className="row__secondary mono">{formatImage(container.image)}</div>
        {container.replacedBy && <div className="row__secondary" data-testid="replaced-by">Ancienne instance, remplacée par {container.replacedBy} · ni panne ni arrêt volontaire</div>}
        {guard && <div className="row__secondary" data-testid="guard-reason">{guard.kind === "protected" ? guard.reason : "Arrêt et redémarrage indisponibles : Squale n’est pas encore sûr de ne pas s’interrompre lui-même (voir Administration › Protections)."}</div>}
      </div>
      <div style={{ width: 110 }}>
        <StatusBadge status={container.status} />
      </div>
      <div className="mono row__secondary" style={{ width: 70 }}>
        {formatPercent(container.cpuPercent)}
      </div>
      <div className="mono row__secondary" style={{ width: 90 }}>
        {formatMb(container.ramMb)}
      </div>
      <div className="mono row__secondary" style={{ width: 90 }}>
        {formatUptime(container.uptimeSeconds)}
      </div>
      <div style={{ display: "flex", gap: 6 }}>
        {guard && (
          <span className="status-badge status-badge--neutral" title={guard.reason} aria-label={`${guard.kind === "protected" ? "Protégé" : "Arrêt non proposé"} : ${guard.reason}`}><span className="status-badge__dot" />{guard.kind === "protected" ? "Protégé" : "Arrêt non proposé"}</span>
        )}
        {running ? (guard ? null : (
          <>
            <ActionButton
              label="Redémarrer"
              level={2}
              confirmBody={`${container.name} sera temporairement indisponible.`}
              onRun={() => mutation.mutateAsync({ id: container.id, action: "restart" })}
            />
            <ActionButton
              label="Arrêter"
              level={2}
              confirmBody={`${container.name} ne répondra plus.`}
              onRun={() => mutation.mutateAsync({ id: container.id, action: "stop" })}
            />
          </>
        )) : (
          <ActionButton
            label="Démarrer"
            level={1}
            onRun={() => mutation.mutateAsync({ id: container.id, action: "start" })}
          />
        )}
      </div>
    </div>
  );
}
