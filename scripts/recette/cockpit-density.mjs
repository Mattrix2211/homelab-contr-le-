#!/usr/bin/env node
// Per-card density of the Cockpit at 1440 px: card height, content height, unused room, and what sits above the first 900 px (the "screen").
// Works on the engine Cockpit (.widget--cell) and on the former fixed-section Cockpit (.ds-card sections), synthetic backend data.
import { writeFileSync } from "node:fs";
import { ADMIN, BASE, login, launch, context, settle } from "./lib-recette.mjs";
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const W = Number(arg("--width", 1440)), OUT = arg("--out", null);
const browser = await launch(); const admin = await login(ADMIN);
const { page, ctx } = await context(browser, admin, { width: W, theme: "dark" });
await page.goto(BASE + "/homelab"); await settle(page, 4000);
const m = await page.evaluate(() => {
  const cells = [...document.querySelectorAll(".widget--cell")];
  const top = (e) => Math.round(e.getBoundingClientRect().top + scrollY);
  let rows;
  if (cells.length) rows = cells.map((el) => {
    const body = el.querySelector(".widget__body"), inner = el.querySelector(".widget__inner");
    const card = el.getBoundingClientRect().height, content = inner.getBoundingClientRect().height, chrome = el.offsetHeight - body.clientHeight;
    return { card: el.getAttribute("data-widget-type"), top: top(el), height: Math.round(card), content: Math.round(content), chrome: Math.round(chrome), waste: Math.max(0, Math.round(card - chrome - content)) };
  });
  else rows = [...document.querySelectorAll(".page > section, .page .ds-card")].filter((e) => !e.closest(".ds-card .ds-card") && e.getBoundingClientRect().height > 0).map((el) => ({ card: (el.querySelector("h2,h3")?.textContent ?? "").trim() || el.className, top: top(el), height: Math.round(el.getBoundingClientRect().height) }));
  const crit = document.body.innerText.includes("ATTENTION") || /alerte/i.test(document.body.innerText);
  return { rows, pageHeight: document.documentElement.scrollHeight, aboveFold: rows.filter((r) => r.top < 900).map((r) => r.card), criticalVisible: crit };
});
console.table(m.rows); console.log("PAGE", m.pageHeight, "ABOVE_900", m.aboveFold.join(","));
if (OUT) writeFileSync(OUT, JSON.stringify(m, null, 1));
await ctx.close(); await browser.close();
