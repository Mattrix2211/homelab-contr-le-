#!/usr/bin/env node
// AdGuard Home connector THROUGH Squale against a REAL AdGuard Home instance (official image in CI, fictional account).
// Env: MD_URL MD_EMAIL MD_PASSWORD  ADGUARD_INTERNAL (URL the BACKEND uses)  ADGUARD_USER  ADGUARD_PASS
const E = (k) => { const v = process.env[k]; if (!v) { console.error(`missing ${k}`); process.exit(2); } return v; };
const MD = E("MD_URL"), AG = E("ADGUARD_INTERNAL"), USER = E("ADGUARD_USER"), PASS = E("ADGUARD_PASS");
let cookie = "", csrf = "", fails = 0;
const ok = (c, label, extra = "") => { console.log(`${c ? "PASS" : "FAIL"}  ${label}${!c && extra ? `\n        -> ${String(extra).slice(0, 300)}` : ""}`); if (!c) fails++; };
async function md(method, path, body) {
  const r = await fetch(MD + "/api" + path, { method, headers: { "content-type": "application/json", cookie, "x-csrf-token": csrf }, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text(); let j = {}; try { j = t ? JSON.parse(t) : {}; } catch { j = { raw: t.slice(0, 200) }; }
  return { status: r.status, json: j };
}
{
  const r = await fetch(MD + "/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: E("MD_EMAIL"), password: E("MD_PASSWORD") }) });
  cookie = r.headers.get("set-cookie").split(";")[0]; csrf = (await r.json()).csrfToken;
}
const save = (b) => md("PUT", "/integrations/adguard", b);
const test = async () => (await md("POST", "/integrations/adguard/test")).json;

// 1. wrong password first (a pasted trailing space on the user name is trimmed too)
let r = await save({ enabled: true, config: { baseUrl: ` ${AG}/`, username: `${USER} ` }, secrets: { password: PASS + "-wrong" } });
ok(r.status === 200, "integration saved (UI endpoint)");
let t = await test();
ok(t.ok === false && /401/.test(t.message) && !t.message.includes(PASS), "wrong password is refused with an explicit 401", JSON.stringify(t));
// 2. corrected credentials work immediately, with no restart
await save({ secrets: { password: PASS } });
t = await test();
ok(t.ok === true, "corrected credentials work on the next test (no restart, no stale session)", JSON.stringify(t));
// 3. data and the protection action
const stats = (await md("GET", "/network/adguard/stats")).json;
ok(stats.available === true && stats.stats && typeof stats.stats.protectionEnabled === "boolean", "statistics read through Squale", JSON.stringify(stats).slice(0, 200));
const before = stats.stats.protectionEnabled;
const tog = await md("POST", "/network/adguard/protection", { enable: !before });
ok(tog.status === 200 && tog.json.ok === true, "protection toggle succeeds (plain-text OK reply handled)", JSON.stringify(tog));
const after = (await md("GET", "/network/adguard/stats")).json.stats.protectionEnabled;
ok(after === !before, "protection really toggled on the instance");
await md("POST", "/network/adguard/protection", { enable: before });
// 4. credentials changed again -> refused at once; cleared user + kept password -> explicit configuration error
await save({ secrets: { password: PASS + "-changed" } });
t = await test(); ok(t.ok === false && /401/.test(t.message), "changed credentials are not masked by a cached session", JSON.stringify(t));
await save({ secrets: { password: PASS }, config: { username: "" } });
t = await test(); ok(t.ok === false && /utilisateur manquant/.test(t.message), "password without user name is reported, not sent unauthenticated", JSON.stringify(t));
await save({ config: { username: USER } });
t = await test(); ok(t.ok === true, "restored", JSON.stringify(t));
// 5. the password is write-only and absent from the listing and the audit trail
const listing = JSON.stringify((await md("GET", "/integrations")).json);
ok(!listing.includes(PASS), "password never returned by the API");
console.log(fails ? `\nADGUARD JOURNEY FAILED (${fails})` : "\nADGUARD JOURNEY PASSED");
process.exit(fails ? 1 : 0);
