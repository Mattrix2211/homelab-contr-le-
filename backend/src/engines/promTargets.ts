// B3-05e / lot 2: which Prometheus target belongs to which resource?
// PURE (no I/O, no DB): the caller reads /api/v1/targets and the stored associations and hands them in.
//
// Why this exists: Squale used to look up `up{instance="<ip>:9100"}` and nothing else. Any scrape config that names the instance (DNS name,
// relabelled friendly name, another port) produced "0 target, N machines without target" although every target was UP — and the code could
// not tell "Prometheus has no such series" from "Prometheus did not answer". Nothing here depends on a resource name, an address or a port
// that belongs to one infrastructure: identities come from the topology (address, name, id), the evidence from Prometheus itself.
import type { PromTarget } from "../integrations/prometheus.js";

export interface ResHost { id: string; name: string; address: string; expected?: "running" | "stopped" }
/** an association confirmed by a human (stored) or forced by the environment */
export interface Association { resourceId: string; instance: string; origin: "manual" | "env" }

export type Via = "manual" | "env" | "address" | "dns-name" | "job-name";
export interface Candidate { target: PromTarget; via: Via; score: number }
export type MatchStatus =
  | "confirmed"    // a human (or the environment) designated the target
  | "automatic"    // one target, strong evidence (same address): used without asking
  | "proposed"     // weak evidence only (name / job): shown for confirmation, NOT used for data
  | "ambiguous"    // several equally plausible targets, or one target claimed by several resources
  | "none";        // no target at all
export interface Resolution {
  resourceId: string;
  status: MatchStatus;
  /** the `instance` label to query; only set when status is confirmed or automatic */
  instance: string | null;
  /** the confirmed instance no longer exists in Prometheus (renamed / removed scrape job) */
  vanished: boolean;
  candidates: Candidate[];
  /** other exporters of the same machine (Proxmox exporter, Home Assistant, cAdvisor…): informative, never the machine's own metrics */
  siblings: PromTarget[];
  reason: string;
}

