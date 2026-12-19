#!/usr/bin/env node
// B3-03 acceptance scenes on the NEW engine (real backend + real UI, synthetic data): widget types and formats, unconfigured widgets,
// move/resize, desktop/phone independence, dashboards create/duplicate/delete, rights removed after a widget was created, 40 widgets,
// 5 widths. Writes <out>/scenes/<group>/<name>.png and <out>/b303-report.json (assertions evidence).
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { ADMIN, BASE, WIDTHS, api, login, ensureUser, launch, context, settle, hideNav, overflowPx } from "./lib-recette.mjs";
import { installHomelabFixtures } from "./fixtures-homelab.mjs";
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const OUT = resolve(arg("--out", "recette-out/b303")); const SC = join(OUT, "scenes");
const HOSTS = { h1: "rpi", h2: "m83", h3: "m710q" };
const report = { checks: [], overflow: [], missing: [], timings: [] };
const check = (name, ok, detail = "") => { report.checks.push({ name, ok: !!ok, detail }); console.log(`${ok ? "PASS" : "FAIL"} ${name} ${detail}`); };
const step = async (label, fn) => { try { await fn(); } catch (e) { report.missing.push({ what: label, why: String(e.message).split("\n")[0] }); console.log("MISSING", label, String(e.message).split("\n")[0]); } };
const shot = async (page, group, name, full = false) => { mkdirSync(join(SC, group), { recursive: true }); if (full) await hideNav(page); await page.screenshot({ path: join(SC, group, `${name}.png`), fullPage: full }); };

const admin = await login(ADMIN);
const lim = { email: "limite@example.invalid", password: "limite-pass-123", name: "Limité", role: "viewer", techScope: "restricted" };
const limId = await ensureUser(admin, lim);
await api("PUT", `/config/users/${limId}/scope`, { techScope: "restricted", grants: [{ resourceType: "host", resourceId: "m83", level: "view" }] }, admin);
const ls = await login(lim);

// ---- dashboards helpers ----
const GRID = (items, cols = 2, h = 5) => ({ schema: 1, items, layouts: {
  desktop: items.map((it, i) => ({ i: it.id, x: (i % cols) * (12 / cols), y: Math.floor(i / cols) * 5, w: 12 / cols, h, hidden: false })),
  mobile: items.map((it, i) => ({ i: it.id, order: i, hidden: false })) } });
const it = (id, type, settings = {}, format = "standard", empty) => ({ id, type, format, settings, ...(empty ? { empty } : {}) });
async function mkBoard(sess, name, config, copyFrom) {
  const c = await api("POST", "/dashboards", { target: "home", name, ...(copyFrom ? { copyFrom } : {}) }, sess);
  if (c.status !== 201 && c.status !== 200) throw new Error(`create ${name}: ${c.status} ${JSON.stringify(c.json)}`);
  const d = c.json.dashboard ?? c.json; const id = d.id; let version = d.version;
  if (config) { const p = await api("PUT", `/dashboards/${id}`, { version, config }, sess); if (p.status !== 200) throw new Error(`save ${name}: ${p.status} ${JSON.stringify(p.json).slice(0, 200)}`); }
  return id;
}
const list = async (sess) => (await api("GET", "/dashboards?target=home", undefined, sess)).json.dashboards;
const detail = async (sess, id) => (await api("GET", `/dashboards/${id}`, undefined, sess)).json;
const created = []; const cleanup = async () => { for (const [s, id] of created) await api("DELETE", `/dashboards/${id}`, undefined, s); };
const defaultId = (await list(admin))[0].id;
const gotoBoard = async (page, name) => { await page.goto(BASE + "/"); await settle(page, 700); if (name) { await page.getByRole("tab", { name }).click(); await settle(page, 700); } };

