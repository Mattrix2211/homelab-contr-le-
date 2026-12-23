#!/usr/bin/env node
// B3-05e recette on the SYNTHETIC realistic infrastructure (never the real Homelab): Prometheus target association, inventory life cycle and cleanup,
// voluntary stop (indeterminate availability), grouped alerts, Home Assistant entity health, default selection on the supervision page, Kuma instances.
// Full-resolution captures: desktop 1440, tablet 768, phone 390 (x2), light + dark, scenarios functional (normal), degraded and connection-errors (unavailable).
//   node scripts/recette/b305e-scenarios.mjs --out DIR
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { ADMIN, BASE, api, login, launch, context, settle, hideNav, overflowPx, ensureScenario } from "./lib-recette.mjs";
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const OUT = resolve(arg("--out", "recette-out/b305e")); const SC = join(OUT, "captures");
const report = { checks: [], overflow: [], missing: [], scenarios: [] };
const check = (name, ok, detail = "") => { report.checks.push({ name, ok: !!ok, detail }); console.log(`${ok ? "PASS" : "FAIL"} ${name} ${detail}`); };
const step = async (label, fn) => { try { await fn(); } catch (e) { report.missing.push({ what: label, why: String(e.message).split("\n")[0] }); console.log("MISSING", label, String(e.message).split("\n")[0]); } };
const shot = async (page, group, name, full = true) => { mkdirSync(join(SC, group), { recursive: true }); if (full) await hideNav(page); await page.screenshot({ path: join(SC, group, `${name}.png`), fullPage: full }); };
// v2: five resolutions for the normal scenario, the two extremes for the degraded and unavailable ones (a capture is only worth taking where it can differ)
const ALL = [["1920", 1920, 1080], ["bureau", 1440, 900], ["1366", 1366, 768], ["tablette", 768, 1024], ["telephone", 390, 844]];
const EDGES = [["bureau", 1440, 900], ["telephone", 390, 844]];
// pages of the whole Homelab module, captured as they are
const PAGES = [["accueil", "/"], ["cockpit", "/homelab"], ["infrastructure", "/infrastructure"], ["fiche-hote-docker", "/infrastructure/lxc-docker"], ["services", "/services"], ["stockage", "/storage"], ["reseau", "/network"], ["administration-diagnostic", "/administration"]];
const admin = await login(ADMIN);
const browser = await launch();
const go = async (page, path, ms = 1800) => { await page.goto(BASE + path); await settle(page, ms); };
const tabTo = async (page, name) => { await page.getByRole("radio", { name }).first().click(); await settle(page, 1000); };
const has = async (page, text) => (await page.getByText(text).first().count()) > 0;

