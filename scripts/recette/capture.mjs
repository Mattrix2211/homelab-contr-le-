#!/usr/bin/env node
// Visual acceptance archive ("recette visuelle"): reproducible Playwright capture of every page/tab, modals, empty/error/loading
// states, representative profiles, desktop + mobile, dark + light, on a SYNTHETIC dataset (scripts/demo/seed.mjs). No personal data.
//
//   BASE_URL=http://127.0.0.1:5173 ADMIN_EMAIL=... ADMIN_PASSWORD=... CHROMIUM_PATH=/opt/pw-browsers/chromium \
//   node scripts/recette/capture.mjs [--label beta3-ref] [--out recette-out]
//
// Output: <out>/Squale-<label>-recette-visuelle/ (INDEX.md, MANIFEST.json, RAPPORT-RECETTE.md, images) and the ZIP next to it
// with its SHA-256 printed. Prerequisite: a recette instance seeded with scripts/demo/seed.mjs.
import { chromium } from "playwright-core";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { SHOTS } from "../demo/matrix.mjs";

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const BASE = process.env.BASE_URL ?? "http://127.0.0.1:5173";
const ADMIN = { email: process.env.ADMIN_EMAIL ?? "admin@example.invalid", password: process.env.ADMIN_PASSWORD ?? "admin-pass-123" };
const LABEL = arg("--label", "beta3-ref").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "ref"; // safe in file names (branch names contain "/")
const OUT = resolve(arg("--out", "recette-out"));
const ROOT = join(OUT, `Squale-${LABEL}-recette-visuelle`);
const git = (a) => { try { return execFileSync("git", a, { encoding: "utf8" }).trim(); } catch { return "unknown"; } };
const META = { version: JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")).version, commit: git(["rev-parse", "--short", "HEAD"]), branch: git(["rev-parse", "--abbrev-ref", "HEAD"]), date: new Date().toISOString() };

const PROFILES = {
  admin: { ...ADMIN, label: "Administrateur technique (accès complet)" },
  operator: { email: "operator@example.invalid", password: "operator-pass-123", role: "operator", techScope: "all", name: "Opérateur", label: "Opérateur technique (accès complet aux ressources)" },
  viewer: { email: "viewer@example.invalid", password: "viewer-pass-123", role: "viewer", techScope: "restricted", name: "Viewer restreint", label: "Lecteur technique restreint, aucun accès accordé (cas Carla)" },
  empty: { email: "empty@example.invalid", password: "empty-pass-123", role: "viewer", techScope: "all", name: "Nouveau", label: "Compte sans foyer (états vides)" },
};
const DEVICES = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  mobile: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};
const THEMES = ["dark", "light"];
const manifest = []; const missing = [];

