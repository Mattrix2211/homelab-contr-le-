// Recette-only entry point (B3-05): the REAL backend (routes, authentication, authorisation filtering, WebSocket, database, events) over a SYNTHETIC
// realistic Homelab. The topology is seeded in the real infra_nodes/infra_edges tables, discovery runs for real (proposals, Compose stacks),
// the Proxmox API, the Docker agent and Prometheus are SIMULATED by local HTTP servers answering the real integrations' requests (so /infra/:id/series,
// /containers/summary|usage|:id/detail and /proxmox/overview run their real code). Only the monitoring poll loop is replaced by buildWorld().
// Scenario switch (no restart):  curl http://127.0.0.1:4090/scenario/<functional|degraded|hypervisor-outage|nas-down|stale|connection-errors|probe-conflict|independent-lost>
// RECETTE_INFRA=empty boots an EMPTY installation (no resource, nothing discovered).
import http from "node:http";
import { env } from "../../backend/src/config/env.js";
import { runMigrations, db } from "../../backend/src/db/client.js";
import { seedAdmin } from "../../backend/src/db/seed.js";
import { getSnapshot, installSnapshot, raiseAlert, setAlertListener, setRefreshOverride, staleDiscardCount, type Snapshot } from "../../backend/src/engines/monitoring.js";
import { containerGuards } from "../../backend/src/engines/protection.js";
import { identityView } from "../../backend/src/engines/protection.js";
import { createSnapshotBroadcaster } from "../../backend/src/ws/index.js";
import { ensureDefaultHousehold } from "../../backend/src/engines/households.js";
import { applyAllIntegrationSettings } from "../../backend/src/integrations/settings.js";
import { createApp } from "../../backend/src/app.js";
import { eventsRepo } from "../../backend/src/db/repo.js";
import { runDiscovery } from "../../backend/src/routes/infra.js";
import { kumaMetrics } from "./synthetic-infra.js";
import { incidentsTick } from "../../backend/src/engines/incidents.js";
import { agentReply, buildWorld, digest, expectationFor, largeContainers, largeSeed, promSeries, proxmoxReply, seedNodes, SCENARIOS, type Scenario, type World } from "./synthetic-infra.js";

const empty = process.env.RECETTE_INFRA === "empty", large = process.env.RECETTE_INFRA === "large";
const build = (sc: Scenario): World => { const w = buildWorld(sc); if (large && w.agent === "ok") w.containers.push(...largeContainers(sc)); if (large) for (let i = 1; i <= 6; i++) w.hosts.push({ id: `lxc-x${i}`, name: `Machine 0${i}`, role: "Hôte applicatif", ip: `192.0.2.${100 + i}`, kind: "standalone", status: w.agent === "ok" ? "online" : "unknown", state: w.agent === "ok" ? "operational" : "unavailable", confirmed: w.agent === "ok", timestamps: { collectedAt: new Date().toISOString(), lastSuccessAt: new Date().toISOString(), lastSampleAt: new Date().toISOString(), lastChangeAt: new Date().toISOString(), lastConfirmedUpAt: new Date().toISOString() }, ...(w.agent === "ok" ? { cpuPercent: 20 + i * 5, ramPercent: 40 + i * 6, uptimeSeconds: 900_000 } : {}) }); return w; };
let scenario: Scenario = "functional"; let world: World = build(scenario);
runMigrations(); applyAllIntegrationSettings(); seedAdmin(); ensureDefaultHousehold();
process.env.SQUALE_IN_CONTAINER = "true";   // the synthetic Squale runs "in a container": the conservative protection mode is exercised for real
// ONE staged snapshot, installed as THE snapshot (getSnapshot() returns it), and refreshSnapshot() — which routes call after an action — is pointed at it.
// Previously the harness mutated the object it had read at boot while a route-triggered refreshSnapshot() REPLACED that object with live-integration data
// (19/20 services, 5/5 machines, NAS online instead of the staged 12/12, 4/4, deliberate stop): same variable name, two diverging objects.
let applySeq = 0; let appliedAt = "";
const stage = (): Snapshot => {
  const containers = empty ? [] : world.containers; const g = containerGuards({ containers });
  const s: Snapshot = { hosts: empty ? [] : world.hosts, services: empty ? [] : world.services, containers: containers.map((c: any) => (g.has(c.name) ? { ...c, guard: g.get(c.name) } : c)), generatedAt: new Date().toISOString() };
  installSnapshot(s); applySeq++; appliedAt = s.generatedAt; return s;
};
setRefreshOverride(() => getSnapshot());

