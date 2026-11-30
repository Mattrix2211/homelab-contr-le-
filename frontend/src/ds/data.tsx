import type { ReactNode } from "react";

// Squale design system — data display (B3-02): KPI, gauge, progress bar, sparkline, timeline. All colours come from tokens (tone → CSS variable).
export type Tone = "ok" | "warn" | "crit" | "muted" | "accent";

export function Kpi({ label, value, sub, tone, trend, hint, spark }: { label: string; value: ReactNode; sub?: ReactNode; tone?: Tone; trend?: { text: string; tone?: Tone }; hint?: ReactNode; spark?: number[] }) {
  return (
    <div className="ds-kpi">
      <div className="ds-kpi__label">{label}{hint}</div>
      <div className={`ds-kpi__value${tone ? ` tone-${tone}` : ""}`}>{value}</div>
      {(sub || trend) && <div className="ds-kpi__sub">{sub}{trend && <span className={`ds-kpi__trend tone-${trend.tone ?? "muted"}`}>{trend.text}</span>}</div>}
      {spark && spark.length > 1 && <Sparkline values={spark} tone={tone} height={26} />}
    </div>
  );
}
export const KpiGrid = ({ children, cols, compact }: { children: ReactNode; cols?: 2 | 3 | 4; compact?: boolean }) => <div className={`ds-kpis${cols ? ` ds-kpis--${cols}` : ""}${compact ? " ds-kpis--compact" : ""}`}>{children}</div>;

/** Ring gauge for a main indicator. `value` undefined = no measure: shows "—", never 0. The unit is always shown (a temperature is never a percentage). */
export function Gauge({ value, label, tone, size = 64, unit = "%", max = 100 }: { value?: number | null; label: string; tone?: Tone; size?: number; unit?: "%" | "°C"; max?: number }) {
  const has = typeof value === "number" && Number.isFinite(value); const v = has ? Math.max(0, Math.min(max, value!)) : 0;
  const r = 26; const c = 2 * Math.PI * r;
  const text = has ? `${Math.round(value!)}` : "—";
  return (
    <div className="ds-gauge" style={{ width: size }} role="img" aria-label={has ? `${label} ${Math.round(value!)} ${unit === "%" ? "pour cent" : "degrés Celsius"}` : `${label} : non disponible`}>
      <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden="true">
        <circle cx="32" cy="32" r={r} className="ds-gauge__track" />
        {has && <circle cx="32" cy="32" r={r} className={`ds-gauge__bar tone-${tone ?? "accent"}`} strokeDasharray={`${(c * v) / max} ${c}`} transform="rotate(-90 32 32)" />}
        <text x="32" y={has ? 33 : 36} textAnchor="middle" className="ds-gauge__num">{text}</text>
        {has && <text x="32" y="45" textAnchor="middle" className="ds-gauge__unit">{unit}</text>}
      </svg>
      <span>{label}</span>
    </div>
  );
}

/** Horizontal metric bar for compact cards holding several metrics: label · bar · value with its unit (and capacity when known). No measure → "—" and an empty track. */
export function MetricBar({ label, value, unit = "%", max = 100, tone, detail }: { label: string; value?: number | null; unit?: "%" | "°C"; max?: number; tone?: Tone; detail?: string }) {
  const has = typeof value === "number" && Number.isFinite(value);
  const pct = has ? Math.max(0, Math.min(100, (value! / max) * 100)) : 0;
  return (
    <div className="ds-mbar" role="group" aria-label={has ? `${label} ${Math.round(value!)} ${unit}${detail ? `, ${detail}` : ""}` : `${label} : non disponible`}>
      <span className="ds-mbar__label">{label}</span>
      <span className="ds-progress" aria-hidden="true"><span className={`tone-bg-${tone ?? "accent"}`} style={{ width: `${pct}%` }} /></span>
      <span className="ds-mbar__value">{has ? <>{Math.round(value!)}<small>{unit === "%" ? " %" : " °C"}</small></> : "—"}{detail && <small className="ds-mbar__detail"> · {detail}</small>}</span>
    </div>
  );
}

export function ProgressBar({ value, max = 100, tone, label }: { value: number; max?: number; tone?: Tone; label: string }) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return <div className="ds-progress" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.round(value)}><span className={`tone-bg-${tone ?? "accent"}`} style={{ width: `${pct}%` }} /></div>;
}

export function Sparkline({ values, tone, height = 32 }: { values: number[]; tone?: Tone; height?: number }) {
  if (values.length < 2) return null;
  const min = Math.min(...values); const max = Math.max(...values); const span = max - min || 1;
  const pts = values.map((v, i) => `${((i / (values.length - 1)) * 100).toFixed(2)},${(height - 3 - ((v - min) / span) * (height - 6)).toFixed(2)}`);
  return (
    <svg className={`ds-spark tone-${tone ?? "accent"}`} viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" width="100%" height={height} aria-hidden="true">
      <polyline points={`0,${height} ${pts.join(" ")} 100,${height}`} className="ds-spark__area" />
      <polyline points={pts.join(" ")} className="ds-spark__line" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export interface TimelineItem { id: string; tone: Tone; title: ReactNode; meta?: ReactNode; when: string }
export function Timeline({ items }: { items: TimelineItem[] }) {
  return (
    <ol className="ds-timeline">
      {items.map((it) => (
        <li key={it.id}><span className={`ds-timeline__dot tone-bg-${it.tone}`} aria-hidden="true" /><div><div className="ds-timeline__title">{it.title}</div>{it.meta && <div className="ds-timeline__meta">{it.meta}</div>}</div><time className="ds-timeline__when">{it.when}</time></li>
      ))}
    </ol>
  );
}
