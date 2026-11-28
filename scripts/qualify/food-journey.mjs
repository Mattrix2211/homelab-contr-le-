#!/usr/bin/env node
// Complete food journeys THROUGH Master Dashboard against REAL Grocy and Mealie (official images in CI). Fictional data only.
// Env: MD_URL MD_EMAIL MD_PASSWORD  GROCY_INTERNAL (URL the BACKEND uses) GROCY_KEY  MEALIE_INTERNAL MEALIE_HOST MEALIE_TOKEN (host-side, to seed a recipe)
const E = (k) => { const v = process.env[k]; if (!v) { console.error(`missing ${k}`); process.exit(2); } return v; };
const MD = E("MD_URL"), GROCY = E("GROCY_INTERNAL"), MEALIE = E("MEALIE_INTERNAL");
const tag = `q${Date.now().toString(36)}`;
let cookie = "", csrf = "", fails = 0;
const ok = (c, label, extra = "") => { console.log(`${c ? "PASS" : "FAIL"}  ${label}${!c && extra ? `\n        -> ${String(extra).slice(0, 400)}` : ""}`); if (!c) fails++; };
async function md(method, path, body, headers = {}) {
  const r = await fetch(MD + "/api" + path, { method, headers: { "content-type": "application/json", cookie, "x-csrf-token": csrf, ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text(); let j = {}; try { j = t ? JSON.parse(t) : {}; } catch { j = { raw: t.slice(0, 200) }; }
  return { status: r.status, json: j };
}
{
  const r = await fetch(MD + "/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: E("MD_EMAIL"), password: E("MD_PASSWORD") }) });
  cookie = r.headers.get("set-cookie").split(";")[0]; csrf = (await r.json()).csrfToken;
}
const hid = (await md("GET", "/households/me")).json.households[0].id;
ok(!!hid, "household found");
// 1. configure the integrations from the UI endpoints (no env, secrets write-only)
const g = await md("PUT", "/integrations/grocy", { enabled: true, config: { baseUrl: GROCY }, secrets: { apiKey: E("GROCY_KEY") } });
const m = await md("PUT", "/integrations/mealie", { enabled: true, config: { baseUrl: MEALIE }, secrets: { apiKey: E("MEALIE_TOKEN") } });
ok(g.status === 200 && m.status === 200, "integrations saved", JSON.stringify([g.json, m.json]));
ok((await md("PUT", `/households/${hid}/modules/food`, { enabled: true })).status === 200, "food module enabled");
const F = `/food/${hid}`;
const st = await md("GET", F + "/status");
ok(st.status === 200, "food status", JSON.stringify(st.json));
const lk = (await md("GET", F + "/lookups")).json;
ok(Array.isArray(lk.locations) && lk.locations.length > 0 && Array.isArray(lk.units) && lk.units.length > 0, "Grocy lookups (locations/units) reachable", JSON.stringify(lk).slice(0, 200));

// 2. product + stock with idempotency
const created = await md("POST", F + "/products", { name: `QUAL ${tag} Farine`, locationId: lk.locations[0].id, unitId: lk.units[0].id, min: 10 });
ok(created.status === 201, "product created in Grocy through MD", JSON.stringify(created.json));
const pid = created.json.id ?? created.json.productId;
const stock = async () => (await md("GET", F + "/stock")).json.items ?? [];
const amountOf = async () => Number((await stock()).find((i) => String(i.productId) === String(pid))?.amount ?? 0);
const k1 = `${tag}-add-1`;
await md("POST", `${F}/stock/${pid}/add`, { amount: 5 }, { "idempotency-key": k1 });
await md("POST", `${F}/stock/${pid}/add`, { amount: 5 }, { "idempotency-key": k1 }); // retry of the same request
ok((await amountOf()) === 5, "stock add is idempotent (retry did not double)", await amountOf());
const k2 = `${tag}-cons-1`;
await md("POST", `${F}/stock/${pid}/consume`, { amount: 2 }, { "idempotency-key": k2 });
await md("POST", `${F}/stock/${pid}/consume`, { amount: 2 }, { "idempotency-key": k2 });
ok((await amountOf()) === 3, "consume is idempotent", await amountOf());
const mv = (await md("GET", F + "/movements")).json.movements ?? [];
ok(mv.length >= 2, "movements journal records the operations", JSON.stringify(mv).slice(0, 200));

// 3. shopping list: Grocy stays the single source of truth, no duplicates, receipt applied once
const shop = async () => (await md("GET", F + "/shopping")).json.items ?? [];
await md("POST", F + "/shopping/add-missing"); await md("POST", F + "/shopping/add-missing");
const mine = (await shop()).filter((i) => String(i.productId) === String(pid));
ok(mine.length === 1, "add-missing adds the low-stock product exactly once (twice called)", JSON.stringify(mine));
if (mine.length === 1) {
  const rid = `rcpt-${tag}-1`;
  const line = { itemId: mine[0].id, amount: 2 };
  const r1 = await md("POST", F + "/shopping/receive", { receiptId: rid, lines: [line] });
  const r2 = await md("POST", F + "/shopping/receive", { receiptId: rid, lines: [line] }); // same receipt again
  ok(r1.status < 300, "receipt accepted", JSON.stringify(r1.json));
  ok((await amountOf()) === 5, "receipt applied exactly once (3 + 2)", `${await amountOf()} ${JSON.stringify(r2.json)}`);
}

// 4. recipes + planning (Mealie): seed one recipe directly in Mealie, then use it through MD
const mealieHost = E("MEALIE_HOST"), auth = { authorization: `Bearer ${E("MEALIE_TOKEN")}`, "content-type": "application/json" };
const slugRes = await fetch(`${mealieHost}/api/recipes`, { method: "POST", headers: auth, body: JSON.stringify({ name: `QUAL ${tag} Crêpes` }) });
const slug = (await slugRes.json());
ok(slugRes.status === 201 && typeof slug === "string", "Mealie recipe created (official image)", JSON.stringify(slug));
const rec = await (await fetch(`${mealieHost}/api/recipes/${slug}`, { headers: auth })).json();
rec.recipeIngredient = [{ quantity: 2, note: `QUAL ${tag} Farine`, originalText: `2 QUAL ${tag} Farine` }];
const put = await fetch(`${mealieHost}/api/recipes/${slug}`, { method: "PUT", headers: auth, body: JSON.stringify(rec) });
ok(put.status === 200, "Mealie recipe updated with an ingredient", put.status);
const list = (await md("GET", F + "/recipes")).json.recipes ?? [];
const mineR = list.find((r) => (r.name ?? "").includes(tag));
ok(!!mineR, "recipe visible through MD", JSON.stringify(list).slice(0, 200));
const sug = await md("GET", F + "/recipes/suggestions");
ok(sug.status === 200, "suggestions computed against real stock", JSON.stringify(sug.json).slice(0, 200));
if (mineR) {
  const day = new Date().toISOString().slice(0, 10);
  const plan = await md("POST", F + "/plan", { date: day, entryType: "dinner", recipeId: mineR.id }, { "idempotency-key": `${tag}-plan-1` });
  ok(plan.status === 201, "meal planned in Mealie through MD", JSON.stringify(plan.json));
  const entries = (await md("GET", `${F}/plan?start=${day}&end=${day}`)).json.entries ?? [];
  ok(entries.length >= 1, "plan readable", JSON.stringify(entries).slice(0, 200));
  const t1 = await md("POST", F + "/plan/to-shopping", { start: day, end: day });
  const t2 = await md("POST", F + "/plan/to-shopping", { start: day, end: day });
  ok(t1.status === 200 && (t2.json.added ?? 0) === 0, "plan -> shopping adds missing ingredients once (second call adds 0)", JSON.stringify([t1.json, t2.json]));
}
console.log(fails === 0 ? "FOOD JOURNEYS PASSED" : `FOOD JOURNEYS FAILED (${fails})`);
process.exit(fails === 0 ? 0 : 1);
