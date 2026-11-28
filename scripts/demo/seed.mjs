// Seeds REALISTIC FICTIONAL data through the public API of a running instance,
// for demos and acceptance testing. Safe by construction: it only talks HTTP to
// BASE_URL and never touches real systems. Usage:
//   BASE_URL=http://127.0.0.1:4000 ADMIN_EMAIL=... ADMIN_PASSWORD=... node scripts/demo/seed.mjs
const BASE = process.env.BASE_URL ?? "http://127.0.0.1:4000";
const EMAIL = process.env.ADMIN_EMAIL ?? "admin@example.invalid";
const PASS = process.env.ADMIN_PASSWORD ?? "admin-pass-123";
const PARTNER = { email: "camille@example.invalid", password: "camille-pass-123", displayName: "Camille" };

let cookie = "", csrf = "";
async function call(method, path, body, raw) {
  const res = await fetch(BASE + "/api" + path, { method, headers: { "content-type": "application/json", cookie, "x-csrf-token": csrf }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  const json = text ? JSON.parse(text) : {};
  if (!res.ok && !raw) throw new Error(`${method} ${path} -> ${res.status} ${text}`);
  return { status: res.status, json, res };
}
async function login(email, password) {
  const r = await fetch(BASE + "/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password }) });
  if (!r.ok) throw new Error("login failed " + r.status);
  cookie = r.headers.get("set-cookie").split(";")[0];
  csrf = (await r.json()).csrfToken;
}

// deterministic pseudo-random so that screenshots are reproducible
let seed = 42;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const between = (a, b) => Math.round((a + rnd() * (b - a)) * 100) / 100;
const pad = (n) => String(n).padStart(2, "0");
const d = (y, m, day) => `${pad(day)}/${pad(m)}/${y}`;
const fr = (n) => n.toFixed(2).replace(".", ",");

await login(EMAIL, PASS);
const households = (await call("GET", "/households/me")).json.households;
const hid = households[0].id;
// partner account + membership + finance module
const existing = (await call("GET", "/config/users")).json.users.find((u) => u.email === PARTNER.email);
if (!existing) await call("POST", "/config/users", { ...PARTNER, role: "viewer", techScope: "restricted" });
await call("POST", `/households/${hid}/members`, { email: PARTNER.email }, true);
await call("PUT", `/households/${hid}/modules/finance`, { enabled: true });
await call("PUT", "/preferences/appearance", { theme: "dark", accent: "#00b4d8", density: "comfortable", navHidden: [], navOrder: [] });

const spaces = (await call("GET", "/finance/spaces")).json.spaces;
const priv = spaces.find((s) => s.kind === "private").spaceId;
const common = spaces.find((s) => s.kind === "common").spaceId;
const F = (space, path) => `/finance/${space}${path}`;

const today = new Date();
const accounts = (await call("GET", F(priv, "/accounts"))).json.accounts;
if (accounts.length === 0) {
  const cur = (await call("POST", F(priv, "/accounts"), { name: "Compte courant", openingBalance: 124500 })).json.id;
  await call("POST", F(priv, "/accounts"), { name: "Livret A", openingBalance: 410000, offbudget: true });
  const cats = (await call("GET", F(priv, "/categories"))).json.groups.flatMap((g) => g.categories);
  const cat = (n) => cats.find((c) => c.name === n).id;
  for (const [contains, c] of [["CARREFOUR", "Courses"], ["LECLERC", "Courses"], ["MONOPRIX", "Courses"], ["PICARD", "Courses"], ["TOTAL", "Carburant"], ["EDF", "Énergie"], ["NETFLIX", "Abonnements"], ["SPOTIFY", "Abonnements"], ["FREE", "Abonnements"], ["RESTO", "Restaurants"], ["PHARMACIE", "Santé"], ["CINEMA", "Sorties"], ["MAIF", "Assurance habitation"], ["LOYER", "Loyer / crédit"]]) {
    await call("POST", F(priv, "/rules"), { contains, categoryId: cat(c) });
  }
  // six months of statements imported through the real CSV path (idempotent ids)
  const rows = ["Date;Libellé;Montant"];
  for (let back = 5; back >= 0; back--) {
    const ref = new Date(today.getFullYear(), today.getMonth() - back, 1);
    const y = ref.getFullYear(), m = ref.getMonth() + 1;
    const last = back === 0 ? Math.min(today.getDate(), 27) : 27;
    const push = (day, label, amount) => { if (day <= last) rows.push(`${d(y, m, day)};${label};${fr(amount)}`); };
    push(2, "VIR SALAIRE ACME SAS", 2450);
    push(5, "PRLV LOYER RESIDENCE", -720);
    push(7, "PRLV NETFLIX", -13.49);
    push(12, "PRLV SPOTIFY", -10.99);
    push(12, "PRLV EDF", -between(58, 92));
    push(20, "PRLV FREE MOBILE", -19.99);
    push(15, "PRLV MAIF ASSURANCE", -23.4);
    for (const [day, shop] of [[3, "CB CARREFOUR MARKET"], [8, "CB LECLERC DRIVE"], [11, "CB MONOPRIX"], [16, "CB PICARD"], [21, "CB CARREFOUR MARKET"], [25, "CB LECLERC DRIVE"]]) push(day, shop, -between(22, 96));
    for (const day of [6, 14, 22]) push(day, "CB RESTO LE COMPTOIR", -between(18, 54));
    for (const day of [9, 23]) push(day, "CB TOTAL ENERGIES", -between(48, 71));
    push(18, "CB PHARMACIE DU CENTRE", -between(8, 31));
    if (m % 2 === 0) push(19, "CB CINEMA PATHE", -between(11, 24));
    push(13, "CB MARCHE ARTISANAL", -between(9, 35)); // no rule on purpose: stays uncategorised
    if (rnd() > 0.5) push(24, "CB BRICO DEPOT", -between(15, 80));
  }
  const csv = rows.join("\n");
  const mapping = { dateCol: 0, dateFormat: "DMY", amountMode: "single", amountCol: 2, labelCol: 1, decimal: ",", hasHeader: true };
  await call("POST", F(priv, "/import"), { accountId: cur, csv, mapping });
  // monthly transfer to savings (not income, not spending)
  const accs = (await call("GET", F(priv, "/accounts"))).json.accounts;
  const livret = accs.find((a) => a.name === "Livret A").id;
  for (let back = 5; back >= 0; back--) {
    const ref = new Date(today.getFullYear(), today.getMonth() - back, 28);
    if (ref > today) continue;
    await call("POST", F(priv, "/transfers"), { fromAccountId: cur, toAccountId: livret, date: ref.toISOString().slice(0, 10), amount: 20000 });
  }
  const nextOn = (day) => { const t = new Date(today.getFullYear(), today.getMonth(), day); if (t <= today) t.setMonth(t.getMonth() + 1); return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`; };
  for (const [name, amount, start, kind, frequency] of [
    ["Salaire ACME", 245000, nextOn(2), "income", "monthly"], ["Loyer", -72000, nextOn(5), "contract", "monthly"], ["Netflix", -1349, nextOn(7), "subscription", "monthly"],
    ["Spotify", -1099, nextOn(12), "subscription", "monthly"], ["Électricité EDF", -7500, nextOn(12), "contract", "monthly"], ["Forfait mobile", -1999, nextOn(20), "subscription", "monthly"],
    ["Assurance habitation", -2340, nextOn(15), "contract", "monthly"], ["Prêt auto", -26700, nextOn(10), "loan", "monthly"],
  ]) await call("POST", F(priv, "/schedules"), { name, accountId: cur, amount, start, frequency, interval: 1, kind });
  const month = `${today.getFullYear()}-${pad(today.getMonth() + 1)}`;
  for (const [n, euros] of [["Courses", 450], ["Restaurants", 120], ["Carburant", 130], ["Énergie", 90], ["Abonnements", 45], ["Santé", 40], ["Sorties", 60], ["Loyer / crédit", 720]]) await call("PUT", F(priv, "/budget"), { month, categoryId: cat(n), amount: euros * 100 });
  await call("POST", F(priv, "/goals"), { kind: "savings", name: "Voyage au Japon", targetCents: 450000, accountId: livret, deadline: new Date(today.getFullYear(), today.getMonth() + 8, 1).toISOString().slice(0, 10) });
  await call("POST", F(priv, "/goals"), { kind: "savings", name: "Fonds d’urgence", targetCents: 600000, accountId: livret, deadline: null });
  await call("POST", F(priv, "/goals"), { kind: "loan", name: "Prêt auto", principalCents: 1200000, annualRatePct: 3.9, months: 48, startDate: new Date(today.getFullYear(), today.getMonth() - 8, 10).toISOString().slice(0, 10) });
}

// shared space: the joint account
if ((await call("GET", F(common, "/accounts"))).json.accounts.length === 0) {
  const joint = (await call("POST", F(common, "/accounts"), { name: "Compte joint", openingBalance: 85000 })).json.id;
  const rows = ["Date;Libellé;Montant"];
  for (let back = 2; back >= 0; back--) {
    const ref = new Date(today.getFullYear(), today.getMonth() - back, 1);
    rows.push(`${d(ref.getFullYear(), ref.getMonth() + 1, 4)};VIR CAMILLE PARTICIPATION;${fr(900)}`, `${d(ref.getFullYear(), ref.getMonth() + 1, 6)};PRLV LOYER RESIDENCE;${fr(-1450)}`, `${d(ref.getFullYear(), ref.getMonth() + 1, 14)};CB CARREFOUR MARKET;${fr(-between(60, 130))}`);
  }
  await call("POST", F(common, "/import"), { accountId: joint, csv: rows.join("\n"), mapping: { dateCol: 0, dateFormat: "DMY", amountMode: "single", amountCol: 2, labelCol: 1, decimal: ",", hasHeader: true } });
}
// ---- food module (against the Grocy/Mealie SIMULATORS in scripts/demo/fake-food.mjs, or real instances via env) ----
const GROCY = process.env.GROCY_URL ?? "http://127.0.0.1:3101", MEALIE = process.env.MEALIE_URL ?? "http://127.0.0.1:3102";
const reachable = (u) => fetch(u, { signal: AbortSignal.timeout(3000) }).then(() => true).catch(() => false);
const foodUp = process.env.SEED_FOOD !== "0" && (await reachable(GROCY)) && (await reachable(MEALIE));
if (process.env.SEED_FOOD !== "0" && !foodUp) console.log("food seed skipped: no Grocy/Mealie reachable (set GROCY_URL/MEALIE_URL, or start scripts/demo/fake-food.mjs)");
if (foodUp) {
  await call("PUT", "/integrations/grocy", { enabled: true, config: { baseUrl: GROCY }, secrets: { apiKey: process.env.GROCY_API_KEY ?? "grocy-key" } });
  await call("PUT", "/integrations/mealie", { enabled: true, config: { baseUrl: MEALIE }, secrets: { apiKey: process.env.MEALIE_API_TOKEN ?? "mealie-token" } });
  await call("PUT", `/households/${hid}/modules/food`, { enabled: true });
  const FH = `/food/${hid}`;
  const shopping = (await call("GET", FH + "/shopping")).json.items;
  if (shopping.length === 0) {
    await call("POST", FH + "/shopping/add-missing");
    await call("POST", FH + "/shopping", { note: "Papier toilette", amount: 1 });
    await call("POST", FH + "/shopping", { note: "Liquide vaisselle", amount: 1 });
    const items = (await call("GET", FH + "/shopping")).json.items;
    for (const it of items.slice(0, 2)) await call("PUT", `${FH}/shopping/${it.id}`, { done: true });
  }
  const monday = new Date(); monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const iso = (n) => { const x = new Date(monday); x.setDate(x.getDate() + n); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; };
  const plan = (await call("GET", `${FH}/plan?start=${iso(0)}&end=${iso(6)}`)).json.entries;
  if (plan.length === 0) {
    const recipes = (await call("GET", FH + "/recipes")).json.recipes;
    const id = (n) => recipes.find((r) => r.name === n).id;
    for (const [day, type, name] of [[0, "dinner", "Pâtes à la crème"], [1, "dinner", "Omelette au fromage"], [2, "dinner", "Poulet riz aux carottes"], [3, "lunch", "Gratin de pâtes tomate"], [5, "lunch", "Crêpes"], [5, "dinner", "Risotto aux poireaux"]]) {
      await call("POST", FH + "/plan", { date: iso(day), entryType: type, recipeId: id(name) });
    }
  }
}
// ---- organisation ----
await call("PUT", `/households/${hid}/modules/organization`, { enabled: true });
{
  const orgSpaces = (await call("GET", "/org/spaces")).json.spaces;
  const oc = orgSpaces.find((x) => x.kind === "common").spaceId;
  if ((await call("GET", `/org/${oc}/tasks?status=all`)).json.tasks.length === 0) {
    const off = (n) => { const x = new Date(); x.setDate(x.getDate() + n); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; };
    const proj = (await call("POST", `/org/${oc}/projects`, { name: "Rénovation de la salle de bain", dueDate: off(75), budgetCents: 480000 })).json.id;
    for (const [t, dd] of [["Devis validés", off(-5)], ["Carrelage commandé", off(12)], ["Plomberie terminée", off(40)], ["Réception des travaux", off(70)]]) await call("POST", `/org/${oc}/projects/${proj}/milestones`, { title: t, dueDate: dd });
    const ms = (await call("GET", `/org/${oc}/projects`)).json.projects[0].milestoneList;
    await call("PUT", `/org/${oc}/milestones/${ms[0].id}`, { done: true });
    const mk = (b) => call("POST", `/org/${oc}/tasks`, b);
    await mk({ title: "Relever le compteur d’eau", dueDate: off(-2), priority: 2 });
    await mk({ title: "Appeler le plombier pour le rendez-vous", dueDate: off(0), projectId: proj, priority: 2 });
    await mk({ title: "Choisir la couleur du carrelage", dueDate: off(3), projectId: proj });
    await mk({ title: "Sortir les poubelles", dueDate: off(1), recurrence: "weekly" });
    await mk({ title: "Renouveler l’assurance auto", dueDate: off(18), remindDays: 14 });
    await mk({ title: "Prendre rendez-vous chez le dentiste", dueDate: off(9) });
    const done = (await mk({ title: "Envoyer le dossier de mutuelle" })).json.id;
    await call("POST", `/org/${oc}/tasks/${done}/complete`);
    const op = orgSpaces.find((x) => x.kind === "private").spaceId;
    await call("POST", `/org/${op}/tasks`, { title: "Préparer le cadeau d’anniversaire", dueDate: off(14) });
  }
}
// ---- pluggable module seeds: scripts/demo/seeds/*.mjs, each `export default async ({ call, hid, pad, today, rnd }) => {}` ----
{
  const { readdirSync } = await import("node:fs");
  const dir = new URL("./seeds/", import.meta.url);
  for (const f of readdirSync(dir).filter((n) => n.endsWith(".mjs")).sort()) {
    const mod = await import(new URL(f, dir));
    try { await mod.default({ call, hid, pad, today, rnd }); console.log("seeded", f); }
    catch (e) { console.log(`seed skipped: ${f} (${e instanceof Error ? e.message.slice(0, 120) : e})`); } // e.g. a module needing an integration that is not running
  }
}
console.log("seed ok", { household: hid, privateSpace: priv, commonSpace: common });
