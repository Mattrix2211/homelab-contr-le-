import { useEffect, useId, useMemo, useRef, useState } from "react";

export interface Sample { t: number; v: number }
export interface ChartSeries { key: string; label: string; samples: Sample[] }
/** "%" is drawn on a fixed 0–100 scale by the caller (`domain`); "o/s" is a throughput scaled to Kio/s, Mio/s, Gio/s. */
export type ChartUnit = "%" | "°C" | "o/s" | "";

const COLORS = ["var(--color-signal)", "#f59e0b", "#a78bfa", "#34d399", "#f472b6"];
const DASH = ["", "7 3", "2 3", "9 3 2 3", "4 2"];   // a second cue besides colour: the legend and the lines never depend on hue alone
const nf = (v: number, d = 1) => v.toLocaleString("fr-FR", { maximumFractionDigits: v >= 100 ? 0 : d });
export function fmtValue(v: number, unit: ChartUnit): string {
  if (unit === "o/s") { const a = Math.abs(v); return a >= 1024 ** 3 ? `${nf(v / 1024 ** 3)} Gio/s` : a >= 1024 ** 2 ? `${nf(v / 1024 ** 2)} Mio/s` : a >= 1024 ? `${nf(v / 1024)} Kio/s` : `${nf(v, 0)} o/s`; }
  return `${nf(v)}${unit ? ` ${unit}` : ""}`;
}
const clock = (t: number, spanS: number) => new Date(t * 1000).toLocaleString("fr-FR", spanS > 2 * 86400 ? { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" } : { hour: "2-digit", minute: "2-digit" });
const ago = (s: number) => (s < 90 ? "à l’instant" : s < 5400 ? `il y a ${Math.round(s / 60)} min` : s < 129600 ? `il y a ${Math.round(s / 3600)} h` : `il y a ${Math.round(s / 86400)} j`);

function useWidth(ref: React.RefObject<HTMLElement | null>) {
  const [w, setW] = useState(0);
  useEffect(() => { const el = ref.current; if (!el) return; const on = () => setW(Math.round(el.getBoundingClientRect().width)); on(); const ro = new ResizeObserver(on); ro.observe(el); return () => ro.disconnect(); }, [ref]);
  return w;
}

/** A readable history, one or several resources on the same scale. The drawing follows the real width (a graduation is always 11–12 px, also on a phone),
 *  has a unit on every value, a value per series on hover or touch, min / mean / max / current, and the age of the last sample. A hole in the data stays a hole. */
export function MetricChart({ samples, series, height = 240, unit = "", label = "", domain }: { samples?: Sample[]; series?: ChartSeries[]; height?: number; unit?: ChartUnit | string; label?: string; domain?: [number, number] }) {
  const uid = useId().replace(/:/g, ""); const wrap = useRef<HTMLDivElement>(null); const width = useWidth(wrap); const [hover, setHover] = useState<number | null>(null);
  const u = unit as ChartUnit;
  const list = useMemo<ChartSeries[]>(() => (series ?? [{ key: "a", label, samples: samples ?? [] }]).filter((s) => s.samples.length > 0), [series, samples, label]);
  const calc = useMemo(() => {
    const all = list.flatMap((s) => s.samples); if (all.length < 2) return null;
    const t0 = Math.min(...all.map((s) => s.t)), t1 = Math.max(...all.map((s) => s.t)); const span = Math.max(1, t1 - t0);
    const vs = all.map((s) => s.v); let lo = domain ? domain[0] : Math.min(0, ...vs), hi = domain ? domain[1] : Math.max(...vs); if (!domain) { hi = hi <= lo ? lo + 1 : hi + (hi - lo) * 0.08; }
    const steps = list.map((s) => [...s.samples.slice(1).map((x, i) => x.t - s.samples[i].t)].sort((a, b) => a - b)[Math.floor((s.samples.length - 1) / 2)] || 60); const gap = Math.max(...steps) * 3;
    const stats = list.map((s) => { const v = s.samples.map((x) => x.v); return { min: Math.min(...v), max: Math.max(...v), mean: v.reduce((a, b) => a + b, 0) / v.length, last: v[v.length - 1], lastT: s.samples[s.samples.length - 1].t }; });
    return { t0, t1, span, lo, hi, gap, stats };
  }, [list, domain]);
  if (!calc) return <div className="empty-state" style={{ height }}>Pas encore de données pour cette période.</div>;
  const W = Math.max(260, width || 800), narrow = W < 520, L = narrow ? 46 : 58, R = 10, T = 10, B = 24, iw = W - L - R, ih = height - T - B;
  const x = (t: number) => L + ((t - calc.t0) / calc.span) * iw, y = (v: number) => T + ih - ((v - calc.lo) / (calc.hi - calc.lo || 1)) * ih;
  const nY = narrow ? 3 : 4, nX = narrow ? 2 : 4;
  const yTicks = Array.from({ length: nY + 1 }, (_, i) => calc.lo + ((calc.hi - calc.lo) * i) / nY), xTicks = Array.from({ length: nX + 1 }, (_, i) => calc.t0 + (calc.span * i) / nX);
  const tick = (v: number) => (u === "%" ? `${nf(v, 0)} %` : fmtValue(v, u).replace(/\.\d+/, "").replace(",0", ""));
  const segs = (s: ChartSeries) => { const g: Sample[][] = [[]]; s.samples.forEach((p, i) => { if (i > 0 && p.t - s.samples[i - 1].t > calc.gap) g.push([]); g[g.length - 1].push(p); }); return g; };
  const path = (g: Sample[]) => g.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join(" ");
  const nearest = (s: ChartSeries, t: number) => { let b = s.samples[0], bd = Infinity; for (const p of s.samples) { const d = Math.abs(p.t - t); if (d < bd) { bd = d; b = p; } } return bd <= calc.gap ? b : null; };
  const ht = hover === null ? null : calc.t0 + hover * calc.span;
  const pick = (clientX: number, el: SVGSVGElement) => { const r = el.getBoundingClientRect(); const px = ((clientX - r.left) / r.width) * W; setHover(Math.min(1, Math.max(0, (px - L) / iw))); };
  const ageS = Math.round(Date.now() / 1000 - Math.max(...calc.stats.map((s) => s.lastT))); const old = ageS > calc.gap * 2; const multi = list.length > 1;
  return (
    <figure ref={wrap} style={{ margin: 0 }} data-testid="metric-chart">
      <svg width={W} height={height} role="img" aria-label={`${label || "Historique"} : ${list.map((s, i) => `${s.label} actuel ${fmtValue(calc.stats[i].last, u)}`).join(", ")}`}
        style={{ touchAction: "pan-y", display: "block", maxWidth: "100%" }} onPointerMove={(e) => pick(e.clientX, e.currentTarget)} onPointerDown={(e) => pick(e.clientX, e.currentTarget)} onPointerLeave={() => setHover(null)}>
        <defs><linearGradient id={`f${uid}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--color-signal)" stopOpacity="0.2" /><stop offset="100%" stopColor="var(--color-signal)" stopOpacity="0" /></linearGradient></defs>
        {yTicks.map((v, i) => <g key={i}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="var(--color-border)" strokeWidth={1} opacity={i === 0 ? 1 : 0.55} /><text x={L - 6} y={y(v) + 4} textAnchor="end" fontSize={12} fill="var(--color-text-secondary)" fontFamily="var(--font-mono)">{tick(v)}</text></g>)}
        {xTicks.map((t, i) => <text key={i} x={x(t)} y={height - 7} textAnchor={i === 0 ? "start" : i === nX ? "end" : "middle"} fontSize={12} fill="var(--color-text-secondary)" fontFamily="var(--font-mono)">{clock(t, calc.span)}</text>)}
        {!multi && segs(list[0]).filter((g) => g.length > 1).map((g, i) => <path key={`a${i}`} d={`${path(g)} L${x(g[g.length - 1].t)},${y(calc.lo)} L${x(g[0].t)},${y(calc.lo)} Z`} fill={`url(#f${uid})`} />)}
        {list.map((s, si) => segs(s).map((g, i) => g.length > 1 ? <path key={`${s.key}${i}`} d={path(g)} fill="none" stroke={COLORS[si % COLORS.length]} strokeDasharray={DASH[si % DASH.length]} strokeWidth={2} /> : <circle key={`${s.key}${i}`} cx={x(g[0].t)} cy={y(g[0].v)} r={2.5} fill={COLORS[si % COLORS.length]} />))}
        {ht !== null && <g><line x1={x(ht)} x2={x(ht)} y1={T} y2={T + ih} stroke="var(--color-text-tertiary)" strokeDasharray="3 3" />{list.map((s, si) => { const p = nearest(s, ht); return p ? <circle key={s.key} cx={x(p.t)} cy={y(p.v)} r={4} fill={COLORS[si % COLORS.length]} stroke="var(--color-background)" strokeWidth={2} /> : null; })}</g>}
      </svg>
      {multi && <ul aria-label="Légende" style={{ display: "flex", flexWrap: "wrap", gap: "4px 14px", listStyle: "none", padding: 0, margin: "6px 0 0", fontSize: 12.5 }}>
        {list.map((s, si) => <li key={s.key} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><svg width={22} height={8} aria-hidden="true"><line x1={0} x2={22} y1={4} y2={4} stroke={COLORS[si % COLORS.length]} strokeWidth={2.5} strokeDasharray={DASH[si % DASH.length]} /></svg>{s.label}<span className="mono text-tertiary">{fmtValue(calc.stats[si].last, u)}</span></li>)}
      </ul>}
      <figcaption style={{ display: "flex", flexWrap: "wrap", gap: "4px 16px", fontSize: 12.5, marginTop: 6 }} aria-live="polite">
        {ht !== null ? <strong className="mono" data-testid="chart-hover">{list.map((s) => { const p = nearest(s, ht); return p ? `${multi ? `${s.label} ` : ""}${fmtValue(p.v, u)}` : null; }).filter(Boolean).join(" · ") || "Pas de mesure"} · {new Date(ht * 1000).toLocaleString("fr-FR")}</strong> : !multi && <strong className="mono">Actuel {fmtValue(calc.stats[0].last, u)}</strong>}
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
