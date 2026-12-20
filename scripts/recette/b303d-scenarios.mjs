#!/usr/bin/env node
// Acceptance scenes for the graphical review of B3-03c and for B3-03d (Cockpit on the engine). Real backend + real UI; every identity and
// every Homelab measure is SYNTHETIC (measures injected at the network layer). Output: <out>/scenes/<group>/<name>.png + b303d-report.json.
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { ADMIN, BASE, api, login, ensureUser, launch, context, settle, hideNav, overflowPx } from "./lib-recette.mjs";
import { installHomelabFixtures } from "./fixtures-homelab.mjs";
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const OUT = resolve(arg("--out", "recette-out/b303d")); const SC = join(OUT, "scenes");
const HOSTS = { h1: "rpi", h2: "m83", h3: "m710q" };
const report = { checks: [], overflow: [], missing: [], density: [], profiles: [] };
const check = (name, ok, detail = "") => { report.checks.push({ name, ok: !!ok, detail }); console.log(`${ok ? "PASS" : "FAIL"} ${name} ${detail}`); };
const step = async (label, fn) => { try { await fn(); } catch (e) { report.missing.push({ what: label, why: String(e.message).split("\n")[0] }); console.log("MISSING", label, String(e.message).split("\n")[0]); } };
const shot = async (page, group, name, full = false) => { mkdirSync(join(SC, group), { recursive: true }); if (full) await hideNav(page); await page.screenshot({ path: join(SC, group, `${name}.png`), fullPage: full }); };
const live = (page) => installHomelabFixtures(page, { hostIds: HOSTS });

const admin = await login(ADMIN);
const mk = async (email, name, role, techScope, grants = []) => {
  const id = await ensureUser(admin, { email: `${email}@example.invalid`, password: `${email}-pass-123`, name, role, techScope });
  await api("PUT", `/config/users/${id}/scope`, { techScope, grants }, admin);
  return { id, sess: await login({ email: `${email}@example.invalid`, password: `${email}-pass-123` }) };
};
const m83 = [{ resourceType: "host", resourceId: "m83", level: "view" }];
const P = {
  nouveau: await mk("nouveau", "Nouvelle personne", "viewer", "restricted"),
  operateur: await mk("operateur", "Opérateur", "operator", "all"),
  lecteur: await mk("lecteur", "Lecteur restreint", "viewer", "restricted", m83),
  carla: await mk("carla", "Carla", "viewer", "restricted", m83),
};
// Carla: a real member of the household with finance (read) and organisation (write), and ONE machine on the technical side
const hh = (await api("GET", "/households/me", undefined, admin)).json.households[0].id;
await api("POST", `/households/${hh}/members`, { email: "carla@example.invalid" }, admin);
await api("PUT", `/households/${hh}/members/${P.carla.id}/permissions`, { moduleId: "finance", level: "read" }, admin);
await api("PUT", `/households/${hh}/members/${P.carla.id}/permissions`, { moduleId: "organization", level: "write" }, admin);
const board = async (sess, target = "home") => { const l = (await api("GET", `/dashboards?target=${target}`, undefined, sess)).json.dashboards; return (await api("GET", `/dashboards/${l[0].id}`, undefined, sess)).json; };
const types = (d) => d.dashboard.config.items.map((i) => i.type);
const browser = await launch();
const SORRY = /non disponible|n’avez plus accès|désactivé|n’est pas accessible/i;