const TYPES11 = [
  ["alerts", {}], ["tasks", {}], ["calendar", {}], ["finance-summary", {}], ["finance-upcoming", {}], ["host-metrics", { hostId: "m83", variant: "gauge" }],
  ["critical-services", {}], ["quick-actions", {}], ["homelab-summary", {}], ["household", {}], ["shortcuts", {}],
];
const browser = await launch();
const live = async (page) => installHomelabFixtures(page, { hostIds: HOSTS });

// 1. catalogue consistency: 11 Home types + Premiers pas; 7 Cockpit widgets (B3-03d) refused on the Home
await step("catalogue", async () => {
  const home = (await api("GET", "/dashboards/catalog?target=home", undefined, admin)).json;
  const hl = (await api("GET", "/dashboards/catalog?target=homelab", undefined, admin)).json;
  const ty = (c) => (c.widgets ?? c.catalog ?? c).map((w) => w.type);
  check("catalogue home: 11 types + « Premiers pas » (12)", ty(home).length === 12 && ty(home).includes("setup-checklist"), `${ty(home).length}`);
  check("catalogue homelab: 7 widgets Cockpit + partagés (B3-03d)", ty(hl).filter((t) => t.startsWith("cockpit-")).length === 7, ty(hl).join(","));
  const bad = await api("POST", "/dashboards", { target: "home", name: "x" }, admin); const bid = (bad.json.dashboard ?? bad.json).id;
  const d = await detail(admin, bid); const put = await api("PUT", `/dashboards/${bid}`, { version: d.dashboard.version, config: GRID([it("c1", "cockpit-machines")]) }, admin);
  check("un type cockpit-* est refusé sur l'Accueil", put.status >= 400 && put.status < 500, `HTTP ${put.status}`); await api("DELETE", `/dashboards/${bid}`, undefined, admin);
});

// 2. the 11 renderable types: configured, in 3 formats, unconfigured
await step("config boards", async () => {
  const conf = TYPES11.map(([t, s], i) => it("t" + i, t, s, "standard", "show"));
  const fmts = TYPES11.flatMap(([t, s], i) => ["compact", "standard", "detail"].map((f) => it(`f${i}${f[0]}`, t, s, f, "show")));
  const unconf = TYPES11.map(([t], i) => it("u" + i, t, {}, "standard", "show"));
  for (const [name, items, cols] of [["Types configurés", conf, 2], ["Tous formats", fmts, 3], ["Non configurés", unconf, 2]]) created.push([admin, await mkBoard(admin, name, GRID(items, cols, "auto"))]);
});
for (const [theme, width] of [["dark", 1440], ["light", 1440], ["dark", 390], ["light", 390]]) await step(`types ${width}/${theme}`, async () => {
  const { ctx, page } = await context(browser, admin, { width, theme }); await live(page);
  for (const [tab, name] of [["Types configurés", "types-configures"], ["Tous formats", "types-3-formats"]]) { await gotoBoard(page, tab); await settle(page, 1200); await shot(page, "types", `${name}__${width}-${theme}`, true); report.overflow.push({ scene: name, width, theme, px: await overflowPx(page, width) }); }
  await ctx.close();
});
for (const [theme, width, fx] of [["dark", 1440, false], ["light", 1440, false], ["dark", 390, false], ["dark", 1440, true]]) await step(`non configurés ${width}/${theme}/${fx}`, async () => {
  const { ctx, page } = await context(browser, admin, { width, theme }); if (fx) await live(page);
  await gotoBoard(page, "Non configurés"); await settle(page, 1200); await shot(page, "widgets-non-configures", `non-configures__${width}-${theme}${fx ? "-donnees-synthetiques" : "-sans-infra"}`, true);
  report.overflow.push({ scene: "non-configures", width, theme, px: await overflowPx(page, width) }); await ctx.close();
});

