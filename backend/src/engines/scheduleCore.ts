// V4.1 — pure maths of recurring schedules. No database, no clock: every instant is an argument. Time zones use Intl only (no dependency).
import { merge, type Interval } from "./availabilityCore.js";

export interface Schedule {
  id: number; nodeId: string; label: string; mode: "off" | "on"; kind: "weekly" | "once"; days: number[]; start: string | null; end: string | null; tz: string;
  onceFrom: string | null; onceTo: string | null; graceMinutes: number | null; enabled: boolean; suspendedUntil: string | null;
}
const DAY = 86_400_000;
export const validTz = (tz: string): boolean => { try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return true; } catch { return false; } };
// building an Intl.DateTimeFormat costs ~50 µs: one per zone, kept
const fmts = new Map<string, Intl.DateTimeFormat>();
const fmt = (tz: string) => { let f = fmts.get(tz); if (!f) { f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }); fmts.set(tz, f); } return f; };
const parts = (tz: string, ms: number) => Object.fromEntries(fmt(tz).formatToParts(new Date(ms)).map((p) => [p.type, Number(p.value)])) as Record<"year" | "month" | "day" | "hour" | "minute" | "second", number>;
const offsetMs = (tz: string, ms: number) => { const p = parts(tz, ms); return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000; };
/** local wall-clock → UTC instant. A time skipped by a clock change moves forward, an ambiguous one takes the first occurrence. */
export function zonedToUtc(tz: string, y: number, m: number, d: number, hh: number, mm: number): number {
  const guess = Date.UTC(y, m - 1, d, hh, mm); const cands = [...new Set([offsetMs(tz, guess - DAY), offsetMs(tz, guess + DAY)])].map((o) => ({ t: guess - o, o }));
  const valid = cands.filter((c) => offsetMs(tz, c.t) === c.o).map((c) => c.t);
  return valid.length ? Math.min(...valid) : Math.max(...cands.map((c) => c.t));
}
const hm = (s: string | null): [number, number] | null => { const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(s ?? ""); return m ? [Number(m[1]), Number(m[2])] : null; };
export const validTime = (s: string | null) => hm(s) !== null;

/** the windows of ONE schedule inside [a, b] (before grace and suspension) */
export function windows(s: Schedule, a: number, b: number): Interval[] {
  if (s.kind === "once") { const f = Date.parse(s.onceFrom ?? ""), t = Date.parse(s.onceTo ?? ""); return Number.isFinite(f) && Number.isFinite(t) && t > f && t > a && f < b ? [{ from: f, to: t }] : []; }
  const st = hm(s.start), en = hm(s.end); if (!st || !en || !validTz(s.tz) || s.days.length === 0 || (st[0] === en[0] && st[1] === en[1])) return [];
  const out: Interval[] = []; const first = parts(s.tz, a - DAY); const last = parts(s.tz, b + DAY);
  const lastKey = Date.UTC(last.year, last.month - 1, last.day);
  for (let k = Date.UTC(first.year, first.month - 1, first.day); k <= lastKey; k += DAY) {
    const d = new Date(k); const iso = d.getUTCDay() === 0 ? 7 : d.getUTCDay(); if (!s.days.includes(iso)) continue;
    const y = d.getUTCFullYear(), m = d.getUTCMonth() + 1, dd = d.getUTCDate();
    const from = zonedToUtc(s.tz, y, m, dd, st[0], st[1]);
    const crosses = en[0] < st[0] || (en[0] === st[0] && en[1] < st[1]);
    const nd = new Date(k + (crosses ? DAY : 0));
    const to = zonedToUtc(s.tz, nd.getUTCFullYear(), nd.getUTCMonth() + 1, nd.getUTCDate(), en[0], en[1]);
    if (to > from && to > a && from < b) out.push({ from, to });
  }
  return out;
}
const clipFrom = (list: Interval[], t: number) => list.map((i) => ({ from: Math.max(i.from, t), to: i.to })).filter((i) => i.to > i.from);
/**
 * Time during which the resource is EXPECTED OFF inside [a, b], resume grace included.
 *  - 'off' schedules: their windows;  - 'on' schedules: everything outside their windows;  - 'once' + 'on': an exceptional operating period that cancels any off time inside it.
 * A suspended schedule contributes nothing before its `suspendedUntil`; a disabled one contributes nothing.
 */
export function expectedOff(list: Schedule[], a: number, b: number, defaultGraceMin: number): Interval[] {
  const live = list.filter((s) => s.enabled); const grace = (s: Schedule) => (s.graceMinutes ?? defaultGraceMin) * 60_000;
  const susp = (s: Schedule) => { const t = Date.parse(s.suspendedUntil ?? ""); return Number.isFinite(t) ? t : -Infinity; };
  let off: Interval[] = [];
  for (const s of live.filter((x) => x.mode === "off")) off.push(...clipFrom(windows(s, a - 2 * DAY, b).map((w) => ({ from: w.from, to: w.to + grace(s) })), susp(s)));
  const weeklyOn = live.filter((x) => x.mode === "on" && x.kind === "weekly");
  if (weeklyOn.length) {
    const wide = [a - 2 * DAY, b + 2 * DAY] as const; const runs = merge(weeklyOn.flatMap((s) => windows(s, wide[0], wide[1])), wide[0], wide[1]);
    const g = Math.max(...weeklyOn.map(grace)); const gaps: Interval[] = []; let cur = wide[0];
    for (const r of runs) { if (r.from > cur) gaps.push({ from: cur, to: Math.min(r.from + g, r.to) }); cur = Math.max(cur, r.to); } if (cur < wide[1]) gaps.push({ from: cur, to: wide[1] });
    off.push(...clipFrom(gaps, Math.max(...weeklyOn.map(susp))));
  }
  const extra = live.filter((x) => x.mode === "on" && x.kind === "once").flatMap((s) => clipFrom(windows(s, a, b), susp(s)));
  off = merge(off, a, b); if (!extra.length) return off;
  const cut: Interval[] = []; const keep = merge(extra, a, b);
  for (const o of off) { let parts: Interval[] = [o]; for (const k of keep) parts = parts.flatMap((p) => (k.to <= p.from || k.from >= p.to ? [p] : [{ from: p.from, to: Math.max(p.from, k.from) }, { from: Math.min(p.to, k.to), to: p.to }].filter((x) => x.to > x.from))); cut.push(...parts); }
  return merge(cut, a, b);
}
export const isOffAt = (list: Schedule[], t: number, defaultGraceMin: number) => expectedOff(list, t - 3 * DAY, t + 3 * DAY, defaultGraceMin).some((i) => t >= i.from && t < i.to);
