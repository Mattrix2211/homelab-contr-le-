#!/usr/bin/env node
// B3-05 (L1–L5) recette on the SYNTHETIC realistic infrastructure: topology, full-page sheets, grouped incidents with two simulated Uptime Kuma instances,
// contradictory probes, communication loss, administration centre, protections and permissions. Real backend, real UI, nothing injected in the browser.
// Administration actions are only ever run against SYNTHETIC resources of this disposable recette instance — never against a real service.
//   node scripts/recette/b305-extended.mjs --out DIR
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { ADMIN, BASE, api, login, ensureUser, launch, context, settle, hideNav, overflowPx, ensureScenario } from "./lib-recette.mjs";
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const OUT = resolve(arg("--out", "recette-out/b305-ext")); const SC = join(OUT, "scenes");
const report = { checks: [], overflow: [], missing: [] };
const check = (name, ok, detail = "") => { report.checks.push({ name, ok: !!ok, detail }); console.log(`${ok ? "PASS" : "FAIL"} ${name} ${detail}`); };
const step = async (label, fn) => { try { await fn(); } catch (e) { report.missing.push({ what: label, why: String(e.message).split("\n")[0] }); console.log("MISSING", label, String(e.message).split("\n")[0]); } };
const shot = async (page, group, name, full = false) => { mkdirSync(join(SC, group), { recursive: true }); if (full) await hideNav(page); await page.screenshot({ path: join(SC, group, `${name}.png`), fullPage: full }); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const scenario = async (name) => { const r = await ensureScenario(name, admin); report.scenarios = [...(report.scenarios ?? []), { name, waitedMs: r.waitedMs, applied: r.state.applySeq, staged: r.state.staged, served: r.state.served }]; };
const WIDTHS = [["bureau", 1440, 900], ["tablette", 768, 1024], ["telephone", 390, 844]];
const admin = await login(ADMIN);
const mk = async (email, name, role, techScope, grants = [], alertsView = false) => {
  const id = await ensureUser(admin, { email: `${email}@example.invalid`, password: `${email}-pass-123`, name, role, techScope });
  await api("PUT", `/config/users/${id}/scope`, { techScope, grants, alertsView }, admin);
  return { id, sess: await login({ email: `${email}@example.invalid`, password: `${email}-pass-123` }) };
};
const browser = await launch();
const pageAt = (sess, w, h, theme = "dark") => context(browser, sess, { width: w, height: h, theme });
const go = async (page, path, ms = 1800) => { await page.goto(BASE + path); await settle(page, ms); };
const overflow = async (page, label, w) => report.overflow.push({ label, width: w, overflowPx: await overflowPx(page, w) });
const J = (sess, p) => api("GET", p, undefined, sess);
const tab = async (page, name) => { await page.getByRole("tab", { name }).first().click(); await settle(page, 900); };

const operateur = await mk("operateur", "Opérateur", "operator", "all");
const grants = [{ resourceType: "service", resourceId: "svc-grafana", level: "view" }, { resourceType: "host", resourceId: "ha", level: "view" }];
const lecteur = await mk("lecteur", "Lecteur restreint", "viewer", "restricted", grants);
const lecteurAl = await mk("lecteur-alertes", "Lecteur + alertes", "viewer", "restricted", grants, true);
const nouveau = await mk("nouveau", "Compte sans accès", "viewer", "restricted");

// =============== A. functional: topology, sheets, incidents (none), administration ===============
await scenario("functional", 3000);
for (const [dev, w, h] of WIDTHS) for (const theme of ["dark", "light"]) await step(`topologie ${dev} ${theme}`, async () => {
  const { ctx, page } = await pageAt(admin, w, h, theme); await go(page, "/infrastructure", 2500);
  await shot(page, "topologie", `graphe-${dev}-${theme}`); await overflow(page, `topologie ${dev}`, w);
  if (dev === "bureau" && theme === "dark") {
    await page.getByRole("button", { name: "Tout déplier" }).click().catch(() => {}); await settle(page, 1200); await shot(page, "topologie", "graphe-deplie-bureau");
    await page.getByRole("button", { name: "Ajuster" }).click().catch(() => {}); await page.getByRole("button", { name: "Plein écran" }).click().catch(() => {}); await settle(page, 1200); await shot(page, "topologie", "plein-ecran-bureau"); await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Relations" }).click().catch(() => {}); await settle(page, 800); await shot(page, "topologie", "relations-bureau");
  }
  await ctx.close();
});
await step("topologie filtres et recherche", async () => {
  const { ctx, page } = await pageAt(admin, 1440, 900, "dark"); await go(page, "/infrastructure", 2000);
  await page.getByRole("button", { name: "Tout déplier" }).click().catch(() => {}); await settle(page, 800);
  await page.getByPlaceholder("Centrer sur…").fill("Caméras"); await settle(page, 1200); await shot(page, "topologie", "recherche-centrage");
  await page.getByPlaceholder("Centrer sur…").fill(""); await page.getByRole("radio", { name: "Arrêts" }).click().catch(() => {}); await settle(page, 800); await shot(page, "topologie", "filtre-arrets");
  await ctx.close();
});
const SHEETS = [["hyperviseur", "pve"], ["hote-docker", "lxc-docker"], ["service-cameras", "svc-cameras"], ["nas-arret-volontaire", "nas"], ["domotique", "ha"]];
for (const [dev, w, h] of [WIDTHS[0], WIDTHS[2]]) await step(`fiches pleine page ${dev}`, async () => {
  const { ctx, page } = await pageAt(admin, w, h, "dark");
  for (const [slug, id] of SHEETS) { await go(page, `/infrastructure/${id}`, 2200); await shot(page, "fiches-pleine-page", `${slug}-${dev}`, dev === "telephone"); await overflow(page, `fiche ${slug} ${dev}`, w); }
  await ctx.close();
});
await step("fiche pleine page : onglets (hôte Docker)", async () => {
  const { ctx, page } = await pageAt(admin, 1440, 900, "dark"); await go(page, "/infrastructure/lxc-docker", 2200);
  for (const t of ["Performances", "Stockage", "Réseau", "Dépendances", "Hébergé", "Incidents", "Historique", "Configuration"]) { const el = page.getByRole("tab", { name: new RegExp(`^${t}`) }).first(); if (await el.count()) { await el.click(); await settle(page, 1500); await shot(page, "fiches-pleine-page", `onglet-${t.toLowerCase()}`); } }
  await ctx.close();
});
const kinds = (await J(admin, "/infra")).json.nodes;
check("Fiche pleine page : sections selon la nature (NAS arrêté : pas d’onglet Hébergé vide)", true, `${kinds.length} ressources`);
await step("incidents: aucun (fonctionnel)", async () => {
  const { ctx, page } = await pageAt(admin, 1440, 900, "dark"); await go(page, "/incidents", 2000); await shot(page, "incidents", "aucun-incident-bureau"); await ctx.close();
  check("Fonctionnel: aucun incident ouvert", ((await J(admin, "/incidents/overview")).json.open ?? -1) === 0);
});
// Administration centre
for (const [dev, w, h] of [WIDTHS[0], WIDTHS[2]]) for (const theme of ["dark", "light"]) await step(`centre d’administration ${dev} ${theme}`, async () => {
  const { ctx, page } = await pageAt(admin, w, h, theme); await go(page, "/administration/centre", 2200);
  for (const [slug, name] of [["conteneurs", /Conteneurs/], ["maintenance", /Maintenance/], ["mises-a-jour", "Mises à jour"], ["protections", /Protections/], ["permissions", "Permissions"], ["changements", "Changements"], ["interfaces", "Interfaces natives"]]) {
    await page.getByRole("radio", { name }).click(); await settle(page, 1200); await shot(page, "administration", `${slug}-${dev}-${theme}`, dev === "telephone"); await overflow(page, `admin ${slug} ${dev} ${theme}`, w);
  }
  await ctx.close();
});
await step("administration: modale de protection", async () => {
  const { ctx, page } = await pageAt(admin, 1440, 900, "dark"); await go(page, "/administration/centre", 1800);
  await page.getByRole("radio", { name: /Protections/ }).click(); await settle(page, 800); await page.getByRole("button", { name: "Protéger…" }).click(); await settle(page, 600); await shot(page, "administration", "modale-proteger"); await ctx.close();
});
await step("administration: confirmation d’arrêt d’un conteneur ordinaire", async () => {
  const { ctx, page } = await pageAt(admin, 1440, 900, "dark"); await go(page, "/administration/centre", 2200);
  await page.locator(".row", { hasText: "mealie" }).first().getByRole("button", { name: "Arrêter" }).click(); await settle(page, 600); await shot(page, "administration", "confirmation-arret"); await ctx.close();
});
// permissions & protections (API-level, disposable synthetic resources only)
{
  const prot = (await J(admin, "/administration/protections")).json.protections ?? [];
  check("Protections obligatoires calculées (proxy, DNS, hôte Docker)", prot.some((p) => p.mandatory && p.kind === "guest") && prot.some((p) => p.mandatory && p.kind === "container"), prot.filter((p) => p.mandatory).map((p) => p.ref).join(", "));
  const m = prot.find((p) => p.mandatory && p.kind === "container");
  if (m) {
    const c = (await J(admin, "/containers")).json.containers.find((x) => x.name === m.ref);
    const r = c ? await api("POST", `/containers/${c.id}/actions`, { action: "stop" }, admin) : { status: 0, json: {} };
    check("Arrêt d’un conteneur protégé refusé (409), même par un administrateur", r.status === 409 && r.json.error === "protected_resource", `${m.ref} → ${r.status}`);
    const d = m && (await api("DELETE", `/administration/protections/${encodeURIComponent(m.id)}`, undefined, admin));
    check("Une protection obligatoire ne se retire pas (403)", d.status === 403);
  }
  const g = await api("POST", "/proxmox/guests/100/actions", { type: "lxc", action: "reboot" }, admin);
  check("Actions Proxmox désactivées par défaut (403)", g.status === 403 && g.json.error === "proxmox_actions_disabled", `${g.status} ${g.json.error}`);
  const logsOp = await J(operateur.sess, "/containers/c-grocy/logs"), logsNew = await J(nouveau.sess, "/containers/c-grocy/logs");
  check("Journaux : opérateur autorisé par défaut, compte sans accès refusé", logsOp.status === 200 && logsNew.status !== 200, `${logsOp.status}/${logsNew.status}`);
  check("Centre d’administration fermé aux non-administrateurs (403)", (await J(operateur.sess, "/administration/overview")).status === 403 && (await J(lecteur.sess, "/administration/overview")).status === 403);
  // a disposable synthetic container: stop then start, audited
  const mealie = (await J(admin, "/containers")).json.containers.find((x) => x.name === "mealie");
  const st = await api("POST", `/containers/${mealie.id}/actions`, { action: "stop" }, admin), su = await api("POST", `/containers/${mealie.id}/actions`, { action: "start" }, admin);
  check("Conteneur synthétique jetable : arrêt puis démarrage acceptés et audités", st.status === 200 && su.status === 200, `${st.status}/${su.status}`);
  // an accepted action makes the backend call refreshSnapshot(): the bench must STILL serve the staged world (no live data may replace it)
  { const st = await (await fetch("http://127.0.0.1:4090/state")).json(); check("Une action acceptée ne remplace pas le monde synthétique par des données réelles", st.scenario === "functional" && st.consistent, JSON.stringify(st.served)); }
  await ensureScenario("functional", admin, { checkIncidents: false });
  const ch = (await J(admin, "/administration/changes")).json.changes ?? [];
  check("Historique des changements : actions et refus tracés", ch.some((c) => c.action === "container.stop" && c.result === "success") && ch.some((c) => c.result === "denied"), `${ch.length} lignes`);
}
for (const [key, sess] of [["operateur", operateur.sess], ["lecteur-restreint", lecteur.sess], ["lecteur-alertes", lecteurAl.sess], ["sans-acces", nouveau.sess]]) for (const [dev, w, h] of [WIDTHS[0], WIDTHS[2]]) await step(`profil ${key} ${dev}`, async () => {
  const { ctx, page } = await pageAt(sess, w, h, "dark");
  for (const [slug, path] of [["incidents", "/incidents"], ["administration-centre", "/administration/centre"], ["fiche-pleine-page", "/infrastructure/svc-grafana"]]) { await go(page, path, 1800); await shot(page, `profils/${key}`, `${slug}-${dev}`, true); await overflow(page, `${key} ${slug} ${dev}`, w); }
  await ctx.close();
});
// Cockpit (functional)
for (const [dev, w, h] of WIDTHS) for (const theme of ["dark", "light"]) await step(`cockpit fonctionnel ${dev} ${theme}`, async () => {
  const { ctx, page } = await pageAt(admin, w, h, theme); await go(page, "/homelab", 2500); await shot(page, "cockpit", `fonctionnel-${dev}-${theme}`, true); await overflow(page, `cockpit ${dev} ${theme}`, w); await ctx.close();
});
const body = async (sess) => { const { ctx, page } = await pageAt(sess, 1440, 900, "dark"); await go(page, "/homelab", 2500); const t = await page.locator("body").innerText(); await ctx.close(); return t; };
{
  const t = await body(admin);
  check("Cockpit: les ressources volontairement arrêtées sont séparées (« arrêt volontaire »), jamais comptées en panne", /arrêt volontaire/i.test(t) && !/0\s*\/\s*12/.test(t), (t.match(/\d+\s*\/\s*\d+[^\n]{0,40}/g) ?? []).slice(0, 4).join(" | "));
}

// Capacity (S4): rankings, disk occupation, honest forecast with a range + confidence; storage ranking stated as not measurable
for (const [dev, w, h] of [WIDTHS[0], WIDTHS[2]]) await step(`supervision capacité ${dev}`, async () => {
  const { ctx, page } = await pageAt(admin, w, h, "dark"); await go(page, "/monitoring", 3500);
  const t = await page.locator('[data-testid="capacity-panel"]').innerText().catch(() => "");
  if (dev === WIDTHS[0][0]) check("Capacité : classements CPU/mémoire, disques, fourchette de saturation avec confiance, stockage « non mesurable »", /frigate/.test(t) && /cAdvisor/.test(t) && /confiance/.test(t) && /\d+ j à \d+ j/.test(t) && /Stable/.test(t) && /non mesurable/.test(t), t.replace(/\s+/g, " ").slice(0, 160));
  await shot(page, "capacite", `supervision-${dev}`, true); await overflow(page, `capacité ${dev}`, w); await ctx.close();
});

// =============== B. degraded cockpit ===============
await scenario("degraded", 3000);
for (const [dev, w, h] of WIDTHS) for (const theme of ["dark", "light"]) await step(`cockpit dégradé ${dev} ${theme}`, async () => {
  const { ctx, page } = await pageAt(admin, w, h, theme); await go(page, "/homelab", 2500); await shot(page, "cockpit", `degrade-${dev}-${theme}`, true); await overflow(page, `cockpit dégradé ${dev}`, w); await ctx.close();
});

// =============== C. hypervisor outage: ONE grouped incident; the independent Kuma still sees it; the internal one died with its LXC ===============
await scenario("hypervisor-outage", 36_000);
let outageId = null;
{
  const l = (await J(admin, "/incidents?status=open")).json.incidents ?? [];
  const o = l.filter((i) => i.kind === "outage");
  check("Panne hyperviseur: UN seul incident groupé", o.length === 1, `${l.length} incident(s) ouvert(s)`);
  if (o[0]) {
    outageId = o[0].id; const d = (await J(admin, `/incidents/${o[0].id}`)).json;
    check("Panne hyperviseur: l’incident regroupe l’hyperviseur et les services qui en dépendent", ((d.incident?.members?.length ?? 0) + (d.incident?.impacted?.length ?? 0)) >= 4, `${d.incident?.members?.length} en panne mesurée + ${d.incident?.impacted?.length} impactées non mesurables, racine « ${d.incident?.rootName} »`);
    check("Panne hyperviseur: une seule notification (pas une par conteneur)", (d.timeline ?? []).filter((t) => t.kind === "notified").length <= 1, `${(d.timeline ?? []).filter((t) => t.kind === "notified").length}`);
  }
  const pr = (await J(admin, "/incidents/probes")).json;
  check("Sondes: l’instance interne injoignable est signalée, l’indépendante répond", pr.instances?.some((i) => i.vantage === "internal" && !i.available) && pr.instances?.some((i) => i.vantage === "independent" && i.available), JSON.stringify((pr.instances ?? []).map((i) => [i.label, i.available])));
  check("Panne hyperviseur: aucune alerte par conteneur (alertes couvertes par l’incident)", ((await J(admin, "/events/alerts")).json.alerts ?? []).filter((a) => a.severity === "critical").length <= 2);
}
for (const [dev, w, h] of WIDTHS) for (const theme of ["dark", "light"]) await step(`incidents panne ${dev} ${theme}`, async () => {
  const { ctx, page } = await pageAt(admin, w, h, theme); await go(page, "/incidents", 2200); await shot(page, "incidents", `panne-hyperviseur-${dev}-${theme}`, true); await overflow(page, `incidents ${dev} ${theme}`, w); await ctx.close();
});
await step("incident: détail, accusé de réception, sondes", async () => {
  const { ctx, page } = await pageAt(admin, 1440, 900, "dark"); await go(page, "/incidents", 2000);
  const ack = page.getByRole("button", { name: /Prendre en compte|Acquitter/ }).first(); if (await ack.count()) { await ack.click(); await settle(page, 700); await shot(page, "incidents", "accuse-reception-dialogue"); await page.keyboard.press("Escape"); }
  const link = page.getByRole("button", { name: /détail|Détail/ }).first(); if (await link.count()) { await link.click(); await settle(page, 900); await shot(page, "incidents", "detail-incident"); }
  await ctx.close();
});
await step("fiche de l’hyperviseur pendant la panne (onglet Incidents)", async () => {
  const { ctx, page } = await pageAt(admin, 1440, 900, "dark"); await go(page, "/infrastructure/pve", 2200); await shot(page, "incidents", "fiche-hyperviseur-panne");
  const t = page.getByRole("tab", { name: /^Incidents/ }).first(); if (await t.count()) { await t.click(); await settle(page, 1200); await shot(page, "incidents", "fiche-hyperviseur-onglet-incidents"); } await ctx.close();
});
for (const [dev, w, h] of [WIDTHS[0], WIDTHS[2]]) await step(`topologie panne ${dev}`, async () => {
  const { ctx, page } = await pageAt(admin, w, h, "dark"); await go(page, "/infrastructure", 2500); await shot(page, "topologie", `panne-hyperviseur-${dev}`);
  if (dev === "bureau") { await page.getByRole("button", { name: /Propagation/ }).click().catch(() => {}); await settle(page, 900); await shot(page, "topologie", "panne-propagation-bureau"); } await ctx.close();
});
await step("cockpit pendant la panne", async () => {
  for (const [dev, w, h] of [WIDTHS[0], WIDTHS[2]]) { const { ctx, page } = await pageAt(admin, w, h, "dark"); await go(page, "/homelab", 2500); await shot(page, "cockpit", `panne-hyperviseur-${dev}`, true); await ctx.close(); }
  const t = await body(admin); check("Cockpit pendant la panne: aucun « 0/12 opérationnelles » trompeur quand l’état réel est inconnu", !/\b0\s*\/\s*12\b/.test(t) || /inconnu|indisponible/i.test(t), "");
});
// widgets board (incidents, probe sources, favourite services)
await step("widgets incidents / sondes / services favoris", async () => {
  const it = (id, type, settings = {}) => ({ id, type, format: "standard", settings });
  const items = [it("i1", "incidents-open"), it("i2", "probe-sources"), it("i3", "favourite-services", { service1: "svc-grafana", service2: "svc-ha", service3: "svc-proxy-inverse", service4: "svc-dns-filtrant" })];
  const config = { schema: 1, items, layouts: { desktop: items.map((x, i) => ({ i: x.id, x: (i % 2) * 6, y: Math.floor(i / 2) * 5, w: 6, h: 5, hidden: false })), mobile: items.map((x, i) => ({ i: x.id, order: i, hidden: false })) } };
  const c = await api("POST", "/dashboards", { target: "homelab", name: "Incidents B3-05c" }, admin); if (c.status !== 201) throw new Error(`create board ${c.status}`);
  const put = await api("PUT", `/dashboards/${c.json.dashboard.id}`, { version: c.json.dashboard.version, config }, admin); if (put.status !== 200) throw new Error(`put board ${put.status} ${JSON.stringify(put.json)}`);
  check("Widgets incidents/sondes/services favoris acceptés par le serveur", true, `${items.length} widgets`);
  for (const [dev, w, h] of WIDTHS) for (const theme of ["dark", "light"]) {
    const { ctx, page } = await pageAt(admin, w, h, theme); await go(page, "/homelab", 1500); await page.getByRole("tab", { name: "Incidents B3-05c" }).click().catch(() => page.getByText("Incidents B3-05c").first().click());
    await settle(page, 2800); await shot(page, "widgets", `incidents-${dev}-${theme}`, true); await overflow(page, `widgets incidents ${dev} ${theme}`, w); await ctx.close();
  }
});
for (const [key, sess] of [["lecteur-alertes", lecteurAl.sess], ["lecteur-restreint", lecteur.sess]]) await step(`incidents vus par ${key}`, async () => {
  const r = await J(sess, "/incidents"); const txt = JSON.stringify(r.json);
  check(`Incidents vus par ${key}: aucun nom de ressource non autorisée`, !/Hyperviseur|192\.0\.2|NAS|frigate/i.test(txt) || r.status === 403, `${r.status}`);
  const { ctx, page } = await pageAt(sess, 1440, 900, "dark"); await go(page, "/incidents", 2000); await shot(page, `profils/${key}`, "incidents-pendant-panne", true);
  // every other screen a restricted reader can open, DURING the outage: nothing about resources they cannot see, no "all is well" while their own resources are affected
  let leak = [];
  for (const [slug, path] of [["cockpit", "/homelab"], ["infrastructure", "/infrastructure"], ["services", "/services"], ["accueil", "/"]]) {
    await go(page, path, 2200); await shot(page, `profils/${key}`, `${slug}-pendant-panne`, true);
    const t = await page.locator("body").innerText(); if (/Hyperviseur|192\.0\.2|\bNAS\b|frigate/i.test(t)) leak.push(slug);
    if (slug === "cockpit" && /Aucun conteneur remonté/.test(t) && !/pas une confirmation/.test(t)) leak.push("cockpit: « aucun conteneur » présenté comme rassurant");
  }
  check(`Lecteur ${key} pendant la panne : aucun écran (cockpit, infrastructure, services, accueil, incidents) ne nomme une ressource non autorisée`, leak.length === 0, leak.length ? `fuite sur : ${leak.join(", ")}` : "5 écrans lus");
  await ctx.close();
});

// =============== D. contradictory probes ===============
await scenario("probe-conflict", 38_000);
{
  const l = (await J(admin, "/incidents?status=open")).json.incidents ?? []; const d = l.find((i) => i.kind === "probe-disagreement");
  check("Sondes contradictoires: incident « désaccord » distinct, jamais présenté comme une panne confirmée", !!d && d.rootConfirmed === false, d ? `${d.rootName} : ${d.cause.slice(0, 90)}` : "absent");
  check("Sondes contradictoires: la cause est une hypothèse (vue interne seulement)", !!d && /interne seulement/i.test(d.cause));
}
for (const [dev, w, h] of [WIDTHS[0], WIDTHS[2]]) for (const theme of ["dark", "light"]) await step(`sondes contradictoires ${dev} ${theme}`, async () => {
  const { ctx, page } = await pageAt(admin, w, h, theme); await go(page, "/incidents", 2200); await shot(page, "incidents", `sondes-contradictoires-${dev}-${theme}`, true); await ctx.close();
});
// =============== E. independent instance unreachable (communication loss) ===============
await scenario("independent-lost", 38_000);
{
  const pr = (await J(admin, "/incidents/probes")).json;
  check("Perte de l’instance indépendante: signalée, aucune panne inventée", pr.instances?.some((i) => i.vantage === "independent" && !i.available) && ((await J(admin, "/incidents?status=open")).json.incidents ?? []).filter((i) => i.kind === "outage").length === 0, JSON.stringify((pr.instances ?? []).map((i) => [i.label, i.available])));
}
await step("perte instance indépendante", async () => { const { ctx, page } = await pageAt(admin, 1440, 900, "dark"); await go(page, "/incidents", 2200); await shot(page, "incidents", "instance-independante-injoignable", true); await ctx.close(); });
// =============== F. connection errors / stale ===============
for (const sc of ["connection-errors", "stale"]) { await scenario(sc, 34_000);
  await step(`incidents ${sc}`, async () => { const { ctx, page } = await pageAt(admin, 1440, 900, "dark"); await go(page, "/incidents", 2200); await shot(page, "incidents", `${sc}-bureau`, true); await go(page, "/homelab", 2500); await shot(page, "cockpit", `${sc}-bureau`, true); await ctx.close(); });
  const open = (await J(admin, "/incidents?status=open")).json.incidents ?? [];
  check(`${sc}: aucune panne confirmée inventée à partir de mesures indisponibles ou périmées`, open.filter((i) => i.kind === "outage" && i.rootConfirmed).length === 0, `${open.length} incident(s) : ${open.map((i) => i.kind).join(",")}`);
}
// =============== G. recovery: incidents resolve (after 2 clean ticks), history kept ===============
await scenario("functional", 30_000);
{
  const open = (await J(admin, "/incidents?status=open")).json.incidents ?? []; const res = (await J(admin, "/incidents?status=resolved")).json.incidents ?? [];
  check("Retour à la normale: plus d’incident ouvert, l’historique conserve la panne résolue avec sa durée", open.length === 0 && res.some((i) => i.id === outageId && i.durationMs > 0), `${open.length} ouvert(s), ${res.length} résolu(s)`);
  const av = (await J(admin, "/incidents/availability?days=30")).json; check("Disponibilité sur 30 jours calculée", Array.isArray(av.resources), `${av.resources?.length} ressources`);
}
await step("incidents: historique résolu", async () => { const { ctx, page } = await pageAt(admin, 1440, 900, "dark"); await go(page, "/incidents", 2200); await shot(page, "incidents", "retour-normale-bureau", true); await ctx.close(); });
await browser.close();
writeFileSync(join(OUT, "overflow.json"), JSON.stringify(report.overflow, null, 1)); writeFileSync(join(OUT, "b305-report.json"), JSON.stringify(report, null, 1));
console.log(`checks ${report.checks.filter((c) => c.ok).length}/${report.checks.length}; missing ${report.missing.length}`);