// 3. move + resize on desktop, then reload
await step("deplacer/redimensionner", async () => {
  for (const theme of ["dark", "light"]) {
    const id = await mkBoard(admin, "Test déplacement", undefined, defaultId); created.push([admin, id]);
    const { ctx, page } = await context(browser, admin, { width: 1440, height: 1500, theme }); await live(page);
    await gotoBoard(page, "Test déplacement"); await page.getByRole("button", { name: "Personnaliser" }).click(); await settle(page, 800);
    const box = async () => (await page.getByRole("region", { name: "Finances" }).boundingBox());
    await shot(page, "deplacer-redimensionner", `1-avant__${theme}`);
    const b0 = await box(); const head = page.getByRole("region", { name: "Finances" }).locator(".widget__head--drag"); const hb = await head.boundingBox();
    await page.mouse.move(hb.x + 20, hb.y + 10); await page.mouse.down(); await page.mouse.move(hb.x + 420, hb.y + 140, { steps: 14 }); await page.mouse.up(); await settle(page, 900);
    const b1 = await box(); await shot(page, "deplacer-redimensionner", `2-apres-deplacement__${theme}`);
    check(`déplacement effectif (${theme})`, Math.abs(b1.x - b0.x) + Math.abs(b1.y - b0.y) > 50, `Δ=${Math.round(b1.x - b0.x)},${Math.round(b1.y - b0.y)}`);
    const handle = await page.locator(".react-grid-item", { has: page.getByRole("region", { name: "Finances" }) }).locator(".react-resizable-handle-se").boundingBox();
    await page.mouse.move(handle.x + 5, handle.y + 5); await page.mouse.down(); await page.mouse.move(handle.x + 5, handle.y + 160, { steps: 10 }); await page.mouse.up(); await settle(page, 900);
    const b2 = await box(); await shot(page, "deplacer-redimensionner", `3-apres-redimensionnement__${theme}`);
    check(`redimensionnement effectif (${theme})`, b2.height > b1.height + 50, `h ${Math.round(b1.height)}→${Math.round(b2.height)}`);
    await page.getByRole("button", { name: "Terminer" }).click(); await settle(page, 700); await page.reload(); await gotoBoard(page, "Test déplacement"); await settle(page, 900);
    const b3 = await box(); await shot(page, "deplacer-redimensionner", `4-apres-rechargement__${theme}`);
    check(`disposition conservée après rechargement (${theme})`, Math.abs(b3.x - b2.x) < 2 && Math.abs(b3.height - b2.height) < 2);
    await ctx.close();
    await api("DELETE", `/dashboards/${id}`, undefined, admin);
  }
});

// 4. desktop / phone independence
await step("independance", async () => {
  const id = await mkBoard(admin, "Test indépendance", undefined, defaultId); created.push([admin, id]);
  const layouts = async () => (await detail(admin, id)).dashboard.config.layouts;
  const L0 = await layouts();
  const { ctx, page } = await context(browser, admin, { width: 1440, height: 1400, theme: "dark" }); await live(page);
  await gotoBoard(page, "Test indépendance"); await page.getByRole("button", { name: "Personnaliser" }).click();
  await page.getByRole("radio", { name: /Téléphone/ }).click(); await settle(page, 700); await shot(page, "independance-bureau-mobile", "1-apercu-telephone-avant");
  await page.getByRole("button", { name: "Descendre Tâches" }).click();
  await page.getByRole("button", { name: "Actions pour Finances" }).click(); await page.getByRole("menuitem", { name: "Masquer sur téléphone" }).click(); await settle(page, 1200);
  await shot(page, "independance-bureau-mobile", "2-apercu-telephone-apres-modifs");
  const L1 = await layouts();
  check("modifs téléphone: disposition bureau strictement identique", JSON.stringify(L1.desktop) === JSON.stringify(L0.desktop));
  check("modifs téléphone: disposition mobile modifiée", JSON.stringify(L1.mobile) !== JSON.stringify(L0.mobile));
  await page.getByRole("radio", { name: /Ordinateur/ }).click(); await settle(page, 700); await shot(page, "independance-bureau-mobile", "3-bureau-inchange");
  // and the other way round: a desktop move leaves the phone layout alone
  const hb = await page.getByRole("region", { name: "Tâches" }).locator(".widget__head--drag").boundingBox();
  await page.mouse.move(hb.x + 20, hb.y + 10); await page.mouse.down(); await page.mouse.move(hb.x + 500, hb.y + 200, { steps: 12 }); await page.mouse.up(); await settle(page, 1200);
  const L2 = await layouts();
  check("déplacement bureau: disposition mobile strictement identique", JSON.stringify(L2.mobile) === JSON.stringify(L1.mobile));
  check("déplacement bureau: disposition bureau modifiée", JSON.stringify(L2.desktop) !== JSON.stringify(L1.desktop));
  await shot(page, "independance-bureau-mobile", "4-bureau-apres-deplacement"); await ctx.close();
  const m = await context(browser, admin, { width: 390, theme: "dark" }); await live(m.page); await gotoBoard(m.page, "Test indépendance"); await settle(m.page, 1000);
  await shot(m.page, "independance-bureau-mobile", "5-telephone-reel-apres", true); await m.ctx.close();
});

