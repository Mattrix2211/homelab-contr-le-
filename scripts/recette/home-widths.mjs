#!/usr/bin/env node
// Same capture on the OLD Home (revision before B3-03) and on the NEW widget engine: default Home and a customised legacy layout
// (migrated lazily by the new version), 5 widths x 2 themes, full page. Output: <out>/<scene>__<width>-<theme>.png + overflow.json.
//   BASE_URL=... CHROMIUM_PATH=... node scripts/recette/home-widths.mjs --out dir
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { ADMIN, WIDTHS, api, login, ensureUser, launch, context, settle, hideNav, overflowPx, LEGACY_LAYOUT } from "./lib-recette.mjs";
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const OUT = resolve(arg("--out", "recette-out/home-widths")); mkdirSync(OUT, { recursive: true });
const admin = await login(ADMIN);
const legacy = { email: "legacy@example.invalid", password: "legacy-pass-123", name: "Ancien", role: "operator" };
await ensureUser(admin, legacy);
const ls = await login(legacy);
await api("PUT", "/preferences/home-layout", LEGACY_LAYOUT, ls);        // exists in both versions
const browser = await launch(); const report = [];
for (const [scene, sess] of [["accueil-defaut", admin], ["accueil-disposition-personnalisee", ls]]) for (const theme of ["dark", "light"]) for (const width of WIDTHS) {
  const { ctx, page } = await context(browser, sess, { width, theme });
  try {
    await page.goto(new URL("/", process.env.BASE_URL ?? "http://127.0.0.1:5173").href); await settle(page, 1200); await hideNav(page);
    await page.screenshot({ path: join(OUT, `${scene}__${width}-${theme}.png`), fullPage: true });
    report.push({ scene, width, theme, overflowPx: await overflowPx(page, width) });
  } catch (e) { report.push({ scene, width, theme, error: String(e.message).split("\n")[0] }); }
  await ctx.close();
}
await browser.close();
writeFileSync(join(OUT, "overflow.json"), JSON.stringify(report, null, 1));
console.log(`home-widths: ${report.length} captures -> ${OUT}; overflow>0: ${report.filter((r) => r.overflowPx > 0).length}; errors: ${report.filter((r) => r.error).length}`);