async function api(method, path, body, session) {
  const r = await fetch(BASE + "/api" + path, { method, headers: { "content-type": "application/json", ...(session ? { cookie: session.cookie, "x-csrf-token": session.csrf } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); return { status: r.status, json: t ? JSON.parse(t) : {}, headers: r.headers };
}
async function session(p) {
  const CACHE = process.env.RECETTE_SESSION_CACHE;   // shared with the other recette scripts: the login endpoint is rate limited (10 / 15 min / IP)
  const cache = CACHE && existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, "utf8")) : {};
  if (cache[p.email]) return cache[p.email];
  const s = await rawSession(p); if (CACHE) writeFileSync(CACHE, JSON.stringify({ ...cache, [p.email]: s })); return s;
}
async function rawSession(p) {
  const r = await api("POST", "/auth/login", { email: p.email, password: p.password });
  if (r.status !== 200) throw new Error(`login ${p.email} -> ${r.status}`);
  return { cookie: r.headers.get("set-cookie").split(";")[0], csrf: r.json.csrfToken };
}
// Create the representative profiles on the recette instance (idempotent).
{
  const s = await session(PROFILES.admin);
  for (const k of ["operator", "viewer", "empty"]) {
    const p = PROFILES[k];
    const r = await api("POST", "/config/users", { email: p.email, password: p.password, role: p.role, displayName: p.name, techScope: p.techScope }, s);
    if (![201, 409].includes(r.status)) throw new Error(`create ${k} -> ${r.status} ${JSON.stringify(r.json)}`);
  }
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ["--no-sandbox"] });
// One API login per profile (the login rate limiter would block dozens of UI logins); the session cookie is reused by every context.
const sessions = {};
async function open(profile, dev, theme) {
  sessions[profile] ??= await session(PROFILES[profile]);
  const ctx = await browser.newContext({ ...DEVICES[dev], colorScheme: theme, locale: "fr-FR" });
  const [name, ...rest] = sessions[profile].cookie.split("=");
  await ctx.addCookies([{ name, value: rest.join("="), url: BASE }]);
  const page = await ctx.newPage();
  await page.goto(BASE + "/");
  await page.waitForSelector(".sidebar, .bottom-nav", { timeout: 20000 });
  await page.evaluate(async (t) => {
    const me = await (await fetch("/api/auth/me")).json();
    await fetch("/api/preferences/appearance", { method: "PUT", headers: { "content-type": "application/json", "x-csrf-token": me.csrfToken }, body: JSON.stringify({ theme: t, accent: "#00b4d8", density: "comfortable", navHidden: [], navOrder: [] }) });
  }, theme);
  return { ctx, page };
}
async function shoot(page, { dir, name, route, module, profile, dev, theme, state, full = true, png = false }) {
  mkdirSync(join(ROOT, dir), { recursive: true });
  const ext = png ? "png" : "jpg";
  const file = `${dir}/${name}.${ext}`;
  await page.screenshot({ path: join(ROOT, file), fullPage: full, ...(png ? {} : { type: "jpeg", quality: 88 }) });
  manifest.push({ file, ...META, route, module, profile, theme, device: dev, resolution: `${DEVICES[dev].viewport.width}x${DEVICES[dev].viewport.height}${DEVICES[dev].deviceScaleFactor > 1 ? ` @${DEVICES[dev].deviceScaleFactor}x` : ""}`, state });
}
const settle = async (page, ms = 900) => { await page.waitForLoadState("networkidle").catch(() => {}); await page.waitForTimeout(ms); };
const hideNav = (page) => page.addStyleTag({ content: ".bottom-nav{display:none!important}" });

// 1. every page / tab of the shared matrix, administrator, desktop + mobile, dark + light
for (const dev of Object.keys(DEVICES)) for (const theme of THEMES) {
  const { ctx, page } = await open("admin", dev, theme);
  for (const s of SHOTS) {
    try {
      await page.goto(BASE + s.path); await settle(page, 0);
      if (s.tab) await page.getByRole("tab", { name: s.tab }).click();
      if (s.steps) await s.steps(page);
      await settle(page); if (s.full) await hideNav(page);
      await shoot(page, { dir: `${dev}/${theme}/admin`, name: `${s.module}-${s.name}`, route: s.path + (s.tab ? ` › ${s.tab}` : ""), module: s.module, profile: "admin", dev, theme, state: s.tab ? `onglet ${s.tab}` : "données fictives", full: !!s.full });
    } catch (e) { missing.push({ what: `${dev}/${theme}/admin ${s.module}-${s.name}`, why: String(e.message).split("\n")[0] }); }
  }
  await ctx.close();
}

// 2. technical pages and administration per profile (permission-dependent rendering), dark, desktop + mobile
const TECH = [["homelab", "/homelab"], ["infrastructure", "/infrastructure"], ["services", "/services"], ["stockage", "/storage"], ["reseau", "/network"], ["home-assistant", "/home-assistant"], ["supervision", "/monitoring"], ["evenements", "/events"], ["administration", "/administration"], ["foyer", "/foyer"], ["accueil", "/"]];
for (const profile of ["operator", "viewer"]) for (const dev of Object.keys(DEVICES)) {
  const { ctx, page } = await open(profile, dev, "dark");
  for (const [name, route] of TECH) {
    try { await page.goto(BASE + route); await settle(page); await hideNav(page); await shoot(page, { dir: `${dev}/dark/${profile}`, name, route, module: name, profile, dev, theme: "dark", state: PROFILES[profile].label }); }
    catch (e) { missing.push({ what: `${dev}/dark/${profile} ${name}`, why: String(e.message).split("\n")[0] }); }
  }
  await ctx.close();
}