// 5. dashboards: create / duplicate / delete through the UI
await step("tableaux CRUD", async () => {
  const { ctx, page } = await context(browser, admin, { width: 1440, height: 900, theme: "dark" }); await live(page);
  const names = async () => (await list(admin)).map((d) => d.name);
  await gotoBoard(page); await page.getByRole("button", { name: "Personnaliser" }).click();
  const manage = async () => { await page.getByRole("button", { name: "Plus d’actions" }).click(); await page.getByRole("menuitem", { name: "Mes tableaux…" }).click(); await page.getByRole("dialog", { name: "Tableaux de bord" }).waitFor(); };
  await manage(); await page.getByRole("textbox", { name: "Nouveau tableau" }).fill("Cuisine"); await shot(page, "tableaux-creation-duplication-suppression", "1-creation-saisie");
  await page.getByRole("button", { name: "Créer", exact: true }).click(); await settle(page, 1000);
  check("création d'un tableau (UI)", (await names()).includes("Cuisine")); await shot(page, "tableaux-creation-duplication-suppression", "2-apres-creation");
  const cuisine = (await list(admin)).find((d) => d.name === "Cuisine"); created.push([admin, cuisine.id]);
  await page.getByRole("button", { name: "Personnaliser" }).first().click(); await manage(); await page.getByRole("button", { name: "Actions pour Cuisine" }).click(); await page.getByRole("menuitem", { name: "Dupliquer" }).click(); await settle(page, 1200);
  const dupes = (await names()).filter((n) => n.startsWith("Cuisine")); check("duplication d'un tableau (UI)", dupes.length === 2, dupes.join(" | "));
  for (const d of await list(admin)) if (d.name.startsWith("Cuisine") && d.id !== cuisine.id) created.push([admin, d.id]);
  await shot(page, "tableaux-creation-duplication-suppression", "3-apres-duplication");
  await page.getByRole("dialog", { name: "Tableaux de bord" }).waitFor(); const dupName = dupes.find((n) => n !== "Cuisine"); await page.getByRole("button", { name: `Actions pour ${dupName}` }).click(); await page.getByRole("menuitem", { name: "Supprimer" }).click();
  await page.getByRole("alertdialog").waitFor(); await shot(page, "tableaux-creation-duplication-suppression", "4-confirmation-suppression");
  await page.getByRole("alertdialog").getByRole("button", { name: "Supprimer" }).click(); await settle(page, 1000);
  check("suppression d'un tableau (UI)", !(await names()).includes(dupName)); await shot(page, "tableaux-creation-duplication-suppression", "5-apres-suppression");
  // never the last one: an account with a single dashboard cannot delete it
  const only = await list(ls); check("le dernier tableau ne peut pas être supprimé (API)", (await api("DELETE", `/dashboards/${only[0].id}`, undefined, ls)).status === 409);
  await ctx.close();
});

