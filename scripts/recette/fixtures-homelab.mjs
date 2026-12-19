// SYNTHETIC Homelab data for the graphical prototypes. Injected at the network layer of the browser (page.route): the product code is
// untouched and nothing here is a measurement of a real infrastructure. Names are fictitious. Used by scripts/recette/prototypes.mjs only.
const NOW = Date.now();
const iso = (msAgo = 0) => new Date(NOW - msAgo).toISOString();
const ts = (ago = 5000) => ({ collectedAt: iso(ago), lastSuccessAt: iso(ago), lastSampleAt: iso(ago), lastChangeAt: iso(3_600_000), lastConfirmedUpAt: iso(ago) });
const H = (id, name, role, kind, status, state, extra = {}) => ({ id, name, role, ip: "", kind, status, state, confirmed: true, timestamps: ts(), lastSeenAt: iso(5000), ...extra });
const hosts = [
  H("h1", "Hyperviseur", "Virtualisation", "proxmox", "online", "operational", { cpuPercent: 38, ramPercent: 71, tempC: 54, uptimeSeconds: 1_840_000 }),
  H("h2", "NAS", "Stockage", "truenas", "degraded", "degraded", { cpuPercent: 12, ramPercent: 46, tempC: 41, uptimeSeconds: 5_200_000, stateReason: "Un disque signale des secteurs réalloués" }),
  H("h3", "Domotique", "Passerelle domotique", "standalone", "online", "operational", { cpuPercent: 9, ramPercent: 33, tempC: 49, uptimeSeconds: 902_000 }),
  H("h4", "Sauvegarde distante", "Copie hors site", "standalone", "unknown", "unavailable", { stateReason: "Aucune mesure reçue depuis 3 h", lastSeenAt: iso(10_800_000) }),
];
const S = (id, name, category, hostId, status, state, extra = {}) => ({ id, name, category, hostId, status, state, critical: false, confirmed: true, timestamps: ts(), ...extra });
const services = [
  S("s1", "Domotique", "home", "h3", "online", "operational", { critical: true, uptimeSeconds: 902_000, ramMb: 612 }),
  S("s2", "DNS filtrant", "network", "h1", "online", "operational", { critical: true, uptimeSeconds: 1_800_000, ramMb: 184 }),
  S("s3", "Caméras", "security", "h1", "degraded", "degraded", { critical: true, uptimeSeconds: 40_000, ramMb: 2210, stateReason: "Détection lente (3 fps)" }),
  S("s4", "Proxy inverse", "network", "h1", "online", "operational", { critical: true, uptimeSeconds: 1_700_000, ramMb: 96 }),
  S("s5", "Métriques", "monitoring", "h1", "online", "operational", { critical: true, uptimeSeconds: 1_700_000, ramMb: 740 }),
  S("s6", "Stockage réseau", "storage", "h2", "degraded", "degraded", { critical: true, stateReason: "Pool dégradé" }),
  S("s7", "Tableaux de bord", "monitoring", "h1", "online", "operational", { uptimeSeconds: 1_700_000, ramMb: 310 }),
  S("s8", "Passerelle Zigbee", "home", "h3", "online", "operational", { uptimeSeconds: 902_000, ramMb: 88 }),
  S("s9", "Courses & stock", "food", "h1", "online", "operational", { uptimeSeconds: 600_000, ramMb: 270 }),
  S("s10", "Recettes", "food", "h1", "online", "operational", { uptimeSeconds: 600_000, ramMb: 420 }),
  S("s11", "Sauvegardes", "storage", "h4", "unknown", "unavailable", { stateReason: "Hôte injoignable" }),
  S("s12", "Mises à jour", "system", "h1", "online", "stopped", { expected: "stopped", stateReason: "Arrêt volontaire" }),
];
const containers = ["domotique", "dns", "cameras", "proxy", "metriques", "dashboards", "zigbee", "stock", "recettes"].map((n, i) => ({
  id: `c${i}`, name: n, image: `registry.example.invalid/${n}:latest`, status: i === 2 ? "degraded" : "online", state: "running", uptimeSeconds: 600_000 + i * 10_000,
  cpuPercent: [2, 1, 22, 1, 6, 3, 1, 2, 4][i], ramMb: [612, 184, 2210, 96, 740, 310, 88, 270, 420][i], ports: [], createdAt: iso(9_000_000),
}));
const ev = (i, category, severity, source, message, ago, active = 0) => ({ id: `e${i}`, category, severity, source, message, metadata: null, active, created_at: iso(ago), resolved_at: active ? null : iso(ago - 60_000) });
const events = [
  ev(1, "alert", "warning", "h2", "NAS : un disque signale des secteurs réalloués", 1_200_000, 1),
  ev(2, "alert", "warning", "s3", "Caméras : détection lente (3 fps)", 2_400_000, 1),
  ev(3, "system", "info", "monitoring", "Arrêt volontaire : Mises à jour", 3_600_000),
  ev(4, "action", "info", "s2", "Protection DNS réactivée", 7_200_000),
  ev(5, "alert", "critical", "h4", "Sauvegarde distante : aucune mesure depuis 3 h", 10_800_000, 1),
  ev(6, "system", "info", "monitoring", "Sauvegarde chiffrée terminée", 14_400_000),
];
const series = (base, amp, n = 48, phase = 0) => Array.from({ length: n }, (_, i) => ({ t: Math.floor((NOW - (n - i) * 1_800_000) / 1000), v: Math.max(1, Math.min(99, base + amp * Math.sin(i / 4 + phase) + (i % 5) * 0.8)) }));
const nodes = [...hosts.map((h) => ({ id: h.id, type: "host", kind: h.kind, name: h.name, icon: null, role: h.role, address: "", review: "accepted", expected: "running", critical: false, parentId: null, live: { status: h.status, state: h.state, stateReason: h.stateReason, lastSeenAt: h.lastSeenAt, cpuPercent: h.cpuPercent, ramPercent: h.ramPercent, uptimeSeconds: h.uptimeSeconds } })),
  ...services.map((s) => ({ id: s.id, type: "service", kind: "service", name: s.name, icon: null, role: s.category, address: "", review: "accepted", expected: s.expected ?? "running", critical: s.critical, parentId: s.hostId, live: { status: s.status, state: s.state, stateReason: s.stateReason, lastSeenAt: iso(5000) } }))];