// 3. modals, panels and menus (administrator, dark, desktop + mobile)
const MODALS = [
  { name: "finances-nouveau-compte", route: "/finances", tab: "Comptes", click: { role: "button", name: "Compte", exact: true }, module: "finance" },
  { name: "finances-gerer-comptes", route: "/finances", tab: "Comptes", click: { role: "button", name: "Gérer" }, module: "finance" },
  { name: "foyer-renommer", route: "/foyer", module: "foyer", steps: async (page) => { await page.getByRole("button", { name: /^Actions pour le foyer/ }).click(); await page.getByRole("menuitem", { name: "Renommer" }).click(); await page.getByRole("dialog").waitFor(); } },
  { name: "foyer-supprimer", route: "/foyer", module: "foyer", steps: async (page) => { await page.getByRole("button", { name: /^Actions pour le foyer/ }).click(); await page.getByRole("menuitem", { name: /Supprimer/ }).click(); await page.getByRole("dialog").waitFor(); } },
  { name: "accueil-personnaliser", route: "/", click: { role: "button", name: "Personnaliser" }, module: "accueil" },
  { name: "recherche-ctrl-k", route: "/", key: "Control+k", module: "global" },
  { name: "aide-infobutton", route: "/administration", click: { css: ".info-btn" }, module: "administration" },
  { name: "finances-revue-suppression-compte", route: "/finances", tab: "Comptes", module: "finance", steps: async (page) => {
      await page.getByRole("button", { name: "Gérer", exact: true }).click();
      await page.getByRole("dialog").getByRole("button", { name: /^Actions pour / }).first().click(); await page.getByRole("menuitem", { name: /Supprimer/ }).click(); await page.getByText("Revue de").waitFor();
      await page.locator(".dlg__content").evaluate((el) => { el.scrollTop = el.scrollHeight; }); await page.waitForTimeout(300); } },
  { name: "administration-diagnostic", route: "/administration", module: "administration", steps: async (page) => {
      await page.getByRole("button", { name: "Lancer le diagnostic" }).click(); const done = page.getByRole("status").filter({ hasText: "ignoré" }).first(); await done.waitFor({ timeout: 30000 }); await done.scrollIntoViewIfNeeded(); await page.waitForTimeout(300); } },
];
for (const dev of Object.keys(DEVICES)) {
  const { ctx, page } = await open("admin", dev, "dark");
  for (const m of MODALS) {
    try {
      await page.goto(BASE + m.route); await settle(page, 300);
      if (m.tab) await page.getByRole("tab", { name: m.tab }).click();
      if (m.steps) await m.steps(page);
      if (m.key) { if (dev === "mobile") throw new Error("raccourci clavier non applicable au mobile"); await page.keyboard.press(m.key); }
      if (m.click?.css) await page.locator(m.click.css).first().click();
      else if (m.click) { const l = page.getByRole(m.click.role, { name: m.click.name, exact: true }); await (m.click.first ? l.first() : l).click(); }
      await settle(page, 500);
      await shoot(page, { dir: `modales/${dev}`, name: m.name, route: m.route, module: m.module, profile: "admin", dev, theme: "dark", state: "fenêtre / panneau ouvert", full: false, png: true });
    } catch (e) { missing.push({ what: `modales/${dev} ${m.name}`, why: String(e.message).split("\n")[0] }); }
  }
  await ctx.close();
}

// 4. empty states (account without household) and error / loading states (API faked at the network layer)
for (const dev of Object.keys(DEVICES)) {
  const { ctx, page } = await open("empty", dev, "dark");
  for (const [name, route] of [["foyer", "/foyer"], ["finances", "/finances"], ["alimentation", "/alimentation"], ["organisation", "/organisation"], ["vehicules", "/vehicules"], ["maison", "/maison"], ["accueil", "/"]]) {
    try { await page.goto(BASE + route); await settle(page); await hideNav(page); await shoot(page, { dir: `etats-vides/${dev}`, name, route, module: name, profile: "empty", dev, theme: "dark", state: "état vide : compte sans foyer" }); }
    catch (e) { missing.push({ what: `etats-vides/${dev} ${name}`, why: String(e.message).split("\n")[0] }); }
  }
  await ctx.close();
}
for (const dev of Object.keys(DEVICES)) {
  const { ctx, page } = await open("admin", dev, "dark");
  for (const [name, route, pattern] of [["cockpit-api-hs", "/homelab", "**/api/hosts"], ["services-api-hs", "/services", "**/api/containers"], ["finances-api-hs", "/finances", "**/api/finance/**"]]) {
    try {
      await page.route(pattern, (r) => r.fulfill({ status: 502, contentType: "application/json", body: JSON.stringify({ error: "worker_timeout" }) }));
      await page.goto(BASE + route); await settle(page, 1200); await hideNav(page);
      await shoot(page, { dir: `etats-erreurs/${dev}`, name, route, module: name, profile: "admin", dev, theme: "dark", state: "erreur serveur simulée (HTTP 502)" });
      await page.unroute(pattern);
    } catch (e) { missing.push({ what: `etats-erreurs/${dev} ${name}`, why: String(e.message).split("\n")[0] }); }
  }
  try {
    await page.route("**/api/hosts", async (r) => { await new Promise((x) => setTimeout(x, 4000)); r.continue(); });
    await page.goto(BASE + "/homelab", { waitUntil: "domcontentloaded" }); await page.waitForTimeout(900);
    await shoot(page, { dir: `etats-chargement/${dev}`, name: "cockpit-chargement", route: "/homelab", module: "homelab", profile: "admin", dev, theme: "dark", state: "chargement (réponse retardée)", full: false });
  } catch (e) { missing.push({ what: `etats-chargement/${dev} cockpit`, why: String(e.message).split("\n")[0] }); }
  await ctx.close();
}