// 6. rights removed after a widget was created
await step("droits retirés", async () => {
  const lid = (await list(ls))[0].id;
  const d0 = await detail(ls, lid); const cfg = GRID([it("m", "host-metrics", { hostId: "m83", variant: "gauge" }), it("s", "critical-services"), it("h", "household"), it("k", "shortcuts")]);
  const p = await api("PUT", `/dashboards/${lid}`, { version: d0.dashboard.version, config: cfg }, ls); check("utilisateur restreint: widget machine autorisé enregistré", p.status === 200, `HTTP ${p.status}`);
  const forbidden = await api("POST", "/dashboards", { target: "home", name: "refus" }, ls); const fid = (forbidden.json.dashboard ?? forbidden.json).id; created.push([ls, fid]);
  const fd = await detail(ls, fid); const bad = await api("PUT", `/dashboards/${fid}`, { version: fd.dashboard.version, config: GRID([it("m", "host-metrics", { hostId: "rpi" })]) }, ls);
  const unknown = await api("PUT", `/dashboards/${fid}`, { version: fd.dashboard.version, config: GRID([it("m", "host-metrics", { hostId: "inexistant-xyz" })]) }, ls);
  check("machine non accordée refusée à l'enregistrement, réponse identique à une machine inconnue", bad.status === 403 && unknown.status === 403 && JSON.stringify(bad.json) === JSON.stringify(unknown.json), `${bad.status}/${unknown.status}`);
  const shotLim = async (name, theme = "dark", width = 1440) => { const { ctx, page } = await context(browser, ls, { width, theme }); await live(page); await page.goto(BASE + "/"); await settle(page, 1300); await shot(page, "droits-retires", name, true); await ctx.close(); };
  await shotLim("1-avant-retrait__1440-dark"); await shotLim("1-avant-retrait__390-dark", "dark", 390);
  await api("PUT", `/config/users/${limId}/scope`, { techScope: "restricted", grants: [] }, admin);   // the admin removes the right AFTER the widget exists
  const after = await detail(ls, lid); check("après retrait: widget marqué bloqué sans nom ni adresse", after.blocked && Object.keys(after.blocked).length > 0 && !JSON.stringify(after.blocked).includes("m83") && !/Proxmox|10\.|192\./.test(JSON.stringify(after.blocked)), JSON.stringify(after.blocked));
  await shotLim("2-apres-retrait__1440-dark"); await shotLim("2-apres-retrait__390-dark", "dark", 390); await shotLim("2-apres-retrait__1440-light", "light");
  const ro = await api("PUT", `/dashboards/${lid}`, { version: after.dashboard.version, config: after.dashboard.config }, ls);
  check("enregistrer sans modifier un widget déjà bloqué reste possible", ro.status === 200, `HTTP ${ro.status}`);
  const { ctx, page } = await context(browser, ls, { width: 1440, theme: "dark" }); await page.goto(BASE + "/"); await settle(page, 800); await page.getByRole("button", { name: "Personnaliser" }).click(); await page.getByRole("button", { name: "Ajouter un widget" }).click(); await page.getByRole("dialog").waitFor(); await settle(page, 600);
  await shot(page, "droits-retires", "3-catalogue-compte-restreint__1440-dark"); await ctx.close();
  await api("PUT", `/config/users/${limId}/scope`, { techScope: "restricted", grants: [{ resourceType: "host", resourceId: "m83", level: "view" }] }, admin);
});

