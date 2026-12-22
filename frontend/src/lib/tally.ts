// One honest way to count resources (B3-05e): what is expected to run is counted apart from what is voluntarily stopped / in maintenance, and
// a failure, a missing measure, an out-of-date measure and an unknown state are four different things. "0 / 12" is never shown when the real state of the 12 is unknown.
import type { ResourceState, Status } from "../api/types";
import { plural } from "./plural";

export interface Tally { total: number; expected: number; operational: number; deliberate: number; untracked: number; down: number; degraded: number; stale: number; unavailable: number; unknown: number }
type R = { status: Status; state?: ResourceState };
export const stateOf = (r: R): ResourceState => r.state ?? (r.status === "online" ? "operational" : r.status === "offline" ? "down" : r.status === "unknown" ? "unknown" : "degraded");

export function tally(rs: R[]): Tally {
  const t: Tally = { total: rs.length, expected: 0, operational: 0, deliberate: 0, untracked: 0, down: 0, degraded: 0, stale: 0, unavailable: 0, unknown: 0 };
  for (const r of rs) {
    const s = stateOf(r);
    if (s === "stopped" || s === "maintenance") { t.deliberate++; continue; }
    // no live source was ever associated: nothing is measured, so nothing can be "lost" — apart from the denominator, listed as "non suivi(s)", never as a failure or an unknown
    if (s === "not_configured") { t.untracked++; continue; }
    t.expected++;
    if (s === "operational") t.operational++; else if (s === "down") t.down++; else if (s === "degraded") t.degraded++;
    else if (s === "stale") t.stale++; else if (s === "unavailable") t.unavailable++; else t.unknown++;
  }
  return t;
}
export const unmeasured = (t: Tally) => t.stale + t.unavailable + t.unknown;

export interface TallyView { value: string; of: string | null; tone: "ok" | "warn" | "crit" | "muted"; sub: string }
/** `value` is "—" when nothing expected could be measured; otherwise "operational" with "of" = what was expected to run. */
export function tallyView(t: Tally, deliberateLabel: [string, string] = ["arrêt volontaire", "arrêts volontaires"]): TallyView {
  const bits: string[] = [];
  if (t.down) bits.push(plural(t.down, "en panne", "en panne"));
  if (t.degraded) bits.push(plural(t.degraded, "dégradée", "dégradées"));
  if (t.stale) bits.push(plural(t.stale, "mesure périmée", "mesures périmées"));
  if (t.unavailable) bits.push(plural(t.unavailable, "mesure indisponible", "mesures indisponibles"));
  if (t.unknown) bits.push(`${t.unknown} inconnue${t.unknown > 1 ? "s" : ""}`);
  if (t.deliberate) bits.push(plural(t.deliberate, deliberateLabel[0], deliberateLabel[1]));
  if (t.untracked) bits.push(plural(t.untracked, "non suivi", "non suivis"));
  const sub = bits.join(" · ");
  if (t.total === 0) return { value: "—", of: null, tone: "muted", sub: "" };
  if (t.expected === 0) return { value: "—", of: null, tone: "muted", sub: sub || "tout est arrêté volontairement" };
  if (unmeasured(t) === t.expected) return { value: "—", of: null, tone: "muted", sub: `état inconnu · ${plural(t.expected, "ressource", "ressources")}${t.deliberate ? ` · ${plural(t.deliberate, deliberateLabel[0], deliberateLabel[1])}` : ""}` };
  const tone = t.down ? (t.operational === 0 ? "crit" : "warn") : t.degraded || unmeasured(t) ? "warn" : "ok";
  return { value: String(t.operational), of: String(t.expected), tone, sub };
}

/** Stopped leftovers that a running container took over (rename / recreation / update) are neither failures nor "expected to run": left out of every count, still listed. */
export const currentContainers = <T extends { replacedBy?: string }>(cs: T[]): T[] => cs.filter((c) => !c.replacedBy);

/** Docker containers carry a raw Docker state: a container the backend flags offline is a failure, one that merely exited is not counted as expected-running. */
export function containerResource(c: { state: string; status: Status; health?: string }): R {
  if (c.state === "running") return { status: c.health === "unhealthy" ? "degraded" : "online", state: c.health === "unhealthy" ? "degraded" : "operational" };
  if (c.status === "offline") return { status: "offline", state: "down" };
  if (c.status === "unknown") return { status: "unknown", state: "unknown" };
  return { status: "offline", state: "stopped" };
}