// 5. B3-03 widget engine: edit mode, modals, tabs, mobile preview, states, profiles (real backend, synthetic data)
{
  const adm = await session(PROFILES.admin);
  const list0 = (await api("GET", "/dashboards?target=home", undefined, adm)).json.dashboards ?? [];
  const mine = list0[0];
  const extra = [];
  for (const [name, copyFrom] of [["Semaine", mine?.id], ["Vide", undefined]]) {
    const r = await api("POST", "/dashboards", { target: "home", name, ...(copyFrom ? { copyFrom } : {}) }, adm);
    if (r.status === 201 || r.status === 200) extra.push(r.json.dashboard?.id ?? r.json.id);
    else missing.push({ what: `B3-03 création tableau ${name}`, why: `HTTP ${r.status} ${JSON.stringify(r.json).slice(0, 80)}` });
  }
  if (extra[1]) { // the "Vide" board must really be empty
    const d = (await api("GET", `/dashboards/${extra[1]}`, undefined, adm)).json.dashboard;
    if (d) await api("PUT", `/dashboards/${extra[1]}`, { version: d.version, config: { schema: 1, items: [], layouts: { desktop: [], mobile: [] } } }, adm);
  }
  const DIR = (dev, theme) => `tableaux-de-bord/${dev}/${theme}`;
  const snap = async (page, dev, theme, name, state, full = false, profile = "admin") => { if (full) await hideNav(page); await shoot(page, { dir: DIR(dev, theme), name, route: "/", module: "tableaux-de-bord", profile, dev, theme, state, full, png: true }); };
  const step = async (label, fn) => { try { await fn(); } catch (e) { missing.push({ what: `B3-03 ${label}`, why: String(e.message).split("\n")[0] }); } };
  for (const dev of Object.keys(DEVICES)) for (const theme of THEMES) {
    const { ctx, page } = await open("admin", dev, theme);
    const go = async () => { await page.goto(BASE + "/"); await settle(page, 600); };
    await step(`${dev}/${theme} vue`, async () => { await go(); await snap(page, dev, theme, "01-accueil-onglets", "Accueil, plusieurs tableaux (onglets)", true); });
    await step(`${dev}/${theme} onglet vide`, async () => { await go(); await page.getByRole("tab", { name: "Vide" }).click(); await settle(page, 500); await snap(page, dev, theme, "02-tableau-vide", "Tableau vide"); });
    await step(`${dev}/${theme} édition`, async () => { await go(); await page.getByRole("button", { name: "Personnaliser" }).click(); await settle(page, 700); await snap(page, dev, theme, "03-edition", "Mode édition (poignées, actions, historique)", true); });
    await step(`${dev}/${theme} catalogue`, async () => { await go(); await page.getByRole("button", { name: "Personnaliser" }).click(); await page.getByRole("button", { name: "Ajouter un widget" }).click(); await page.getByRole("dialog").waitFor(); await settle(page, 500); await snap(page, dev, theme, "04-catalogue", "Catalogue de widgets (aperçus synthétiques)"); });
    await step(`${dev}/${theme} réglages`, async () => { await go(); await page.getByRole("button", { name: "Personnaliser" }).click(); await page.getByRole("button", { name: /^Actions pour (Machine|Tâches)/ }).first().click(); await page.getByRole("menuitem", { name: "Réglages" }).click(); await page.getByRole("dialog").waitFor(); await settle(page, 400); await snap(page, dev, theme, "05-reglages-widget", "Réglages d'un widget (modale)"); });
    await step(`${dev}/${theme} menu widget`, async () => { await go(); await page.getByRole("button", { name: "Personnaliser" }).click(); await page.getByRole("button", { name: /^Actions pour / }).first().click(); await page.getByRole("menu").waitFor(); await snap(page, dev, theme, "06-menu-widget", "Menu d'actions d'un widget"); });
    await step(`${dev}/${theme} gérer`, async () => { await go(); await page.getByRole("button", { name: "Personnaliser" }).click(); await page.getByRole("button", { name: "Plus d’actions" }).click(); await page.getByRole("menuitem", { name: "Mes tableaux…" }).click(); await page.getByRole("dialog", { name: "Tableaux de bord" }).waitFor(); await settle(page, 400); await snap(page, dev, theme, "07-gerer-tableaux", "Gestion des tableaux (renommer, défaut, dupliquer, supprimer)"); });
    await step(`${dev}/${theme} conflit`, async () => {
      await go(); await page.getByRole("button", { name: "Personnaliser" }).click(); await settle(page, 500);
      const cur = (await api("GET", "/dashboards?target=home", undefined, adm)).json.dashboards.find((d) => d.id === mine.id);
      await api("PUT", `/dashboards/${mine.id}`, { version: cur.version, name: cur.name }, adm);   // "another device" saves meanwhile
      await page.getByRole("button", { name: /^Actions pour / }).first().click(); await page.getByRole("menuitem", { name: /Masquer|Supprimer/ }).first().click();
      await page.getByRole("dialog", { name: "Tableau modifié ailleurs" }).waitFor(); await settle(page, 300);
      await snap(page, dev, theme, "08-conflit-deux-appareils", "Conflit de version : jamais d'écrasement silencieux");
      await page.getByRole("button", { name: "Recharger la version enregistrée" }).click();
    });
    if (dev === "desktop") await step(`${dev}/${theme} aperçu téléphone`, async () => { await go(); await page.getByRole("button", { name: "Personnaliser" }).click(); await page.getByRole("radio", { name: /Téléphone/ }).click(); await settle(page, 700); await snap(page, dev, theme, "09-apercu-telephone", "Aperçu téléphone dans l'éditeur (mise en page indépendante)", true); });
    await step(`${dev}/${theme} bloqué`, async () => {
      await page.route(/\/api\/dashboards\/[^/?]+$/, async (route) => { if (route.request().method() !== "GET") return route.continue(); const r = await route.fetch(); const j = await r.json(); j.blocked = { ...(j.blocked ?? {}), ...Object.fromEntries((j.dashboard?.config?.items ?? []).slice(0, 2).map((i) => [i.id, "resource_unavailable"])) }; route.fulfill({ response: r, json: j }); });
      await go(); await settle(page, 600); await snap(page, dev, theme, "10-widgets-bloques", "Deux widgets sans accès : message neutre, aucun nom ni adresse", true); await page.unroute(/\/api\/dashboards\/[^/?]+$/);
    });
    await step(`${dev}/${theme} erreur`, async () => { await page.route("**/api/dashboards**", (r) => r.fulfill({ status: 502, contentType: "application/json", body: JSON.stringify({ error: "upstream" }) })); await go(); await settle(page, 1200); await snap(page, dev, theme, "11-erreur-serveur", "Erreur serveur simulée (HTTP 502) : message + Réessayer"); await page.unroute("**/api/dashboards**"); });
    await step(`${dev}/${theme} chargement`, async () => { await page.route("**/api/dashboards**", async (r) => { await new Promise((x) => setTimeout(x, 3500)); r.continue(); }); await page.goto(BASE + "/", { waitUntil: "domcontentloaded" }); await page.waitForTimeout(900); await snap(page, dev, theme, "12-chargement", "Chargement (réponse retardée)"); await page.unroute("**/api/dashboards**"); });
    await ctx.close();
  }
  // profiles: each user has an independent, permission-filtered dashboard
  for (const profile of ["operator", "viewer", "empty"]) for (const dev of Object.keys(DEVICES)) for (const theme of THEMES) {
    const { ctx, page } = await open(profile, dev, theme);
    await step(`${profile} ${dev}/${theme}`, async () => { await page.goto(BASE + "/"); await settle(page, 800); await snap(page, dev, theme, `20-profil-${profile}`, PROFILES[profile].label, true, profile); });
    await ctx.close();
  }
  for (const id of extra) if (id) await api("DELETE", `/dashboards/${id}`, undefined, adm);
}
await browser.close();

