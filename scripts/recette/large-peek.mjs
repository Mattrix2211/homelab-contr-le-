// Large synthetic infrastructure (RECETTE_INFRA=large): legibility and performance of the topology. node scripts/recette/large-peek.mjs OUT_DIR
import { mkdirSync, writeFileSync } from "node:fs";
import { ADMIN, BASE, login, launch, context, settle, api } from "./lib-recette.mjs";
const out = process.argv[2] ?? "/tmp/large-peek"; mkdirSync(out, { recursive: true });
const admin = await login(ADMIN); const browser = await launch(); const res = {};
const inf = (await api("GET", "/infra", undefined, admin)).json; res.nodes = inf.nodes.length; res.accepted = inf.nodes.filter((n) => n.review === "accepted").length;
const { page } = await context(browser, admin, { width: 1440, height: 900, theme: "dark" });
const t0 = Date.now(); await page.goto(BASE + "/infrastructure"); await page.waitForSelector(".topo-card", { timeout: 60000 }); res.firstPaintMs = Date.now() - t0;
await settle(page, 2500); res.cardsInDom = await page.locator(".topo-card").count();
await page.screenshot({ path: `${out}/large-bureau.png` });
const heap = await page.evaluate(() => performance.memory?.usedJSHeapSize ?? null); res.jsHeapMB = heap ? Math.round(heap / 1e6) : null;
const f0 = Date.now(); { const g = page.getByRole("searchbox", { name: "Chercher et centrer" }); await g.fill("app-17-05"); await g.press("Enter"); } await settle(page, 800); res.searchMs = Date.now() - f0; await page.screenshot({ path: `${out}/large-recherche.png` });
const ph = await context(browser, admin, { width: 390, height: 844, theme: "dark" }); const t1 = Date.now(); await ph.page.goto(BASE + "/infrastructure"); await settle(ph.page, 3000); res.phoneMs = Date.now() - t1; await ph.page.screenshot({ path: `${out}/large-telephone.png` });
res.phoneOverflowPx = await ph.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
await browser.close(); writeFileSync(`${out}/large.json`, JSON.stringify(res, null, 1)); console.log(JSON.stringify(res));