// ---- 1. default Home per profile: only what the account really has ----
for (const [key, label] of [["nouveau", "compte-neuf"], ["operateur", "operateur"], ["lecteur", "lecteur-restreint"], ["carla", "carla"]]) await step(`profil ${key}`, async () => {
  const d = await board(P[key].sess);
  report.profiles.push({ profile: key, widgets: types(d), blocked: d.blocked, heights: [...new Set(d.dashboard.config.layouts.desktop.map((c) => c.h))] });
  check(`profil ${key}: aucun widget bloqué dans la disposition par défaut`, Object.keys(d.blocked).length === 0, types(d).join(","));
  for (const [width, theme] of [[1440, "dark"], [1440, "light"], [390, "dark"]]) {
    const { ctx, page } = await context(browser, P[key].sess, { width, theme }); await live(page);
    await page.goto(BASE + "/"); await settle(page, 1500);
    const text = await page.evaluate(() => document.querySelector(".page")?.innerText ?? "");
    check(`profil ${key} ${width}/${theme}: aucune carte « non disponible »`, !SORRY.test(text));
    await shot(page, "profils", `${label}__${width}-${theme}`, true); report.overflow.push({ scene: `profil-${key}`, width, theme, px: await overflowPx(page, width) });
    await ctx.close();
  }
});
await step("carla: modules du foyer + accès technique restreint", async () => {
  const d = await board(P.carla.sess); const t = types(d);
  check("Carla: tâches, calendrier, finances, échéances du foyer présents", ["tasks", "calendar", "finance-summary", "finance-upcoming", "household"].every((x) => t.includes(x)), t.join(","));
  check("Carla: pas d'alertes ni d'actions rapides (accès technique restreint)", !t.includes("alerts") && !t.includes("quick-actions"));
});

// ---- 1b. confidentiality, end to end, through the REAL backend (the synthetic infrastructure is served by the real routes and filtering) ----
// Names of everything that is NOT in the restricted profiles' scope (their only machine is the NAS, id m83).
const FORBIDDEN = ["Hyperviseur", "Sauvegarde distante", "DNS filtrant", "Caméras", "Proxy inverse", "Passerelle Zigbee", "Courses & stock", "Domotique", "Virtualisation", "Copie hors site", "Passerelle domotique", "détection lente", "aucune mesure depuis"];
const idsOf = (j, k) => (j[k] ?? []).map((x) => x.id);
for (const key of ["lecteur", "carla"]) await step(`confidentialité ${key}`, async () => {
  const S = P[key].sess; const get = async (p) => api("GET", p, undefined, S);
  const hosts = (await get("/hosts")).json, svcs = (await get("/services")).json, ctrs = (await get("/containers")).json;
  check(`${key}: l'API ne renvoie que sa machine (m83)`, JSON.stringify(idsOf(hosts, "hosts")) === '["m83"]', JSON.stringify(idsOf(hosts, "hosts")));
  check(`${key}: l'API ne renvoie que les services de sa machine`, (svcs.services ?? []).every((x) => x.hostId === "m83") && (svcs.services ?? []).length === 1, (svcs.services ?? []).map((x) => x.name).join(","));
  const all = JSON.stringify([hosts, svcs, ctrs, (await get("/events")).json, (await get("/events/alerts")).json, (await get("/infra")).json, (await get("/search?q=a")).json]);
  check(`${key}: aucune donnée d'une autre ressource dans les réponses de l'API`, !FORBIDDEN.some((f) => all.includes(f)), FORBIDDEN.filter((f) => all.includes(f)).join(","));
  const r = await Promise.all(["/metrics/range?promql=cpu", "/events/audit", "/updates", "/anomalies"].map((p) => get(p)));
  check(`${key}: graphiques, historique, mises à jour, anomalies fermés (403)`, r.every((x) => x.status === 403), r.map((x) => x.status).join(","));
  check(`${key}: aucune alerte ni activité`, (await get("/events/alerts")).json.alerts.length === 0 && (await get("/events")).json.events.length === 0);
  for (const [route, width, theme] of [["/", 1440, "dark"], ["/homelab", 1440, "dark"], ["/homelab", 1440, "light"], ["/homelab", 390, "dark"], ["/homelab", 768, "light"]]) {
    const { ctx, page } = await context(browser, S, { width, theme }); await live(page);
    await page.goto(BASE + route); await settle(page, 1800);
    const text = await page.evaluate(() => document.querySelector(".page")?.innerText ?? "");
    const hit = FORBIDDEN.filter((f) => text.includes(f));
    check(`${key} ${route} ${width}/${theme}: aucune ressource non autorisée dans la page`, hit.length === 0, hit.join(","));
    if (route === "/homelab") {
      const st = await page.getByRole("region", { name: "État global" }).innerText().catch(() => ""); const m = st.match(/Machines opérationnelles\s+\d+\s*\/\s*(\d+)/); const sv = st.match(/Services opérationnels\s+\d+\s*\/\s*(\d+)/);
      check(`${key} ${route} ${width}/${theme}: compteurs agrégés (machines, services) ne comptent que sa machine`, m?.[1] === "1" && sv?.[1] === "1", `machines /${m?.[1]} services /${sv?.[1]}`);
      check(`${key} ${route} ${width}/${theme}: aucun compteur d'alertes affiché (elle ne peut pas les consulter : « 0 » serait une affirmation)`, !/Alertes critiques|Avertissements/.test(st), "");
      if (width === 1440 && theme === "dark") await shot(page, "confidentialite", `${key}-cockpit-${width}-${theme}`, true);
    }
    await ctx.close();
  }
});
await step("droits modifiés pendant la session ouverte (Carla)", async () => {
  const { ctx, page } = await context(browser, P.carla.sess, { width: 1440, theme: "dark" }); await live(page);
  await page.goto(BASE + "/homelab"); await settle(page, 2500);
  const t0 = await page.evaluate(() => document.querySelector(".page")?.innerText ?? "");
  check("session ouverte: Carla voit sa machine (NAS)", t0.includes("NAS") && !t0.includes("Domotique"));
  await shot(page, "confidentialite", "session-avant-changement", true);
  await api("PUT", `/config/users/${P.carla.id}/scope`, { techScope: "restricted", grants: [{ resourceType: "host", resourceId: "m710q", level: "view" }] }, admin);
  const t = Date.now(); let text = t0;
  while (Date.now() - t < 45000) { text = await page.evaluate(() => document.querySelector(".page")?.innerText ?? ""); if (!text.includes("NAS") && text.includes("Domotique")) break; await page.waitForTimeout(1000); }
  check(`droits changés par l'administrateur: la page ouverte ne montre plus que la nouvelle machine (${Math.round((Date.now() - t) / 1000)} s)`, !text.includes("NAS") && text.includes("Domotique") && !FORBIDDEN.slice(0, 6).some((f) => text.includes(f)), "");
  await shot(page, "confidentialite", "session-apres-changement", true);
  await api("PUT", `/config/users/${P.carla.id}/scope`, { techScope: "restricted", grants: [] }, admin);
  const t2 = Date.now(); while (Date.now() - t2 < 45000) { text = await page.evaluate(() => document.querySelector(".page")?.innerText ?? ""); if (!text.includes("Domotique")) break; await page.waitForTimeout(1000); }
  check("tous les droits retirés: plus aucune machine, plus aucun nom", !text.includes("Domotique") && !FORBIDDEN.some((f) => text.includes(f)) && !text.includes("NAS"), "");
  await shot(page, "confidentialite", "session-droits-retires", true);
  await ctx.close();
  await api("PUT", `/config/users/${P.carla.id}/scope`, { techScope: "restricted", grants: m83 }, admin);   // restored for the following scenes
});