const norm = (s: string) => s.trim().toLowerCase();
/** host part of "host:port", "[::1]:9100", "http://host:port/path"; lowercased */
export function hostPart(addr: string): string {
  let a = norm(addr); if (!a) return "";
  a = a.replace(/^[a-z]+:\/\//, "").replace(/\/.*$/, "");
  if (a.startsWith("[")) { const i = a.indexOf("]"); return i > 0 ? a.slice(1, i) : a; }
  const i = a.lastIndexOf(":"); return i > 0 && a.indexOf(":") === i ? a.slice(0, i) : a;
}
const portOf = (addr: string): string => { const a = norm(addr).replace(/^[a-z]+:\/\//, "").replace(/\/.*$/, ""); const m = a.match(/:(\d+)$/); return m ? m[1] : ""; };
const tokens = (s: string) => norm(s).split(/[^a-z0-9]+/).filter((t) => t.length >= 2);

/** A node_exporter-style target: the conventional port or a job that says so. Other targets of the same machine are siblings. */
export function isNodeLike(t: PromTarget): boolean {
  return portOf(t.address) === "9100" || portOf(t.instance) === "9100" || /(^|[-_ ])node([-_ ]|$)|node[-_]?exporter|windows[-_]?exporter/i.test(t.job);
}

function evidence(host: ResHost, t: PromTarget): { via: Via; score: number } | null {
  const addr = hostPart(host.address);
  const hosts = [t.instance, t.address, t.scrapeUrl].map(hostPart).filter(Boolean);
  if (addr && hosts.includes(addr)) return { via: "address", score: 100 };
  // generated ids ("manual:<uuid>") say nothing about the machine: only a human-chosen id is a naming hint
  const idHint = /^[a-z]+:[0-9a-f-]{20,}$/i.test(host.id) ? "" : host.id;
  const names = new Set([...tokens(host.name), ...tokens(idHint)].filter((x) => x.length >= 3));
  const nameHit = hosts.some((h) => { const hh = h.split(".")[0]; return !!hh && !/^\d+$/.test(hh) && names.has(hh); });
  if (nameHit) return { via: "dns-name", score: 70 };
  const jobTokens = new Set(tokens(t.job));
  const full = norm(idHint).replace(/[^a-z0-9]/g, "");
  if ([...names].some((n) => jobTokens.has(n)) || (full.length >= 3 && norm(t.job).replace(/[^a-z0-9]/g, "").includes(full))) return { via: "job-name", score: 40 };
  return null;
}

export function resolveTargets(hosts: ResHost[], targets: PromTarget[], associations: Association[]): Resolution[] {
  const byInstance = new Map(targets.map((t) => [t.instance, t]));
  const out: Resolution[] = [];
  const claims = new Map<string, string[]>();   // instance -> resources whose automatic/proposed candidate it is
  for (const h of hosts) {
    const assoc = associations.find((a) => a.resourceId === h.id);
    const siblings = targets.filter((t) => !isNodeLike(t) && hostPart(h.address) && [t.instance, t.address, t.scrapeUrl].map(hostPart).includes(hostPart(h.address)));
    if (assoc) {
      const t = byInstance.get(assoc.instance);
      out.push({ resourceId: h.id, status: "confirmed", instance: assoc.instance, vanished: !t, candidates: t ? [{ target: t, via: assoc.origin, score: 1000 }] : [], siblings,
        reason: t ? (assoc.origin === "env" ? "Réglage d’environnement" : "Association confirmée") : `La cible « ${assoc.instance} » n’existe plus dans Prometheus` });
      continue;
    }
    const cands: Candidate[] = [];
    for (const t of targets) { if (!isNodeLike(t)) continue; const e = evidence(h, t); if (e) cands.push({ target: t, ...e }); }
    cands.sort((a, b) => b.score - a.score || a.target.instance.localeCompare(b.target.instance));
    const top = cands.filter((c) => c.score === cands[0]?.score);
    let status: MatchStatus, instance: string | null = null, reason: string;
    if (!cands.length) { status = "none"; reason = "Aucune cible de type node_exporter ne correspond à cette ressource"; }
    else if (top.length > 1) { status = "ambiguous"; reason = `${top.length} cibles aussi plausibles : ${top.map((c) => c.target.instance).join(", ")}`; }
    else if (top[0].score >= 100) { status = "automatic"; instance = top[0].target.instance; reason = "Même adresse que la ressource"; }
    else { status = "proposed"; reason = top[0].via === "dns-name" ? "Nom d’hôte voisin : à confirmer" : "Seul le nom du job ressemble : à confirmer"; }
    if (status === "automatic" || status === "proposed") claims.set(top[0].target.instance, [...(claims.get(top[0].target.instance) ?? []), h.id]);
    out.push({ resourceId: h.id, status, instance, vanished: false, candidates: cands, siblings, reason });
  }
  // one target must not feed two machines: both become ambiguous rather than showing the same curve twice
  for (const r of out) {
    if ((r.status === "automatic" || r.status === "proposed") && (claims.get(r.candidates[0].target.instance)?.length ?? 0) > 1) {
      r.reason = `La cible « ${r.candidates[0].target.instance} » correspond à plusieurs ressources`; r.status = "ambiguous"; r.instance = null;
    }
  }
  return out;
}

// ---- states: what is actually known about a resource's measures. Distinct on purpose; none of them is ever turned into a zero.
export type TargetState = "collecting" | "down" | "stale" | "voluntary_stop" | "absent" | "unresolved" | "unreadable";
export type MeasureState = "available" | "stale" | "absent" | "unknown";

/** `now` and the scrape time are epoch ms. A scrape older than 3 intervals (default 60 s) is stale. */
export function targetState(r: Resolution, host: ResHost, targetsReadable: boolean, now: number): TargetState {
  if (!targetsReadable) return "unreadable";
  if (r.status === "none" || r.status === "proposed" || r.status === "ambiguous") return host.expected === "stopped" ? "voluntary_stop" : "unresolved";
  const t = r.candidates[0]?.target;
  if (!t) return host.expected === "stopped" ? "voluntary_stop" : "absent";   // confirmed association whose target vanished
  if (t.health === "down") return host.expected === "stopped" ? "voluntary_stop" : "down";
  if (t.health === "unknown") return "absent";
  if (t.lastScrape) { const age = now - Date.parse(t.lastScrape); if (Number.isFinite(age) && age > 3 * (t.scrapeIntervalSec ?? 60) * 1000) return "stale"; }
  return "collecting";
}

/** Freshness is judged on the target's last scrape (see targetState): an instant query does not say when the series was sampled, so `unknown` stays honest. */
export function measureState(target: TargetState, value: "ok" | "empty" | "error"): MeasureState {
  if (target === "collecting") return value === "ok" ? "available" : value === "empty" ? "absent" : "unknown";
  if (target === "stale") return value === "ok" ? "stale" : "absent";
  if (target === "unreadable" || value === "error") return "unknown";
  return "absent";
}

export const TARGET_STATE_LABEL: Record<TargetState, string> = {
  collecting: "Cible collectée avec succès", down: "Cible en échec de collecte", stale: "Dernière collecte trop ancienne", voluntary_stop: "Arrêt volontaire (cible arrêtée comme prévu)",
  absent: "Cible absente de Prometheus", unresolved: "Aucune cible associée", unreadable: "Prometheus illisible (état inconnu)",
};
