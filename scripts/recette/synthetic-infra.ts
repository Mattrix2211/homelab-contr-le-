// SYNTHETIC realistic Homelab for the B3-05 recette: volumes close to a real home lab (one hypervisor, one LXC running Docker with ~24 containers in
// Compose stacks, a home-automation box, a gaming PC, a NAS that is voluntarily stopped). Every name and address is fictitious (192.0.2.0/24 is the
// documentation range). Nothing here is a measurement. The data is served through the REAL routes and permission filtering by backend-synthetic-infra.ts.
export type Scenario = "functional" | "degraded" | "hypervisor-outage" | "nas-down" | "stale" | "connection-errors" | "probe-conflict" | "independent-lost" | "identity-unknown";
export const SCENARIOS: Scenario[] = ["functional", "degraded", "hypervisor-outage", "nas-down", "stale", "connection-errors", "probe-conflict", "independent-lost", "identity-unknown"];

const iso = (ago = 0) => new Date(Date.now() - ago).toISOString();
const H = 3_600_000;

export interface NodeSeed { id: string; ext?: string; type: "host" | "service" | "device"; kind: string; name: string; role?: string; address?: string; parent?: string | null; critical?: boolean; expected?: "running" | "stopped"; meta?: Record<string, unknown>; group?: string }