for (const scenario of ["functional", "degraded", "connection-errors"]) {
  const r = await ensureScenario(scenario, admin).catch((e) => ({ error: String(e.message) })); report.scenarios.push({ scenario, ...(r.error ? { error: r.error } : { waitedMs: r.waitedMs }) });
  if (r.error) { check(`scénario ${scenario} stable`, false, r.error); continue; }
  const grp = (g) => `${scenario}/${g}`;
  for (const [dev, w, h] of scenario === "functional" ? ALL : EDGES) for (const theme of ["dark", "light"]) {
    const tag = `${dev}-${theme}`;
    for (const [slug, path] of PAGES) await step(`${scenario} ${tag}: ${slug}`, async () => {
      const { ctx, page } = await context(browser, admin, { width: w, height: h, theme }); await go(page, path, 2200); await shot(page, grp(slug), `${slug}-${tag}`); report.overflow.push({ label: `${scenario} ${slug} ${tag}`, width: w, overflowPx: await overflowPx(page, w) }); await ctx.close();
    });
    await step(`${scenario} ${tag}: Prometheus`, async () => {
      const { ctx, page } = await context(browser, admin, { width: w, height: h, theme }); await go(page, "/administration/centre"); await tabTo(page, "Prometheus");
      await shot(page, grp("prometheus"), `cibles-${tag}`); report.overflow.push({ label: `${scenario} prometheus ${tag}`, width: w, overflowPx: await overflowPx(page, w) });
      if (scenario === "functional") {
        check(`Prometheus (${tag}) : une étiquette renommée est reconnue par son adresse collectée`, await has(page, "domotique.lan:9100"));
        check(`Prometheus (${tag}) : une machine sans exporter est « sans cible », pas « 0 »`, await has(page, "Sans cible"));
        if (theme === "dark") { await page.getByRole("button", { name: "Associer" }).first().click().catch(() => {}); await settle(page, 700); await shot(page, grp("prometheus"), `modale-association-${tag}`, false); await page.keyboard.press("Escape"); }
      }
      await ctx.close();
    });
    await step(`${scenario} ${tag}: Inventaire`, async () => {
      const { ctx, page } = await context(browser, admin, { width: w, height: h, theme }); await go(page, "/administration/centre"); await tabTo(page, "Inventaire");
      await shot(page, grp("inventaire"), `cycle-de-vie-${tag}`);
      if (scenario === "functional" && theme === "dark") {
        check(`Inventaire (${tag}) : fantômes absents / obsolètes listés avec leur état`, (await page.locator("[data-testid=life-row]").count()) > 0);
        await page.locator("[data-testid=life-row] input[type=checkbox]").first().check().catch(() => {}); await page.getByRole("button", { name: /^Archiver/ }).click().catch(() => {}); await settle(page, 800);
        await shot(page, grp("inventaire"), `apercu-impact-${tag}`, false); check(`Inventaire (${tag}) : l’aperçu d’impact précède l’archivage`, await has(page, "aperçu de l’impact")); await page.keyboard.press("Escape");
      }
      await ctx.close();
    });
    await step(`${scenario} ${tag}: Incidents (disponibilité)`, async () => {
      const { ctx, page } = await context(browser, admin, { width: w, height: h, theme }); await go(page, "/incidents"); await shot(page, grp("incidents"), `disponibilite-${tag}`);
      if (scenario === "functional" && theme === "dark" && dev === "bureau") check("Disponibilité : l’arrêt volontaire du NAS est « Indéterminée », jamais 0 %", await has(page, "Indéterminée"));
      await ctx.close();
    });
    await step(`${scenario} ${tag}: Supervision`, async () => {
      const { ctx, page } = await context(browser, admin, { width: w, height: h, theme }); await go(page, "/monitoring", 2500); await shot(page, grp("supervision"), `selection-par-defaut-${tag}`);
      if (scenario === "functional" && theme === "dark" && dev === "bureau") { const first = await page.locator(".btn--primary").first().innerText().catch(() => ""); check("Supervision : la machine sélectionnée par défaut n’est pas le NAS arrêté", first !== "" && !/NAS/i.test(first), first); }
      await ctx.close();
    });
    await step(`${scenario} ${tag}: Événements`, async () => {
      const { ctx, page } = await context(browser, admin, { width: w, height: h, theme }); await go(page, "/events"); await shot(page, grp("evenements"), `alertes-regroupees-${tag}`); await ctx.close();
    });
    await step(`${scenario} ${tag}: Home Assistant`, async () => {
      const { ctx, page } = await context(browser, admin, { width: w, height: h, theme }); await go(page, "/home-assistant", 2500); await shot(page, grp("home-assistant"), `entites-sans-reponse-${tag}`);
      if (scenario === "functional" && theme === "dark" && dev === "bureau") { check("Home Assistant : causes et regroupements affichés", await has(page, "Entités sans réponse")); check("Home Assistant : « inconnu » n’est pas présenté comme une panne certaine", await has(page, "pas forcément une panne") || await has(page, "Aucune valeur reçue")); }
      await ctx.close();
    });
  }
}
// Cross-page coherence (v2): the same facts must read the same everywhere
await step("cohérence entre les pages", async () => {
  await ensureScenario("functional", admin);
  const cap = (await api("GET", "/capacity", undefined, admin)).json; const nas = cap.disks.filter((d) => /NAS/i.test(d.hostName));
  check("Capacité : le NAS arrêté n’a aucune mesure « en direct » ni prévision", nas.every((d) => d.freshness === "historical" && d.forecast.kind === "unavailable"), JSON.stringify(nas.map((d) => d.freshness)));
  check("Capacité : une machine sans cible est listée « sans mesure » avec sa raison", cap.unmeasured.some((u) => /PC de jeu/.test(u.hostName) && u.code === "no_target"), JSON.stringify({ available: cap.available, reason: cap.reason, disks: cap.disks.length, unmeasured: cap.unmeasured.map((u) => `${u.hostName}:${u.code}`), at: cap.checkedAt }));
  const distinct = new Set(cap.disks.filter((d) => d.freshness === "live").map((d) => d.usedPercent)).size;
  check("Capacité : les machines n’ont pas toutes les mêmes valeurs (aucune série partagée)", distinct > 1, String(distinct));
  const ev = (await api("GET", "/events/alerts", undefined, admin)).json; const alerts = ev.alerts ?? ev.events ?? [];
  check("Événements : aucune alerte de saturation pour la machine arrêtée", !alerts.some((a) => /capacity:nas|NAS : disque/.test(`${a.source} ${a.message}`)));
  check("Événements : aucune saturation annoncée pour un disque en rotation (Frigate)", !alerts.some((a) => /\/media\/frigate.*saturé/.test(String(a.message))));
});
// Cross-page coherence, round 2 (v3): one fact, one reading on every page
await step("cohérence v3 : alertes, niveaux, cibles, doublons, dates", async () => {
  await ensureScenario("functional", admin);
  const cap = (await api("GET", "/capacity", undefined, admin)).json; const al = ((await api("GET", "/events/alerts", undefined, admin)).json.alerts ?? []);
  for (const a of al.filter((x) => /^capacity:/.test(String(x.source)))) {
    const [, hostId, ...m] = String(a.source).split(":"); const d = cap.disks.find((x) => x.hostId === hostId && x.mountpoint === m.join(":"));
    check(`Alerte « ${String(a.message).slice(0, 60)} » : le niveau de Capacité n'est pas « Normal »`, !!d && d.level !== "ok", JSON.stringify(d && d.level));
    check("Alerte de saturation : durée en jours entiers, jamais de décimale", !/\d[.,]\d+ (à|jours)/.test(String(a.message)), a.message);
  }
  const prom = (await api("GET", "/infra/prometheus/targets", undefined, admin)).json;
  for (const u of cap.unmeasured.filter((x) => x.code === "no_target")) {
    const r = prom.resources.find((x) => x.id === u.hostId); if (!r) continue;
    const toConfirm = r.status === "proposed" || r.status === "ambiguous";
    check(`${u.hostName} : « ${toConfirm ? "à confirmer" : "aucune cible"} » identique en Capacité et dans Prometheus (statut ${r.status})`, toConfirm ? /à confirmer/.test(u.reason) : /Aucune cible/.test(u.reason), u.reason);
  }
  const infra = (await api("GET", "/infra", undefined, admin)).json; const accepted = infra.nodes.filter((n) => n.review === "accepted" && typeof n.meta?.vmid === "number").map((n) => n.meta.vmid);
  check("Aucun invité Proxmox déjà présent n'est reproposé sous un autre nom", !infra.nodes.some((n) => n.review === "proposed" && typeof n.meta?.vmid === "number" && accepted.includes(n.meta.vmid)), JSON.stringify(infra.nodes.filter((n) => n.review === "proposed" && n.meta?.vmid).map((n) => n.name)));
  const nas = cap.disks.filter((d) => /NAS/i.test(d.hostName) && d.lastSampleAt);
  check("NAS arrêté : la dernière mesure disque date de moins de 36 h (même arrêt que dans le Cockpit)", nas.length > 0 && nas.every((d) => Date.now() - Date.parse(d.lastSampleAt) < 36 * 3600e3), JSON.stringify(nas.map((d) => d.lastSampleAt)));
});
// Kuma: two instances configurable from the catalogue (UI), values never shown
await step("Intégrations: Uptime Kuma 2e instance", async () => {
  const cat = (await api("GET", "/integrations", undefined, admin)).json; const list = cat.integrations ?? cat;
  check("Catalogue : deux instances Uptime Kuma configurables depuis l’interface", ["uptimeKuma", "uptimeKuma2"].every((id) => list.some((i) => i.id === id)));
  check("Catalogue : aucune clé API n’est renvoyée au navigateur", !/synthetic-kuma-key/.test(JSON.stringify(list)));
  const { ctx, page } = await context(browser, admin, { width: 1440, height: 900, theme: "dark" }); await go(page, "/administration"); await shot(page, "integrations", "administration-bureau"); await ctx.close();
});
// V4: the detail panel of a Cockpit machine, opened after scrolling — anchored to the window, above every card, scrim over the whole page, desktop / tablet / phone, dark / light
await step("V4: panneau latéral du Cockpit", async () => {
  const hosts = (await api("GET", "/hosts", undefined, admin)).json.hosts ?? []; const h = hosts.find((x) => x.state === "operational") ?? hosts[0]; if (!h) throw new Error("aucune machine");
  for (const [label, w, hh, theme] of [["bureau-sombre", 1440, 900, "dark"], ["bureau-clair", 1440, 900, "light"], ["tablette-clair", 820, 1100, "light"], ["telephone-sombre", 390, 844, "dark"]]) {
    const { ctx, page } = await context(browser, admin, { width: w, height: hh, theme }); await go(page, "/homelab");
    const card = page.getByRole("region", { name: "Machines" }).getByText(h.name).first(); await card.scrollIntoViewIfNeeded(); await page.mouse.wheel(0, 200); await page.waitForTimeout(200);
    await card.click(); const dlg = page.getByRole("dialog", { name: h.name }); await dlg.waitFor({ state: "visible", timeout: 8000 }); await page.waitForTimeout(500);
    const g = await page.evaluate(() => { const d = document.querySelector(".drawer"); const o = document.querySelector(".overlay"); const r = d.getBoundingClientRect(); const c = d.querySelector(".drawer__close").getBoundingClientRect();
      const at = (x, y) => document.elementFromPoint(x, y)?.closest(".drawer") !== null; return { right: Math.round(r.right), top: Math.round(r.top), height: Math.round(r.height), vw: innerWidth, vh: innerHeight, overlay: o.getBoundingClientRect().toJSON(), body: o.parentElement === document.body, closeReachable: at(c.left + c.width / 2, c.top + c.height / 2), midReachable: at(r.left + r.width / 2, r.top + r.height * 0.5), inert: document.getElementById("root").hasAttribute("inert") }; });
    check(`Panneau Cockpit (${label}) : ancré au bord droit, pleine hauteur visible, au-dessus des cartes, voile sur toute la fenêtre`, g.right === g.vw && g.top === 0 && g.height === g.vh && g.body && g.closeReachable && g.midReachable && g.inert && g.overlay.width === g.vw && g.overlay.height === g.vh, JSON.stringify(g));
    await shot(page, "v4-panneaux", `cockpit-panneau-${label}`, false); await page.keyboard.press("Escape"); await ctx.close();
  }
});
await browser.close();
const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const files = walk(SC).filter((f) => f.endsWith(".png")).map((f) => ({ file: relative(OUT, f).replace(/\\/g, "/"), bytes: statSync(f).size, sha256: createHash("sha256").update(readFileSync(f)).digest("hex") }));
const bad = report.overflow.filter((o) => o.overflowPx > 0);
const manifest = { generatedAt: new Date().toISOString(), data: "SYNTHÈSE UNIQUEMENT — aucune donnée de l’infrastructure réelle", scenarios: report.scenarios, captures: files.length, checks: { total: report.checks.length, failed: report.checks.filter((c) => !c.ok).length }, overflowPages: bad.length, missing: report.missing, files };
writeFileSync(join(OUT, "MANIFEST.json"), JSON.stringify(manifest, null, 2)); writeFileSync(join(OUT, "b305e-report.json"), JSON.stringify(report, null, 2));
console.log(`captures: ${files.length}, contrôles: ${report.checks.length} (échecs: ${manifest.checks.failed}), débordements: ${bad.length}, manquants: ${report.missing.length}`);
process.exit(0);
