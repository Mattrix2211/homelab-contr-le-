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

// ---------------------------------------------------------------------------------------------------------------------------------------
// Scenario assurance. A capture is only taken once the bench PROVES that the intended scenario is the one being served, and that it is stable.
// (A fixed sleep proved nothing: a route-triggered refresh once swapped the staged world for live data between the sleep and the screenshot.)
// ---------------------------------------------------------------------------------------------------------------------------------------
const CTL = process.env.RECETTE_CTL ?? "http://127.0.0.1:4090";
export const benchState = async () => (await fetch(`${CTL}/state`)).json();
/**
 * Stage `name`, then wait until ALL of these hold on two consecutive polls ~1.2 s apart:
 *   - the bench reports that scenario as current, and what the app serves is identical to what is staged (counts + states per kind);
 *   - the served snapshot is fresh (< 20 s old);
 *   - what the PUBLIC API returns to `sess` has the staged number of hosts/services/containers (what the UI actually reads);
 *   - active incidents are within the scenario's expected range (the incident engine runs on its own clock);
 *   - the measurement sources (internal/independent Uptime Kuma) answer exactly as the scenario says;
 *   - Squale recognises itself as the scenario says (protection mode).
 * Throws, naming the first failing criterion, if the state is not reached within `timeoutMs`: a mismatching capture is never silently produced.
 */
export async function ensureScenario(name, sess, { timeoutMs = 75_000, checkIncidents = true } = {}) {
  const r = await fetch(`${CTL}/scenario/${name}`); if (!r.ok) throw new Error(`scenario ${name}: HTTP ${r.status}`);
  const t0 = Date.now(); let ok = 0; let why = "not polled";
  while (Date.now() - t0 < timeoutMs) {
    why = await scenarioMismatch(name, sess, checkIncidents);
    ok = why ? 0 : ok + 1; if (ok >= 2) { return { scenario: name, waitedMs: Date.now() - t0, state: await benchState() }; }
    await new Promise((res) => setTimeout(res, 1200));
  }
  throw new Error(`scenario ${name} not stable after ${timeoutMs} ms: ${why}`);
}
async function scenarioMismatch(name, sess, checkIncidents) {
  const st = await benchState(); const ex = st.expectation;
  if (st.scenario !== name) return `current scenario is ${st.scenario}`;
  if (!st.consistent) return `served snapshot differs from the staged world: staged ${JSON.stringify(st.staged)} vs served ${JSON.stringify(st.served)}`;
  if (st.servedAgeMs > 20_000) return `served snapshot is ${st.servedAgeMs} ms old`;
  const idOk = ex.protection === "stack" ? (st.identity === "stack" || st.identity === "identified") : st.identity === ex.protection;
  if (!idOk) return `protection mode ${st.identity}, expected ${ex.protection}`;
  const [h, s, c] = (await Promise.all([api("GET", "/hosts", undefined, sess), api("GET", "/services", undefined, sess), api("GET", "/containers", undefined, sess)])).map((r) => r.json);
  if (h?.hosts?.length !== st.staged.hosts) return `API hosts ${h?.hosts?.length} ≠ staged ${st.staged.hosts}`;
  if (s?.services?.length !== st.staged.services) return `API services ${s?.services?.length} ≠ staged ${st.staged.services}`;
  if (c?.containers?.length !== st.staged.containers) return `API containers ${c?.containers?.length} ≠ staged ${st.staged.containers}`;
  const stopped = (h.hosts ?? []).filter((x) => x.state === "stopped").length;
  if (stopped !== ex.deliberateStopped) return `deliberately stopped hosts ${stopped} ≠ expected ${ex.deliberateStopped}`;
  if (checkIncidents) {
    const inc = (await api("GET", "/incidents/overview", undefined, sess)).json; const n = (inc?.open ?? 0) + (inc?.acknowledged ?? 0);
    if (n < ex.incidents[0] || n > ex.incidents[1]) return `active incidents ${n} outside ${ex.incidents.join("..")}`;
    const pr = (await api("GET", "/incidents/probes", undefined, sess).catch(() => null))?.json;
    if (pr?.instances) for (const [which, label] of [["internal", "interne"], ["independent", "indépendante"]]) {
      const inst = pr.instances.find((i) => i.vantage === which); if (!inst) continue;
      if (!!inst.available !== ex.kuma[which]) return `Uptime Kuma ${label}: available=${inst.available}, expected ${ex.kuma[which]}`;
    }
  }
  return "";
}