// Compose stacks and their containers: [name, image, cpu %, ram MB, ram limit MB | null, service-node name or null (a container with a name = a "service" in the cockpit)]
type C = [string, string, number, number, number | null, string | null];
export const STACKS: Record<string, C[]> = {
  squale: [["squale-backend", "squale/backend:b3", 3, 168, 512, "Squale"], ["squale-frontend", "squale/frontend:b3", 0.4, 14, null, null], ["squale-agent", "squale/docker-agent:b3", 0.3, 38, 128, null], ["squale-finance-worker", "squale/finance-worker:b3", 0.2, 64, 256, null]],
  monitoring: [["prometheus", "prom/prometheus:v2", 5, 520, 1024, "Prometheus"], ["grafana", "grafana/grafana:11", 2, 210, 512, "Grafana"], ["cadvisor", "gcr.io/cadvisor/cadvisor:v0", 4, 95, null, null], ["node-exporter", "prom/node-exporter:v1", 0.6, 22, null, null], ["alertmanager", "prom/alertmanager:v0", 0.2, 30, null, null]],
  reseau: [["nginx-proxy-manager", "jc21/nginx-proxy-manager:2", 1, 140, null, "Proxy inverse"], ["adguard-home", "adguard/adguardhome:v0", 2, 120, 256, "DNS filtrant"], ["cloudflared", "cloudflare/cloudflared:2024", 0.3, 28, null, null]],
  securite: [["frigate", "ghcr.io/frigate/frigate:0.14", 38, 1860, 3072, "Caméras"], ["go2rtc", "alexxit/go2rtc:1", 4, 70, null, null]],
  supervision: [["uptime-kuma", "louislam/uptime-kuma:1", 1.2, 130, null, "Supervision de disponibilité"], ["portainer", "portainer/portainer-ce:2", 0.8, 96, null, "Portainer"]],
  maison: [["grocy", "lscr.io/linuxserver/grocy:4", 0.4, 90, null, "Stock & courses"], ["mealie", "ghcr.io/mealie-recipes/mealie:v1", 1.5, 280, 512, "Recettes"], ["mealie-db", "postgres:16", 0.6, 74, null, null], ["zigbee2mqtt", "koenkk/zigbee2mqtt:1", 0.8, 88, null, "Passerelle Zigbee"], ["mosquitto", "eclipse-mosquitto:2", 0.1, 8, null, null]],
  outils: [["ntfy", "binwiederhier/ntfy:v2", 0.1, 20, null, null], ["dozzle", "amir20/dozzle:v8", 0.2, 26, null, null]],
};
// RECETTE_INFRA=user: a scenario shaped like the product owner's installation (15 containers, one Compose-recreated Frigate name, removed applications left behind as obsolete
// proposals). Names are a QUALIFICATION SCENARIO only — nothing in the product depends on them.
if (process.env.RECETTE_INFRA === "user") {
  for (const k of Object.keys(STACKS)) delete STACKS[k];
  Object.assign(STACKS, {
    squale: [["squale-frontend", "squale/frontend:b3", 0.4, 14, null, null], ["squale-backend", "squale/backend:b3", 3, 168, 512, "Squale"], ["squale-docker-agent", "squale/docker-agent:b3", 0.3, 38, 128, null]],
    garmin: [["garmin-mcp", "garmin/mcp:1", 0.5, 80, null, "Garmin MCP"]],
    monitoring: [["prometheus", "prom/prometheus:v2", 5, 520, 1024, "Prometheus"], ["grafana", "grafana/grafana:11", 2, 210, 512, "Grafana"], ["cadvisor", "gcr.io/cadvisor/cadvisor:v0", 4, 95, null, null], ["node-exporter", "prom/node-exporter:v1", 0.6, 22, null, null], ["uptime-kuma", "louislam/uptime-kuma:1", 1.2, 130, null, "Supervision de disponibilité"], ["portainer", "portainer/portainer-ce:2", 0.8, 96, null, "Portainer"]],
    reseau: [["npm", "jc21/nginx-proxy-manager:2", 1, 140, null, "Proxy inverse"], ["adguardhome", "adguard/adguardhome:v0", 2, 120, 256, "DNS filtrant"]],
    maison: [["grocy", "lscr.io/linuxserver/grocy:4", 0.4, 90, null, "Stock & courses"], ["mealie", "ghcr.io/mealie-recipes/mealie:v1", 1.5, 280, 512, "Recettes"]],
    securite: [["frigate-old-old", "ghcr.io/frigate/frigate:0.14", 38, 1860, 3072, "Caméras"]],
  });
}
// Left OUT of the seeded topology on purpose: discovery proposes them, a human validates (outils is a whole new stack, the two others join an existing one).
export const UNSEEDED = new Set(["ntfy", "dozzle", "mealie-db", "go2rtc"]);
const slug = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export function seedNodes(): { nodes: NodeSeed[]; edges: [string, string, "depends_on" | "hosted_on" | "connected_to"][] } {
  const nodes: NodeSeed[] = [
    { id: "pve", type: "host", kind: "proxmox", name: "Hyperviseur", role: "Virtualisation", address: "192.0.2.10", critical: true, meta: { promInstance: "192.0.2.10:9100" } },
    { id: "lxc-docker", type: "host", kind: "lxc", name: "Docker (LXC 100)", role: "Hôte Docker", address: "192.0.2.24", parent: "pve", critical: true, meta: { dockerHost: true, vmid: 100, promInstance: "192.0.2.24:9100" } },
    { id: "ha", type: "host", kind: "standalone", name: "Domotique", role: "Passerelle domotique", address: "192.0.2.30", critical: true, meta: {} },
    { id: "pc-jeu", type: "host", kind: "standalone", name: "PC de jeu", role: "Poste Windows", address: "192.0.2.40", meta: {} },
    { id: "nas", type: "host", kind: "truenas", name: "NAS", role: "Stockage", address: "192.0.2.22", expected: "stopped", meta: {} },
    { id: "dev-routeur", type: "device", kind: "router", name: "Routeur", role: "Passerelle Internet", address: "192.0.2.1", meta: {} },
    { id: "dev-switch", type: "device", kind: "switch", name: "Commutateur", role: "Réseau local", address: "192.0.2.2", parent: "dev-routeur", meta: {} },
    { id: "svc-ha", type: "service", kind: "service", name: "Home Assistant", role: "home", parent: "ha", critical: true, meta: { category: "home", hostId: "ha" } },
  ];
  const edges: [string, string, "depends_on" | "hosted_on" | "connected_to"][] = [["pve", "dev-switch", "connected_to"], ["ha", "dev-switch", "connected_to"], ["pc-jeu", "dev-switch", "connected_to"], ["nas", "dev-switch", "connected_to"]];
  for (const [stack, list] of Object.entries(STACKS)) {
    if (stack === "outils") continue;
    nodes.push({ id: `discovered:stack:${stack}`, ext: `stack:${stack}`, type: "device", kind: "stack", name: stack, role: "Pile Compose", parent: "lxc-docker", meta: { composeProject: stack } });
    for (const [name, , , , , svc] of list) {
      if (UNSEEDED.has(name)) continue;
      if (svc) nodes.push({ id: `svc-${slug(svc)}`, type: "service", kind: "service", name: svc, role: stack, parent: `discovered:stack:${stack}`, critical: ["Proxy inverse", "DNS filtrant", "Caméras", "Prometheus"].includes(svc), meta: { category: stack, hostId: "lxc-docker", containerNames: [name] } });
      else nodes.push({ id: `ct:${name}`, type: "service", kind: "container", name, role: stack, parent: `discovered:stack:${stack}`, meta: { containerNames: [name], hostId: "lxc-docker" } });
    }
  }
  edges.push(["svc-grafana", "svc-prometheus", "depends_on"], ["svc-passerelle-zigbee", "ct:mosquitto", "depends_on"], ["svc-recettes", "svc-stock-courses", "depends_on"]);
  const ids = new Set(nodes.map((n) => n.id));   // a user-shaped scenario has fewer services: never an edge to a resource that is not seeded
  return { nodes, edges: edges.filter(([from, to]) => ids.has(from) && ids.has(to)) };
}