const hits: Record<string, number> = { proxmox: 0, agent: 0, prometheus: 0 };
const serve = (port: number, name: string, h: (path: string, q: URLSearchParams) => { code: number; body: unknown }) => http.createServer((req, res) => {
  const u = new URL(req.url ?? "/", "http://x"); hits[name]++; const r = h(u.pathname, u.searchParams);
  res.writeHead(r.code, { "content-type": "application/json" }); res.end(JSON.stringify(r.body));
}).listen(port, "127.0.0.1");
serve(3110, "proxmox", (p) => proxmoxReply(p, world));
serve(3111, "agent", (p) => agentReply(p, world));
serve(3109, "prometheus", (p, q) => {
  if (world.prom === "down") return { code: 503, body: { status: "error" } };
  const qs = q.get("query") ?? "";
  // B3-05e: the real target list (SYNTHETIC). One machine has a relabelled instance (matched by its scraped address), one has no node exporter at all,
  // and the deliberately stopped NAS has a target that is down — which is not a failure.
  if (p === "/api/v1/targets") {
    const t = (job: string, instance: string, address: string, health = "up") => ({ labels: { job, instance }, discoveredLabels: { __address__: address }, scrapeUrl: `http://${address}/metrics`, health, lastScrape: new Date(Date.now() - 4000).toISOString(), scrapeInterval: "15s", lastError: health === "up" ? "" : "connection refused" });
    return { code: 200, body: { status: "success", data: { activeTargets: [t("node-pve", "192.0.2.10:9100", "192.0.2.10:9100"), t("node-docker", "192.0.2.24:9100", "192.0.2.24:9100"), t("cadvisor", "192.0.2.24:8080", "192.0.2.24:8080"), t("node-domotique", "domotique.lan:9100", "192.0.2.30:9100"), t("node-stockage", "192.0.2.22:9100", "192.0.2.22:9100", "down"), t("proxmox", "192.0.2.10:9221", "192.0.2.10:9221")] } } };
  }
  // B3-05e: like a real Prometheus, EVERY selector is filtered by its instance label — an unknown instance returns nothing, never another machine's series.
  // The stopped NAS has no sample after its stop (45 days ago): nothing in a 30-day window, its last figures only through a wider look-back.
  const instOf = /instance="([^"]+)"/.exec(qs)?.[1];
  const PROFILES: Record<string, { mounts: [string, (d: number, t: number) => number][]; stoppedAt?: number }> = {
    "192.0.2.10:9100": { mounts: [["/", () => 34], ["/mnt/pve-data", (d) => 61 + 0.04 * d]] },
    "192.0.2.24:9100": { mounts: [["/", (d, t) => 52 + 0.9 * d + Math.sin(t / 5000) * 0.3], ["/media/frigate", (d) => 62 + ((d % 4) / 4) * 26]] },   // "/" fills regularly; Frigate grows then its retention sweeps (a sawtooth)
    "domotique.lan:9100": { mounts: [["/", (_d, t) => 37 + Math.sin(t / 9000) * 0.2], ["/mnt/data", () => 22]] },
    "192.0.2.22:9100": { mounts: [["/", () => 78.8], ["/mnt/data", () => 41.2]], stoppedAt: Math.floor(Date.now() / 1000) - 26 * 3600 }   // stopped yesterday, like the Cockpit says: every page must agree on when the machine was last seen,
  };
  if (p === "/api/v1/query_range" && /node_filesystem/.test(qs)) {
    const prof = instOf ? PROFILES[instOf] : undefined;
    if (!prof) return { code: 200, body: { status: "success", data: { resultType: "matrix", result: [] } } };
    const a = Number(q.get("start")), b = Math.min(Number(q.get("end")), prof.stoppedAt ?? Infinity), st = Number(q.get("step")); const result = [];
    for (const [mount, f] of prof.mounts) { const values: [number, string][] = []; for (let t = a; t <= b; t += st) values.push([t, f((t - a) / 86400, t).toFixed(2)]); if (values.length) result.push({ metric: { mountpoint: mount, device: mount === "/" ? "/dev/mapper/pve-root" : mount.startsWith("/media") ? "/dev/sdb1" : "/dev/sdc1", fstype: "ext4" }, values }); }
    return { code: 200, body: { status: "success", data: { resultType: "matrix", result } } };
  }
  if (p === "/api/v1/query" && /topk/.test(qs)) {
    const cpu = /cpu/.test(qs); const rows = cpu ? [["frigate", 38.5], ["prometheus", 6.2], ["grafana", 3.1], ["mealie", 1.4]] : [["frigate", 1900 * 1048576], ["prometheus", 520 * 1048576], ["mealie", 280 * 1048576], ["grafana", 210 * 1048576]];
    return { code: 200, body: { status: "success", data: { resultType: "vector", result: rows.map(([name, v]) => ({ metric: { name }, value: [Math.floor(Date.now() / 1000), String(v)] })) } } };
  }
  if (p === "/api/v1/query_range" && instOf && !PROFILES[instOf]) return { code: 200, body: { status: "success", data: { resultType: "matrix", result: [] } } };
  if (p === "/api/v1/query_range" && instOf && PROFILES[instOf].stoppedAt && Number(q.get("start")) > PROFILES[instOf].stoppedAt!) return { code: 200, body: { status: "success", data: { resultType: "matrix", result: [] } } };
  if (p === "/api/v1/query_range") return { code: 200, body: { status: "success", data: { resultType: "matrix", result: [{ metric: {}, values: promSeries(q.get("query") ?? "", Number(q.get("start")), Number(q.get("end")), Number(q.get("step")), world) }] } } };
  if (p === "/api/v1/query" && instOf && (!PROFILES[instOf] || PROFILES[instOf].stoppedAt)) return { code: 200, body: { status: "success", data: { resultType: "vector", result: [] } } };   // unknown instance or stopped machine: no current value
  if (p === "/api/v1/query") return { code: 200, body: { status: "success", data: { resultType: "vector", result: [{ metric: {}, value: [Math.floor(Date.now() / 1000), "30"] }] } } };
  return { code: 404, body: {} };
});

