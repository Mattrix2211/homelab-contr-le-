#!/usr/bin/env node
// B3-02 graphical prototypes: the six reference pages, desktop + mobile, dark + light, on SYNTHETIC data
// (seed.mjs for household modules, fixtures-homelab.mjs injected at network level for the Homelab pages).
//   BASE_URL=... ADMIN_EMAIL=... ADMIN_PASSWORD=... CHROMIUM_PATH=... node scripts/recette/prototypes.mjs --stage before|after [--out dir]
import { chromium } from "playwright-core";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { installHomelabFixtures } from "./fixtures-homelab.mjs";
import { scenarios, setBase } from "./scenarios.mjs";
setBase(process.env.BASE_URL ?? "http://127.0.0.1:5173");

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const STAGE = arg("--stage", "after"); const OUT = resolve(arg("--out", `recette-out/prototypes-${STAGE}`));
const BASE = process.env.BASE_URL ?? "http://127.0.0.1:5173";
const ADMIN = { email: process.env.ADMIN_EMAIL ?? "admin@example.invalid", password: process.env.ADMIN_PASSWORD ?? "admin-pass-123" };
const DEVICES = { desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }, mobile: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } };
const PAGES = [
  { id: "calendrier", path: "/calendrier" },
  { id: "finances-vue", path: "/finances" },
  { id: "finances-comptes", path: "/finances", tab: "Comptes" },
  { id: "vehicules", path: "/vehicules" },
  { id: "organisation", path: "/organisation" },
  { id: "cockpit-homelab", path: "/homelab", fixtures: true },
  { id: "accueil", path: "/" },
  ...(process.env.EXTRA_PAGES ? JSON.parse(process.env.EXTRA_PAGES) : []),
];
const r = await fetch(BASE + "/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(ADMIN) });
if (r.status !== 200) throw new Error("login " + r.status);
const loginJson = await r.json(); const cookie = r.headers.get("set-cookie").split(";")[0];
const [cn, ...cv] = cookie.split("=");
const CTX = { base: BASE, cookie, csrf: loginJson.csrfToken };
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ["--no-sandbox"] });
const report = [];
for (const dev of Object.keys(DEVICES)) for (const theme of ["dark", "light"]) {
  const ctx = await browser.newContext({ ...DEVICES[dev], colorScheme: theme, locale: "fr-FR" });
  await ctx.addCookies([{ name: cn, value: cv.join("="), url: BASE }]);
  const page = await ctx.newPage();
  await page.goto(BASE + "/"); await page.waitForSelector(".sidebar, .bottom-nav", { timeout: 20000 });
  await page.evaluate(async (t) => { const me = await (await fetch("/api/auth/me")).json();
    await fetch("/api/preferences/appearance", { method: "PUT", headers: { "content-type": "application/json", "x-csrf-token": me.csrfToken }, body: JSON.stringify({ theme: t, accent: "#00b4d8", density: "comfortable", navHidden: [], navOrder: [] }) }); }, theme);
  for (const pg of PAGES) {
    const p = await ctx.newPage();
    if (pg.fixtures) await installHomelabFixtures(p);
    await p.goto(BASE + pg.path); await p.waitForLoadState("networkidle").catch(() => {});
    if (pg.tab) await p.getByRole("tab", { name: pg.tab }).click();
    if (pg.steps) await pg.steps(p);
    await p.waitForTimeout(1200);
    const overflow = await p.evaluate((w) => document.documentElement.scrollWidth - w, DEVICES[dev].viewport.width);   // vs the DEVICE width: mobile emulation widens innerWidth with the content
    const dir = join(OUT, `${dev}-${theme}`); mkdirSync(dir, { recursive: true });
    await p.addStyleTag({ content: ".bottom-nav{display:none!important}" });   // fixed bar would be repeated mid-page in a full-page capture
    await p.screenshot({ path: join(dir, `${pg.id}.png`), fullPage: true });
    report.push({ page: pg.id, device: dev, theme, horizontalOverflowPx: overflow });
    await p.close();
  }
  // before/after scenarios (modals, journeys, states)
  for (const sc of scenarios(STAGE)) {
    if (sc.mobileOnly && dev !== "mobile") continue;
    try {
      if (sc.setup) await sc.setup(CTX);
      const p = await ctx.newPage();
      if (sc.fixtures) await installHomelabFixtures(p);
      const dir = join(OUT, `${dev}-${theme}`, "scenarios"); mkdirSync(dir, { recursive: true });
      await sc.steps(p, async (name) => { await p.screenshot({ path: join(dir, `${sc.id}-${name}.png`), fullPage: false }); report.push({ page: `${sc.id}-${name}`, device: dev, theme, horizontalOverflowPx: await p.evaluate((w) => document.documentElement.scrollWidth - w, DEVICES[dev].viewport.width) }); });
      await p.close();
    } catch (e) { report.push({ page: sc.id, device: dev, theme, error: String(e.message).split("\n").slice(0, 4).join(" | ") }); }
  }
  await ctx.close();
}
writeFileSync(join(OUT, "overflow.json"), JSON.stringify(report, null, 2));
console.log(`prototypes (${STAGE}): ${report.length} captures → ${OUT}; overflow>0 on ${report.filter((x) => x.horizontalOverflowPx > 0).length}`);
await browser.close();
