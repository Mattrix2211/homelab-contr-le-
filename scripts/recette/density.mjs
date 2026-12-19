// Measures the unused space inside each Home widget (card height minus header/padding minus content) at 1440 px.
// Reusable before/after a density change. Synthetic data only.  Usage: through run-local.sh (RECETTE_CMD="node scripts/recette/density.mjs").
import { ADMIN, BASE, login, launch, context, settle } from "./lib-recette.mjs";
const browser = await launch();
const s = await login(ADMIN);
const { page, ctx } = await context(browser, s, { width: 1440, theme: "dark" });
await page.goto(BASE + "/"); await page.waitForSelector(".widget--cell"); await settle(page, 1500);
const rows = await page.evaluate(() => [...document.querySelectorAll(".widget--cell")].map((el) => {
  const body = el.querySelector(".widget__body"), inner = el.querySelector(".widget__inner");
  const card = el.getBoundingClientRect().height, content = inner.getBoundingClientRect().height;
  return { type: el.getAttribute("data-widget-type"), card: Math.round(card), content: Math.round(content), waste: Math.round(card - (el.offsetHeight - body.clientHeight) - content) };
}));
console.table(rows);
const tot = rows.reduce((a, r) => a + Math.max(0, r.waste), 0);
console.log("TOTAL_WASTE_PX", tot, "AVG", Math.round(tot / rows.length));
await ctx.close(); await browser.close();
