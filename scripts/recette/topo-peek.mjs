// Quick look at the topology on the synthetic infrastructure: node scripts/recette/topo-peek.mjs OUT_DIR
import { mkdirSync } from "node:fs";
import { ADMIN, BASE, login, launch, context, settle } from "./lib-recette.mjs";
const out = process.argv[2] ?? "/tmp/topo-peek"; mkdirSync(out, { recursive: true });
const admin = await login(ADMIN); const browser = await launch();
for (const [name, w, h] of [["bureau", 1440, 900], ["telephone", 390, 844]]) {
  const { page } = await context(browser, admin, { width: w, height: h, theme: "dark" });
  await page.goto(BASE + "/infrastructure"); await settle(page, 2500);
  await page.screenshot({ path: `${out}/${name}.png` });
  if (name === "bureau") { await page.getByRole("button", { name: "Propagation" }).click().catch(() => {}); await settle(page, 600); await page.screenshot({ path: `${out}/${name}-propagation.png` }); }
}
await browser.close();