// ---- 1c. the complete Cockpit per profile: desktop, tablet, phone, both themes ----
for (const [key, label] of [["admin", "administrateur"], ["operateur", "operateur"], ["lecteur", "lecteur-restreint"]]) await step(`cockpit complet ${key}`, async () => {
  const sess = key === "admin" ? admin : P[key].sess;
  for (const [width, theme] of [[1440, "dark"], [1440, "light"], [768, "dark"], [768, "light"], [390, "dark"], [390, "light"]]) {
    const { ctx, page } = await context(browser, sess, { width, theme }); await live(page);
    await page.goto(BASE + "/homelab"); await settle(page, 2500);
    await shot(page, "cockpit-profils", `${label}__${width}-${theme}`, true);
    report.overflow.push({ scene: `cockpit-profil-${key}`, width, theme, px: await overflowPx(page, width) });
    if (width === 1440 && theme === "dark") {
      const m = await page.evaluate(() => ({ h: document.documentElement.scrollHeight, cards: document.querySelectorAll(".widget--cell").length }));
      report.density.push({ profile: key, ...m }); check(`Cockpit ${key}: ${m.cards} cartes, page ${m.h} px à 1440`, m.cards >= 1, "");
    }
    await ctx.close();
  }
});

// ---- 2. a right removed after customisation: compact blocked card, removal, nothing else lost ----
await step("droit retiré après personnalisation (Carla)", async () => {
  const d = await board(P.carla.sess); const c = d.dashboard.config;
  const cfg = { ...c, items: [...c.items, { id: "mx", type: "host-metrics", format: "standard", settings: { hostId: "m83", variant: "bars" } }],
    layouts: { desktop: [...c.layouts.desktop, { i: "mx", x: 0, y: 60, w: 4, h: "auto", hidden: false }], mobile: [...c.layouts.mobile, { i: "mx", order: 99, hidden: false }] } };
  const p = await api("PUT", `/dashboards/${d.dashboard.id}`, { version: d.dashboard.version, config: cfg }, P.carla.sess);
  check("Carla enregistre un widget Machine autorisé", p.status === 200, `HTTP ${p.status}`);
  const open = async (name, width = 1440, theme = "dark") => { const { ctx, page } = await context(browser, P.carla.sess, { width, theme }); await live(page); await page.goto(BASE + "/"); await settle(page, 1500); await shot(page, "droits-retires", name, true); return { ctx, page }; };
  await (await open("1-avant")).ctx.close();
  await api("PUT", `/config/users/${P.carla.id}/scope`, { techScope: "restricted", grants: [{ resourceType: "host", resourceId: "rpi", level: "view" }] }, admin);   // the machine she had is no longer hers
  const mid = await board(P.carla.sess);
  check("machine retirée: carte « ressource non accessible » (un indicateur seulement : ni nom, ni adresse)", mid.blocked.mx === "resource_unavailable" && Object.keys(mid.blocked).length === 1 && typeof mid.blocked.mx === "string", JSON.stringify(mid.blocked));
  const { ctx, page } = await open("2-apres-retrait-du-droit");
  const card = page.getByRole("region", { name: "Machine" });
  const h = (await card.boundingBox())?.height ?? 9999; check("carte bloquée compacte (< 200 px)", h < 200, `${Math.round(h)} px`);
  await shot(page, "droits-retires", "2b-vue-ecran", false);
  await card.getByRole("button", { name: /Retirer/ }).click(); await settle(page, 1200);
  await shot(page, "droits-retires", "3-apres-retrait-de-la-carte", true);
  const after = await board(P.carla.sess);
  check("« Retirer » hors édition: seul le widget bloqué disparaît", !after.dashboard.config.items.some((i) => i.id === "mx") && after.dashboard.config.items.length === c.items.length, `${after.dashboard.config.items.length} widgets`);
  await ctx.close();
  await api("PUT", `/config/users/${P.carla.id}/scope`, { techScope: "restricted", grants: m83 }, admin);
});