for (const [port, which] of [[3112, "internal"], [3113, "independent"]] as const) http.createServer((req, res) => {
  const m = kumaMetrics(which, scenario);
  if (m === null) { req.socket.destroy(); return; }                                    // unreachable instance: connection cut
  res.writeHead(200, { "content-type": "text/plain" }); res.end(m);
}).listen(port, "127.0.0.1");

function seedTopology() {
  const base = seedNodes(); const extra = large ? largeSeed() : { nodes: [], edges: [] };
  const nodes = [...base.nodes, ...extra.nodes], edges = [...base.edges, ...extra.edges];
  const ins = db.prepare(`INSERT OR IGNORE INTO infra_nodes (id, type, kind, name, role, address, source, external_ref, review, expected, parent_id, critical, meta) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'accepted', ?, ?, ?, ?)`);
  const ie = db.prepare("INSERT OR IGNORE INTO infra_edges (id, from_id, to_id, kind) VALUES (?, ?, ?, ?)");
  db.transaction(() => { for (const n of nodes) ins.run(n.id, n.type, n.kind, n.name, n.role ?? "", n.address ?? "", n.ext ? "discovered" : "manual", n.ext ?? null, n.expected ?? "running", n.parent ?? null, n.critical ? 1 : 0, JSON.stringify(n.meta ?? {})); for (const [f, t, k] of edges) ie.run(`${f}->${k}->${t}`, f, t, k); })();
}

