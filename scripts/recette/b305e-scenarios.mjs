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
const FORMATS = [["bureau", 1440, 900], ["tablette", 768, 1024], ["telephone", 390, 844]];
const admin = await login(ADMIN);
const browser = await launch();
const go = async (page, path, ms = 1800) => { await page.goto(BASE + path); await settle(page, ms); };
const tabTo = async (page, name) => { await page.getByRole("radio", { name }).first().click(); await settle(page, 1000); };
const has = async (page, text) => (await page.getByText(text).first().count()) > 0;

for (const scenario of ["functional", "degraded", "connection-errors"]) {
  const r = await ensureScenario(scenario, admin).catch((e) => ({ error: String(e.message) })); report.scenarios.push({ scenario, ...(r.error ? { error: r.error } : { waitedMs: r.waitedMs }) });
  if (r.error) { check(`scénario ${scenario} stable`, false, r.error); continue; }
  const grp = (g) => `${scenario}/${g}`;
  for (const [dev, w, h] of FORMATS) for (const theme of ["dark", "light"]) {
    const tag = `${dev}-${theme}`;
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
// Kuma: two instances configurable from the catalogue (UI), values never shown
await step("Intégrations: Uptime Kuma 2e instance", async () => {
  const cat = (await api("GET", "/integrations", undefined, admin)).json; const list = cat.integrations ?? cat;
  check("Catalogue : deux instances Uptime Kuma configurables depuis l’interface", ["uptimeKuma", "uptimeKuma2"].every((id) => list.some((i) => i.id === id)));
  check("Catalogue : aucune clé API n’est renvoyée au navigateur", !/synthetic-kuma-key/.test(JSON.stringify(list)));
  const { ctx, page } = await context(browser, admin, { width: 1440, height: 900, theme: "dark" }); await go(page, "/administration"); await shot(page, "integrations", "administration-bureau"); await ctx.close();
});
await browser.close();
const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const files = walk(SC).filter((f) => f.endsWith(".png")).map((f) => ({ file: relative(OUT, f).replace(/\\/g, "/"), bytes: statSync(f).size, sha256: createHash("sha256").update(readFileSync(f)).digest("hex") }));
const bad = report.overflow.filter((o) => o.overflowPx > 0);
const manifest = { generatedAt: new Date().toISOString(), data: "SYNTHÈSE UNIQUEMENT — aucune donnée de l’infrastructure réelle", scenarios: report.scenarios, captures: files.length, checks: { total: report.checks.length, failed: report.checks.filter((c) => !c.ok).length }, overflowPages: bad.length, missing: report.missing, files };
writeFileSync(join(OUT, "MANIFEST.json"), JSON.stringify(manifest, null, 2)); writeFileSync(join(OUT, "b305e-report.json"), JSON.stringify(report, null, 2));
console.log(`captures: ${files.length}, contrôles: ${report.checks.length} (échecs: ${manifest.checks.failed}), débordements: ${bad.length}, manquants: ${report.missing.length}`);
process.exit(0);