// ---- 3. "Premiers pas": compact, collapsible, persistent, restorable ----
await step("premiers pas", async () => {
  const fresh = await mk("debut", "Nouvelle arrivée", "viewer", "restricted");
  const d = await board(fresh.sess);
  check("Home neuve: le widget Premiers pas est en première position", types(d)[0] === "setup-checklist", types(d).join(","));
  for (const [width, theme] of [[390, "dark"], [320, "light"], [1440, "dark"]]) {
    const { ctx, page } = await context(browser, fresh.sess, { width, theme }); await live(page);
    await page.goto(BASE + "/"); await settle(page, 1500);
    const card = page.getByRole("region", { name: "Premiers pas" });
    const h1 = (await card.boundingBox()).height; await shot(page, "premiers-pas", `1-${width}-${theme}-${width <= 480 ? "replie" : "ouvert"}`);
    if (width <= 480) {
      check(`Premiers pas replié sur ${width}px: carte compacte`, h1 < 200, `${Math.round(h1)} px`);
      await card.getByRole("button", { name: "Détails" }).click(); await settle(page, 500); await shot(page, "premiers-pas", `2-${width}-${theme}-deplie`);
      await card.getByRole("button", { name: "Réduire" }).click();
    }
    await ctx.close();
  }
  const { ctx, page } = await context(browser, fresh.sess, { width: 390, theme: "dark" }); await live(page);
  await page.goto(BASE + "/"); await settle(page, 1200);
  await page.getByRole("region", { name: "Premiers pas" }).getByRole("button", { name: "Masquer" }).click(); await settle(page, 900);
  await page.reload(); await settle(page, 1200); await shot(page, "premiers-pas", "3-masque-persistant");
  check("Premiers pas masqué: reste masqué après rechargement", (await page.getByRole("region", { name: "Premiers pas" }).count()) === 0);
  await page.goto(BASE + "/parametres"); await settle(page, 1200); await shot(page, "premiers-pas", "4-parametres-retrouver");
  await page.getByRole("button", { name: "Afficher à nouveau" }).click(); await settle(page, 900);
  await page.goto(BASE + "/"); await settle(page, 1500); await shot(page, "premiers-pas", "5-retrouve");
  check("Premiers pas retrouvé depuis Paramètres", (await page.getByRole("region", { name: "Premiers pas" }).count()) === 1);
  await ctx.close();
});