// ---- live state per scenario ----
type St = "operational" | "degraded" | "down" | "stopped" | "unavailable" | "stale" | "unknown";
const statusOf = (s: St) => (s === "operational" ? "online" : s === "degraded" ? "warning" : s === "down" ? "offline" : s === "stopped" ? "offline" : "unknown");
const ts = (ago: number) => ({ collectedAt: iso(ago), lastSuccessAt: iso(ago), lastSampleAt: iso(ago), lastChangeAt: iso(6 * H), lastConfirmedUpAt: iso(ago) });
const jitter = (seed: string, n = 1) => { let h = 7; for (const c of seed) h = (h * 31 + c.charCodeAt(0)) % 9973; return ((h % 100) / 100) * n; };

export interface World { hosts: any[]; services: any[]; containers: any[]; alerts: { source: string; severity: "warning" | "critical"; message: string }[]; pve: "ok" | "down"; prom: "ok" | "down" | "stale"; agent: "ok" | "down" }

export function buildWorld(sc: Scenario): World {
  const stale = sc === "stale", conn = sc === "connection-errors", pveDown = sc === "hypervisor-outage";
  const age = stale ? 3 * H : 4000;
  const h = (id: string, name: string, role: string, ip: string, kind: string, st: St, cpu: number, ram: number, temp: number | undefined, up: number, reason?: string, extra: any = {}) => ({
    id, name, role, ip, kind, status: statusOf(st), state: st, confirmed: st === "operational", timestamps: ts(age), lastSeenAt: st === "operational" || st === "degraded" ? iso(age) : iso(3 * H),
    ...(st === "operational" || st === "degraded" ? { cpuPercent: cpu, ramPercent: ram, tempC: temp, uptimeSeconds: up } : {}), stateReason: reason, ...extra,
  });
  const okOr = (st: St): St => (stale ? "stale" : conn ? "unavailable" : st);
  const hosts = [
    h("pve", "Hyperviseur", "Virtualisation", "192.0.2.10", "proxmox", pveDown ? "down" : okOr("operational"), 34, 67, 52, 2_900_000, pveDown ? "Aucune réponse du nœud Proxmox" : stale ? "Dernière mesure il y a 3 h" : conn ? "Connexion à Proxmox impossible" : undefined),
    h("lxc-docker", "Docker (LXC 100)", "Hôte Docker", "192.0.2.24", "standalone", pveDown ? "unavailable" : okOr(sc === "degraded" ? "degraded" : "operational"), sc === "degraded" ? 71 : 29, sc === "degraded" ? 88 : 61, undefined, 1_700_000, pveDown ? "Hyperviseur hors ligne : l’hôte ne peut pas répondre" : sc === "degraded" ? "Mémoire élevée (88 %)" : stale ? "Dernière mesure il y a 3 h" : conn ? "Prometheus injoignable" : undefined),
    h("ha", "Domotique", "Passerelle domotique", "192.0.2.30", "standalone", okOr("operational"), 11, 38, 49, 900_000, stale ? "Dernière mesure il y a 3 h" : conn ? "Prometheus injoignable" : undefined),
    h("pc-jeu", "PC de jeu", "Poste Windows", "192.0.2.40", "standalone", stale ? "stale" : conn ? "unavailable" : "operational", 7, 44, 41, 120_000),
    sc === "nas-down"
      ? h("nas", "NAS", "Stockage", "192.0.2.22", "truenas", "down", 0, 0, undefined, 0, "Aucune réponse alors que le NAS devrait tourner", { expected: "running" })
      : h("nas", "NAS", "Stockage", "192.0.2.22", "truenas", "stopped", 0, 0, undefined, 0, "Arrêt volontaire", { expected: "stopped", lastSeenAt: iso(26 * H) }),
  ];
  const containers: any[] = []; const services: any[] = [];
  const dockerUp = !pveDown && !conn;
  if (dockerUp) {
    for (const [stack, list] of Object.entries(STACKS)) for (const [name, image, cpu, ram, limit, svc] of list) {
      let cst: St = stale ? "stale" : "operational"; let health: string | undefined = "healthy"; let reason: string | undefined; let ramMb = ram, c = cpu;
      if (sc === "degraded") {
        if (name === "frigate") { cst = "degraded"; health = "unhealthy"; reason = "Santé Docker : unhealthy"; c = 92; ramMb = 2950; }
        if (name === "mealie") { ramMb = 486; }                 // 95 % of a real 512 MB limit
        if (name === "cadvisor") { cst = "degraded"; health = undefined; c = 97; }
        if (name === "ntfy") { cst = "down"; }
      }
      const stopped = name === "dozzle" && sc === "functional";      // a stopped container: listed, never counted as healthy
      containers.push({ id: `c-${slug(name)}`, name, image, status: stopped ? "offline" : statusOf(cst), state: stopped ? "exited" : cst === "down" ? "restarting" : "running", health: stopped ? undefined : health,
        uptimeSeconds: stopped ? 0 : 400_000 + Math.round(jitter(name) * 900_000), cpuPercent: stopped ? 0 : Math.round(c * 10) / 10, ramMb: stopped ? 0 : ramMb, ramLimitMb: limit ?? undefined, ports: [], createdAt: iso(9 * 24 * H), stack });
      if (svc) services.push({ id: `svc-${slug(svc)}`, name: svc, category: stack, hostId: "lxc-docker", containerName: name, status: statusOf(cst), state: cst, critical: ["Proxy inverse", "DNS filtrant", "Caméras", "Prometheus"].includes(svc), confirmed: cst === "operational", timestamps: ts(age), lastSeenAt: iso(age), stateReason: reason, uptimeSeconds: 600_000, ramMb });
    }
  } else {
    for (const [stack, list] of Object.entries(STACKS)) for (const [, , , , , svc] of list) if (svc)
      services.push({ id: `svc-${slug(svc)}`, name: svc, category: stack, hostId: "lxc-docker", status: "unknown", state: "unavailable", critical: ["Proxy inverse", "DNS filtrant", "Caméras", "Prometheus"].includes(svc), confirmed: false, timestamps: ts(3 * H), lastSeenAt: iso(3 * H), stateReason: pveDown ? "Hôte Docker injoignable (hyperviseur hors ligne)" : "Agent Docker injoignable" });
  }
  services.push({ id: "svc-ha", name: "Home Assistant", category: "home", hostId: "ha", status: stale ? "unknown" : conn ? "unknown" : "online", state: stale ? "stale" : conn ? "unavailable" : "operational", critical: true, confirmed: !stale && !conn, timestamps: ts(age), lastSeenAt: iso(age), uptimeSeconds: 900_000, ramMb: 710 });
  // What the REAL agent reports for Squale's own services: the Compose role label and, on the agent's own container, `self`.
  // Scenario "identity-unknown" removes those markers AND the stack (an old Compose file, custom host name): Squale must then refuse every interruption.
  for (const c of containers) if (/^squale-(backend|frontend|agent)$/.test(c.name)) {
    if (sc === "identity-unknown") delete c.stack; else { c.squaleRole = "core"; if (c.name === "squale-agent") c.self = true; }
  }
  const alerts: World["alerts"] = [];
  if (sc === "degraded") alerts.push({ source: "svc-cameras", severity: "warning", message: "Caméras : santé Docker « unhealthy », CPU à 92 %" }, { source: "lxc-docker", severity: "warning", message: "Docker (LXC 100) : mémoire élevée (88 %)" }, { source: "ct:cadvisor", severity: "warning", message: "cadvisor : CPU à 97 % d’un cœur" });
  if (pveDown) alerts.push({ source: "host:pve", severity: "critical", message: "Hyperviseur est hors ligne — 4 service(s) dépendant(s) touché(s) : DNS filtrant, Proxy inverse, Caméras, Prometheus" });
  if (sc === "nas-down") alerts.push({ source: "host:nas", severity: "critical", message: "NAS est hors ligne alors qu’il devrait tourner" });
  if (stale) alerts.push({ source: "monitoring", severity: "warning", message: "Données de supervision anciennes : dernière mesure il y a 3 h" });
  if (conn) alerts.push({ source: "integration:prometheus", severity: "warning", message: "Prometheus injoignable" }, { source: "integration:docker", severity: "warning", message: "Agent Docker injoignable" });
  return { hosts, services, containers, alerts, pve: pveDown || conn ? "down" : "ok", prom: conn ? "down" : stale ? "stale" : "ok", agent: dockerUp ? "ok" : "down" };
}

