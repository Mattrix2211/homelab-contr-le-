// Shared helpers for the B3-03 recette scripts (API login, users, browser contexts). Synthetic data only.
import { chromium } from "playwright-core";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
export const BASE = process.env.BASE_URL ?? "http://127.0.0.1:5173";
export const ADMIN = { email: process.env.ADMIN_EMAIL ?? "admin@example.invalid", password: process.env.ADMIN_PASSWORD ?? "admin-pass-123" };
export async function api(method, path, body, s) {
  const r = await fetch(BASE + "/api" + path, { method, headers: { "content-type": "application/json", ...(s ? { cookie: s.cookie, "x-csrf-token": s.csrf } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); return { status: r.status, json: t ? JSON.parse(t) : {}, headers: r.headers };
}
// The login endpoint is rate limited (10 / 15 min / IP, on purpose): sessions are cached for the lifetime of the recette instance.
const CACHE = process.env.RECETTE_SESSION_CACHE;
export async function login(p) {
  const cache = CACHE && existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, "utf8")) : {};
  if (cache[p.email]) return cache[p.email];
  const s = await rawLogin(p); if (CACHE) writeFileSync(CACHE, JSON.stringify({ ...cache, [p.email]: s })); return s;
}
async function rawLogin(p) {
  const r = await api("POST", "/auth/login", { email: p.email, password: p.password });
  if (r.status !== 200) throw new Error(`login ${p.email} -> ${r.status}`);
  return { cookie: r.headers.get("set-cookie").split(";")[0], csrf: r.json.csrfToken };
}
export async function ensureUser(admin, u) {
  const r = await api("POST", "/config/users", { email: u.email, password: u.password, role: u.role ?? "viewer", displayName: u.name, techScope: u.techScope ?? "all" }, admin);
  if (![201, 409].includes(r.status)) throw new Error(`create ${u.email} -> ${r.status} ${JSON.stringify(r.json)}`);
  const list = (await api("GET", "/config/users", undefined, admin)).json;
  return (list.users ?? list).find((x) => x.email === u.email)?.id;
}
export const DEVICES = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  mobile: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};
export const WIDTHS = [320, 390, 768, 1280, 1440];
export async function launch() { return chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ["--no-sandbox"] }); }
// A browser context for a session at a given width/theme; the appearance preference is set through the API (the app applies it on load).
export async function context(browser, s, { width, height = 900, theme = "dark", touch } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: width <= 480 ? 2 : 1, isMobile: touch ?? width <= 480, hasTouch: touch ?? width <= 480, colorScheme: theme, locale: "fr-FR" });
  const [name, ...rest] = s.cookie.split("=");
  await ctx.addCookies([{ name, value: rest.join("="), url: BASE }]);
  const page = await ctx.newPage();
  await page.goto(BASE + "/"); await page.waitForSelector(".sidebar, .bottom-nav", { timeout: 20000 });
  await page.evaluate(async (t) => { const me = await (await fetch("/api/auth/me")).json(); await fetch("/api/preferences/appearance", { method: "PUT", headers: { "content-type": "application/json", "x-csrf-token": me.csrfToken }, body: JSON.stringify({ theme: t, accent: "#00b4d8", density: "comfortable", navHidden: [], navOrder: [] }) }); }, theme);
  return { ctx, page };
}
export const settle = async (page, ms = 900) => { await page.waitForLoadState("networkidle").catch(() => {}); await page.waitForTimeout(ms); };
export const hideNav = (page) => page.addStyleTag({ content: ".bottom-nav{display:none!important}" });
export const overflowPx = (page, w) => page.evaluate((x) => document.documentElement.scrollWidth - x, w);
// Legacy Home layout (pre-B3-03) with deliberate customisation: finance wide at the top right, tasks hidden, custom phone order.
export const LEGACY_LAYOUT = { widgets: [
  { id: "finance", visible: true, size: "m", x: 6, y: 0, w: 6, h: 5 }, { id: "calendar", visible: true, size: "m", x: 0, y: 0, w: 6, h: 7 },
  { id: "tasks", visible: false, size: "m" }, { id: "alerts", visible: true, size: "s", x: 6, y: 5, w: 3, h: 3 },
  { id: "homelab", visible: true, size: "m", x: 9, y: 5, w: 3, h: 3 }, { id: "household", visible: true, size: "s", x: 0, y: 7, w: 4, h: 3 }, { id: "shortcuts", visible: true, size: "s", x: 4, y: 7, w: 8, h: 3 },
], mobileOrder: ["finance", "calendar", "household", "alerts", "homelab", "shortcuts"] };