// 6. documents + ZIP
const byDir = {};
for (const m of manifest) (byDir[m.file.split("/").slice(0, -1).join("/")] ??= []).push(m);
let index = `# Squale ${META.version} — recette visuelle (${LABEL})\n\nCommit \`${META.commit}\` · branche \`${META.branch}\` · ${META.date}\nDonnées **synthétiques** (\`scripts/demo/seed.mjs\`), aucune donnée personnelle ni secret.\n\n## Profils\n${Object.entries(PROFILES).map(([k, p]) => `- **${k}** : ${p.label}`).join("\n")}\n\n## Contenu (${manifest.length} captures)\n`;
for (const [dir, items] of Object.entries(byDir).sort()) index += `\n### ${dir} (${items.length})\n${items.map((i) => `- \`${i.file.split("/").pop()}\` — ${i.module} · ${i.route} · ${i.state}`).join("\n")}\n`;
writeFileSync(join(ROOT, "INDEX.md"), index);
writeFileSync(join(ROOT, "MANIFEST.json"), JSON.stringify({ ...META, label: LABEL, count: manifest.length, profiles: PROFILES && Object.fromEntries(Object.entries(PROFILES).map(([k, p]) => [k, p.label])), devices: DEVICES, themes: THEMES, missing, captures: manifest }, null, 2));
const sections = Object.entries(byDir).map(([d, i]) => `| ${d} | ${i.length} |`).join("\n");
writeFileSync(join(ROOT, "RAPPORT-RECETTE.md"), `# Rapport de recette visuelle — ${LABEL}\n\n- Version ${META.version}, commit ${META.commit}, branche ${META.branch}, ${META.date}\n- Environnement : instance de recette éphémère, données fictives, Chromium (Playwright)\n- Formats : desktop 1440×900, mobile 390×844 @2x ; thèmes sombre et clair ; profils : ${Object.keys(PROFILES).join(", ")}\n- Reproduction : \`node scripts/demo/seed.mjs\` puis \`node scripts/recette/capture.mjs --label ${LABEL}\`\n\n## Couverture\n| Dossier | Captures |\n|---|---|\n${sections}\n\nTotal : **${manifest.length}** captures.\n\n## Captures manquantes ou non applicables\n${missing.length ? missing.map((m) => `- ${m.what} : ${m.why}`).join("\n") : "Aucune."}\n\n## Limites\n- Les écrans Homelab affichent l'état d'une instance de recette sans infrastructure réelle (pas de Proxmox/Docker/Prometheus) : ils montrent les états « non configuré / inconnu », pas des mesures.\n- Le dossier \`comparatifs/\` est vide pour cette première archive : il n'existe pas de version précédente capturée avec la même matrice (la galerie \`docs/demo/\` utilise une autre résolution).\n- Les états d'erreur et de chargement sont simulés au niveau réseau (HTTP 502, réponse retardée).\n`);
mkdirSync(join(ROOT, "comparatifs"), { recursive: true }); writeFileSync(join(ROOT, "comparatifs", "LISEZ-MOI.md"), "Vide pour la première archive de référence : les comparatifs avant/après seront ajoutés à partir de la prochaine livraison.\n");
const zip = join(OUT, `Squale-${LABEL}-recette-visuelle.zip`);
rmSync(zip, { force: true });
execFileSync("zip", ["-r", "-q", "-X", zip, `Squale-${LABEL}-recette-visuelle`], { cwd: OUT });
const sha = createHash("sha256").update(readFileSync(zip)).digest("hex");
writeFileSync(zip + ".sha256", `${sha}  ${relative(dirname(zip), zip)}\n`);
console.log(JSON.stringify({ zip, bytes: statSync(zip).size, sha256: sha, captures: manifest.length, missing: missing.length }, null, 2));
if (missing.length) console.log("missing:\n" + missing.map((m) => ` - ${m.what}: ${m.why}`).join("\n"));