// ---- fake integrations (Proxmox API, Docker agent, Prometheus) ----
const GB = 1024 ** 3;
export const GUESTS = [
  { vmid: 100, name: "docker", status: "running", cpu: 0.29, mem: 4.9 * GB, maxmem: 8 * GB, disk: 21 * GB, maxdisk: 60 * GB, uptime: 1_700_000, type: "lxc", snaps: 2 },
  { vmid: 101, name: "utilitaires", status: "running", cpu: 0.02, mem: 0.3 * GB, maxmem: 1 * GB, disk: 3 * GB, maxdisk: 8 * GB, uptime: 1_500_000, type: "lxc", snaps: 0 },
  { vmid: 200, name: "bac-a-sable", status: "stopped", cpu: 0, mem: 0, maxmem: 4 * GB, disk: 0, maxdisk: 32 * GB, uptime: 0, type: "qemu", snaps: 1 },
];
export function proxmoxReply(path: string, w: World): { code: number; body: unknown } {
  if (w.pve === "down") return { code: 500, body: { errors: "synthetic outage" } };
  const d = (data: unknown) => ({ code: 200, body: { data } });
  if (path === "/api2/json/nodes") return d([{ node: "pve" }]);
  if (path.endsWith("/status")) return d({ uptime: 2_900_000, cpu: 0.34, memory: { used: 5.4 * GB, total: 8 * GB }, rootfs: { used: 38 * GB, total: 94 * GB } });
  if (path.endsWith("/qemu")) return d(GUESTS.filter((g) => g.type === "qemu"));
  if (path.endsWith("/lxc")) return d(GUESTS.filter((g) => g.type === "lxc"));
  if (path.endsWith("/storage")) return d([{ storage: "local", type: "dir", content: "iso,backup", used: 9 * GB, total: 94 * GB, active: 1, shared: 0 }, { storage: "local-lvm", type: "lvmthin", content: "rootdir,images", used: 31 * GB, total: 180 * GB, active: 1, shared: 0 }]);
  if (/\/storage\/[^/]+\/content/.test(path)) return d([{ volid: "local:backup/vzdump-lxc-100", vmid: 100, size: 2.1 * GB, ctime: Math.floor((Date.now() - 20 * H) / 1000) }, { volid: "local:backup/vzdump-lxc-101", vmid: 101, size: 0.4 * GB, ctime: Math.floor((Date.now() - 6 * 24 * H) / 1000) }]);
  const sn = path.match(/\/(?:qemu|lxc)\/(\d+)\/snapshot$/); if (sn) { const g = GUESTS.find((x) => x.vmid === Number(sn[1])); return d([{ name: "current" }, ...Array.from({ length: g?.snaps ?? 0 }, (_, i) => ({ name: `snap${i}` }))]); }
  if (path.endsWith("/tasks")) return d([{ upid: "UPID:pve:1", type: "vzdump", id: "100", user: "root@pam", status: "OK", starttime: Math.floor((Date.now() - 20 * H) / 1000), endtime: Math.floor((Date.now() - 20 * H + 240_000) / 1000) }, { upid: "UPID:pve:2", type: "vzdump", id: "101", user: "root@pam", status: "OK", starttime: Math.floor((Date.now() - 6 * 24 * H) / 1000), endtime: Math.floor((Date.now() - 6 * 24 * H + 60_000) / 1000) }, { upid: "UPID:pve:3", type: "vzstart", id: "100", user: "root@pam", status: "OK", starttime: Math.floor((Date.now() - 19 * 24 * H) / 1000), endtime: Math.floor((Date.now() - 19 * 24 * H + 9000) / 1000) }]);
  return { code: 404, body: {} };
}
export function agentReply(path: string, w: World): { code: number; body: unknown } {
  if (path === "/v1/health") return { code: 200, body: { ok: true } };
  if (w.agent === "down") return { code: 502, body: { error: "synthetic_outage" } };
  if (path === "/v1/containers") return { code: 200, body: { containers: w.containers } };
  if (/^\/v1\/containers\/[^/]+\/actions$/.test(path)) return { code: 200, body: { ok: true } };   // accepted; the synthetic world does not change (nothing real is ever touched)
  const m = path.match(/^\/v1\/containers\/([^/]+)\/(inspect|logs)/);
  if (m) {
    const c = w.containers.find((x) => x.id === m[1]); if (!c) return { code: 404, body: { error: "not_found" } };
    if (m[2] === "logs") return { code: 200, body: { logs: [`${iso(60_000)} ${c.name} started`, `${iso(40_000)} request GET /health 200`, `${iso(20_000)} config: api_token=sk-synthetic-NOT-A-REAL-SECRET-0123456789`, `${iso(5_000)} Authorization: Bearer synthetic.fake.token`, c.status === "warning" ? `${iso(2_000)} WARN slow detection (3 fps)` : `${iso(2_000)} ok`].join("\n") } };
    const bad = c.health === "unhealthy" || c.state === "restarting";
    return { code: 200, body: { detail: { restartCount: bad ? 6 : 0, restartPolicy: "unless-stopped", startedAt: iso((c.uptimeSeconds ?? 0) * 1000), finishedAt: null, exitCode: null, oomKilled: false,
      health: c.health ? { status: c.health, failingStreak: bad ? 5 : 0, lastCheckAt: iso(15_000) } : null, image: c.image, imageId: "sha256:synthetic", memoryLimitMb: c.ramLimitMb ?? null, cpuLimitCores: null,
      mounts: [{ type: "volume", name: `${c.name}-data`, destination: "/data", rw: true }], networks: [{ name: `${c.stack}_default`, ip: "172.20.0.5" }], ports: [] } } };
  }
  if (path === "/v1/usage") return { code: 200, body: { usage: { images: { count: 31, sizeBytes: 9.2 * GB, unusedCount: 6, reclaimableBytes: 2.1 * GB, unused: [{ id: "sha256:aaaa", tags: ["old/app:1"], sizeBytes: 0.9 * GB }, { id: "sha256:bbbb", tags: [], sizeBytes: 0.5 * GB }] }, buildCache: { count: 12, sizeBytes: 0.7 * GB, reclaimableBytes: 0.7 * GB }, volumes: { count: 22, sizeBytes: 4.4 * GB, unusedCount: 3, reclaimableBytes: 0.2 * GB }, measuredAt: iso(30_000) } } };
  return { code: 404, body: {} };
}
/** Hardware the synthetic hosts represent (cores, RAM, root disk, link speed) — the physical bounds every simulated series must respect. */
export const HW: Record<string, { cores: number; ramBytes: number; diskBytes: number; hasTemp: boolean }> = {
  "192.0.2.10:9100": { cores: 4, ramBytes: 8 * GB, diskBytes: 94 * GB, hasTemp: true },      // the hypervisor: 8 GiB physical RAM
  "192.0.2.24:9100": { cores: 4, ramBytes: 8 * GB, diskBytes: 60 * GB, hasTemp: false },     // LXC 100: 4 vCPU, 8 GiB allotted
  "192.0.2.30:9100": { cores: 4, ramBytes: 4 * GB, diskBytes: 32 * GB, hasTemp: true },
};
export const LINK_BYTES_PER_SEC = 125_000_000;   // 1 Gb/s Ethernet
/** Deterministic pseudo-noise in [-1, 1] (a smooth daily rhythm plus small jitter), never random between calls. */
const wave = (i: number, ph: number) => Math.sin(i / 9 + ph) * 0.6 + Math.sin(i / 2.3 + ph * 2) * 0.15 + Math.sin(i * 1.7 + ph) * 0.05;
const hash = (str: string) => { let h = 7; for (const c of str) h = (h * 31 + c.charCodeAt(0)) % 9973; return h; };
/** Prometheus range reply, shaped by the metric the REAL query asks for and by the simulated machine / container it targets. Ends 3 h ago in the "stale" scenario. */
export function promSeries(q: string, start: number, end: number, step: number, w: World): [number, string][] {
  const inst = q.match(/instance="([^"]+)"/)?.[1]; const cname = q.match(/name="([^"]+)"/)?.[1];
  const host = inst ? w.hosts.find((h) => h.ip && inst.startsWith(h.ip)) : undefined; const hw = inst ? HW[inst] : undefined;
  const ctr = cname ? w.containers.find((c) => c.name === cname) : undefined;
  if (inst && (!host || !hw)) return [];                    // no exporter on this machine (e.g. the stopped NAS): no data, never invented
  if (cname && (!ctr || ctr.state === "exited")) return [];   // a stopped container exports nothing
  const ph = hash(inst ?? cname ?? q) % 7; const shift = w.prom === "stale" ? 3 * 3600 : 0; const out: [number, string][] = [];
  const val = (i: number): number | null => {
    const n = wave(i, ph);
    if (hw && host) {
      const cpu = host.cpuPercent ?? 20, ram = host.ramPercent ?? 50;
      if (/node_cpu_seconds_total/.test(q)) return clamp(cpu + n * cpu * 0.5, 1, 100);
      if (/node_load1/.test(q)) return Math.max(0.02, (cpu / 100) * hw.cores * (1 + n * 0.4));
      if (/MemAvailable/.test(q) && /100 \*/.test(q)) return clamp(ram + n * 3, 5, 97);
      if (/MemAvailable/.test(q)) return clamp(ram + n * 3, 5, 97) / 100 * hw.ramBytes;
      if (/SwapFree/.test(q)) return clamp(3 + n * 2, 0, 100);
      if (/hwmon_temp/.test(q)) return hw.hasTemp ? 50 + n * 4 + (host.tempC ?? 0) * 0 : null;
      if (/filesystem_avail/.test(q)) return clamp(40 + i * 0.002, 0, 100);
      if (/disk_read/.test(q)) return Math.max(0, 40_000 + n * 30_000);
      if (/disk_written/.test(q)) return Math.max(0, 180_000 + n * 120_000 + (i % 40 === 0 ? 8_000_000 : 0));
      if (/network_receive/.test(q)) return Math.max(0, 90_000 + n * 70_000);
      if (/network_transmit/.test(q)) return Math.max(0, 60_000 + n * 45_000);
    }
    if (ctr) {
      const cpu = (ctr.cpuPercent ?? 1) / 100, ramB = (ctr.ramMb ?? 10) * 1024 * 1024;
      if (/container_cpu_usage/.test(q)) return Math.max(0.0005, cpu * (1 + n * 0.5));
      if (/container_memory_working_set/.test(q)) return Math.max(1_000_000, ramB * (1 + n * 0.03));
      if (/network_receive/.test(q)) return Math.max(0, (2000 + cpu * 400_000) * (1 + n * 0.6));
      if (/network_transmit/.test(q)) return Math.max(0, (1500 + cpu * 250_000) * (1 + n * 0.6));
      if (/fs_reads/.test(q)) return Math.max(0, 3000 * (1 + n));
      if (/fs_writes/.test(q)) return Math.max(0, 12_000 * (1 + n));
    }
    return null;
  };
  for (let t = start, i = 0; t <= end - shift; t += step, i++) { const v = val(i); if (v === null) return []; out.push([t, v.toFixed(4)]); }
  return out;
}
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

