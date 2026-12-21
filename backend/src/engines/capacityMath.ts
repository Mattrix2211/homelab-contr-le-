// Capacity forecasting maths — pure, no I/O. An ordinary least-squares fit with an honest uncertainty band.
// A forecast is NEVER a certainty: it is only produced with enough history, it carries a range (95 % band on the slope),
// a confidence level, and it says "stable" / "insufficient history" / "unreliable" instead of inventing a date.
import type { RangeSample } from "../integrations/prometheus.js";

export interface Fit { n: number; slopePerDay: number; intercept: number; r2: number; slopeStdErrPerDay: number; spanDays: number; last: number }

export function linearFit(samples: RangeSample[]): Fit | null {
  const pts = samples.filter((s) => Number.isFinite(s.v));
  if (pts.length < 3) return null;
  const t0 = pts[0].t, n = pts.length;
  const xs = pts.map((p) => (p.t - t0) / 86400), ys = pts.map((p) => p.v);
  const mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n;
  let sxx = 0, sxy = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxx += (xs[i] - mx) ** 2; sxy += (xs[i] - mx) * (ys[i] - my); syy += (ys[i] - my) ** 2; }
  if (sxx === 0) return null;
  const slope = sxy / sxx, intercept = my - slope * mx;
  const sse = ys.reduce((a, y, i) => a + (y - (intercept + slope * xs[i])) ** 2, 0);
  const r2 = syy === 0 ? 0 : Math.max(0, 1 - sse / syy);
  const se = n > 2 ? Math.sqrt(sse / (n - 2) / sxx) : Infinity;
  return { n, slopePerDay: slope, intercept, r2, slopeStdErrPerDay: se, spanDays: xs[n - 1], last: ys[n - 1] };
}

export type ForecastKind = "insufficient_history" | "stable" | "shrinking" | "growing" | "unreliable" | "rotating" | "unavailable";
export type Confidence = "faible" | "moyenne" | "correcte";
export interface Forecast {
  kind: ForecastKind;
  historyDays: number; points: number;
  /** growth in percentage points of capacity per day (positive = filling) */
  slopePerDay: number | null;
  daysToFull: number | null;
  /** optimistic / pessimistic bounds (95 % band on the slope) */
  daysToFullRange: [number | null, number | null] | null;
  confidence: Confidence | null;
  r2: number | null;
  note: string;
}

export interface ForecastOptions { minHistoryDays: number; minPoints: number; stableSlopePerDay: number; ceiling: number }
export const DEFAULT_FORECAST: ForecastOptions = { minHistoryDays: 7, minPoints: 48, stableSlopePerDay: 0.05, ceiling: 100 };

/** A forecast that cannot be computed seriously (no live measure, voluntary stop, unreadable source): never a date, always a reason. */
export function unavailableForecast(note: string): Forecast {
  return { kind: "unavailable", historyDays: 0, points: 0, slopePerDay: null, daysToFull: null, daysToFullRange: null, confidence: null, r2: null, note };
}

export interface Release { at: number; points: number }
/** Releases of space: the usage falls by at least `minDropPoints` points within `windowSamples` samples (a deletion, a log rotation, a retention sweep).
 *  Adjacent falls belong to the same release. */
export function findReleases(samples: RangeSample[], minDropPoints = 2, windowSamples = 6): Release[] {
  const out: Release[] = [];
  for (let i = 1; i < samples.length; i++) {
    let peak = samples[i].v; for (let k = Math.max(0, i - windowSamples); k < i; k++) peak = Math.max(peak, samples[k].v);
    const drop = peak - samples[i].v;
    if (drop >= minDropPoints) {
      const last = out[out.length - 1];
      if (last && samples[i].t - last.at <= windowSamples * 3600) { last.points = Math.max(last.points, drop); last.at = samples[i].t; } else out.push({ at: samples[i].t, points: drop });
    }
  }
  return out;
}

/** Forecast that knows a disk is not a monotonic quantity: a recurring retention (many releases) has NO linear forecast, a single large release or a capacity change
 *  restarts the history after it. `capacityChangedAt` is the last time the filesystem size changed (seconds), when known. */
export function forecastDisk(samples: RangeSample[], opt: ForecastOptions, capacityChangedAt: number | null = null): Forecast & { releases: number; restartedAfter: number | null } {
  const rel = findReleases(samples);
  const spanDays = samples.length > 1 ? (samples[samples.length - 1].t - samples[0].t) / 86400 : 0;
  if (rel.length >= 3 && rel.length / Math.max(1, spanDays) >= 0.1) {
    const vs = samples.map((s) => s.v), lo = Math.min(...vs), hi = Math.max(...vs);
    return { kind: "rotating", historyDays: Math.round(spanDays * 10) / 10, points: samples.length, slopePerDay: null, daysToFull: null, daysToFullRange: null, confidence: null, r2: null,
      note: `Rotation ou rétention détectée : ${rel.length} libérations d’espace en ${Math.round(spanDays)} j, l’occupation oscille entre ${Math.round(lo)} % et ${Math.round(hi)} %. Aucune saturation n’est annoncée tant que cette politique tient ; une alerte reste possible sur le seuil d’occupation.`, releases: rel.length, restartedAfter: null };
  }
  const cuts = [...rel.map((r) => r.at), ...(capacityChangedAt ? [capacityChangedAt] : [])].sort((a, b) => a - b);
  const cutAt = cuts.length ? cuts[cuts.length - 1] : null;
  const seg = cutAt ? samples.filter((s) => s.t >= cutAt) : samples;
  const f = forecastFill(seg, opt);
  if (cutAt && f.kind === "insufficient_history") f.note = `Une libération d’espace ou un changement de capacité a été détecté il y a ${Math.max(0, Math.round((samples[samples.length - 1].t - cutAt) / 86400))} j : la prévision repart de zéro (${f.note.replace(/^Historique insuffisant : /, "")})`;
  return { ...f, releases: rel.length, restartedAfter: cutAt };
}