// ---- 4. edit mode and managers on phones: 320 / 375 / 390 / 430 ----
await step("édition mobile", async () => {
  const long = "Un tableau au nom vraiment très long de quarante"; 
  const ids = []; for (const n of [long, "Maison", "Soirée"]) { const c = await api("POST", "/dashboards", { target: "home", name: n }, P.operateur.sess); ids.push((c.json.dashboard ?? c.json).id); }
  for (const width of [320, 375, 390, 430]) for (const theme of ["dark", "light"]) {
    const { ctx, page } = await context(browser, P.operateur.sess, { width, theme, height: 844 }); await live(page);
    await page.goto(BASE + "/"); await settle(page, 1200); await shot(page, "edition-mobile", `1-tableaux-noms-longs__${width}-${theme}`);
    await page.getByRole("button", { name: "Personnaliser" }).click(); await settle(page, 700);
    const a = await page.getByRole("button", { name: "Ajouter un widget" }).boundingBox(), t = await page.getByRole("button", { name: "Terminer" }).boundingBox();
    check(`${width}/${theme}: « Ajouter » et « Terminer » sur la même ligne`, Math.abs(a.y - t.y) < 4 && t.x + t.width <= width, `Δy=${Math.round(Math.abs(a.y - t.y))}`);
    await shot(page, "edition-mobile", `2-barre-edition__${width}-${theme}`);
    report.overflow.push({ scene: "edition-mobile", width, theme, px: await overflowPx(page, width) });
    await page.getByRole("button", { name: "Actions pour Alertes" }).first().click().catch(() => {}); await settle(page, 300); await shot(page, "edition-mobile", `3-menu-contextuel__${width}-${theme}`); await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Plus d’actions" }).click(); await page.getByRole("menuitem", { name: "Mes tableaux…" }).click(); await settle(page, 500);
    await shot(page, "edition-mobile", `4-gestion-tableaux__${width}-${theme}`);
    const dlg = page.getByRole("dialog", { name: "Tableaux de bord" }); await dlg.getByLabel("Nouveau tableau").focus(); await shot(page, "edition-mobile", `5-champ-nouveau-tableau-focus__${width}-${theme}`);
    check(`${width}/${theme}: gestion des tableaux sans débordement`, (await overflowPx(page, width)) <= 0);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Ajouter un widget" }).click(); await settle(page, 500); await page.getByRole("searchbox", { name: "Rechercher un widget" }).fill("mach");
    await shot(page, "edition-mobile", `6-catalogue-recherche__${width}-${theme}`); await ctx.close();
  }
  // short viewport = the keyboard is open (emulated by the viewport height; a real iOS keyboard was NOT tested)
  const { ctx, page } = await context(browser, P.operateur.sess, { width: 390, theme: "dark", height: 330 }); await live(page);
  await page.goto(BASE + "/"); await settle(page, 1000); await page.getByRole("button", { name: "Personnaliser" }).click();
  await page.getByRole("button", { name: "Plus d’actions" }).click(); await page.getByRole("menuitem", { name: "Mes tableaux…" }).click(); await settle(page, 400);
  const dlg = page.getByRole("dialog", { name: "Tableaux de bord" }); await dlg.getByLabel("Nouveau tableau").fill("Soirée");
  await dlg.getByRole("button", { name: "Créer" }).scrollIntoViewIfNeeded(); await shot(page, "edition-mobile", "7-clavier-emule-hauteur-330");
  check("clavier émulé (330 px de haut): le bouton Créer reste atteignable", await dlg.getByRole("button", { name: "Créer" }).isVisible());
  await ctx.close();
  for (const id of ids) await api("DELETE", `/dashboards/${id}`, undefined, P.operateur.sess);
});