// ---- Uptime Kuma /metrics (two simulated instances: "internal" runs inside the Docker LXC, "independent" on the home-automation gateway) ----
const KUMA_MONITORS = ["Hyperviseur", "Domotique", "Home Assistant", "Proxy inverse", "DNS filtrant", "Caméras", "Prometheus"];
/** Prometheus text exposition of one instance, or null when that instance cannot answer (the internal one dies with its LXC). */
export function kumaMetrics(which: "internal" | "independent", sc: Scenario): string | null {
  if (which === "internal" && sc === "hypervisor-outage") return null;                 // the LXC hosting it is down with the hypervisor
  if (which === "independent" && sc === "independent-lost") return null;
  const lxcServices = new Set(["Proxy inverse", "DNS filtrant", "Caméras", "Prometheus"]);
  const lines: string[] = [];
  for (const name of KUMA_MONITORS) {
    let st = 1;
    if (sc === "hypervisor-outage" && which === "independent" && (name === "Hyperviseur" || lxcServices.has(name))) st = 0;
    if (sc === "probe-conflict" && name === "Proxy inverse" && which === "internal") st = 0;     // seen down from inside only
    if (sc === "degraded" && name === "Caméras") st = which === "internal" ? 2 : 1;               // pending on one side
    const rt = st === 1 ? 20 + Math.round(jitter(name + which, 60)) : -1;
    lines.push(`monitor_status{monitor_name="${name}",monitor_type="http"} ${st}`, `monitor_response_time{monitor_name="${name}",monitor_type="http"} ${rt}`);
  }
  return lines.join("\n") + "\n";
}

