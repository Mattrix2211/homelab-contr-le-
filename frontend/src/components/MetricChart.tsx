import { useMemo } from "react";
import { buildRows } from "../lib/chartRows";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

// B3-05e v3: the drawing is Recharts (MIT, already shipped for Finance, Assets and Energy) — no second home-made chart engine. What stays specific to Squale:
// real samples only (a hole stays a hole), units on every value, min / mean / max / current, the age of the last sample, and a legend that never relies on colour alone.
export type { Sample, ChartSeries } from "../lib/chartRows";
import type { Sample, ChartSeries } from "../lib/chartRows";
/** "%" is drawn on a fixed 0–100 scale by the caller (`domain`); "o/s" is a throughput scaled to Kio/s, Mio/s, Gio/s. */
export type ChartUnit = "%" | "°C" | "o/s" | "";

const COLORS = ["var(--color-signal)", "#f59e0b", "#a78bfa", "#34d399", "#f472b6"];
const DASH = ["", "7 3", "2 3", "9 3 2 3", "4 2"];
const nf = (v: number, d = 1) => v.toLocaleString("fr-FR", { maximumFractionDigits: v >= 100 ? 0 : d });
export function fmtValue(v: number, unit: ChartUnit): string {
  if (unit === "o/s") { const a = Math.abs(v); return a >= 1024 ** 3 ? `${nf(v / 1024 ** 3)} Gio/s` : a >= 1024 ** 2 ? `${nf(v / 1024 ** 2)} Mio/s` : a >= 1024 ? `${nf(v / 1024)} Kio/s` : `${nf(v, 0)} o/s`; }
  return `${nf(v)}${unit ? ` ${unit}` : ""}`;
}
const clock = (t: number, spanS: number) => new Date(t * 1000).toLocaleString("fr-FR", spanS > 2 * 86400 ? { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" } : { hour: "2-digit", minute: "2-digit" });
const ago = (s: number) => (s < 90 ? "à l’instant" : s < 5400 ? `il y a ${Math.round(s / 60)} min` : s < 129600 ? `il y a ${Math.round(s / 3600)} h` : `il y a ${Math.round(s / 86400)} j`);
const TICK = { fontSize: 12, fill: "var(--color-text-secondary)", fontFamily: "var(--font-mono)" };

export function MetricChart({ samples, series, height = 240, unit = "", label = "", domain }: { samples?: Sample[]; series?: ChartSeries[]; height?: number; unit?: ChartUnit | string; label?: string; domain?: [number, number] }) {
  const u = unit as ChartUnit;
  const list = useMemo<ChartSeries[]>(() => (series ?? [{ key: "a", label, samples: samples ?? [] }]).filter((s) => s.samples.length > 0), [series, samples, label]);
  const calc = useMemo(() => {
    const all = list.flatMap((s) => s.samples); if (all.length < 2) return null;
    const t0 = Math.min(...all.map((s) => s.t)), t1 = Math.max(...all.map((s) => s.t)); const vs = all.map((s) => s.v);
    let lo = domain ? domain[0] : Math.min(0, ...vs), hi = domain ? domain[1] : Math.max(...vs); if (!domain) hi = hi <= lo ? lo + 1 : hi + (hi - lo) * 0.08;
    const steps = list.map((s) => [...s.samples.slice(1).map((x, i) => x.t - s.samples[i].t)].sort((a, b) => a - b)[Math.floor((s.samples.length - 1) / 2)] || 60); const gap = Math.max(...steps) * 3;
    const stats = list.map((s) => { const v = s.samples.map((x) => x.v); return { min: Math.min(...v), max: Math.max(...v), mean: v.reduce((a, b) => a + b, 0) / v.length, last: v[v.length - 1], lastT: s.samples[s.samples.length - 1].t }; });
    return { t0, t1, span: Math.max(1, t1 - t0), lo, hi, gap, stats, rows: buildRows(list, gap) };
  }, [list, domain]);
  if (!calc) return <div className="empty-state" style={{ height }}>Pas encore de données pour cette période.</div>;
  const multi = list.length > 1; const narrow = typeof window !== "undefined" && window.innerWidth < 520;
  const yTicks = Array.from({ length: (narrow ? 3 : 4) + 1 }, (_, i) => calc.lo + ((calc.hi - calc.lo) * i) / (narrow ? 3 : 4));
  const xTicks = Array.from({ length: (narrow ? 2 : 4) + 1 }, (_, i) => calc.t0 + (calc.span * i) / (narrow ? 2 : 4));
  const tick = (v: number) => (u === "%" ? `${nf(v, 0)} %` : fmtValue(v, u).replace(/\.\d+/, "").replace(",0", ""));
  const nearest = (s: ChartSeries, t: number) => { let b: Sample | null = null, bd = Infinity; for (const p of s.samples) { const d = Math.abs(p.t - t); if (d < bd) { bd = d; b = p; } } return b && bd <= calc.gap ? b : null; };
  const ageS = Math.round(Date.now() / 1000 - Math.max(...calc.stats.map((s) => s.lastT))); const old = ageS > calc.gap * 2;
  return (
    <figure style={{ margin: 0 }} data-testid="metric-chart">
      <div role="img" aria-label={`${label || "Historique"} : ${list.map((s, i) => `${s.label} actuel ${fmtValue(calc.stats[i].last, u)}`).join(", ")}`} style={{ width: "100%", height, touchAction: "pan-y" }}>
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={calc.rows} margin={{ top: 8, right: 10, bottom: 0, left: 0 }}>
            <CartesianGrid stroke="var(--color-border)" strokeOpacity={0.6} vertical={false} />
            <XAxis dataKey="t" type="number" scale="time" domain={[calc.t0, calc.t1]} ticks={xTicks} tickFormatter={(t: number) => clock(t, calc.span)} tick={TICK} stroke="var(--color-border)" interval={0} />
            <YAxis type="number" domain={[calc.lo, calc.hi]} ticks={yTicks} tickFormatter={tick} tick={TICK} width={narrow ? 48 : 60} stroke="var(--color-border)" />
            <Tooltip isAnimationActive={false} cursor={{ stroke: "var(--color-text-tertiary)", strokeDasharray: "3 3" }}
              content={({ label: t, active }) => {
                if (!active || typeof t !== "number") return null;
                const parts = list.map((s) => { const p = nearest(s, t); return p ? `${multi ? `${s.label} ` : ""}${fmtValue(p.v, u)}` : null; }).filter(Boolean);
                return <div className="mono" data-testid="chart-hover" style={{ background: "var(--color-surface)", border: "1px solid var(--color-border)", borderRadius: 8, padding: "6px 10px", fontSize: 12.5 }}><strong>{parts.join(" · ") || "Pas de mesure"}</strong><div className="text-tertiary">{new Date(t * 1000).toLocaleString("fr-FR")}</div></div>;
              }} />
            {list.map((s, i) => <Area key={s.key} dataKey={s.key} type="linear" connectNulls={false} dot={false} isAnimationActive={false} stroke={COLORS[i % COLORS.length]} strokeWidth={2} strokeDasharray={DASH[i % DASH.length]}
              fill={COLORS[i % COLORS.length]} fillOpacity={multi ? 0 : 0.16} activeDot={{ r: 4 }} />)}
          </AreaChart>
        </ResponsiveContainer>
      </div>
      {multi && <ul aria-label="Légende" style={{ display: "flex", flexWrap: "wrap", gap: "4px 14px", listStyle: "none", padding: 0, margin: "6px 0 0", fontSize: 12.5 }}>
        {list.map((s, si) => <li key={s.key} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><svg width={22} height={8} aria-hidden="true"><line x1={0} x2={22} y1={4} y2={4} stroke={COLORS[si % COLORS.length]} strokeWidth={2.5} strokeDasharray={DASH[si % DASH.length]} /></svg>{s.label}<span className="mono text-tertiary">{fmtValue(calc.stats[si].last, u)}</span></li>)}
      </ul>}
      <figcaption style={{ display: "flex", flexWrap: "wrap", gap: "4px 16px", fontSize: 12.5, marginTop: 6 }}>
        {!multi && <strong className="mono">Actuel {fmtValue(calc.stats[0].last, u)}</strong>}
        {!multi && <span className="text-tertiary mono">min {fmtValue(calc.stats[0].min, u)} · moy. {fmtValue(calc.stats[0].mean, u)} · max {fmtValue(calc.stats[0].max, u)}</span>}
        <span style={old ? { color: "var(--color-warning, #d97706)" } : undefined} className={old ? "" : "text-tertiary"}>Dernière mesure {ago(ageS)}{old ? " : données anciennes" : ""}</span>
      </figcaption>
      {multi && (
        <table className="mono" style={{ width: "100%", fontSize: 12, borderCollapse: "collapse", marginTop: 6 }} data-testid="chart-stats">
          <caption className="sr-only">Valeurs par ressource</caption>
          <thead><tr className="text-tertiary" style={{ textAlign: "right" }}><th scope="col" style={{ textAlign: "left", fontWeight: 500 }}>Ressource</th><th scope="col" style={{ fontWeight: 500 }}>Actuel</th><th scope="col" style={{ fontWeight: 500 }}>Min</th><th scope="col" style={{ fontWeight: 500 }}>Moy.</th><th scope="col" style={{ fontWeight: 500 }}>Max</th></tr></thead>
          <tbody>{list.map((s, si) => <tr key={s.key} style={{ textAlign: "right" }}><th scope="row" style={{ textAlign: "left", fontWeight: 500 }}>{s.label}</th><td>{fmtValue(calc.stats[si].last, u)}</td><td>{fmtValue(calc.stats[si].min, u)}</td><td>{fmtValue(calc.stats[si].mean, u)}</td><td>{fmtValue(calc.stats[si].max, u)}</td></tr>)}</tbody>
        </table>
      )}
    </figure>
  );
}
