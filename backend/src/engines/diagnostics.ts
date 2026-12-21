// Non-destructive diagnostic of the whole chain  integration → collection → normalisation → authorisation → states → API.
// Read-only: it never changes a resource, a grant, a setting or a secret, and never needs a password: it runs inside Squale with
// the administrator's own session. The anonymised export contains counts, states and timings, never names, addresses or secrets.
import { createHash } from "node:crypto";
import { env } from "../config/env.js";
import { INTEGRATIONS } from "../integrations/catalog.js";
import { prometheusAvailable, queryDetailed } from "../integrations/prometheus.js";
import { refreshPromView } from "./promResolver.js";
import { measureState, targetState } from "./promTargets.js";
import { probeDocker, type ProbeStage } from "../integrations/docker.js";
import { listGuests, proxmoxAvailable } from "../integrations/proxmox.js";
import { db } from "../db/client.js";
import { getSnapshot } from "./monitoring.js";
import { filterSnapshotWith, filterTopologyWith } from "./authz.js";
import { listEdges, listNodes, activeHostDefs } from "./infra.js";
import { VERSION } from "../version.js";

export type CheckStatus = "ok" | "warn" | "fail" | "skipped";
// kind: "real" = a request / a read of the real system now; "simulated" = a computation on synthetic data (e.g. authorisation filters
// applied to synthetic grants). A simulation proves the rule, never that the real infrastructure answers.
export interface Check { id: string; group: "integration" | "pipeline" | "authorization" | "topology"; kind: "real" | "simulated"; label: string; status: CheckStatus; detail: string; durationMs?: number }
export interface Report { generatedAt: string; version: string; overall: "ok" | "warn" | "fail"; summary: Record<CheckStatus, number>; checks: Check[]; counts: Record<string, number>; states: Record<string, number> }

const timed = async <T>(fn: () => Promise<T>): Promise<[T | undefined, number, string | null]> => {
  const t = Date.now();
  try { return [await fn(), Date.now() - t, null]; } catch (e) { return [undefined, Date.now() - t, e instanceof Error ? e.message : "erreur"]; }
};

