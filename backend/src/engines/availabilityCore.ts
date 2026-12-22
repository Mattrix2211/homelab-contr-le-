// B3-05e lot 5 — pure availability maths. Time spent in a declared period (voluntary stop, resume grace) is not observable: it is removed from the
// denominator. When nothing observable is left, the answer is null ("indéterminée"): never 0 % (it was not an outage) and never 100 % (it was not proven up).
export interface Interval { from: number; to: number }
const clip = (i: Interval, a: number, b: number): Interval | null => { const from = Math.max(i.from, a), to = Math.min(i.to, b); return to > from ? { from, to } : null; };
/** union of intervals inside [a, b] */
export function merge(list: Interval[], a: number, b: number): Interval[] {
  const xs = list.map((i) => clip(i, a, b)).filter((x): x is Interval => !!x).sort((p, q) => p.from - q.from); const out: Interval[] = [];
  for (const x of xs) { const l = out[out.length - 1]; if (l && x.from <= l.to) l.to = Math.max(l.to, x.to); else out.push({ ...x }); }
  return out;
}
export const total = (l: Interval[]) => l.reduce((s, i) => s + (i.to - i.from), 0);
/** time of `bad` that falls OUTSIDE the excluded periods, and the observable time of the window */
export function availability(bad: Interval[], excluded: Interval[], a: number, b: number): { observableMs: number; excludedMs: number; downMs: number; availability: number | null } {
  const ex = merge(excluded, a, b), excludedMs = total(ex), observableMs = (b - a) - excludedMs;
  // remove excluded time from each bad interval
  let downMs = 0; for (const d of merge(bad, a, b)) { let rest = d.to - d.from; for (const e of ex) { const o = clip(e, d.from, d.to); if (o) rest -= o.to - o.from; } downMs += Math.max(0, rest); }
  return { observableMs, excludedMs, downMs, availability: observableMs > 0 ? Math.max(0, Math.min(1, 1 - downMs / observableMs)) : null };
}
/** a probe's up/down samples (state changes) turned into availability over the observable time only */
export function probeAvailability(changes: { at: number; status: string }[], initial: string | null, excluded: Interval[], a: number, b: number): number | null {
  const ex = merge(excluded, a, b); let status = initial, t = initial ? a : (changes[0]?.at ?? b), up = 0, tot = 0;
  const seg = (from: number, to: number, st: string | null) => {
    if (st !== "up" && st !== "down") return; let len = to - from; for (const e of ex) { const o = clip(e, from, to); if (o) len -= o.to - o.from; } if (len <= 0) return; tot += len; if (st === "up") up += len;
  };
  for (const c of [...changes, { at: b, status: "end" }]) { seg(t, Math.min(c.at, b), status); t = c.at; status = c.status; }
  return tot > 0 ? up / tot : null;
}

/** The window over which a resource was really OBSERVED. A resource Squale has known for two days is not "99.99 % over 30 days": the denominator starts at its first
 *  observation, and a resource that disappeared stops counting when it was last seen (otherwise a removed app keeps a flattering score forever). */
export function observationWindow(since: number, now: number, firstSeenAt: string | null, absentSince: string | null): { from: number; to: number; days: number; partial: boolean; ended: boolean } {
  // SQLite's datetime('now') is UTC but carries no zone ("2026-12-20 18:38:40"): read it as UTC, whatever the server's own time zone
  const utc = (v: string | null) => (v ? Date.parse(/^\d{4}-\d\d-\d\d \d\d:\d\d(:\d\d)?$/.test(v) ? v.replace(" ", "T") + "Z" : v) : NaN);
  const first = utc(firstSeenAt), gone = utc(absentSince);
  const from = Number.isFinite(first) ? Math.min(Math.max(since, first), now) : since;
  const to = Number.isFinite(gone) ? Math.max(from, Math.min(now, gone)) : now;
  const days = (to - from) / 86_400_000;
  return { from, to, days, partial: from - since > 86_400_000 || (Number.isFinite(gone) && now - to > 86_400_000), ended: Number.isFinite(gone) };
}
