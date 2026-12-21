import { useId, useMemo, useState } from "react";

interface Sample { t: number; v: number }
const nf = (v: number, unit: string) => `${v.toLocaleString("fr-FR", { maximumFractionDigits: v >= 100 ? 0 : 1 })}${unit ? ` ${unit}` : ""}`;
const clock = (t: number, spanS: number) => new Date(t * 1000).toLocaleString("fr-FR", spanS > 2 * 86400 ? { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" } : { hour: "2-digit", minute: "2-digit" });
const ago = (s: number) => (s < 90 ? "à l’instant" : s < 5400 ? `il y a ${Math.round(s / 60)} min` : s < 129600 ? `il y a ${Math.round(s / 3600)} h` : `il y a ${Math.round(s / 86400)} j`);

/** B3-05e v2: a readable history — labelled axes with the unit, time marks, a value on hover or touch, min / mean / max / current, and the age of the last sample.
 *  Gaps (a stopped machine, a missing scrape) stay gaps: the line is cut, never joined across a hole. `domain` fixes the scale (e.g. 0–100 for a percentage). */
export function MetricChart({ samples, height = 240, unit = "", label = "", domain }: { samples: Sample[]; height?: number; unit?: string; label?: string; domain?: [number, number] }) {
  const uid = useId().replace(/:/g, ""); const [hover, setHover] = useState<number | null>(null);
  const calc = useMemo(() => {
    if (samples.length < 2) return null;
    const vs = samples.map((s) => s.v), t0 = samples[0].t, t1 = samples[samples.length - 1].t, span = Math.max(1, t1 - t0);
    const step = [...samples.slice(1).map((s, i) => s.t - samples[i].t)].sort((a, b) => a - b)[Math.floor((samples.length - 1) / 2)] || 60;
    const lo = domain ? domain[0] : Math.min(...vs), hi = domain ? domain[1] : Math.max(...vs); const pad = domain ? 0 : (hi - lo || 1) * 0.1;
    return { vs, t0, t1, span, gap: step * 3, lo: domain ? lo : lo - pad, hi: domain ? hi : hi + pad, min: Math.min(...vs), max: Math.max(...vs), mean: vs.reduce((a, b) => a + b, 0) / vs.length, last: vs[vs.length - 1] };
  }, [samples, domain]);
  if (!calc) return <div className="empty-state" style={{ height }}>Pas encore de données pour cette période.</div>;
  const W = 800, L = 46, R = 12, T = 10, B = 26, iw = W - L - R, ih = height - T - B;
  const x = (t: number) => L + ((t - calc.t0) / calc.span) * iw, y = (v: number) => T + ih - ((v - calc.lo) / (calc.hi - calc.lo || 1)) * ih;
  const yTicks = [0, 1, 2, 3, 4].map((i) => calc.lo + ((calc.hi - calc.lo) * i) / 4), xTicks = [0, 1, 2, 3, 4].map((i) => calc.t0 + (calc.span * i) / 4);
  const segs: Sample[][] = [[]]; samples.forEach((s, i) => { if (i > 0 && s.t - samples[i - 1].t > calc.gap) segs.push([]); segs[segs.length - 1].push(s); });
  const line = (seg: Sample[]) => seg.map((s, i) => `${i ? "L" : "M"}${x(s.t).toFixed(1)},${y(s.v).toFixed(1)}`).join(" ");
  const hs = hover === null ? null : samples[hover]; const ageS = Math.round(Date.now() / 1000 - calc.t1);
  const pick = (clientX: number, el: SVGSVGElement) => { const r = el.getBoundingClientRect(), px = ((clientX - r.left) / r.width) * W; const t = calc.t0 + ((px - L) / iw) * calc.span; let b = 0, bd = Infinity; samples.forEach((s, i) => { const d = Math.abs(s.t - t); if (d < bd) { bd = d; b = i; } }); setHover(b); };
  return (
    <figure style={{ margin: 0 }} data-testid="metric-chart">
      <svg viewBox={`0 0 ${W} ${height}`} width="100%" height={height} role="img" aria-label={`${label || "Historique"} : actuel ${nf(calc.last, unit)}, minimum ${nf(calc.min, unit)}, maximum ${nf(calc.max, unit)}`}
        style={{ touchAction: "pan-y", display: "block" }} onPointerMove={(e) => pick(e.clientX, e.currentTarget)} onPointerDown={(e) => pick(e.clientX, e.currentTarget)} onPointerLeave={() => setHover(null)}>
        <defs><linearGradient id={`f${uid}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--color-signal)" stopOpacity="0.22" /><stop offset="100%" stopColor="var(--color-signal)" stopOpacity="0" /></linearGradient></defs>
        {yTicks.map((v, i) => <g key={i}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="var(--color-border)" strokeWidth={1} opacity={i === 0 ? 1 : 0.55} /><text x={L - 6} y={y(v) + 4} textAnchor="end" fontSize={11} fill="var(--color-text-tertiary)" fontFamily="var(--font-mono)">{nf(v, "").replace(/\s/g, "")}{unit === "%" ? " %" : ""}</text></g>)}
        {xTicks.map((t, i) => <text key={i} x={x(t)} y={height - 8} textAnchor={i === 0 ? "start" : i === 4 ? "end" : "middle"} fontSize={11} fill="var(--color-text-tertiary)" fontFamily="var(--font-mono)">{clock(t, calc.span)}</text>)}
        {segs.filter((g) => g.length > 1).map((g, i) => <path key={`a${i}`} d={`${line(g)} L${x(g[g.length - 1].t)},${y(calc.lo)} L${x(g[0].t)},${y(calc.lo)} Z`} fill={`url(#f${uid})`} />)}
        {segs.map((g, i) => g.length > 1 ? <path key={i} d={line(g)} fill="none" stroke="var(--color-signal)" strokeWidth={2} /> : <circle key={i} cx={x(g[0].t)} cy={y(g[0].v)} r={2.5} fill="var(--color-signal)" />)}
        {hs && <g><line x1={x(hs.t)} x2={x(hs.t)} y1={T} y2={T + ih} stroke="var(--color-text-tertiary)" strokeDasharray="3 3" /><circle cx={x(hs.t)} cy={y(hs.v)} r={4} fill="var(--color-signal)" stroke="var(--color-bg)" strokeWidth={2} /></g>}
      </svg>
      <figcaption style={{ display: "flex", flexWrap: "wrap", gap: "4px 16px", fontSize: 12.5, marginTop: 6 }} aria-live="polite">
        {hs ? <strong className="mono" data-testid="chart-hover">{nf(hs.v, unit)} · {new Date(hs.t * 1000).toLocaleString("fr-FR")}</strong> : <strong className="mono">Actuel {nf(calc.last, unit)}</strong>}
        <span className="text-tertiary mono">min {nf(calc.min, unit)} · moy. {nf(calc.mean, unit)} · max {nf(calc.max, unit)}</span>
        <span className={ageS > calc.gap * 2 ? "" : "text-tertiary"} style={ageS > calc.gap * 2 ? { color: "var(--color-warning, #d97706)" } : undefined}>Dernière mesure {ago(ageS)}{ageS > calc.gap * 2 ? " : données anciennes" : ""}</span>
      </figcaption>
    </figure>
  );
}