const edges = services.map((s) => ({ id: `${s.id}-h`, from: s.id, to: s.hostId, kind: "hosted_on" }));

/** Raw synthetic data, for the recette backend (backend-synthetic.ts), which serves it through the REAL routes and filtering. */
export const SYNTH = { NOW, hosts, services, containers, events, series };

export async function installHomelabFixtures(page, opts = {}) {
  if (process.env.RECETTE_SYNTHETIC) return;   // the recette backend already serves this data through the real routes and filtering
  const ids = opts.hostIds ?? null;   // optional host id remap (h1..h4 -> real registry ids) so widget settings validated by the real backend match
  const remap = (b) => (ids ? JSON.parse(JSON.stringify(b).replace(/"(h[1-4])"/g, (_, k) => `"${ids[k] ?? k}"`)) : b);
  await page.routeWebSocket("**/ws", (s) => s.close());
  await page.route((u) => u.pathname.startsWith("/api/"), async (route) => {
    const u = new URL(route.request().url()); const p = u.pathname; const json = (b) => route.fulfill({ json: remap(b) });
    if (route.request().method() !== "GET") return route.continue();
    const g = iso();
    if (p === "/api/hosts") return json({ hosts, generatedAt: g });
    if (p === "/api/services") return json({ services, generatedAt: g });
    if (p === "/api/containers") return json({ containers, generatedAt: g });
    if (p === "/api/events/alerts") return json({ alerts: events.filter((e) => e.active) });
    if (p === "/api/events") return json({ events });
    if (p === "/api/infra") return json({ nodes, edges, generatedAt: g, canManage: true });
    if (p === "/api/metrics/available") return json({ available: true });
    if (p === "/api/metrics/range") { const q = u.searchParams.get("promql") ?? ""; return json({ available: true, samples: series(q.includes("mem") || q.includes("ram") ? 62 : 28, q.includes("mem") ? 6 : 14, 48, q.length % 7) }); }
    if (p === "/api/updates") return json({ updates: [], checkedAt: g });
    return route.continue();
  });
}
export const FIXTURE_NOTE = "Données Homelab SYNTHÉTIQUES injectées dans le navigateur (aucune infrastructure réelle) — illustrent le rendu, ne qualifient rien.";