// 7. 40 widgets (the limit) + the 41st
await step("40 widgets", async () => {
  const items = Array.from({ length: 40 }, (_, i) => { const [t, s] = TYPES11[i % TYPES11.length]; return it("w" + String(i + 1).padStart(2, "0"), t, s, ["compact", "standard"][i % 2]); });
  const id = await mkBoard(admin, "Quarante", GRID(items, 4)); created.push([admin, id]);
  const d = await detail(admin, id); const over = await api("PUT", `/dashboards/${id}`, { version: d.dashboard.version, config: GRID([...items, it("w41", "alerts")], 4) }, admin);
  check("40 widgets enregistrés, le 41e est refusé", d.dashboard.config.items.length === 40 && over.status >= 400 && over.status < 500, `HTTP ${over.status}`);
  for (const [theme, width] of [["dark", 1440], ["dark", 390], ["light", 1440]]) {
    const { ctx, page } = await context(browser, admin, { width, height: 900, theme }); await live(page);
    const t0 = Date.now(); await gotoBoard(page, "Quarante"); await page.getByRole("region").nth(25).waitFor({ timeout: 30000 }); await settle(page, 2500);
    const n = await page.getByRole("region").count(); report.timings.push({ scene: "40-widgets", width, theme, regions: n, ms: Date.now() - t0 });
    await shot(page, "quarante-widgets", `vue__${width}-${theme}`, true); report.overflow.push({ scene: "40-widgets", width, theme, px: await overflowPx(page, width) });
    if (width === 1440 && theme === "dark") { await page.getByRole("button", { name: "Personnaliser" }).click(); await settle(page, 1500); await page.getByRole("button", { name: "Ajouter un widget" }).click(); await page.getByRole("dialog").waitFor(); await settle(page, 500); await shot(page, "quarante-widgets", "catalogue-limite-atteinte__1440-dark"); await page.keyboard.press("Escape"); await shot(page, "quarante-widgets", "edition__1440-dark", true); }
    await ctx.close();
  }
});

// 8. the five widths on the editor surfaces
for (const width of WIDTHS) await step(`largeur ${width}`, async () => {
  const { ctx, page } = await context(browser, admin, { width, height: 900, theme: "dark" }); await live(page);
  await gotoBoard(page); await shot(page, "largeurs", `accueil-tableaux__${width}`, true); report.overflow.push({ scene: "accueil", width, theme: "dark", px: await overflowPx(page, width) });
  await page.getByRole("button", { name: "Personnaliser" }).click(); await settle(page, 900); await shot(page, "largeurs", `edition__${width}`, true); report.overflow.push({ scene: "edition", width, theme: "dark", px: await overflowPx(page, width) });
  await page.getByRole("button", { name: "Ajouter un widget" }).click(); await page.getByRole("dialog").waitFor(); await settle(page, 500); await shot(page, "largeurs", `catalogue__${width}`); report.overflow.push({ scene: "catalogue", width, theme: "dark", px: await overflowPx(page, width) }); await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Plus d’actions" }).click(); await page.getByRole("menuitem", { name: "Mes tableaux…" }).click(); await page.getByRole("dialog", { name: "Tableaux de bord" }).waitFor(); await settle(page, 400);
  await shot(page, "largeurs", `gerer-tableaux__${width}`); const dlgOver = await page.getByRole("dialog").evaluate((el) => [...el.querySelectorAll("*")].filter((n) => n.getBoundingClientRect().right > el.getBoundingClientRect().right + 1).length);
  check(`modale « Tableaux » sans débordement à ${width}px`, dlgOver === 0, `${dlgOver}`); await ctx.close();
});
check("aucun débordement horizontal (toutes scènes)", report.overflow.every((o) => o.px <= 0), JSON.stringify(report.overflow.filter((o) => o.px > 0)));
await cleanup(); await browser.close();
mkdirSync(OUT, { recursive: true }); writeFileSync(join(OUT, "b303-report.json"), JSON.stringify(report, null, 1));
console.log(`checks ${report.checks.filter((c) => c.ok).length}/${report.checks.length} ok; missing ${report.missing.length}`);