export async function runDiagnostics(now = Date.now()): Promise<Report> {
  const checks: Check[] = [];
  const push = (c: Omit<Check, "kind"> & { kind?: Check["kind"] }) => checks.push({ kind: c.group === "authorization" ? "simulated" : "real", ...c } as Check);

  // 1. integrations: configured? reachable? and does it actually return data (a successful connection test is not enough)
  for (const def of INTEGRATIONS) {
    const sec = (env as any)[def.id] as { enabled?: boolean } | undefined;
    if (!sec?.enabled) { push({ id: `int:${def.id}`, group: "integration", label: def.label, status: "skipped", detail: "Désactivée" }); continue; }
    const [r, ms, err] = await timed(() => def.test());
    if (err || !r) push({ id: `int:${def.id}`, group: "integration", label: def.label, status: "fail", detail: err ?? "Test impossible", durationMs: ms });
    else push({ id: `int:${def.id}`, group: "integration", label: def.label, status: r.ok ? "ok" : "fail", detail: r.message, durationMs: ms });
  }

  // 2. pipeline: freshness and content of the last collection
  const snap = getSnapshot();
  const age = now - new Date(snap.generatedAt).getTime();
  push({ id: "pipe:fresh", group: "pipeline", label: "Fraîcheur de la dernière collecte", status: age < 30_000 ? "ok" : age < 120_000 ? "warn" : "fail",
    detail: snap.generatedAt.startsWith("1970") ? "Aucune collecte effectuée" : `il y a ${Math.round(age / 1000)} s` });
  const states: Record<string, number> = {};
  for (const r of [...snap.hosts, ...snap.services]) states[(r as any).state ?? "unknown"] = (states[(r as any).state ?? "unknown"] ?? 0) + 1;
  const total = snap.hosts.length + snap.services.length;
  push({ id: "pipe:content", group: "pipeline", label: "Ressources remontées", status: total === 0 ? "fail" : (states.operational ?? 0) === 0 ? "warn" : "ok",
    detail: total === 0 ? "Aucune machine ni service remonté" : `${snap.hosts.length} machine(s), ${snap.services.length} service(s), ${snap.containers.length} conteneur(s) — ${Object.entries(states).map(([k, v]) => `${v} ${k}`).join(", ")}` });
  // Docker chain, one question per check: reach the agent → accept our key → engine answers → containers reported → collection uses them.
  if (!(env as any).docker?.enabled) {
    for (const [id, label] of [["connect", "Agent Docker : joignable"], ["auth", "Agent Docker : authentification"], ["engine", "Moteur Docker : répond via l'agent"], ["containers", "Conteneurs remontés par l'agent"], ["usable", "Conteneurs exploitables dans Squale"]])
      push({ id: `docker:${id}`, group: "pipeline", label, status: "skipped", detail: "Désactivé" });
  } else {
    const pr = await probeDocker();
    const st = (x: ProbeStage): CheckStatus => (x === "ok" ? "ok" : x === "fail" ? "fail" : "skipped");
    push({ id: "docker:connect", group: "pipeline", label: "Agent Docker : joignable", status: st(pr.connectivity.status), detail: pr.connectivity.detail });
    push({ id: "docker:auth", group: "pipeline", label: "Agent Docker : authentification", status: st(pr.auth.status), detail: pr.auth.detail });
    push({ id: "docker:engine", group: "pipeline", label: "Moteur Docker : répond via l'agent", status: st(pr.engine.status), detail: pr.engine.detail });
    push({ id: "docker:containers", group: "pipeline", label: "Conteneurs remontés par l'agent", status: st(pr.containers.status), detail: pr.containers.detail });
    const upstream = pr.containers.status === "ok";
    push({ id: "docker:usable", group: "pipeline", label: "Conteneurs exploitables dans Squale", status: !upstream ? "skipped" : snap.containers.length > 0 ? "ok" : "fail",
      detail: !upstream ? "Non vérifié : l'agent ne remonte aucun conteneur" : snap.containers.length > 0 ? `${snap.containers.length} conteneur(s) dans la collecte` : "L'agent remonte des conteneurs mais la collecte n'en contient aucun (attendre un cycle ou vérifier les droits)" });
  }
  const hostsNoData = snap.hosts.filter((h) => (h as any).state === "not_configured" || (h as any).state === "unknown").length;
  push({ id: "pipe:hosts", group: "pipeline", label: "Machines avec des données exploitables", status: snap.hosts.length === 0 ? "fail" : hostsNoData === snap.hosts.length ? "warn" : "ok",
    detail: `${snap.hosts.length - hostsNoData}/${snap.hosts.length} avec un état connu` });

  // Data actually flowing from Proxmox and Prometheus (a green connection test alone proves nothing about the data)
  if (proxmoxAvailable()) {
    const [g, ms, err] = await timed(() => listGuests());
    push({ id: "pipe:proxmox", group: "pipeline", label: "Remontée Proxmox (VM / LXC)", status: err ? "fail" : (g?.length ?? 0) > 0 ? "ok" : "warn", durationMs: ms,
      detail: err ?? ((g?.length ?? 0) > 0 ? `${g!.length} invité(s) remonté(s)` : "Connecté mais aucun invité remonté (droits du jeton ? nœud ?)") });
  } else push({ id: "pipe:proxmox", group: "pipeline", label: "Remontée Proxmox (VM / LXC)", status: "skipped", detail: "Intégration non configurée" });
  if (prometheusAvailable()) {
    // B3-05e: the verdict comes from Prometheus' own target list and the stored associations, not from one guessed label. Distinct outcomes:
    // collecting / failing / voluntary stop / no association / unreadable (Prometheus did not answer = unknown, never "no target").
    const t = Date.now();
    const pv = await refreshPromView(true);
    const states = pv.resolutions.map((r) => ({ r, s: targetState(r, pv.hosts.find((h) => h.id === r.resourceId)!, pv.readable, Date.now()) }));
    const count = (s: string) => states.filter((x) => x.s === s).length;
    const unresolved = states.filter((x) => x.s === "unresolved" || x.s === "absent");
    const proposed = unresolved.filter((x) => x.r.status === "proposed").length, ambiguous = unresolved.filter((x) => x.r.status === "ambiguous").length;
    const measured: Record<string, number> = { available: 0, absent: 0, unknown: 0, stale: 0 };
    if (pv.readable) for (const x of states.filter((s) => s.s === "collecting")) {
      const inst = x.r.instance; if (!inst) continue;
      const m = await queryDetailed(`node_memory_MemTotal_bytes{instance="${inst.replace(/["\\]/g, "")}"}`); measured[measureState(x.s, m.state)]++;
    }
    push({ id: "pipe:prometheus", group: "pipeline", label: "Cibles Prometheus par machine", durationMs: Date.now() - t,
      status: !pv.readable ? "fail" : pv.hosts.length === 0 ? "warn" : count("collecting") === 0 ? "fail" : count("down") + count("stale") + unresolved.length > 0 ? "warn" : "ok",
      detail: !pv.readable ? `Prometheus illisible (état des cibles inconnu) : ${pv.error}`
        : `${count("collecting")} collectée(s), ${count("down")} en échec, ${count("stale")} périmée(s), ${count("voluntary_stop")} arrêt(s) volontaire(s), ${unresolved.length} sans association (${proposed} proposée(s), ${ambiguous} ambiguë(s)) sur ${pv.hosts.length} ressource(s)` });
    if (pv.readable) push({ id: "pipe:prometheus-measures", group: "pipeline", label: "Mesures Prometheus des machines collectées", status: measured.absent + measured.unknown + measured.stale > 0 ? "warn" : "ok",
      detail: `${measured.available} disponible(s), ${measured.stale} périmée(s), ${measured.absent} absente(s), ${measured.unknown} inconnue(s)` });
  } else push({ id: "pipe:prometheus", group: "pipeline", label: "Métriques Prometheus par machine", status: "skipped", detail: "Intégration non configurée" });

  // 3. authorisation by SIMULATION (no account is touched): the same filters the API applies
  const svc = snap.services[0];
  const sim = (grants: any[]) => ({ s: filterSnapshotWith(grants, snap), t: filterTopologyWith(grants, listNodes(), listEdges(), snap) });
  const none = sim([]);
  push({ id: "auth:none", group: "authorization", label: "Profil restreint sans accès : ne voit rien", status: none.s.hosts.length + none.s.services.length + none.s.containers.length + none.t.nodes.length === 0 ? "ok" : "fail",
    detail: `${none.s.hosts.length} machine(s), ${none.s.services.length} service(s), ${none.s.containers.length} conteneur(s), ${none.t.nodes.length} nœud(s) visibles` });
  if (svc) {
    const one = sim([{ resource_type: "service", resource_id: svc.id, level: "view" }]);
    const ctx = one.s.hosts.find((h) => h.id === svc.hostId);
    const leaks = one.s.services.length !== 1 || (ctx && (ctx.ip !== "" || ctx.role !== "")) || one.t.nodes.some((n) => n.type === "host" && (n.address !== "" || Object.keys(n.meta).length > 0));
    push({ id: "auth:service", group: "authorization", label: "Profil restreint avec un service : ce service seul, hôte sans adresse", status: leaks ? "fail" : "ok",
      detail: `${one.s.services.length} service(s), ${one.s.hosts.length} machine(s) de contexte, adresse de l'hôte masquée : ${ctx ? (ctx.ip === "" ? "oui" : "NON") : "n/a"}` });
  }
  push({ id: "auth:full", group: "authorization", label: "Profil complet : voit toutes les ressources acceptées", status: "ok", detail: `${snap.hosts.length} machine(s), ${snap.services.length} service(s) (profil complet non filtré)` });

  // 4. topology coherence
  const nodes = listNodes({ includeInactive: true }); const ids = new Set(nodes.map((n) => n.id));
  const orphanParents = nodes.filter((n) => n.parentId && !ids.has(n.parentId)).length;
  const badEdges = listEdges().filter((e) => !ids.has(e.from) || !ids.has(e.to)).length;
  const proposals = nodes.filter((n) => n.review === "proposed").length;
  push({ id: "topo:integrity", group: "topology", label: "Cohérence de la topologie", status: orphanParents + badEdges === 0 ? "ok" : "fail", detail: `${nodes.length} nœud(s), ${orphanParents} parent(s) manquant(s), ${badEdges} relation(s) invalide(s)` });
  push({ id: "topo:proposals", group: "topology", label: "Équipements découverts en attente de validation", status: proposals === 0 ? "ok" : "warn", detail: `${proposals} proposition(s)` });
  const monitored = activeHostDefs().length;
  push({ id: "topo:monitored", group: "topology", label: "Machines supervisées", status: monitored === snap.hosts.length ? "ok" : "warn", detail: `${monitored} dans la topologie, ${snap.hosts.length} dans la collecte` });
  const migrations = (db.prepare("SELECT COUNT(*) n FROM _migrations").get() as { n: number }).n;
  const summary = { ok: 0, warn: 0, fail: 0, skipped: 0 } as Record<CheckStatus, number>;
  for (const c of checks) summary[c.status]++;
  // The global verdict reflects ALL checks of the same run: any failure → fail, otherwise any warning → warn.
  const overall: Report["overall"] = summary.fail > 0 ? "fail" : summary.warn > 0 ? "warn" : "ok";
  return { generatedAt: new Date(now).toISOString(), version: VERSION, overall, summary, checks, states,
    counts: { hosts: snap.hosts.length, services: snap.services.length, containers: snap.containers.length, nodes: nodes.length, proposals, migrations } };
}