// ---- large synthetic infrastructure (RECETTE_INFRA=large): ~600 resources to check topology legibility and performance ----
export const LARGE = { stacks: 40, perStack: 12, extraHosts: 6 };
const rnd = (seed: string) => jitter(seed, 1);
export function largeSeed(): { nodes: NodeSeed[]; edges: [string, string, "depends_on" | "hosted_on" | "connected_to"][] } {
  const nodes: NodeSeed[] = []; const edges: [string, string, "depends_on" | "hosted_on" | "connected_to"][] = [];
  for (let h = 1; h <= LARGE.extraHosts; h++) nodes.push({ id: `lxc-x${h}`, type: "host", kind: "lxc", name: `Machine ${h < 10 ? "0" : ""}${h}`, role: "Hôte applicatif", address: `192.0.2.${100 + h}`, parent: "pve", meta: { promInstance: `192.0.2.${100 + h}:9100` } });
  for (let s = 1; s <= LARGE.stacks; s++) {
    const sid = `discovered:stack:pile-${s < 10 ? "0" : ""}${s}`, host = s % 7 === 0 ? "lxc-docker" : `lxc-x${(s % LARGE.extraHosts) + 1}`, tag = s < 10 ? `0${s}` : `${s}`;
    nodes.push({ id: sid, ext: `stack:pile-${tag}`, type: "device", kind: "stack", name: `pile-${tag}`, role: "Pile Compose", parent: host, meta: {} });
    for (let c = 1; c <= LARGE.perStack; c++) {
      const cn = `app-${tag}-${c < 10 ? "0" : ""}${c}`;
      nodes.push({ id: `ct:${cn}`, ext: `docker:${cn}`, type: "service", kind: "container", name: cn, role: `pile-${tag}`, parent: sid, meta: { containerNames: [cn], hostId: host } });
      if (c > 1 && rnd(cn) > 0.55) edges.push([`ct:${cn}`, `ct:app-${tag}-${c - 1 < 10 ? "0" : ""}${c - 1}`, "depends_on"]);
    }
  }
  return { nodes, edges };
}
export function largeContainers(sc: Scenario): any[] {
  const out: any[] = [];
  for (let s = 1; s <= LARGE.stacks; s++) for (let c = 1; c <= LARGE.perStack; c++) {
    const tag = s < 10 ? `0${s}` : `${s}`, name = `app-${tag}-${c < 10 ? "0" : ""}${c}`, r = rnd(name);
    const bad = sc === "degraded" && r > 0.97, stopped = r < 0.004;
    out.push({ id: `c-${name}`, name, image: `registre.invalid/${name}:1`, status: stopped || bad ? "offline" : "online", state: stopped ? "exited" : bad ? "restarting" : "running", health: stopped ? undefined : bad ? "unhealthy" : "healthy",
      uptimeSeconds: stopped ? 0 : 300_000 + Math.round(r * 900_000), cpuPercent: stopped ? 0 : Math.round((0.4 + r * 14) * 10) / 10, ramMb: stopped ? 0 : Math.round(60 + r * 700), ports: [], createdAt: iso(9 * 24 * H), stack: `pile-${tag}` });
  }
  return out;
}

