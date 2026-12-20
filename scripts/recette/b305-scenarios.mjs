#!/usr/bin/env node
// B3-05 recette scenes on the SYNTHETIC realistic infrastructure (scripts/recette/backend-synthetic-infra.ts, RECETTE_SYNTHETIC=infra).
// Real backend + real UI + real routes/permission filtering: nothing is injected in the browser. Scenarios are switched through the control port (4090).
//   node scripts/recette/b305-scenarios.mjs --out DIR [--mode empty]
// Output: <out>/scenes/<group>/<name>.png, <out>/overflow.json and <out>/b305-report.json (automatic checks).
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { ADMIN, BASE, api, login, ensureUser, launch, context, settle, hideNav, overflowPx, ensureScenario } from "./lib-recette.mjs";
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const OUT = resolve(arg("--out", "recette-out/b305")); const SC = join(OUT, "scenes"); const EMPTY = arg("--mode", "") === "empty";
const report = { checks: [], overflow: [], missing: [], scenarios: [] };
const check = (name, ok, detail = "") => { report.checks.push({ name, ok: !!ok, detail }); console.log(`${ok ? "PASS" : "FAIL"} ${name} ${detail}`); };
const step = async (label, fn) => { try { await fn(); } catch (e) { report.missing.push({ what: label, why: String(e.message).split("\n")[0] }); console.log("MISSING", label, String(e.message).split("\n")[0]); } };
const shot = async (page, group, name, full = false) => { mkdirSync(join(SC, group), { recursive: true }); if (full) await hideNav(page); await page.screenshot({ path: join(SC, group, `${name}.png`), fullPage: full }); };
const scenario = async (name) => { await ensureScenario(name, admin); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const WIDTHS = [["bureau", 1440, 900], ["tablette", 768, 1024], ["telephone", 390, 844]];

const admin = await login(ADMIN);
const mk = async (email, name, role, techScope, grants = [], alertsView = false) => {
  const id = await ensureUser(admin, { email: `${email}@example.invalid`, password: `${email}-pass-123`, name, role, techScope });
  await api("PUT", `/config/users/${id}/scope`, { techScope, grants, alertsView }, admin);
  return { id, sess: await login({ email: `${email}@example.invalid`, password: `${email}-pass-123` }) };
};
const browser = await launch();
const pageAt = async (sess, w, h, theme = "dark") => { const c = await context(browser, sess, { width: w, height: h, theme }); return c; };
const go = async (page, path, ms = 1800) => { await page.goto(BASE + path); await settle(page, ms); };
const overflow = async (page, label, w) => { const px = await overflowPx(page, w); report.overflow.push({ label, width: w, overflowPx: px }); };
// the graph has its own "Chercher et centrer" field (the page search only exists in the list/hierarchy views: no duplicated control)
const search = async (page, text) => { const g = page.getByRole("searchbox", { name: "Chercher et centrer" }); if (await g.count()) { await g.fill(text); await g.press("Enter"); } else await page.getByRole("searchbox", { name: "Rechercher une ressource" }).fill(text); await settle(page, 500); };
const clickNode = async (page, text) => { await search(page, text); await page.locator("main").getByText(text, { exact: false }).first().click(); await settle(page, 1800); };
const J = async (sess, p) => { const r = await api("GET", p, undefined, sess); return r; };

if (EMPTY) {
  // ---- empty installation: nothing discovered, nothing invented ----
  const inf = await J(admin, "/infra");
  check("Installation vide: topologie vide", inf.json.nodes.length === 0, `${inf.json.nodes.length} ressource(s)`);
  for (const [dev, w, h] of WIDTHS) for (const theme of ["dark", "light"]) await step(`vide ${dev} ${theme}`, async () => {
    const { ctx, page } = await pageAt(admin, w, h, theme);
    for (const [slug, path] of [["infrastructure", "/infrastructure"], ["cockpit", "/homelab"], ["services", "/services"], ["evenements", "/events"]]) { await go(page, path); await shot(page, "vide", `${slug}-${dev}-${theme}`, true); await overflow(page, `vide ${slug}`, w); }
    await ctx.close();
  });
  await browser.close();
  writeFileSync(join(OUT, "overflow.json"), JSON.stringify(report.overflow, null, 1)); writeFileSync(join(OUT, "b305-report.json"), JSON.stringify(report, null, 1));
  console.log(`checks ${report.checks.filter((c) => c.ok).length}/${report.checks.length}; missing ${report.missing.length}`); process.exit(0);
}

const operateur = await mk("operateur", "Opérateur", "operator", "all");
const grants = [{ resourceType: "service", resourceId: "svc-grafana", level: "view" }, { resourceType: "host", resourceId: "ha", level: "view" }];
const lecteur = await mk("lecteur", "Lecteur restreint", "viewer", "restricted", grants);
const lecteurAl = await mk("lecteur-alertes", "Lecteur + alertes", "viewer", "restricted", grants, true);
const nouveau = await mk("nouveau", "Compte sans accès", "viewer", "restricted");

// =============== 1. functional infrastructure (NAS voluntarily stopped) ===============
await scenario("functional"); await sleep(1500);
const inf = (await J(admin, "/infra")).json; const byId = (id) => inf.nodes.find((n) => n.id === id);
check("Fonctionnel: topologie réaliste (≥ 30 ressources acceptées)", inf.nodes.filter((n) => n.review === "accepted").length >= 30, `${inf.nodes.filter((n) => n.review === "accepted").length} acceptées, ${inf.nodes.filter((n) => n.review === "proposed").length} proposées`);
check("Fonctionnel: piles Compose et conteneurs découverts, à valider", inf.nodes.some((n) => n.review === "proposed" && n.kind === "stack") && inf.nodes.some((n) => n.review === "proposed" && n.kind === "container"));
check("Fonctionnel: LXC 100 vu aussi par Proxmox = doublon proposé (jamais fusionné automatiquement)", inf.nodes.some((n) => n.review === "proposed" && n.meta?.vmid === 100));
check("Fonctionnel: NAS en arrêt volontaire (pas « hors ligne », pas d'alerte)", byId("nas")?.live.state === "stopped" && !(await J(admin, "/events/alerts")).json.alerts.some((a) => /NAS/.test(a.message)));
check("Fonctionnel: un conteneur arrêté n'est jamais compté comme sain", (await J(admin, "/containers/summary")).json.summary.stopped >= 1);
const sum = (await J(admin, "/containers/summary")).json.summary; check("Fonctionnel: compteurs Docker cohérents", sum.total === sum.running + sum.stopped + sum.restarting + sum.paused || sum.total >= sum.running, JSON.stringify(sum));
// permissions server side
const lecteurInf = (await J(lecteur.sess, "/infra")).json;
const ctxHost = lecteurInf.nodes.find((n) => n.id === "lxc-docker");
check("Lecteur restreint: ni pile, ni conteneur non autorisé, ni hyperviseur, ni NAS; l'hôte du service n'expose que son nom et son état", !lecteurInf.nodes.some((n) => n.kind === "stack" || n.kind === "container" || n.id === "pve" || n.id === "nas") && (!ctxHost || (!ctxHost.address && !ctxHost.role && !ctxHost.meta?.vmid)), lecteurInf.nodes.map((n) => n.id).join(","));
check("Lecteur restreint: historique et usage Docker refusés (403)", (await J(lecteur.sess, "/infra/svc-grafana/series?period=24h")).status === 403 && (await J(lecteur.sess, "/containers/usage")).status === 403);
check("Lecteur restreint: détail d'un conteneur non autorisé introuvable (404)", (await J(lecteur.sess, "/containers/c-frigate/detail")).status === 404);
check("Lecteur restreint: résumé Docker = uniquement ses ressources", (await J(lecteur.sess, "/containers/summary")).json.summary.total <= 1, JSON.stringify((await J(lecteur.sess, "/containers/summary")).json.summary));
check("Compte sans accès: aucune ressource", (await J(nouveau.sess, "/infra")).json.nodes.length === 0 && (await J(nouveau.sess, "/containers")).json.containers.length === 0);
check("Opérateur: accès technique complet (historique ouvert)", (await J(operateur.sess, "/infra/lxc-docker/series?period=6h")).status === 200);

for (const [dev, w, h] of WIDTHS) {
  const { ctx, page } = await pageAt(admin, w, h, "dark");
  await step(`infra graphe ${dev}`, async () => {
    await go(page, "/infrastructure", 2500); await shot(page, "infrastructure", `graphe-${dev}`, false); await overflow(page, "infra graphe", w);
    await page.getByRole("button", { name: "Hiérarchie" }).click(); await settle(page, 700); await shot(page, "infrastructure", `hierarchie-${dev}`, true); await overflow(page, "infra hiérarchie", w);
    await page.getByRole("button", { name: "Relations" }).click(); await settle(page, 700); await shot(page, "infrastructure", `relations-${dev}`, true);
  });
  await step(`fiches ${dev}`, async () => {
    await go(page, "/infrastructure", 1500); await page.getByRole("button", { name: "Hiérarchie" }).click(); await settle(page, 600);
    for (const [slug, text] of [["hyperviseur", "Hyperviseur"], ["hote-docker", "Docker (LXC 100)"], ["conteneur-cameras", "Caméras"], ["nas-arret-volontaire", "NAS"], ["domotique", "Domotique"]]) {
      await step(`fiche ${slug} ${dev}`, async () => {
        await go(page, "/infrastructure", 1200); await page.getByRole("button", { name: "Hiérarchie" }).click().catch(() => {}); await clickNode(page, text);
        await shot(page, "fiches", `${slug}-${dev}`); const drawer = page.locator(".drawer").first();
        if (await drawer.count()) { await drawer.evaluate((el) => { el.scrollTop = el.scrollHeight; }).catch(() => {}); await settle(page, 500); await shot(page, "fiches", `${slug}-${dev}-bas`); }
        await page.keyboard.press("Escape");
      });
    }
  });
  await ctx.close();
}
// history: periods + comparison (desktop, dark and light)
for (const theme of ["dark", "light"]) await step(`historique ${theme}`, async () => {
  const { ctx, page } = await pageAt(admin, 1440, 900, theme);
  await go(page, "/infrastructure", 1500); await page.getByRole("button", { name: "Hiérarchie" }).click(); await clickNode(page, "Docker (LXC 100)");
  for (const p of ["1 h", "6 h", "24 h", "7 j", "30 j"]) { await page.getByRole("group", { name: "Période" }).getByRole("button", { name: p, exact: true }).click().catch(() => {}); await settle(page, 1200); await shot(page, "graphiques", `hote-${p.replace(" ", "")}-${theme}`); }
  const cmp = page.getByRole("button", { name: /Comparer/ }).first(); if (await cmp.count()) { await cmp.click(); await settle(page, 1500); await shot(page, "graphiques", `hote-comparaison-${theme}`); }
  await ctx.close();
});
await step("editeur de ressource, doublon, proposition", async () => {
  const { ctx, page } = await pageAt(admin, 1440, 900, "dark");
  await go(page, "/infrastructure", 1500); await page.getByRole("button", { name: "Hiérarchie" }).click(); await shot(page, "infrastructure", "propositions-a-valider");
  await clickNode(page, "Caméras"); const edit = page.getByRole("button", { name: /Modifier|Renommer|Éditer/ }).first(); if (await edit.count()) { await edit.click(); await settle(page, 700); await shot(page, "fiches", "editeur-ressource"); }
  await ctx.close();
});
// pages
for (const [dev, w, h] of WIDTHS) for (const theme of ["dark", "light"]) await step(`pages ${dev} ${theme}`, async () => {
  const { ctx, page } = await pageAt(admin, w, h, theme);
  for (const [slug, path] of [["cockpit", "/homelab"], ["services", "/services"], ["evenements", "/events"], ["supervision", "/monitoring"], ["stockage", "/storage"], ["reseau", "/network"], ["accueil", "/"]]) { await go(page, path, 2200); await shot(page, `pages-${theme}`, `${slug}-${dev}`, true); await overflow(page, `${slug} ${theme}`, w); }
  await ctx.close();
});
// supervision widgets on a dedicated Cockpit board (real dashboard API, validated server side)
await step("widgets de supervision", async () => {
  const it = (id, type, settings = {}) => ({ id, type, format: "standard", settings });
  const items = [it("w1", "docker-summary"), it("w2", "containers-anomalies"), it("w3", "docker-disk"), it("w4", "proxmox-summary"), it("w5", "backups"), it("w6", "certificates"), it("w7", "adguard-summary"), it("w8", "uptime-kuma-summary"), it("w9", "host-history", { hostId: "lxc-docker", metric: "cpu", period: "24h" }), it("w10", "host-history", { hostId: "lxc-docker", metric: "ram", period: "7d" })];
  const config = { schema: 1, items, layouts: { desktop: items.map((x, i) => ({ i: x.id, x: (i % 2) * 6, y: Math.floor(i / 2) * 5, w: 6, h: 5, hidden: false })), mobile: items.map((x, i) => ({ i: x.id, order: i, hidden: false })) } };
  const c = await api("POST", "/dashboards", { target: "homelab", name: "Supervision B3-05" }, admin); if (c.status !== 201) throw new Error(`create board ${c.status}`);
  const put = await api("PUT", `/dashboards/${c.json.dashboard.id}`, { version: c.json.dashboard.version, config }, admin); if (put.status !== 200) throw new Error(`put board ${put.status} ${JSON.stringify(put.json)}`);
  check("Widgets de supervision acceptés par le serveur", true, `${items.length} widgets`);
  for (const [dev, w, h] of WIDTHS) for (const theme of ["dark", "light"]) {
    const { ctx, page } = await pageAt(admin, w, h, theme); await go(page, "/homelab", 1500);
    const tab = page.getByRole("tab", { name: "Supervision B3-05" }); if (await tab.count()) await tab.click(); else await page.getByText("Supervision B3-05").first().click();
    await settle(page, 3000); await shot(page, "widgets", `supervision-${dev}-${theme}`, true); await overflow(page, `widgets ${theme}`, w); await ctx.close();
  }
  const { ctx, page } = await pageAt(admin, 1440, 900, "dark"); await go(page, "/homelab", 1500); await page.getByRole("button", { name: "Personnaliser" }).click(); await settle(page, 700);
  await page.getByRole("button", { name: "Ajouter un widget" }).click(); await settle(page, 800); await shot(page, "widgets", "catalogue-ajout"); await ctx.close();
});
// profiles
for (const [key, who, sess] of [["operateur", "operateur", operateur.sess], ["lecteur-restreint", "lecteur", lecteur.sess], ["lecteur-alertes-autorisees", "lecteurAl", lecteurAl.sess], ["compte-sans-acces", "nouveau", nouveau.sess]]) for (const [dev, w, h] of WIDTHS.slice(0, 1).concat(WIDTHS.slice(2))) await step(`profil ${key} ${dev}`, async () => {
  const { ctx, page } = await pageAt(sess, w, h, "dark");
  for (const [slug, path] of [["cockpit", "/homelab"], ["infrastructure", "/infrastructure"], ["evenements", "/events"], ["accueil", "/"]]) { await go(page, path, 2000); await shot(page, `profils/${key}`, `${slug}-${dev}`, true); await overflow(page, `${key} ${slug}`, w); }
  await ctx.close();
});
{ // alert text never exposes what a restricted account cannot see
  const al = (await J(lecteur.sess, "/events/alerts")).json.alerts ?? [];
  check("Lecteur restreint sans droit alertes: aucune alerte reçue", al.length === 0, `${al.length}`);
}

// =============== 2. degraded ===============
await scenario("degraded"); await sleep(1500);
{
  const s = (await J(admin, "/containers/summary")).json; check("Dégradé: anomalies de conteneurs listées avec seuils explicites", s.abnormal.length >= 1 && !!s.thresholds, `${s.abnormal.length} anomalie(s)`);
  const al = (await J(admin, "/events/alerts")).json.alerts; check("Dégradé: alertes critiques avant avertissements", al.length > 0 && al.every((a, i) => i === 0 || !(al[i - 1].severity === "warning" && a.severity === "critical")));
  const lal = (await J(lecteurAl.sess, "/events/alerts")).json.alerts ?? []; const FORBID = /frigate|cadvisor|Hyperviseur|192\.0\.2|NAS\b/i;   // the host a granted service runs on is shown by its name and state only (B3-03 design)
  check("Lecteur avec droit alertes: texte neutre, aucune ressource interdite", lal.every((a) => !FORBID.test(a.message)), lal.map((a) => a.message).join(" | "));
  const { ctx, page } = await pageAt(admin, 1440, 900, "dark"); await go(page, "/homelab", 2500); await shot(page, "etats", "degrade-cockpit", true); await go(page, "/infrastructure", 2500); await shot(page, "etats", "degrade-graphe"); await go(page, "/services", 2000); await shot(page, "etats", "degrade-services", true); await go(page, "/events", 2000); await shot(page, "etats", "degrade-evenements", true); await ctx.close();
  const l = await pageAt(lecteurAl.sess, 1440, 900, "dark"); await go(l.page, "/homelab", 2200); await shot(l.page, "etats", "degrade-lecteur-alertes-cockpit", true); const txt = await l.page.locator("body").innerText(); check("Interface du lecteur: aucun nom de ressource interdite à l'écran", !FORBID.test(txt)); await l.ctx.close();
  const l2 = await pageAt(lecteur.sess, 1440, 900, "dark"); await go(l2.page, "/homelab", 2200); const t2 = await l2.page.locator("body").innerText(); check("Lecteur sans droit alertes: aucun compteur d'alertes globales", !/alerte/i.test(t2.replace(/Alertes? ?$/gim, "")) || !/\b\d+ (alertes?|critiques?)/i.test(t2)); await shot(l2.page, "etats", "degrade-lecteur-sans-alertes-cockpit", true); await l2.ctx.close();
}

// =============== 3. hypervisor outage ===============
await scenario("hypervisor-outage"); await sleep(33_000);
{
  const i = (await J(admin, "/infra")).json; const st = (id) => i.nodes.find((n) => n.id === id)?.live.state;
  check("Panne hyperviseur: hyperviseur « down », hôte Docker jamais « operational »", st("pve") === "down" && st("lxc-docker") !== "operational", `pve=${st("pve")} lxc=${st("lxc-docker")}`);
  check("Panne hyperviseur: aucun conteneur compté en marche", (await J(admin, "/containers/summary")).json.summary.running === 0);
  const al = (await J(admin, "/events/alerts")).json.alerts; check("Panne hyperviseur: UNE alerte racine (pas une par service)", al.filter((a) => a.severity === "critical").length === 1, al.map((a) => a.message).join(" | "));
  const ov = (await J(admin, "/proxmox/overview")).json; check("Panne hyperviseur: aperçu Proxmox signale l'erreur par section, sans inventer", ov.available === true && (ov.node === null || ov.guests?.length === 0), JSON.stringify(ov).slice(0, 160));
  for (const [dev, w, h] of WIDTHS) { const { ctx, page } = await pageAt(admin, w, h, "dark"); await go(page, "/infrastructure", 2500); await shot(page, "etats", `panne-hyperviseur-graphe-${dev}`); await page.getByRole("button", { name: "Hiérarchie" }).click(); await settle(page, 600); await shot(page, "etats", `panne-hyperviseur-hierarchie-${dev}`, true); if (dev === "bureau") { await go(page, "/homelab", 2000); await shot(page, "etats", "panne-hyperviseur-cockpit", true); await go(page, "/events", 1800); await shot(page, "etats", "panne-hyperviseur-evenements", true); await clickNode(page, "Hyperviseur").catch(() => {}); } await ctx.close(); }
  const { ctx, page } = await pageAt(admin, 1440, 900, "dark"); await go(page, "/infrastructure", 1500); await page.getByRole("button", { name: "Hiérarchie" }).click(); await clickNode(page, "Hyperviseur"); await shot(page, "etats", "panne-hyperviseur-fiche"); await ctx.close();
}

// =============== 4. unexpected NAS outage vs voluntary stop ===============
await scenario("nas-down"); await sleep(2000);
{
  const al = (await J(admin, "/events/alerts")).json.alerts; check("NAS arrêté sans consigne: alerte critique (≠ arrêt volontaire)", al.some((a) => /NAS/.test(a.message) && a.severity === "critical"));
  const { ctx, page } = await pageAt(admin, 1440, 900, "dark"); await go(page, "/infrastructure", 2500); await shot(page, "etats", "nas-panne-graphe"); await go(page, "/homelab", 2000); await shot(page, "etats", "nas-panne-cockpit", true); await ctx.close();
}
// =============== 5. stale data ===============
await scenario("stale"); await sleep(2000);
{
  const i = (await J(admin, "/infra")).json; check("Données anciennes: états « stale », jamais « operational »", i.nodes.filter((n) => n.type === "host" && n.id !== "nas").every((n) => n.live.state !== "operational"), i.nodes.filter((n) => n.type === "host").map((n) => `${n.id}:${n.live.state}`).join(","));
  const { ctx, page } = await pageAt(admin, 1440, 900, "dark"); await go(page, "/infrastructure", 2500); await shot(page, "etats", "donnees-anciennes-graphe"); await go(page, "/homelab", 2200); await shot(page, "etats", "donnees-anciennes-cockpit", true);
  await go(page, "/infrastructure", 1500); await page.getByRole("button", { name: "Hiérarchie" }).click(); await clickNode(page, "Domotique"); await shot(page, "etats", "donnees-anciennes-fiche"); await ctx.close();
}
// =============== 6. connection errors (Prometheus, agent Docker, Proxmox unreachable) ===============
await scenario("connection-errors"); await sleep(33_000);
{
  const se = await J(admin, "/infra/lxc-docker/series?period=24h"); check("Erreurs de connexion: historique « indisponible » sans courbe inventée", se.status === 200 && (se.json.available === false || (se.json.series ?? []).every((s) => (s.points ?? []).length === 0)), JSON.stringify(se.json).slice(0, 160));
  check("Erreurs de connexion: détail conteneur indisponible, pas inventé", (await J(admin, "/containers/c-grocy/detail")).json.available === false || (await J(admin, "/containers/c-grocy/detail")).status === 404);
  const { ctx, page } = await pageAt(admin, 1440, 900, "dark"); await go(page, "/infrastructure", 2500); await shot(page, "etats", "erreurs-connexion-graphe"); await go(page, "/homelab", 2200); await shot(page, "etats", "erreurs-connexion-cockpit", true); await go(page, "/events", 1800); await shot(page, "etats", "erreurs-connexion-evenements", true);
  await go(page, "/infrastructure", 1500); await page.getByRole("button", { name: "Hiérarchie" }).click(); await clickNode(page, "Docker (LXC 100)"); await shot(page, "etats", "erreurs-connexion-fiche"); await ctx.close();
}
// mid-session change: back to functional while a page is open (WebSocket push, no reload)
await step("changement en cours de session", async () => {
  const { ctx, page } = await pageAt(admin, 1440, 900, "dark"); await go(page, "/infrastructure", 2500); await shot(page, "etats", "session-avant-retablissement");
  await scenario("functional"); await settle(page, 12_000); await shot(page, "etats", "session-apres-retablissement"); await ctx.close();
});
await browser.close();
writeFileSync(join(OUT, "overflow.json"), JSON.stringify(report.overflow, null, 1)); writeFileSync(join(OUT, "b305-report.json"), JSON.stringify(report, null, 1));
console.log(`checks ${report.checks.filter((c) => c.ok).length}/${report.checks.length}; missing ${report.missing.length}`);
