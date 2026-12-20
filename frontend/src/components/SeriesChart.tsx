import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as RPointerEvent } from "react";
import { PERIOD_LABEL, ageText, formatUnit, nearestIndex, xLabel, yRange, type Period, type Point, type Unit } from "../lib/series";

const H = 150, PL = 8, PR = 8, PT = 10, PB = 22;

/** Interactive line chart over REAL samples: no smoothing, gaps stay gaps, optional dashed overlay of the previous period, hover / keyboard read-out. */
export function SeriesChart({ label, unit, points, compare, period, stale }: { label: string; unit: Unit; points: Point[]; compare?: Point[]; period: Period; stale?: boolean }) {
  const id = useId();
  const [hover, setHover] = useState<number | null>(null);
  const ref = useRef<SVGSVGElement>(null);
  // the viewBox follows the real width (1 unit = 1 px): axis text keeps its real size in a narrow drawer as in a wide widget
  const [W, setW] = useState(560);
  useEffect(() => { const el = ref.current?.parentElement; if (!el || typeof ResizeObserver === "undefined") return; const ro = new ResizeObserver(() => setW(Math.max(220, Math.round(el.clientWidth)))); ro.observe(el); setW(Math.max(220, Math.round(el.clientWidth))); return () => ro.disconnect(); }, []);
  const geo = useMemo(() => {
    if (points.length < 2) return null;
    const [lo, hi] = yRange(points, compare, unit); const t0 = points[0].t, t1 = points[points.length - 1].t;
    const x = (t: number) => PL + ((t - t0) / (t1 - t0 || 1)) * (W - PL - PR), y = (v: number) => PT + (1 - (v - lo) / (hi - lo || 1)) * (H - PT - PB);
    // a gap larger than 4 steps is shown as a break, never bridged by a line
    const step = (t1 - t0) / (points.length - 1), cut = Math.max(step * 4, 1);
    const path = (ps: Point[]) => ps.map((p, i) => `${i === 0 || p.t - ps[i - 1].t > cut ? "M" : "L"}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join(" ");
    return { x, y, lo, hi, t0, t1, line: path(points), cmp: compare?.length ? path(compare.filter((p) => p.t >= t0 && p.t <= t1)) : "" };
  }, [points, compare, unit, W]);
  if (!geo) return <div className="ds-note" role="status">{points.length === 1 ? "Une seule mesure sur la période" : "Aucune donnée sur cette période"}</div>;
  const cur = hover !== null ? points[hover] : null;
  const move = (e: RPointerEvent<SVGSVGElement>) => { const r = ref.current!.getBoundingClientRect(); const t = geo.t0 + (((e.clientX - r.left) / r.width) * W - PL) / (W - PL - PR) * (geo.t1 - geo.t0); setHover(nearestIndex(points, t)); };
  const key = (e: KeyboardEvent) => { if (e.key === "ArrowLeft") setHover((h) => Math.max(0, (h ?? points.length) - 1)); else if (e.key === "ArrowRight") setHover((h) => Math.min(points.length - 1, (h ?? -1) + 1)); else if (e.key === "Escape") setHover(null); };
  const ticks = [0, 0.5, 1].map((f) => geo.lo + (geo.hi - geo.lo) * f);
  return (
    <div className="schart">
      <svg ref={ref} viewBox={`0 0 ${W} ${H}`} role="img" tabIndex={0} aria-label={`${label} : courbe sur ${period}. Flèches gauche et droite pour lire les mesures.`} aria-describedby={`${id}-r`}
        onPointerMove={move} onPointerLeave={() => setHover(null)} onKeyDown={key} onBlur={() => setHover(null)} className={`schart__svg${stale ? " is-stale" : ""}`}>
        {ticks.map((v, i) => <g key={i}><line x1={PL} x2={W - PR} y1={geo.y(v)} y2={geo.y(v)} className="schart__grid" /><text x={W - PR} y={geo.y(v) - 3} textAnchor="end" className="schart__tick">{formatUnit(v, unit)}</text></g>)}
        <text x={PL} y={H - 6} className="schart__tick">{xLabel(geo.t0, period)}</text><text x={W - PR} y={H - 6} textAnchor="end" className="schart__tick">{xLabel(geo.t1, period)}</text>
        {geo.cmp && <path d={geo.cmp} className="schart__cmp" />}
        <path d={geo.line} className="schart__line" />
        {cur && <g><line x1={geo.x(cur.t)} x2={geo.x(cur.t)} y1={PT} y2={H - PB} className="schart__cursor" /><circle cx={geo.x(cur.t)} cy={geo.y(cur.v)} r={4} className="schart__dot" /></g>}
      </svg>
      <div id={`${id}-r`} className="schart__read" aria-live="polite">{cur ? `${new Date(cur.t * 1000).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })} · ${formatUnit(cur.v, unit)}` : " "}</div>
    </div>
  );
}

const UNIT_TEXT: Record<Unit, string> = { percent: "en pourcentage", bytes: "en octets", bytesPerSec: "en octets par seconde", celsius: "en °C", load: "charge moyenne", cores: "en cœurs" };
const PERIOD_TEXT: Record<Period, string> = { "1h": "la dernière heure", "6h": "les 6 dernières heures", "24h": "les 24 dernières heures", "7d": "les 7 derniers jours", "30d": "les 30 derniers jours" };
export interface SeriesCardData { key: string; label: string; unit: Unit; points: Point[]; compare?: Point[]; stale?: boolean; ageSeconds?: number | null; stats?: { last?: number; min?: number; avg?: number; max?: number } | null }
/** A chart that always says WHAT it shows (explicit title), in which unit, over which period, and how fresh the last sample is. */
export function SeriesCard({ s, period, withStats = true }: { s: SeriesCardData; period: Period; withStats?: boolean }) {
  return (
    <div className="schart-card" role="group" aria-label={`${s.label}, ${UNIT_TEXT[s.unit]}, ${PERIOD_LABEL[period]}`}>
      <div className="schart-card__head">
        <span className="schart-card__title">{s.label}</span>
        <span className="mono schart-card__val" title="Dernière valeur mesurée">{formatUnit(s.stats?.last ?? s.points[s.points.length - 1]?.v, s.unit)}</span>
      </div>
      <div className="text-tertiary" style={{ fontSize: 11.5 }}>{`${UNIT_TEXT[s.unit][0].toUpperCase()}${UNIT_TEXT[s.unit].slice(1)} · sur ${PERIOD_TEXT[period]}`}</div>
      {withStats && s.stats && <div className="text-tertiary" style={{ fontSize: 11.5 }}>min {formatUnit(s.stats.min, s.unit)} · moy. {formatUnit(s.stats.avg, s.unit)} · max {formatUnit(s.stats.max, s.unit)}</div>}
      <SeriesChart label={s.label} unit={s.unit} points={s.points} compare={s.compare} period={period} stale={s.stale} />
      {s.ageSeconds != null && <div className={s.stale ? "schart-card__age schart-card__age--stale" : "text-tertiary schart-card__age"}>{s.stale ? `Données anciennes : dernière mesure ${ageText(s.ageSeconds)}` : `Dernière mesure ${ageText(s.ageSeconds)}`}</div>}
    </div>
  );
}
