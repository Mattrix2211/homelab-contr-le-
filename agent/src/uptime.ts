// Container run time. Docker reports TWO different dates and only one of them is an uptime:
//   Created              when the container was created (survives restarts: a container created in April and restarted this morning is "up" for hours)
//   State.StartedAt      when the CURRENT run began (reset by every start / restart)
// Squale used Created, so a restarted container showed its age (255 days for a Prometheus restarted the day before).
// Only the inspect payload carries StartedAt; the list payload does not. When it is unavailable the uptime is UNKNOWN
// (undefined), never a figure derived from Created.
export function startedAtOf(state: { Running?: boolean; StartedAt?: string } | undefined | null): string | null {
  if (!state?.Running || !state.StartedAt || state.StartedAt.startsWith("0001")) return null;   // "0001-01-01…" = never started
  return Number.isFinite(Date.parse(state.StartedAt)) ? state.StartedAt : null;
}

export function uptimeSecondsSince(startedAt: string | null, nowMs: number): number | undefined {
  if (!startedAt) return undefined;
  const t = Date.parse(startedAt);
  if (!Number.isFinite(t)) return undefined;
  return Math.max(0, Math.floor((nowMs - t) / 1000));
}