// ---- what each scenario MUST look like: the recette bench refuses to take a capture unless the app serves exactly this ----
export interface Expectation {
  incidents: [number, number];          // active incidents, min..max (the engine runs on its own 10 s clock)
  deliberateStopped: number;            // resources deliberately stopped (never counted as failures)
  kuma: { internal: boolean; independent: boolean };   // which measurement sources answer
  protection: "stack" | "unknown" | "no_inventory";      // how Squale recognises itself
}
export function expectationFor(sc: Scenario): Expectation {
  const incidents: Record<Scenario, [number, number]> = { functional: [0, 0], degraded: [0, 0], "hypervisor-outage": [1, 1], "nas-down": [1, 1], stale: [0, 0], "connection-errors": [0, 0], "probe-conflict": [1, 2], "independent-lost": [0, 0], "identity-unknown": [0, 0] };
  return { incidents: incidents[sc], deliberateStopped: sc === "nas-down" ? 0 : 1, kuma: { internal: kumaMetrics("internal", sc) !== null, independent: kumaMetrics("independent", sc) !== null }, protection: sc === "identity-unknown" ? "unknown" : sc === "hypervisor-outage" || sc === "connection-errors" ? "no_inventory" : "stack" };
}
/** Compact, comparable digest of a snapshot (counts and states, no timestamps): the staged world and what the app serves must be identical. */
export function digest(x: { hosts: any[]; services: any[]; containers: any[] }) {
  const tally = (a: any[], f: (v: any) => string) => { const m: Record<string, number> = {}; for (const v of a) m[f(v)] = (m[f(v)] ?? 0) + 1; return Object.fromEntries(Object.entries(m).sort()); };
  return { hosts: x.hosts.length, services: x.services.length, containers: x.containers.length, hostStates: tally(x.hosts, (h) => h.state ?? h.status), serviceStates: tally(x.services, (v) => v.state ?? v.status), containerStates: tally(x.containers, (c) => c.state) };
}
