// Incident correlation (B3-05c). Pure: rules over the live topology and the external probes, no database, no clock of its own.
// Doctrine: a cause is a HYPOTHESIS until the suspected root has itself been measured down; nothing is invented (only existing relations are followed);
// a voluntary stop, a maintenance and an unavailable / stale measure are never failures.
export type NodeLike = { id: string; name: string; kind: string; type?: string; parentId: string | null; review: string; critical?: boolean; state?: string; meta?: Record<string, any> };
export type EdgeLike = { from: string; to: string; kind: "depends_on" | "hosted_on" | "connected_to" };
export type ProbeStatus = "up" | "down" | "pending" | "maintenance";
export interface ProbeReading { instanceId: string; label: string; vantage: "internal" | "independent"; available: boolean; monitors: { name: string; status: ProbeStatus }[] }
export interface ProbeView { instanceId: string; label: string; vantage: "internal" | "independent"; monitor: string; status: ProbeStatus }
export interface Candidate {
  key: string; kind: "outage" | "common-dependency" | "probe-disagreement"; severity: "warning" | "critical";
  rootId: string | null; rootName: string | null; rootConfirmed: boolean; cause: string; members: { id: string; name: string; kind: string }[];
  /** Resources downstream of a confirmed root whose own state cannot be measured (unavailable / stale / unknown): affected, NOT declared failed. */
  impacted?: { id: string; name: string; kind: string }[];
}

const DELIBERATE = new Set(["stopped", "maintenance"]);
// Only what a source measures DIRECTLY can fail on its own: hosts, services (containers) and Proxmox guests. A Compose stack, a Docker host or any other
// device without its own source only summarises what it contains (worst state of its children): it is crossed when looking for a cause, never reported.
const isMeasured = (n: NodeLike) => n.type === "host" || n.type === "service" || n.kind === "lxc" || n.kind === "vm";
const HOST_KINDS = new Set(["proxmox", "truenas", "host", "standalone", "lxc", "vm", "docker-host"]);
const norm = (s: string) => s.toLowerCase().replace(/[-_.]+/g, " ").trim();

/** Probes that watch a node: a monitor named like the node (exactly, or containing its name when that is specific enough), or listed in node.meta.probeNames. */
export function probesFor(node: NodeLike, readings: ProbeReading[]): ProbeView[] {
  const n = norm(node.name), extra = (Array.isArray(node.meta?.probeNames) ? (node.meta!.probeNames as string[]) : []).map(norm);
  const out: ProbeView[] = [];
  for (const r of readings) {
    if (!r.available) continue;
    for (const m of r.monitors) {
      const mn = norm(m.name);
      if (mn === n || extra.includes(mn) || (n.length >= 4 && (mn.includes(n) || n.includes(mn)) && mn.length >= 4)) out.push({ instanceId: r.instanceId, label: r.label, vantage: r.vantage, monitor: m.name, status: m.status });
    }
  }
  return out;
}

/** Verdicts of the probes that give one (pending and maintenance give none). A disagreement is down in some views and up in others — never averaged. */
export function probeDisagreement(views: ProbeView[]): { down: ProbeView[]; up: ProbeView[] } | null {
  const down = views.filter((v) => v.status === "down"), up = views.filter((v) => v.status === "up");
  return down.length && up.length ? { down, up } : null;
}