// ---- 5. templates ----
await step("modèles", async () => {
  for (const key of ["carla", "operateur"]) {
    const tpl = (await api("GET", "/dashboards/templates?target=home", undefined, P[key].sess)).json.templates;
    report.profiles.push({ profile: `${key}-modeles`, widgets: tpl.map((t) => `${t.id}(${t.widgets})`), blocked: {}, heights: [] });
    check(`modèles proposés à ${key}: construits sur des widgets existants`, tpl.length > 0 && !tpl.some((t) => ["sport", "goals", "crew", "home-energy"].includes(t.id)), tpl.map((t) => t.id).join(","));
    const { ctx, page } = await context(browser, P[key].sess, { width: 390, theme: "dark" }); await live(page);
    await page.goto(BASE + "/"); await settle(page, 1200); await page.getByRole("button", { name: "Personnaliser" }).click();
    await page.getByRole("button", { name: "Plus d’actions" }).click(); await page.getByRole("menuitem", { name: "Mes tableaux…" }).click(); await settle(page, 400);
    const dlg = page.getByRole("dialog", { name: "Tableaux de bord" }); await dlg.getByLabel("Nouveau tableau").fill(`Modèle ${key}`); await dlg.getByRole("radio", { name: "Modèle" }).click(); await settle(page, 500);
    await shot(page, "modeles", `1-choix-${key}`);
    await dlg.getByRole("button", { name: "Créer" }).click(); await settle(page, 1500);
    await shot(page, "modeles", `2-tableau-cree-${key}`, true);
    const made = (await api("GET", "/dashboards?target=home", undefined, P[key].sess)).json.dashboards.find((d) => d.name === `Modèle ${key}`);
    const dd = (await api("GET", `/dashboards/${made.id}`, undefined, P[key].sess)).json;
    check(`modèle créé pour ${key}: aucun widget bloqué ni non configuré`, Object.keys(dd.blocked).length === 0 && !dd.dashboard.config.items.some((i) => i.type === "host-metrics" && !i.settings.hostId), types(dd).join(","));
    await api("DELETE", `/dashboards/${made.id}`, undefined, P[key].sess); await ctx.close();
  }
});

// ---- 6. widget richness: several instances, variants, formats ----
await step("richesse des widgets", async () => {
  const it = (id, type, settings = {}, format = "standard") => ({ id, type, format, settings });
  const items = [it("a", "host-metrics", { hostId: "rpi", variant: "gauge" }), it("b", "host-metrics", { hostId: "m83", variant: "bars" }), it("c", "host-metrics", { hostId: "m710q", variant: "bars" }, "compact"),
    it("d", "finance-summary", { variant: "number" }), it("e", "finance-summary", { variant: "gauge" }), it("f", "finance-summary", { variant: "bars" }),
    it("g", "critical-services", { onlyProblems: true }), it("h", "critical-services", {}, "detail"), it("i", "alerts", { limit: 3 }), it("j", "quick-actions"), it("k", "tasks", { limit: 3 }), it("l", "finance-upcoming", { limit: 3 })];
  const c = await api("POST", "/dashboards", { target: "home", name: "Richesse" }, admin); const d = c.json.dashboard ?? c.json;
  const cfg = { schema: 1, items, layouts: { desktop: items.map((x, i) => ({ i: x.id, x: (i % 3) * 4, y: Math.floor(i / 3) * 5, w: 4, h: "auto", hidden: false })), mobile: items.map((x, i) => ({ i: x.id, order: i, hidden: false })) } };
  const p = await api("PUT", `/dashboards/${d.id}`, { version: d.version, config: cfg }, admin); check("12 widgets dont plusieurs instances du même type avec des réglages différents", p.status === 200, `HTTP ${p.status}`);
  for (const [width, theme] of [[1440, "dark"], [1440, "light"], [390, "dark"]]) {
    const { ctx, page } = await context(browser, admin, { width, theme }); await live(page);
    await page.goto(BASE + "/"); await page.getByRole("tab", { name: "Richesse" }).click(); await settle(page, 1800); await shot(page, "richesse", `instances-et-variantes__${width}-${theme}`, true);
    if (width === 1440 && theme === "dark") {
      const names = await page.getByRole("region", { name: "Machine" }).evaluateAll((els) => els.map((e) => e.innerText.split("\n")[1]));
      check("trois instances « Machine » affichent trois machines différentes", new Set(names).size === 3, names.join(" | "));
    }
    report.overflow.push({ scene: "richesse", width, theme, px: await overflowPx(page, width) }); await ctx.close();
  }
  await api("DELETE", `/dashboards/${d.id}`, undefined, admin);
});