// ---- anonymised export ----
const SENSITIVE = [
  [/\b(?:Bearer|Basic|Token)\s+[A-Za-z0-9+/=._~-]{6,}/gi, "<secret>"],
  [/\b(password|passwd|pwd|secret|token|api[_-]?key|apikey|authorization|identity|username|user)\b(\s*[=:]\s*|\s+)(?:"[^"]*"|'[^']*'|[^\s,;)]+)/gi, "$1=<secret>"],
  [/[\w.-]+@(?:pam|pve|pbs|ldap|ad)\b(?:![\w-]+)?/gi, "<user>"],
  [/'[^']*[@!][^']*'/g, "'<user>'"],
  [/\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b/g, "<ip>"],
  [/\b[0-9a-f]{0,4}(?::[0-9a-f]{0,4}){3,7}\b/gi, "<ip6>"],
  [/https?:\/\/[^\s)"']+/gi, "<url>"],
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "<email>"],
  [/\b(?:[a-z0-9-]+\.)+(?:lan|local|home|internal|net|org|com|fr|io)\b/gi, "<hostname>"],
  [/\b[A-Za-z0-9+/_-]{32,}={0,2}\b/g, "<secret>"],
] as [RegExp, string][];

// Non-secret AND secret configuration values of the enabled integrations (user names, addresses, tokens...) : removed verbatim from
// any text coming back from a third-party service.
export function integrationValues(): string[] {
  const out: string[] = [];
  for (const def of INTEGRATIONS) {
    const sec = (env as any)[def.id] as Record<string, unknown> | undefined; if (!sec) continue;
    for (const f of def.fields) { const v = sec[f.key]; if (typeof v === "string" && v.length >= 3) { out.push(v); try { out.push(new URL(v).host); } catch { /* not a URL */ } } }
  }
  return out;
}

export function scrub(text: string, names: string[] = []): string {
  let t = text;
  for (const n of names.filter((x) => x.length >= 3).sort((a, b) => b.length - a.length)) t = t.split(n).join("<name>");
  for (const [re, rep] of SENSITIVE) t = t.replace(re, rep);
  return t;
}

export function anonymize(report: Report, names: string[]): Record<string, unknown> {
  const pseudo = (kind: string, s: string) => `${kind}-${createHash("sha256").update(s).digest("hex").slice(0, 6)}`;
  return {
    note: "Diagnostic anonymisé : aucun nom, adresse, e-mail, URL ni secret. Les libellés d'intégration sont ceux du catalogue.",
    generatedAt: report.generatedAt, version: report.version, overall: report.overall, summary: report.summary, counts: report.counts, states: report.states,
    checks: report.checks.map((c) => ({ id: c.id, group: c.group, kind: c.kind, label: c.group === "integration" ? c.label : scrub(c.label, names), status: c.status, detail: scrub(c.detail, names), durationMs: c.durationMs })),
    topology: listNodes({ includeInactive: true }).map((n) => ({ ref: pseudo("node", n.id), type: n.type, kind: n.kind, review: n.review, source: n.source, expected: n.expected })),
    resources: [...getSnapshot().hosts, ...getSnapshot().services].map((r) => ({ ref: pseudo("res", r.id), state: (r as any).state ?? "unknown", reasonCode: (r as any).reasonCode ?? null, hasLastSeen: !!(r as any).lastSeenAt })),
  };
}
