#!/usr/bin/env node
// Contrat Grocy 4.x / Mealie 2.x contre de VRAIES instances (données fictives uniquement, nettoyées à la fin).
// Usage : GROCY_URL=http://127.0.0.1:8081 GROCY_API_KEY=... MEALIE_URL=http://127.0.0.1:9000 MEALIE_TOKEN=... node scripts/qualify/food-real.mjs
// Chaque section est ignorée si ses variables manquent. Ce script n'importe rien du dépôt (fetch uniquement).
// Il reproduit exactement les appels de backend/src/integrations/{grocy,mealie}.ts et backend/src/engines/food.ts.

const G = { url: process.env.GROCY_URL, key: process.env.GROCY_API_KEY };
const M = { url: process.env.MEALIE_URL, key: process.env.MEALIE_TOKEN };
const results = [];
const tag = `qual${Date.now().toString(36)}`;

function report(ok, label, note = "") {
  results.push(ok);
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${note ? `\n        -> ${note}` : ""}`);
}
const shape = (v) => (v === null ? "null" : Array.isArray(v) ? `array(${v.length})${v.length ? `<${shape(v[0])}>` : ""}` : typeof v === "object" ? `{${Object.entries(v).slice(0, 14).map(([k, x]) => `${k}:${typeof x === "object" && x !== null ? (Array.isArray(x) ? "array" : "object") : typeof x}`).join(",")}}` : typeof v);

async function raw(base, headers, method, path, body) {
  const res = await fetch(new URL(path, base), {
    method, headers: { "content-type": "application/json", accept: "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(15000), redirect: "manual",
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { __nonJson: text.slice(0, 200) }; }
  return { status: res.status, data };
}
const gr = (m, p, b) => raw(G.url, { "GROCY-API-KEY": G.key }, m, p, b);
const me = (m, p, b) => raw(M.url, { authorization: `Bearer ${M.key}` }, m, p, b);

async function step(label, fn) {
  try {
    const r = await fn();
    report(r.ok, label, r.note);
    return r.value;
  } catch (e) {
    report(false, label, `exception: ${e?.message ?? e}`);
  }
}

async function grocy() {
  console.log(`\n=== GROCY ${G.url} ===`);
  const created = { products: [], shopping: [] };
  const info = await step("GET /api/system/info", async () => {
    const r = await gr("GET", "/api/system/info");
    return { ok: r.status === 200 && !!r.data?.grocy_version?.Version, note: `status ${r.status}; version ${r.data?.grocy_version?.Version}; ${shape(r.data)}` };
  });
  void info;
  const locs = await step("GET /api/objects/locations", async () => {
    const r = await gr("GET", "/api/objects/locations");
    return { ok: r.status === 200 && Array.isArray(r.data) && r.data.length > 0, note: `ids/types: id=${typeof r.data?.[0]?.id}; ${shape(r.data?.[0])}`, value: r.data };
  });
  const units = await step("GET /api/objects/quantity_units", async () => {
    const r = await gr("GET", "/api/objects/quantity_units");
    return { ok: r.status === 200 && Array.isArray(r.data) && r.data.length > 0, note: `names: ${r.data?.slice(0, 3).map((u) => u.name).join("|")}`, value: r.data };
  });
  const locId = locs?.[0]?.id ?? 1, quId = units?.[0]?.id ?? 1;

  // createProduct (food.ts) : exactly our payload
  const pid = await step("POST /api/objects/products (payload createProduct)", async () => {
    const r = await gr("POST", "/api/objects/products", { name: `Lait ${tag}`, location_id: locId, qu_id_stock: quId, qu_id_purchase: quId, qu_id_consume: quId, qu_id_price: quId, min_stock_amount: 2 });
    return { ok: r.status === 200 && Number.isInteger(Number(r.data?.created_object_id)), note: `status ${r.status}; ${JSON.stringify(r.data)} (created_object_id: ${typeof r.data?.created_object_id}${typeof r.data?.created_object_id === "string" ? " <-- DIFFERENCE: STRING, our code casts it `as number` (food.ts createProduct/addShopping)" : ""})`, value: Number(r.data?.created_object_id) };
  });
  if (!pid) return console.log("  (suite Grocy interrompue : produit non créé)");
  created.products.push(pid);
  await step("GET /api/objects/products (champs lus : id,name,min_stock_amount,qu_id_stock,location_id)", async () => {
    const r = await gr("GET", "/api/objects/products");
    const p = r.data?.find((x) => x.id === pid);
    return { ok: r.status === 200 && !!p && p.name === `Lait ${tag}` && "qu_id_stock" in p && "location_id" in p, note: `id:${typeof p?.id} min_stock_amount:${typeof p?.min_stock_amount}(${p?.min_stock_amount}) qu_id_stock:${typeof p?.qu_id_stock} location_id:${typeof p?.location_id}` };
  });
  const bc = `3${Date.now().toString().slice(-12)}`;
  await step("POST /api/objects/product_barcodes", async () => {
    const r = await gr("POST", "/api/objects/product_barcodes", { product_id: pid, barcode: bc });
    return { ok: r.status === 200 && Number.isInteger(Number(r.data?.created_object_id)), note: `status ${r.status}; ${JSON.stringify(r.data)}` };
  });

  await step("GET /api/stock/products/by-barcode/{code} (connu, produit sans stock)", async () => {
    const r = await gr("GET", `/api/stock/products/by-barcode/${encodeURIComponent(bc)}`);
    const ok = r.status === 200 && r.data?.product?.id === pid && r.data?.stock_amount !== undefined;
    return { ok, note: `status ${r.status}; product.id:${typeof r.data?.product?.id}; stock_amount:${typeof r.data?.stock_amount}(${JSON.stringify(r.data?.stock_amount)}); top-level: ${Object.keys(r.data ?? {}).join(",")}` };
  });
  await step("GET /api/stock/products/by-barcode/{inconnu} (food.ts attend HTTP 400)", async () => {
    const r = await gr("GET", "/api/stock/products/by-barcode/0000000000000");
    return { ok: r.status === 400, note: `status ${r.status}; body ${JSON.stringify(r.data).slice(0, 200)}${r.status !== 400 ? "  <-- DIFFERENCE: lookupBarcode() teste startsWith('grocy_http_400')" : ""}` };
  });

  await step("POST /api/stock/products/{id}/add (amount number, purchase, best_before_date)", async () => {
    const r = await gr("POST", `/api/stock/products/${pid}/add`, { amount: 1, transaction_type: "purchase", best_before_date: "2999-12-31" });
    return { ok: r.status === 200, note: `status ${r.status}; ${shape(r.data)}` };
  });
  await step("GET /api/stock (amount=1 < min=2 attendu 'low')", async () => {
    const r = await gr("GET", "/api/stock");
    const row = r.data?.find((x) => x.product_id === pid);
    return { ok: r.status === 200 && !!row && Number(row.amount) === 1, note: `row: product_id:${typeof row?.product_id} amount:${typeof row?.amount}(${JSON.stringify(row?.amount)}) best_before_date:${JSON.stringify(row?.best_before_date)}; keys ${Object.keys(row ?? {}).join(",")}` };
  });
  await step("POST add avec best_before_date proche (dans 2 j) puis volatile due_products", async () => {
    const d = new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10);
    const a = await gr("POST", `/api/stock/products/${pid}/add`, { amount: 1, transaction_type: "purchase", best_before_date: d });
    const v = await gr("GET", "/api/stock/volatile?due_soon_days=5");
    const due = v.data?.due_products?.find?.((x) => x.product_id === pid);
    return { ok: a.status === 200 && v.status === 200 && !!due, note: `add ${a.status}; volatile keys: ${Object.keys(v.data ?? {}).join(",")}; due row: ${JSON.stringify(due)}` };
  });
  await step("GET /api/stock/volatile?due_soon_days=0 : overdue_products / missing_products", async () => {
    const pid2 = (await gr("POST", "/api/objects/products", { name: `Riz ${tag}`, location_id: locId, qu_id_stock: quId, qu_id_purchase: quId, qu_id_consume: quId, qu_id_price: quId, min_stock_amount: 3 })).data?.created_object_id;
    created.products.push(Number(pid2));
    const v = await gr("GET", "/api/stock/volatile?due_soon_days=0");
    const miss = v.data?.missing_products?.find?.((x) => x.id === Number(pid2));
    return { ok: v.status === 200 && Array.isArray(v.data?.overdue_products) && !!miss, note: `keys ${Object.keys(v.data ?? {}).join(",")}; missing row (food.ts lit id + amount_missing): ${JSON.stringify(miss)}` };
  });
  await step("POST /api/stock/products/{id}/consume (spoiled:false)", async () => {
    const r = await gr("POST", `/api/stock/products/${pid}/consume`, { amount: 1, spoiled: false, transaction_type: "consume" });
    return { ok: r.status === 200, note: `status ${r.status}; ${shape(r.data)}` };
  });
  await step("POST consume trop (erreur : status + corps, lu via error_message)", async () => {
    const r = await gr("POST", `/api/stock/products/${pid}/consume`, { amount: 999, spoiled: false, transaction_type: "consume" });
    return { ok: r.status === 400 && typeof r.data?.error_message === "string", note: `status ${r.status}; body ${JSON.stringify(r.data).slice(0, 160)}` };
  });
  await step("POST consume spoiled:true", async () => {
    const r = await gr("POST", `/api/stock/products/${pid}/consume`, { amount: 1, spoiled: true, transaction_type: "consume" });
    return { ok: r.status === 200, note: `status ${r.status}` };
  });

  // shopping_list
  const sid = await step("POST /api/objects/shopping_list (produit, shopping_list_id:1)", async () => {
    const r = await gr("POST", "/api/objects/shopping_list", { shopping_list_id: 1, amount: 2, product_id: pid });
    return { ok: r.status === 200 && Number.isInteger(Number(r.data?.created_object_id)), note: `status ${r.status}; ${JSON.stringify(r.data)} (created_object_id: ${typeof r.data?.created_object_id}${typeof r.data?.created_object_id === "string" ? " <-- DIFFERENCE: STRING, our code casts it `as number` (food.ts createProduct/addShopping)" : ""})`, value: Number(r.data?.created_object_id) };
  });
  if (sid) created.shopping.push(sid);
  const sid2 = await step("POST /api/objects/shopping_list (ligne libre : note seule, sans product_id)", async () => {
    const r = await gr("POST", "/api/objects/shopping_list", { shopping_list_id: 1, amount: 1, note: `Sel ${tag}` });
    return { ok: r.status === 200 && Number.isInteger(Number(r.data?.created_object_id)), note: `status ${r.status}; ${JSON.stringify(r.data).slice(0, 200)}`, value: Number(r.data?.created_object_id) };
  });
  if (sid2) created.shopping.push(sid2);
  await step("GET /api/objects/shopping_list : champs (product_id, amount, done, note)", async () => {
    const r = await gr("GET", "/api/objects/shopping_list");
    const row = r.data?.find((x) => x.id === sid), free = r.data?.find((x) => x.id === sid2);
    return { ok: r.status === 200 && !!row, note: `row: ${JSON.stringify(row)}; free line product_id=${JSON.stringify(free?.product_id)} note=${JSON.stringify(free?.note)}; types product_id:${typeof row?.product_id} amount:${typeof row?.amount} done:${typeof row?.done}(${JSON.stringify(row?.done)})` };
  });
  await step("PUT /api/objects/shopping_list/{id} {done:1} puis relecture", async () => {
    const r = await gr("PUT", `/api/objects/shopping_list/${sid}`, { done: 1 });
    const g = (await gr("GET", "/api/objects/shopping_list")).data?.find((x) => x.id === sid);
    return { ok: r.status === 204 || r.status === 200, note: `PUT status ${r.status}; done après = ${JSON.stringify(g?.done)} (${typeof g?.done}); food.ts lit !!Number(done) -> ${!!Number(g?.done)}` };
  });
  await step("DELETE /api/objects/shopping_list/{id}", async () => {
    const r = await gr("DELETE", `/api/objects/shopping_list/${sid2}`);
    return { ok: r.status === 204 || r.status === 200, note: `status ${r.status}` };
  });
  await step("DELETE d'une ligne déjà supprimée (reprise : food.ts ignore 404 ou 400 \"Object not found\")", async () => {
    const r = await gr("DELETE", `/api/objects/shopping_list/${sid2}`);
    const msg = JSON.stringify(r.data) ?? "";
    const tolerated = r.status === 404 || (r.status === 400 && /Object not found/.test(msg));
    return { ok: tolerated, note: `status ${r.status}; body ${msg.slice(0, 160)}${tolerated ? "" : "  <-- DIFFERENCE: non toléré par engines/food.ts, une reprise échouerait"}` };
  });

  // cleanup
  for (const id of created.shopping) await gr("DELETE", `/api/objects/shopping_list/${id}`);
  for (const id of created.products) await gr("DELETE", `/api/objects/products/${id}`).then((r) => r.status >= 400 && console.log(`  (nettoyage produit ${id}: ${r.status} ${JSON.stringify(r.data).slice(0, 100)})`));
}

async function mealie() {
  console.log(`\n=== MEALIE ${M.url} ===`);
  await step("GET /api/app/about", async () => {
    const r = await me("GET", "/api/app/about");
    return { ok: r.status === 200 && !!r.data?.version, note: `status ${r.status}; version ${r.data?.version}; ${shape(r.data)}` };
  });
  const name = `Crêpes ${tag}`;
  const slug = await step("POST /api/recipes (création fictive)", async () => {
    const r = await me("POST", "/api/recipes", { name });
    return { ok: r.status === 201, note: `status ${r.status}; body ${JSON.stringify(r.data)}`, value: typeof r.data === "string" ? r.data : r.data?.slug };
  });
  if (!slug) return console.log("  (suite Mealie interrompue)");
  const mk = async (path, name) => (await me("POST", path, { name })).data;
  const fFarine = await mk("/api/foods", `farine ${tag}`), fOeuf = await mk("/api/foods", `oeuf ${tag}`), uG = await mk("/api/units", `g${tag}`);
  await step("PATCH ingrédients (fictifs, food/unit créés via /api/foods et /api/units : id requis, referenceId requis (500 sinon))", async () => {
    const r = await me("PATCH", `/api/recipes/${slug}`, { recipeIngredient: [
      { referenceId: crypto.randomUUID(), quantity: 250, food: { id: fFarine?.id, name: fFarine?.name }, unit: { id: uG?.id, name: uG?.name } },
      { referenceId: crypto.randomUUID(), quantity: 3, food: { id: fOeuf?.id, name: fOeuf?.name } },
      { referenceId: crypto.randomUUID(), note: "une pincée de sel" },
    ] });
    return { ok: r.status === 200, note: `status ${r.status}` };
  });
  await step("GET /api/recipes?perPage=200&page=1 : items[{id,slug,name,totalTime,recipeServings}]", async () => {
    const r = await me("GET", "/api/recipes?perPage=200&page=1");
    const it = r.data?.items?.find((x) => x.slug === slug);
    return { ok: r.status === 200 && Array.isArray(r.data?.items) && !!it, note: `top keys ${Object.keys(r.data ?? {}).join(",")}; item: id:${typeof it?.id} slug:${it?.slug} name:${JSON.stringify(it?.name)} totalTime:${JSON.stringify(it?.totalTime)} recipeServings:${JSON.stringify(it?.recipeServings)}` };
  });
  const rec = await step("GET /api/recipes/{slug} : recipeIngredient[{quantity,unit,food{name},display,note}]", async () => {
    const r = await me("GET", `/api/recipes/${encodeURIComponent(slug)}`);
    const ing = r.data?.recipeIngredient ?? [];
    const ok = r.status === 200 && ing.length === 3 && ing.every((i) => typeof i.display === "string");
    return { ok, note: `ingredients: ${JSON.stringify(ing.map((i) => ({ quantity: i.quantity, unit: i.unit?.name ?? i.unit, food: i.food?.name ?? i.food, display: i.display, note: i.note })))}`, value: r.data };
  });
  void rec;
  const base = await step("GET /api/households/mealplans?perPage=1 (route v2)", async () => {
    const r = await me("GET", "/api/households/mealplans?perPage=1");
    return { ok: r.status === 200 && Array.isArray(r.data?.items), note: `status ${r.status}; keys ${Object.keys(r.data ?? {}).join(",")}`, value: r.status === 200 ? "/api/households/mealplans" : null };
  });
  const bf = base ?? "/api/groups/mealplans";
  if (!base) await step("GET /api/groups/mealplans (fallback v1)", async () => {
    const r = await me("GET", "/api/groups/mealplans?perPage=1");
    return { ok: r.status === 200, note: `status ${r.status}` };
  });
  const recipeId = (await me("GET", `/api/recipes/${slug}`)).data?.id;
  const date = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10);
  const planId = await step("POST mealplans {date, entryType:'dinner', recipeId}", async () => {
    const r = await me("POST", bf, { date, entryType: "dinner", recipeId });
    return { ok: r.status === 201 || r.status === 200, note: `status ${r.status}; id:${typeof r.data?.id}(${JSON.stringify(r.data?.id)}); keys ${Object.keys(r.data ?? {}).join(",")}`, value: r.data?.id };
  });
  await step("GET mealplans?start_date&end_date&perPage=200 : items[{id,date,entryType,recipeId,recipe{slug,name},title}]", async () => {
    const r = await me("GET", `${bf}?start_date=${date}&end_date=${date}&perPage=200`);
    const e = r.data?.items?.find((x) => x.id === planId);
    return { ok: r.status === 200 && !!e && e.recipe?.slug === slug, note: `entry: id:${typeof e?.id} date:${JSON.stringify(e?.date)} entryType:${JSON.stringify(e?.entryType)} recipeId:${typeof e?.recipeId} recipe.slug:${e?.recipe?.slug} recipe.name:${JSON.stringify(e?.recipe?.name)} title:${JSON.stringify(e?.title)}` };
  });
  await step("DELETE mealplans/{id}", async () => {
    const r = await me("DELETE", `${bf}/${planId}`);
    return { ok: r.status === 200 || r.status === 204, note: `status ${r.status}` };
  });
  await me("DELETE", `/api/recipes/${slug}`);
  for (const [p, o] of [["/api/foods", fFarine], ["/api/foods", fOeuf], ["/api/units", uG]]) if (o?.id) await me("DELETE", `${p}/${o.id}`);
}

if (!(G.url && G.key) && !(M.url && M.key)) { console.error("Définir GROCY_URL/GROCY_API_KEY et/ou MEALIE_URL/MEALIE_TOKEN"); process.exit(2); }
if (G.url && G.key) await grocy(); else console.log("\n(Grocy ignoré : variables absentes)");
if (M.url && M.key) await mealie(); else console.log("\n(Mealie ignoré : variables absentes)");
const fails = results.filter((x) => !x).length;
console.log(`\n${results.length - fails}/${results.length} PASS, ${fails} FAIL`);
process.exit(fails ? 1 : 0);