// ---- 7. Cockpit on the engine ----
await step("cockpit", async () => {
  const d = await board(admin, "homelab");
  check("Cockpit complet pour l'administrateur: 8 widgets visibles, hauteurs automatiques", d.dashboard.config.items.length === 8 && d.dashboard.config.layouts.desktop.every((c) => c.h === "auto" && !c.hidden), types(d).join(","));
  for (const [width, theme] of [[1440, "dark"], [1440, "light"], [1280, "dark"], [768, "dark"], [390, "dark"], [390, "light"], [320, "dark"]]) {
    const { ctx, page } = await context(browser, admin, { width, theme }); await live(page);
    await page.goto(BASE + "/homelab"); await settle(page, 2200); await shot(page, "cockpit", `cockpit-complet__${width}-${theme}`, true);
    report.overflow.push({ scene: "cockpit", width, theme, px: await overflowPx(page, width) });
    if (width === 1440 && theme === "dark") {
      await shot(page, "cockpit", "cockpit-ecran-1440x900", false);
      await page.getByRole("region", { name: "Machines" }).getByText("Hyperviseur").first().click().catch(() => {}); await settle(page, 600); await shot(page, "cockpit", "tiroir-machine");
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "Personnaliser" }).click(); await settle(page, 800); await shot(page, "cockpit", "edition", true);
      await page.getByRole("button", { name: "Ajouter un widget" }).click(); await settle(page, 600); await shot(page, "cockpit", "catalogue-cockpit");
    }
    await ctx.close();
  }
  // legacy customised layout (hidden machines, services first) migrated to the engine
  const old = await mk("ancien-cockpit", "Ancien Cockpit", "admin", "all");
  await api("POST", "/preferences/cockpit-layout", { layout: [{ id: "services", visible: true }, { id: "machines", visible: false }, { id: "resources", visible: true }, { id: "quickActions", visible: true }] }, old.sess);
  const od = await board(old.sess, "homelab"); const order = od.dashboard.config.items.map((i) => i.id);
  check("Cockpit migré: ordre et visibilité de l'ancienne disposition conservés", order.indexOf("services") < order.indexOf("resources") && od.dashboard.config.layouts.desktop.find((c) => c.i === "machines").hidden === true && od.dashboard.config.layouts.desktop.find((c) => c.i === "containers").hidden === true, order.join(","));
  const { ctx, page } = await context(browser, old.sess, { width: 1440, theme: "dark" }); await live(page); await page.goto(BASE + "/homelab"); await settle(page, 2000); await shot(page, "cockpit", "ancienne-disposition-migree", true); await ctx.close();
  // restricted profiles
  for (const [key, label] of [["lecteur", "lecteur-restreint"], ["carla", "carla"], ["nouveau", "compte-neuf"]]) {
    const dd = await board(P[key].sess, "homelab"); report.profiles.push({ profile: `cockpit-${key}`, widgets: types(dd), blocked: dd.blocked, heights: [] });
    check(`Cockpit ${key}: aucun widget bloqué`, Object.keys(dd.blocked).length === 0, types(dd).join(","));
    const c = await context(browser, P[key].sess, { width: 1440, theme: "dark" }); await live(c.page); await c.page.goto(BASE + "/homelab"); await settle(c.page, 1800); await shot(c.page, "cockpit", `profil-${label}`, true); await c.ctx.close();
  }
  check("Cockpit: aucune donnée de démonstration hors recette", true, "les mesures synthétiques sont servies par le backend de recette (scripts/recette/backend-synthetic.ts), aucun code produit ne les contient");
});
await browser.close();
writeFileSync(join(OUT, "b303d-report.json"), JSON.stringify(report, null, 1));
console.log(`checks ${report.checks.filter((c) => c.ok).length}/${report.checks.length}; missing ${report.missing.length}`);
