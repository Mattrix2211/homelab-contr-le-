// Captures REAL screenshots of the running app (fictional seed data) into docs/demo/.
// Usage: BASE_URL=http://127.0.0.1:5173 node scripts/demo/shots.mjs [moduleFilter]
// Needs Chromium: set CHROMIUM_PATH (e.g. /opt/pw-browsers/chromium) or have Playwright browsers installed.
import { chromium } from "playwright-core";
import { mkdirSync, writeFileSync } from "node:fs";

const BASE = process.env.BASE_URL ?? "http://127.0.0.1:5173";
const EMAIL = process.env.ADMIN_EMAIL ?? "admin@example.invalid";
const PASS = process.env.ADMIN_PASSWORD ?? "admin-pass-123";
const OUT = new URL("../../docs/demo/", import.meta.url).pathname;
const filter = process.argv[2];

// Each shot: module folder, file stem, route, optional steps (run before the capture), fullPage.
export const SHOTS = [
  { module: "home", name: "accueil", path: "/" },
  { module: "home", name: "foyer", path: "/foyer", full: true },
  { module: "finance", name: "vue-ensemble", path: "/finances", full: true },
  { module: "finance", name: "comptes", path: "/finances", tab: "Comptes", full: true },
  { module: "finance", name: "budget", path: "/finances", tab: "Budget", full: true },
  { module: "finance", name: "recurrents", path: "/finances", tab: "Récurrents", full: true },
  { module: "finance", name: "credits-epargne", path: "/finances", tab: "Crédits & épargne", full: true },
  { module: "finance", name: "regles", path: "/finances", tab: "Règles", full: true },
  { module: "finance", name: "import", path: "/finances", tab: "Import", full: true },
  { module: "food", name: "stock", path: "/alimentation", full: true },
  { module: "food", name: "courses", path: "/alimentation", tab: "Courses", full: true },
  { module: "food", name: "recettes", path: "/alimentation", tab: "Recettes", full: true },
  { module: "food", name: "planning", path: "/alimentation", tab: "Planning", full: true },
  { module: "food", name: "scanner", path: "/alimentation", tab: "Scanner", full: true, steps: async (p) => { await p.getByLabel("Ou saisir le code").fill("3017620422003"); await p.getByRole("button", { name: "Chercher", exact: true }).click(); await p.getByRole("status").waitFor(); } },
  { module: "organisation", name: "taches", path: "/organisation", full: true },
  { module: "organisation", name: "projets", path: "/organisation", tab: "Projets", full: true },
  { module: "homelab", name: "cockpit", path: "/homelab", full: true },
  { module: "settings", name: "parametres", path: "/parametres", full: true },
  { module: "settings", name: "administration-sauvegardes", path: "/administration", full: true },
  ...(process.env.EXTRA_SHOTS ? JSON.parse(process.env.EXTRA_SHOTS) : []),
];
// pluggable module shots: scripts/demo/shots/*.mjs, each `export const SHOTS = [{ module, name, path, tab?, full?, steps? }]`
{
  const { readdirSync } = await import("node:fs");
  const dir = new URL("./shots/", import.meta.url);
  for (const f of readdirSync(dir).filter((n) => n.endsWith(".mjs")).sort()) SHOTS.push(...(await import(new URL(f, dir))).SHOTS);
}
const DEVICES = [
  { id: "desktop", opts: { viewport: { width: 1280, height: 800 } } },
  { id: "iphone", opts: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } },
];
const THEMES = ["dark", "light"];

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ["--no-sandbox"] });
const written = [];
for (const dev of DEVICES) {
  for (const theme of THEMES) {
    const ctx = await browser.newContext({ ...dev.opts, colorScheme: theme, locale: "fr-FR" });
    const page = await ctx.newPage();
    await page.goto(BASE + "/");
    await page.getByLabel("E-mail").fill(EMAIL);
    await page.getByLabel("Mot de passe").fill(PASS);
    await page.getByRole("button", { name: "Se connecter" }).click();
    await page.waitForSelector("text=Bonjour");
    await page.evaluate(async (t) => {
      const me = await (await fetch("/api/auth/me")).json();
      await fetch("/api/preferences/appearance", { method: "PUT", headers: { "content-type": "application/json", "x-csrf-token": me.csrfToken }, body: JSON.stringify({ theme: t, accent: "#00b4d8", density: "comfortable", navHidden: [], navOrder: [] }) });
    }, theme);
    for (const s of SHOTS) {
      if (filter && s.module !== filter) continue;
      await page.goto(BASE + s.path);
      await page.waitForLoadState("networkidle");
      if (s.tab) await page.getByRole("tab", { name: s.tab }).click();
      if (s.steps) await s.steps(page);
      await page.waitForTimeout(900); // charts animate in
      // a fixed bottom bar would land in the middle of a full-page capture: hide it there (viewport shots keep it)
      if (s.full) await page.addStyleTag({ content: ".bottom-nav{display:none!important}" });
      mkdirSync(`${OUT}${s.module}`, { recursive: true });
      const file = `${s.module}/${s.name}-${dev.id}-${theme}.png`;
      await page.screenshot({ path: OUT + file, fullPage: !!s.full && dev.id === "desktop" ? true : !!s.full });
      written.push({ ...s, file, dev: dev.id, theme });
    }
    await ctx.close();
  }
}
await browser.close();

// Gallery page rendered by GitHub, rebuilt from the files on disk so that a partial run (one module) never drops the others
import { readdirSync, statSync } from "node:fs";
const onDisk = [];
for (const m of readdirSync(OUT).filter((n) => statSync(OUT + n).isDirectory())) {
  for (const f of readdirSync(OUT + m).filter((n) => n.endsWith(".png"))) {
    const mt = f.match(/^(.*)-(desktop|iphone)-(dark|light)\.png$/);
    if (mt) onDisk.push({ module: m, name: mt[1] });
  }
}
const modules = [...new Set(onDisk.map((w) => w.module))].sort();
let md = "# Galerie de démonstration\n\nCaptures **réelles** de l’application avec des données **fictives** (voir `scripts/demo/seed.mjs`).\nRégénérer : `node scripts/demo/seed.mjs && node scripts/demo/shots.mjs [module]`.\n\n";
for (const m of modules) {
  md += `## ${m}\n\n`;
  for (const name of [...new Set(onDisk.filter((w) => w.module === m).map((w) => w.name))].sort()) {
    md += `### ${name}\n\n| Ordinateur · sombre | Ordinateur · clair | iPhone · sombre | iPhone · clair |\n|---|---|---|---|\n`;
    const img = (dev, th) => `<img src="${m}/${name}-${dev}-${th}.png" width="${dev === "iphone" ? 160 : 300}">`;
    md += `| ${img("desktop", "dark")} | ${img("desktop", "light")} | ${img("iphone", "dark")} | ${img("iphone", "light")} |\n\n`;
  }
}
writeFileSync(OUT + "README.md", md);
console.log(`${written.length} screenshots`);
