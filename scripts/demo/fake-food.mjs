// SIMULATORS of the documented Grocy and Mealie REST APIs (subset used by Master Dashboard).
// Used (a) as the contract-test server in CI and (b) for demo screenshots when no real
// instance is available. They are NOT the real applications: passing against them does not
// qualify the integration on a real Grocy/Mealie.
import http from "node:http";

const json = (res, code, body) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
const readBody = (req) => new Promise((r) => { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => r(b ? JSON.parse(b) : {})); });
const day = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);

export function createFakeGrocy({ apiKey = "grocy-key", seed = true } = {}) {
  const s = {
    locations: [{ id: 1, name: "Placard" }, { id: 2, name: "Réfrigérateur" }, { id: 3, name: "Congélateur" }],
    units: [{ id: 1, name: "Pièce", name_plural: "Pièces" }, { id: 2, name: "Gramme" }, { id: 3, name: "Litre" }, { id: 4, name: "Paquet" }],
    products: [], barcodes: [], stock: [], log: [], shopping: [], nextId: 100, calls: [],
  };
  const addProduct = (name, loc, unit, min = 0, barcode) => {
    const p = { id: s.nextId++, name, location_id: loc, qu_id_stock: unit, min_stock_amount: min };
    s.products.push(p);
    if (barcode) s.barcodes.push({ id: s.nextId++, product_id: p.id, barcode });
    return p;
  };
  const put = (p, amount, bb) => s.stock.push({ id: s.nextId++, product_id: p.id, amount, best_before_date: bb ?? "2999-12-31" });
  if (seed) {
    const items = [
      ["Pâtes penne", 1, 4, 2, "3017620422003", 3, "2027-06-01"], ["Riz basmati", 1, 4, 1, null, 2, "2027-03-01"], ["Lait demi-écrémé", 2, 3, 3, "3250390000012", 2, day(2)],
      ["Œufs", 2, 1, 6, null, 8, day(9)], ["Tomates concassées", 1, 1, 4, null, 5, "2027-09-01"], ["Poulet (filet)", 3, 2, 500, null, 800, day(60)],
      ["Yaourts nature", 2, 1, 4, "3033490004743", 3, day(4)], ["Beurre", 2, 2, 250, null, 125, day(20)], ["Oignons", 1, 1, 3, null, 6, day(25)],
      ["Fromage râpé", 2, 2, 200, null, 90, day(-1)], ["Farine", 1, 2, 500, null, 1000, "2027-01-01"], ["Huile d’olive", 1, 3, 1, null, 1, "2027-08-01"],
      ["Crème fraîche", 2, 3, 1, null, 0, null], ["Carottes", 2, 1, 4, null, 2, day(6)],
    ];
    for (const [n, l, u, min, bc, qty, bb] of items) { const p = addProduct(n, l, u, min, bc); if (qty > 0) put(p, qty, bb); }
  }
  const stockOf = (id) => s.stock.filter((e) => e.product_id === id);
  const amountOf = (id) => stockOf(id).reduce((t, e) => t + e.amount, 0);
  const prodView = (p) => ({ ...p, location: s.locations.find((l) => l.id === p.location_id), qu_stock: s.units.find((u) => u.id === p.qu_id_stock) });

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://x");
    s.calls.push(`${req.method} ${url.pathname}`);
    if (req.headers["grocy-api-key"] !== apiKey) return json(res, 401, { error_message: "No valid API key" });
    const p = url.pathname;
    let m;
    if (p === "/api/system/info") return json(res, 200, { grocy_version: { Version: "4.2.0" } });
    if (req.method === "GET" && p === "/api/objects/products") return json(res, 200, s.products);
    if (req.method === "POST" && p === "/api/objects/products") { const b = await readBody(req); const pr = { id: s.nextId++, location_id: 1, qu_id_stock: 1, min_stock_amount: 0, ...b }; s.products.push(pr); return json(res, 200, { created_object_id: String(pr.id) }); }
    if (req.method === "GET" && p === "/api/objects/product_barcodes") return json(res, 200, s.barcodes);
    if (req.method === "POST" && p === "/api/objects/product_barcodes") { const b = await readBody(req); const o = { id: s.nextId++, ...b }; s.barcodes.push(o); return json(res, 200, { created_object_id: String(o.id) }); }
    if (req.method === "GET" && p === "/api/objects/locations") return json(res, 200, s.locations);
    if (req.method === "GET" && p === "/api/objects/quantity_units") return json(res, 200, s.units);
    if (req.method === "GET" && p === "/api/stock") {
      return json(res, 200, s.products.filter((x) => amountOf(x.id) > 0).map((x) => {
        const entries = stockOf(x.id).sort((a, b) => a.best_before_date.localeCompare(b.best_before_date));
        return { product_id: x.id, amount: amountOf(x.id), amount_aggregated: amountOf(x.id), best_before_date: entries[0].best_before_date, product: prodView(x) };
      }));
    }
    if (req.method === "GET" && p === "/api/stock/volatile") {
      const days = Number(url.searchParams.get("due_soon_days") ?? 5);
      const today = day(0), soon = day(days);
      const view = (e) => ({ product_id: e.product_id, amount: e.amount, best_before_date: e.best_before_date, product: prodView(s.products.find((x) => x.id === e.product_id)) });
      return json(res, 200, {
        due_products: s.stock.filter((e) => e.best_before_date >= today && e.best_before_date <= soon).map(view),
        overdue_products: s.stock.filter((e) => e.best_before_date < today).map(view),
        expired_products: [],
        missing_products: s.products.filter((x) => x.min_stock_amount > amountOf(x.id)).map((x) => ({ id: x.id, name: x.name, amount_missing: x.min_stock_amount - amountOf(x.id) })),
      });
    }
    if (req.method === "GET" && (m = p.match(/^\/api\/stock\/products\/by-barcode\/(.+)$/))) {
      const b = s.barcodes.find((x) => x.barcode === decodeURIComponent(m[1]));
      if (!b) return json(res, 400, { error_message: `No product with barcode ${m[1]} found` });
      const pr = s.products.find((x) => x.id === b.product_id);
      return json(res, 200, { product: prodView(pr), stock_amount: amountOf(pr.id) });
    }
    if (req.method === "POST" && (m = p.match(/^\/api\/stock\/products\/(\d+)\/add$/))) {
      const b = await readBody(req); const pr = s.products.find((x) => x.id === Number(m[1]));
      if (!pr || !(b.amount > 0)) return json(res, 400, { error_message: "invalid" });
      put(pr, b.amount, b.best_before_date); const row = { id: s.nextId++, product_id: pr.id, amount: b.amount, transaction_type: b.transaction_type ?? "purchase" };
      s.log.push(row); return json(res, 200, [row]);
    }
    if (req.method === "POST" && (m = p.match(/^\/api\/stock\/products\/(\d+)\/consume$/))) {
      const b = await readBody(req); const pr = s.products.find((x) => x.id === Number(m[1]));
      if (!pr || !(b.amount > 0)) return json(res, 400, { error_message: "invalid" });
      if (amountOf(pr.id) < b.amount) return json(res, 400, { error_message: "Amount to be consumed cannot be > current stock amount" });
      let left = b.amount;
      for (const e of stockOf(pr.id).sort((a, c) => a.best_before_date.localeCompare(c.best_before_date))) { const t = Math.min(e.amount, left); e.amount -= t; left -= t; if (left <= 0) break; }
      s.stock = s.stock.filter((e) => e.amount > 0);
      const row = { id: s.nextId++, product_id: pr.id, amount: -b.amount, transaction_type: b.spoiled ? "stock-adjustment" : "consume" }; s.log.push(row); return json(res, 200, [row]);
    }
    if (req.method === "GET" && p === "/api/objects/shopping_list") return json(res, 200, s.shopping);
    if (req.method === "POST" && p === "/api/objects/shopping_list") { const b = await readBody(req); const o = { id: s.nextId++, shopping_list_id: 1, done: 0, amount: 1, ...b }; s.shopping.push(o); return json(res, 200, { created_object_id: String(o.id) }); }
    if ((m = p.match(/^\/api\/objects\/shopping_list\/(\d+)$/))) {
      const id = Number(m[1]);
      if (req.method === "DELETE") { if (!s.shopping.some((x) => x.id === id)) return json(res, 400, { error_message: "Object not found" }); /* real Grocy 4.2 */ s.shopping = s.shopping.filter((x) => x.id !== id); return json(res, 204, {}); }
      if (req.method === "PUT") { const b = await readBody(req); Object.assign(s.shopping.find((x) => x.id === id) ?? {}, b); return json(res, 204, {}); }
    }
    json(res, 404, { error_message: "not found" });
  });
  return { server, state: s, apiKey };
}

