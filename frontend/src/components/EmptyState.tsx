import type { ReactNode } from "react";
import { InfoButton } from "./InfoButton";

// Shared states (Master Design System): same shape everywhere for "nothing here", "loading" and "failed".
/** `help`: the setup procedure (which setting, which variable) lives behind an ⓘ — it never sits on the page as a permanent paragraph. */
export function EmptyState({ title, description, action, help }: { title: string; description?: string; action?: ReactNode; help?: string }) {
  return (
    <div className="empty-state">
      <div style={{ fontFamily: "var(--font-display)", fontWeight: 600, color: "var(--color-text-secondary)" }}>{title}{help && <InfoButton title="Comment l’activer">{help}</InfoButton>}</div>
      {description && <div style={{ fontSize: 12.5 }}>{description}</div>}
      {action && <div style={{ marginTop: 8 }}>{action}</div>}
    </div>
  );
}

/** Placeholder with the final structure while data loads (avoids layout jumps). */
export function Skeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="skeleton" role="status" aria-label="Chargement" aria-busy="true">
      {Array.from({ length: rows }, (_, i) => <div key={i} className="skeleton__row" style={{ width: `${88 - ((i * 13) % 30)}%` }} />)}
    </div>
  );
}

/** Failure of one block (never the whole page): says what happened and offers the way out. */
export function ErrorState({ title = "Connexion indisponible", onRetry, action }: { title?: string; onRetry?: () => void; action?: ReactNode }) {
  return (
    <div className="empty-state" role="alert">
      <div style={{ fontFamily: "var(--font-display)", fontWeight: 600, color: "var(--color-red)" }}>{title}</div>
      <div style={{ marginTop: 8, display: "flex", gap: 8, justifyContent: "center" }}>
        {onRetry && <button className="btn btn--sm" onClick={onRetry}>Réessayer</button>}
        {action}
      </div>
    </div>
  );
}
