import { useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Modal } from "../components/Modal";
import { Gauge, MetricBar, Sparkline, type Tone } from "./data";

// Squale design system — layout (B3-02).

/** Page header: title on the left, actions (primary action, space switch, personalise) on the right. No paragraph under the title (see InfoButton). */
export function PageHeader({ title, actions }: { title: string; actions?: ReactNode }) {
  return <header className="ds-head"><h1 className="ds-head__title">{title}</h1>{actions && <div className="ds-head__actions">{actions}</div>}</header>;
}

export function Card({ title, heading, actions, children, flush, className }: { title?: ReactNode; /** raw header content (e.g. a segmented control) instead of an h2 title */ heading?: ReactNode; actions?: ReactNode; children: ReactNode; flush?: boolean; className?: string }) {
  return (
    <section className={`ds-card${flush ? " ds-card--flush" : ""}${className ? ` ${className}` : ""}`}>
      {(title || heading || actions) && <div className="ds-card__head">{heading ?? <h2 className="ds-card__title">{title}</h2>}{actions && <div className="ds-card__actions">{actions}</div>}</div>}
      {children}
    </section>
  );
}

/** Widget frame — the contract the common widget engine (B3-03) will build on: size, header actions, loading / empty / error states, density. */
export type WidgetSize = "s" | "m" | "l";
export function WidgetFrame({ title, size = "m", actions, state = "ready", empty, error, children }: { title: ReactNode; size?: WidgetSize; actions?: ReactNode; state?: "ready" | "loading" | "empty" | "error"; empty?: ReactNode; error?: ReactNode; children?: ReactNode }) {
  return (
    <section className={`ds-card ds-widget ds-widget--${size}`} aria-busy={state === "loading"}>
      <div className="ds-card__head"><h2 className="ds-card__title">{title}</h2>{actions && <div className="ds-card__actions">{actions}</div>}</div>
      {state === "loading" ? <div className="ds-skel" aria-hidden="true"><i /><i /><i /></div>
        : state === "error" ? <div role="alert" className="ds-note ds-note--crit">{error ?? "Impossible de charger ce bloc."}</div>
        : state === "empty" ? <div className="ds-note">{empty}</div>
        : children}
    </section>
  );
}

export interface ResourceGauge { label: string; value?: number | null; tone?: Tone; unit?: "%" | "°C"; detail?: string }
/** Homelab resource card: state badge, gauges (— when there is no measure), mini-graph, visible reason, footer. */
export function ResourceCard({ name, subtitle, badge, gauges, format = "bars", spark, sparkLabel, reason, foot, tone, onClick, dim }: { name: string; subtitle?: string; badge: ReactNode; gauges?: ResourceGauge[]; /** "bars" (compact cards, several metrics) or "gauges" (main indicators) */ format?: "bars" | "gauges"; spark?: number[]; sparkLabel?: string; reason?: string; foot?: ReactNode; tone?: Tone; onClick?: () => void; dim?: boolean }) {
  const body = (
    <>
      <div className="ds-res__head"><div className="ds-res__id"><strong>{name}</strong>{subtitle && <span>{subtitle}</span>}</div>{badge}</div>
      {gauges && gauges.length > 0 && (format === "gauges" ? <div className="ds-res__gauges">{gauges.map((g) => <Gauge key={g.label} {...g} />)}</div> : <div className="ds-res__bars">{gauges.map((g) => <MetricBar key={g.label} {...g} />)}</div>)}
      {spark && spark.length > 1 && <div className="ds-res__spark"><Sparkline values={spark} tone={tone} />{sparkLabel && <span>{sparkLabel}</span>}</div>}
      {reason && <div className="ds-res__reason">{reason}</div>}
      {foot && <div className="ds-res__foot">{foot}</div>}
    </>
  );
  const cls = `ds-res${tone ? ` ds-res--${tone}` : ""}${dim ? " is-dim" : ""}`;
  return onClick ? <button type="button" className={cls} onClick={onClick}>{body}</button> : <div className={cls}>{body}</div>;
}

/** Form dialog: replaces permanent forms. Full screen on phones, focus on the first field, Esc/× close, double-submit protection. */
export function FormDialog({ title, onClose, onSubmit, submitLabel = "Enregistrer", danger, disabled, children, wide }: { title: string; onClose: () => void; onSubmit: () => unknown | Promise<unknown>; submitLabel?: string; danger?: boolean; disabled?: boolean; children: ReactNode; wide?: boolean }) {
  const [busy, setBusy] = useState(false); const lock = useRef(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); if (lock.current || disabled) return;
    lock.current = true; setBusy(true);
    try { await onSubmit(); } finally { lock.current = false; setBusy(false); }
  };
  const fid = "ds-form-" + title.replace(/\W+/g, "-");
  return (
    <Modal title={title} onClose={onClose} wide={wide} actions={<>
      <button type="button" className="btn btn--ghost" onClick={onClose}>Annuler</button>
      <button type="submit" form={fid} className={`btn ${danger ? "btn--danger" : "btn--primary"}`} disabled={busy || disabled}>{busy ? "Enregistrement…" : submitLabel}</button>
    </>}>
      <form id={fid} className="ds-form" onSubmit={submit}>{children}</form>
    </Modal>
  );
}
/** Labelled field. Text inputs/selects: a real <label> (accessible name + click-to-focus). Button groups (segmented, quick dates): `group` → role=group named by the label. */
export function Field({ label, children, hint, group }: { label: string; children: ReactNode; hint?: string; group?: boolean }) {
  const id = useId();
  const head = <span className="ds-field__label" id={id}>{label}</span>;
  const tail = hint && <span className="ds-field__hint">{hint}</span>;
  return group
    ? <div className="ds-field" role="group" aria-labelledby={id}>{head}{children}{tail}</div>
    : <label className="ds-field">{head}{children}{tail}</label>;
}