export function createFakeMealie({ token = "mealie-token", seed = true } = {}) {
  const s = { recipes: [], plan: [], nextId: 1, calls: [] };
  if (seed) {
    const R = (name, minutes, servings, ings) => s.recipes.push({ id: `r${s.nextId++}`, slug: name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""), name, totalTime: `${minutes} min`, recipeServings: servings, recipeIngredient: ings.map(([q, u, f]) => ({ quantity: q, unit: u ? { name: u } : null, food: { name: f }, display: `${q ?? ""} ${u ?? ""} ${f}`.trim() })) });
    R("Pâtes à la crème", 20, 4, [[400, "g", "Pâtes penne"], [20, "cl", "Crème fraîche"], [1, null, "Oignons"], [80, "g", "Fromage râpé"]]);
    R("Omelette au fromage", 10, 2, [[4, null, "Œufs"], [50, "g", "Fromage râpé"], [10, "g", "Beurre"]]);
    R("Poulet riz aux carottes", 40, 4, [[500, "g", "Poulet (filet)"], [250, "g", "Riz basmati"], [3, null, "Carottes"], [1, null, "Oignons"]]);
    R("Gratin de pâtes tomate", 35, 4, [[300, "g", "Pâtes penne"], [400, "g", "Tomates concassées"], [100, "g", "Fromage râpé"]]);
    R("Crêpes", 25, 6, [[250, "g", "Farine"], [4, null, "Œufs"], [50, "cl", "Lait demi-écrémé"], [30, "g", "Beurre"]]);
    R("Risotto aux poireaux", 45, 4, [[300, "g", "Riz arborio"], [3, null, "Poireaux"], [20, "cl", "Crème fraîche"]]);
  }
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://x");
    s.calls.push(`${req.method} ${url.pathname}`);
    if (req.headers.authorization !== `Bearer ${token}`) return json(res, 401, { detail: "Unauthorized" });
    const p = url.pathname; let m;
    if (p === "/api/app/about") return json(res, 200, { version: "v2.4.1" });
    if (req.method === "GET" && p === "/api/recipes") return json(res, 200, { page: 1, per_page: 100, total: s.recipes.length, items: s.recipes.map(({ recipeIngredient: _i, ...r }) => r) });
    if (req.method === "GET" && (m = p.match(/^\/api\/recipes\/([^/]+)$/))) { const r = s.recipes.find((x) => x.slug === m[1]); return r ? json(res, 200, r) : json(res, 404, { detail: "not found" }); }
    if (p === "/api/households/mealplans") {
      if (req.method === "GET") { const a = url.searchParams.get("start_date") ?? "0000", b = url.searchParams.get("end_date") ?? "9999"; return json(res, 200, { items: s.plan.filter((e) => e.date >= a && e.date <= b) }); }
      if (req.method === "POST") { const b = await readBody(req); const r = s.recipes.find((x) => x.id === b.recipeId); const e = { id: s.nextId++, date: b.date, entryType: b.entryType ?? "dinner", title: b.title ?? "", recipeId: b.recipeId ?? null, recipe: r ? { id: r.id, slug: r.slug, name: r.name } : null }; s.plan.push(e); return json(res, 201, e); }
    }
    if (req.method === "DELETE" && (m = p.match(/^\/api\/households\/mealplans\/(\d+)$/))) { s.plan = s.plan.filter((e) => e.id !== Number(m[1])); return json(res, 200, {}); }
    json(res, 404, { detail: "not found" });
  });
  return { server, state: s, token };
}

export async function listen(server) {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return `http://127.0.0.1:${server.address().port}`;
}

// CLI: node scripts/demo/fake-food.mjs  (ports 3101 grocy / 3102 mealie)
if (process.argv[1] && process.argv[1].endsWith("fake-food.mjs")) {
  const g = createFakeGrocy(), m = createFakeMealie();
  g.server.listen(3101, "127.0.0.1"); m.server.listen(3102, "127.0.0.1");
  console.log("fake grocy http://127.0.0.1:3101 (key grocy-key) | fake mealie http://127.0.0.1:3102 (token mealie-token)");
}