export function computeCandidates(input: { nodes: NodeLike[]; edges: EdgeLike[]; probes?: ProbeReading[] }): Candidate[] {
  const nodes = input.nodes.filter((n) => n.review === "accepted" && isMeasured(n));
  const byId = new Map(input.nodes.map((n) => [n.id, n]));
  const failing = new Set(nodes.filter((n) => n.state === "down").map((n) => n.id));
  const deps = new Map<string, string[]>();   // node → the things it DEPENDS ON (host, then declared dependencies)
  const add = (a: string, b: string) => deps.set(a, [...(deps.get(a) ?? []), b]);
  for (const n of input.nodes) if (n.parentId && byId.has(n.parentId)) add(n.id, n.parentId);
  for (const e of input.edges) if (e.kind === "depends_on" && byId.has(e.from) && byId.has(e.to)) add(e.from, e.to);

  /** topmost failing ancestor, through hosting then declared dependencies; non-failing / derived nodes on the way are crossed */
  const rootOf = (id: string, depth = 0): string => {
    if (depth > 16) return id;
    const seen = new Set([id]); const queue = [...(deps.get(id) ?? [])];
    while (queue.length) {
      const p = queue.shift()!; if (seen.has(p)) continue; seen.add(p);
      if (failing.has(p)) return rootOf(p, depth + 1);
      queue.push(...(deps.get(p) ?? []));
    }
    return id;
  };
  const groups = new Map<string, string[]>();
  for (const id of failing) { const r = rootOf(id); groups.set(r, [...(groups.get(r) ?? []), id]); }

  const out: Candidate[] = [];
  const downstream = new Map<string, string[]>();   // root → what depends on it (hosting, then declared dependencies)
  for (const [a, bs] of deps) for (const b of bs) downstream.set(b, [...(downstream.get(b) ?? []), a]);
  const UNMEASURABLE = new Set(["unavailable", "stale", "unknown"]);
  const impactedBy = (root: string) => {
    const seenI = new Set<string>([root]); const q = [root]; const found: string[] = [];
    while (q.length) { const x = q.shift()!; for (const d of downstream.get(x) ?? []) { if (seenI.has(d)) continue; seenI.add(d); q.push(d); const n = byId.get(d); if (n && n.review === "accepted" && isMeasured(n) && !failing.has(d) && UNMEASURABLE.has(n.state ?? "")) found.push(d); } }
    return found.sort().map((id) => { const n = byId.get(id)!; return { id, name: n.name, kind: n.kind }; });
  };
  const member = (id: string) => { const n = byId.get(id)!; return { id, name: n.name, kind: n.kind }; };
  const critical = (ids: string[]) => ids.some((i) => byId.get(i)?.critical || HOST_KINDS.has(byId.get(i)?.kind ?? "")) ;

  // 1. hosting / dependency groups whose root is itself measured down
  const covered = new Set<string>();
  for (const [root, ids] of groups) {
    for (const i of ids) covered.add(i);
    const rn = byId.get(root)!; const kids = ids.length - 1;
    out.push({ key: `outage:${root}`, kind: "outage", severity: critical(ids) ? "critical" : "warning", rootId: root, rootName: rn.name, rootConfirmed: true,
      cause: kids > 0 ? `${rn.name} est en panne (mesure directe) ; ${kids} autre${kids > 1 ? "s" : ""} ressource${kids > 1 ? "s" : ""} hébergée${kids > 1 ? "s" : ""} ou dépendante${kids > 1 ? "s" : ""} ${kids > 1 ? "sont touchées" : "est touchée"} : cause probable de l’ensemble` : `${rn.name} est en panne`,
      members: ids.sort().map(member), impacted: impactedBy(root) });
  }
  // 2. several resources failing under the same host that is NOT measured (unknown / unavailable): the host is the probable cause, as a hypothesis
  const unmeasuredParents = new Map<string, string[]>();
  for (const id of failing) {
    const g = groups.get(id);                               // only group roots: what is not already under a failing parent
    if (!g) continue;
    let p = byId.get(byId.get(id)!.parentId ?? ""); for (let g = 0; p && !isMeasured(p) && g < 12; g++) p = byId.get(p.parentId ?? "");   // cross the derived nodes (stack, Docker host) up to the first measured host
    if (p && !failing.has(p.id) && !DELIBERATE.has(p.state ?? "") && p.review === "accepted" && (p.state === "unknown" || p.state === "unavailable" || p.state === "stale")) unmeasuredParents.set(p.id, [...(unmeasuredParents.get(p.id) ?? []), ...g]);
  }
  for (const [pid, ids] of unmeasuredParents) {
    if (ids.length < 2) continue;
    const pn = byId.get(pid)!;
    for (const k of [...out]) if (k.rootId && ids.includes(k.rootId)) out.splice(out.indexOf(k), 1);
    out.push({ key: `outage:${pid}`, kind: "outage", severity: critical(ids) || HOST_KINDS.has(pn.kind) ? "critical" : "warning", rootId: pid, rootName: pn.name, rootConfirmed: false,
      cause: `${ids.length} ressources hébergées par ${pn.name} sont en panne alors que ${pn.name} n’est pas mesurable : cause probable, non confirmée`, members: ids.sort().map(member) });
  }
  // 3. common dependency: independent groups all depending (declared relation) on the same healthy-looking target
  const byTarget = new Map<string, string[]>();
  for (const k of out.filter((x) => x.kind === "outage" && x.rootConfirmed)) {
    for (const e of input.edges) if (e.kind === "depends_on" && e.from === k.rootId && !failing.has(e.to) && byId.has(e.to)) byTarget.set(e.to, [...(byTarget.get(e.to) ?? []), k.rootId!]);
  }
  for (const [target, roots] of byTarget) {
    if (roots.length < 2) continue;
    const tn = byId.get(target)!; const ms = roots.map((r) => groups.get(r) ?? [r]).flat();
    for (const k of [...out]) if (k.rootId && roots.includes(k.rootId)) out.splice(out.indexOf(k), 1);
    out.push({ key: `dep:${target}`, kind: "common-dependency", severity: critical(ms) ? "critical" : "warning", rootId: target, rootName: tn.name, rootConfirmed: false,
      cause: `${roots.length} ressources indépendantes dépendent toutes de ${tn.name} : dépendance commune probable, non confirmée`, members: ms.sort().map(member) });
  }
  // 4. disagreement between probe vantage points
  for (const n of nodes) {
    if (covered.has(n.id) || DELIBERATE.has(n.state ?? "")) continue;
    const d = probeDisagreement(probesFor(n, input.probes ?? []));
    if (!d) continue;
    const dv = d.down.map((v) => v.vantage), only = dv.every((v) => v === "internal") ? "internal" : dv.every((v) => v === "independent") ? "independent" : "mixed";
    const cause = only === "internal" ? `Vue interne seulement : ${d.down.map((v) => v.label).join(", ")} voit ${n.name} en panne, ${d.up.map((v) => v.label).join(", ")} le voit en ligne — défaut de la sonde interne ou du réseau interne probable, non confirmé`
      : only === "independent" ? `Vue indépendante seulement : ${d.down.map((v) => v.label).join(", ")} voit ${n.name} en panne, ${d.up.map((v) => v.label).join(", ")} le voit en ligne — joignabilité depuis l’extérieur à vérifier`
      : `Les sondes ne s’accordent pas sur ${n.name} (${d.down.map((v) => v.label).join(", ")} : en panne ; ${d.up.map((v) => v.label).join(", ")} : en ligne)`;
    out.push({ key: `disagree:${n.id}`, kind: "probe-disagreement", severity: "warning", rootId: n.id, rootName: n.name, rootConfirmed: false, cause, members: [member(n.id)] });
  }
  return out;
}
