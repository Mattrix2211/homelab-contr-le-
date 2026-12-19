#!/usr/bin/env node
// Same capture on the Infrastructure and Services pages of the revision before B3-05a and after (same legacy synthetic dataset): SYNTHETIC infrastructure injected
// at the network layer, 5 widths x 2 themes, full page. Also records the page height and the number of cards above the first 900 px.
//   BASE_URL=... CHROMIUM_PATH=... node scripts/recette/infra-widths.mjs --out dir
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { ADMIN, BASE, WIDTHS, login, launch, context, settle, hideNav, overflowPx } from "./lib-recette.mjs";
import { installHomelabFixtures } from "./fixtures-homelab.mjs";
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const OUT = resolve(arg("--out", "recette-out/infra-widths")); mkdirSync(OUT, { recursive: true });
const admin = await login(ADMIN);
const browser = await launch(); const report = [];
for (const theme of ["dark", "light"]) for (const width of WIDTHS) {
  const { ctx, page } = await context(browser, admin, { width, theme });
  try {
    await installHomelabFixtures(page);
    for (const [slug, path] of [["infrastructure", "/infrastructure"], ["services", "/services"]]) {
    await page.goto(BASE + path); await settle(page, 1800); await hideNav(page);
    await page.screenshot({ path: join(OUT, `${slug}__${width}-${theme}.png`), fullPage: true });
    const m = await page.evaluate(() => ({ pageHeight: document.documentElement.scrollHeight, blocks: [...document.querySelectorAll(".ds-card, .ds-widget, .widget--cell")].filter((e) => e.getBoundingClientRect().top < 900 && e.getBoundingClientRect().height > 0 && !e.closest(".ds-card .ds-card")).length }));
    report.push({ scene: slug, width, theme, overflowPx: await overflowPx(page, width), ...m });
    }
  } catch (e) { report.push({ scene: "cockpit", width, theme, error: String(e.message).split("\n")[0] }); }
  await ctx.close();
}
await browser.close();
writeFileSync(join(OUT, "overflow.json"), JSON.stringify(report, null, 1));
console.log(`infra-widths: ${report.length} captures -> ${OUT}; overflow>0: ${report.filter((r) => r.overflowPx > 0).length}; errors: ${report.filter((r) => r.error).length}`);