function apply(sc: Scenario) {
  scenario = sc; world = build(sc);
  if (empty) { stage(); return; }
  stage();
  db.prepare("UPDATE infra_nodes SET expected = ? WHERE id = 'nas'").run(sc === "nas-down" ? "running" : "stopped");
  // B3-05e lot 5: the NAS has been deliberately stopped for longer than any availability window (SYNTHETIC period), or is expected to run again
  db.prepare("DELETE FROM node_state_periods WHERE node_id = 'nas'").run();
  if (sc !== "nas-down") db.prepare("INSERT INTO node_state_periods (node_id, kind, started_at, reason) VALUES ('nas', 'stopped', ?, 'Arrêt volontaire (synthétique)')").run(new Date(Date.now() - 45 * 86_400_000).toISOString());
  db.prepare("UPDATE events SET active = 0, resolved_at = datetime('now') WHERE category = 'alert' AND active = 1").run();
  for (const a of world.alerts) raiseAlert(a.source, a.severity, a.message);
  void incidentsTick(getSnapshot());
}
setAlertListener(() => {});
if (!empty) {
  seedTopology();
  // a short, realistic activity history (the real event store; alerts come from the scenario)
  const hist: [string, string, string, string, number][] = [["system", "info", "monitoring", "Sauvegarde Proxmox terminée : docker (LXC 100)", 20], ["action", "info", "svc-dns-filtrant", "Protection DNS réactivée", 7], ["system", "info", "monitoring", "Arrêt volontaire : NAS", 26], ["system", "info", "monitoring", "Mise à jour détectée : 3 images Docker", 40], ["action", "info", "ct:grocy", "Redémarrage de grocy", 52]];
  for (const [c, s, src, m, hAgo] of hist) { eventsRepo.record({ category: c, severity: s, source: src, message: m, metadata: null } as any); db.prepare("UPDATE events SET created_at = ? WHERE message = ?").run(new Date(Date.now() - hAgo * 3_600_000).toISOString().replace("T", " ").slice(0, 19), m); }
}
apply("functional");
const app = createApp(); const server = http.createServer(app); const bc = createSnapshotBroadcaster(server);
setInterval(() => { if (!empty) world = build(scenario); const s = stage(); if (!empty) void incidentsTick(s); bc.broadcast(s); }, 10_000);
server.on("listening", async () => {
  if (!empty) await runDiscovery().then((r) => console.log("[recette] discovery", JSON.stringify(r))).catch((e) => console.log("[recette] discovery failed", e?.message));
  if (!empty && process.env.RECETTE_INFRA === "user") {
    // applications removed from the installation: still proposed, absent for a long time (obsolete) — a healthy collection no longer sees them
    for (const name of ["garminia", "whisper", "piper", "glances", "homarr", "homelab-control-center"]) db.prepare("INSERT OR IGNORE INTO infra_nodes (id, type, kind, name, source, external_ref, review, parent_id, meta, first_seen_at, last_seen_at, absent_since) VALUES (?, 'service', 'container', ?, 'discovered', ?, 'proposed', 'lxc-docker', ?, datetime('now', '-40 days'), datetime('now', '-20 days'), datetime('now', '-12 days'))").run(`discovered:docker:${name}`, name, `docker:${name}`, JSON.stringify({ containerNames: [name] }));
  }
  if (!empty) {
    // B3-05e lot 3 (SYNTHETIC ghosts): proposals that a healthy collection stopped seeing — one recently (absent), one long ago (obsolete) — and a Compose-recreation duplicate
    const now = Date.now(); const ghosts = db.prepare("SELECT id FROM infra_nodes WHERE source = 'discovered' AND review = 'proposed' AND kind = 'container' ORDER BY id LIMIT 3").all() as { id: string }[];
    ghosts.forEach((g, i) => { if (i < 2) db.prepare("UPDATE infra_nodes SET absent_since = ?, first_seen_at = ? WHERE id = ?").run(new Date(now - (i === 0 ? 5 * 3_600_000 : 9 * 86_400_000)).toISOString(), new Date(now - 30 * 86_400_000).toISOString(), g.id); });
    for (const [n, ref] of [["grafana", "grafana"], ["24d04b3ddbec_grafana", "24d04b3ddbec_grafana"]]) db.prepare("INSERT OR IGNORE INTO infra_nodes (id, type, kind, name, source, external_ref, review, parent_id, meta, first_seen_at, last_seen_at) VALUES (?, 'service', 'container', ?, 'discovered', ?, 'proposed', 'lxc-docker', ?, datetime('now', '-3 days'), datetime('now', '-3 days'))").run(`discovered:docker:${ref}-demo`, n, `docker:${ref}-demo`, JSON.stringify({ containerNames: [n] }));
  }
  setTimeout(() => bc.broadcast(getSnapshot()), 500);
});
http.createServer((req, res) => {
  if (req.url === "/state") {
    // Ground truth of the bench: what is staged, what the app serves right now, and whether they are the same thing.
    const served = getSnapshot(); const ex = expectationFor(scenario);
    const body = { scenario, applySeq, appliedAt, servedGeneratedAt: served.generatedAt, staged: digest(world), served: digest(served), consistent: JSON.stringify(digest(world)) === JSON.stringify(digest(served)), expectation: ex,
      identity: identityView().status, staleDiscarded: staleDiscardCount(), servedAgeMs: Date.now() - Date.parse(served.generatedAt) };
    res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify(body));
  }
  if (req.url === "/stats") { res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify(hits)); }
  const m = (req.url ?? "").match(/^\/scenario\/([a-z-]+)$/); const sc = m?.[1] as Scenario | undefined;
  if (!sc || !SCENARIOS.includes(sc)) { res.writeHead(404); return res.end("unknown scenario"); }
  apply(sc); bc.broadcast(getSnapshot()); res.end(`ok ${sc}\n`);
}).listen(4090, "127.0.0.1");
server.listen(env.port, () => console.log(`[recette] synthetic infra backend on :${env.port} (${empty ? "empty" : "realistic"}, control :4090)`));