/** `samples` are usage percentages (0-100) of a finite capacity. */
export function forecastFill(samples: RangeSample[], opt: ForecastOptions = DEFAULT_FORECAST): Forecast {
  const fit = linearFit(samples);
  const spanDays = samples.length > 1 ? (samples[samples.length - 1].t - samples[0].t) / 86400 : 0;
  const base = { historyDays: Math.round(spanDays * 10) / 10, points: samples.length };
  if (!fit || spanDays < opt.minHistoryDays || samples.length < opt.minPoints) {
    return { kind: "insufficient_history", ...base, slopePerDay: null, daysToFull: null, daysToFullRange: null, confidence: null, r2: null, note: `Historique insuffisant : il faut au moins ${opt.minHistoryDays} jours de mesures (${base.historyDays} j disponibles). Aucune date n’est estimée.` };
  }
  const r2 = Math.round(fit.r2 * 100) / 100;
  const s = fit.slopePerDay;
  if (Math.abs(s) < opt.stableSlopePerDay) return { kind: "stable", ...base, slopePerDay: round(s), daysToFull: null, daysToFullRange: null, confidence: null, r2, note: "Occupation stable sur la période : aucune saturation prévisible." };
  if (s < 0) return { kind: "shrinking", ...base, slopePerDay: round(s), daysToFull: null, daysToFullRange: null, confidence: null, r2, note: "L’occupation diminue sur la période." };
  const confidence: Confidence = fit.r2 >= 0.8 && spanDays >= 14 ? "correcte" : fit.r2 >= 0.5 ? "moyenne" : "faible";
  const remaining = opt.ceiling - fit.last;
  const days = (rate: number) => (rate > 0 ? Math.max(0, remaining / rate) : null);
  const d0 = days(s);
  // a near-perfect fit would give a one-day band: a linear extrapolation is also exposed to a change of usage, so the band never gets narrower than ±15 %
  const wide = (v: number | null, f: number) => (v === null || d0 === null ? v : f < 1 ? Math.min(v, d0 * f) : Math.max(v, d0 * f));
  const hi = wide(days(s - 1.96 * fit.slopeStdErrPerDay), 1.15), lo = wide(days(s + 1.96 * fit.slopeStdErrPerDay), 0.85);
  if (confidence === "faible") return { kind: "unreliable", ...base, slopePerDay: round(s), daysToFull: null, daysToFullRange: null, confidence, r2, note: "La croissance n’est pas assez régulière (R² faible) pour estimer une date de saturation : tendance seulement." };
  return { kind: "growing", ...base, slopePerDay: round(s), daysToFull: round1(days(s)), daysToFullRange: [round1(lo), round1(hi)], confidence, r2, note: `Estimation par tendance linéaire sur ${base.historyDays} j ; une évolution de l’usage (nettoyage, nouvelle charge) la change aussitôt. Ce n’est pas une certitude.` };
}
const round = (v: number) => Math.round(v * 1000) / 1000;
const round1 = (v: number | null) => (v === null ? null : Math.round(v * 10) / 10);

/** Evolution of the average consumption: the last `recentDays` against the `priorDays` before them. */
export function consumptionTrend(samples: RangeSample[], recentDays = 7, priorDays = 7) {
  if (samples.length === 0) return null;
  const end = samples[samples.length - 1].t, cut = end - recentDays * 86400, from = cut - priorDays * 86400;
  const recent = samples.filter((s) => s.t > cut).map((s) => s.v), prior = samples.filter((s) => s.t > from && s.t <= cut).map((s) => s.v);
  if (recent.length < 24 || prior.length < 24) return null;
  const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
  const sd = (a: number[]) => { const m = avg(a); return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / a.length); };
  const r = avg(recent), p = avg(prior), spread = Math.max(sd(prior), 1);
  const delta = r - p;
  // abnormal = the move exceeds both 10 points and two prior standard deviations of the hourly series' mean error
  const abnormal = Math.abs(delta) >= 10 && Math.abs(delta) > 2 * spread / Math.sqrt(prior.length / 24);
  return { recentAvg: Math.round(r * 10) / 10, priorAvg: Math.round(p * 10) / 10, delta: Math.round(delta * 10) / 10, abnormal };
}
