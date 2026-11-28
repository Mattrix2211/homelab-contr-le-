// Local qualification against a RUNNING seeded instance (scripts/demo/seed.mjs): axe-core + horizontal-overflow check on every
// main route, light/dark, 320/390/1280 px. Automated checks only: not a WCAG conformance proof.
// Usage: BASE_URL=http://127.0.0.1:5173 CHROMIUM_PATH=/opt/pw-browsers/chromium node scripts/qualify/a11y-real.mjs
import { chromium } from "playwright-core";
import AxeBuilder from "@axe-core/playwright";

const BASE = process.env.BASE_URL ?? "http://127.0.0.1:5173";
const EMAIL = process.env.ADMIN_EMAIL ?? "admin@example.invalid";
const PASS = process.env.ADMIN_PASSWORD ?? "admin-pass-123";
const ROUTES = ["/", "/finances", "/alimentation", "/maison", "/organisation", "/calendrier", "/vehicules", "/animaux", "/immobilier", "/foyer", "/automatisations", "/homelab", "/infrastructure", "/services", "/storage", "/network", "/home-assistant", "/monitoring", "/events", "/administration", "/parametres"];
const SIZES = [{ w: 320, h: 700 }, { w: 390, h: 844 }, { w: 1280, h: 800 }];
const TAB_ROUTES = { "/finances": ["Comptes", "Budget", "Récurrents", "Crédits & épargne", "Règles", "Import"], "/alimentation": ["Courses", "Recettes", "Planning", "Batch cooking", "Scanner"] };
const TOLERATED = (id, target) => id === "aria-required-children" && target.includes("calendar-card-pro");

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ["--no-sandbox"] });
const problems = [];
let checks = 0;
for (const theme of ["light", "dark"]) {
  for (const size of SIZES) {
    const ctx = await browser.newContext({ viewport: { width: size.w, height: size.h }, colorScheme: theme, locale: "fr-FR", hasTouch: size.w < 600, isMobile: size.w < 600 });
    const page = await ctx.newPage();
    await page.goto(BASE + "/");
    await page.getByLabel("E-mail").fill(EMAIL); await page.getByLabel("Mot de passe").fill(PASS);
    await page.getByRole("button", { name: "Se connecter" }).click();
    await page.waitForSelector("text=Bonjour");
    await page.evaluate(async (t) => { const me = await (await fetch("/api/auth/me")).json(); await fetch("/api/preferences/appearance", { method: "PUT", headers: { "content-type": "application/json", "x-csrf-token": me.csrfToken }, body: JSON.stringify({ theme: t, accent: "#00b4d8", density: "comfortable", navHidden: [], navOrder: [] }) }); }, theme);
    for (const route of ROUTES) {
      for (const tab of [null, ...(TAB_ROUTES[route] ?? [])]) {
        await page.goto(BASE + route); await page.waitForLoadState("networkidle");
        if (tab) { const t = page.getByRole("tab", { name: tab }); if (!(await t.count())) continue; await t.click(); await page.waitForTimeout(400); }
        await page.waitForTimeout(500);
        const where = `${route}${tab ? ` [${tab}]` : ""} ${theme} ${size.w}px`;
        checks++;
        const sw = await page.evaluate(() => document.documentElement.scrollWidth);
        if (sw > size.w) problems.push(`OVERFLOW ${where}: scrollWidth ${sw}`);
        const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
        for (const v of r.violations) {
          if (v.impact !== "serious" && v.impact !== "critical") continue;
          const nodes = v.nodes.filter((n) => !TOLERATED(v.id, n.target.join(" ")));
          if (nodes.length) problems.push(`${v.id} ${where}: ${nodes.slice(0, 2).map((n) => n.target.join(" ")).join(" | ")}`);
        }
      }
    }
    await ctx.close();
  }
}
await browser.close();
const uniq = [...new Set(problems)];
console.log(`${checks} page checks, ${uniq.length} distinct problems`);
for (const p of uniq) console.log("-", p.slice(0, 260));
process.exit(uniq.length ? 1 : 0);
