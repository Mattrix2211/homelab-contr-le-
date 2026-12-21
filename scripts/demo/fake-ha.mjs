// SIMULATOR of the documented Home Assistant REST API (subset used by Squale: /api/, /api/config,
// /api/states, /api/services/<domain>/<service>, /api/history/period/<iso>). All entities are FICTIONAL.
// Used (a) as the contract-test server in CI and (b) for demo screenshots when no real instance is available.
// It is NOT Home Assistant: passing against it does NOT qualify the integration on a real Home Assistant.
import http from "node:http";

const json = (res, code, body) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
const readBody = (req) => new Promise((r) => { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => { try { r(b ? JSON.parse(b) : {}); } catch { r({}); } }); });

const HOUR = 3600_000;
const iso = (t) => new Date(t).toISOString();

// deterministic daily profile (kW) used by the default history generator
const profile = (t) => { const h = new Date(t).getHours() + new Date(t).getMinutes() / 60; return 0.25 + 0.55 * Math.max(0, Math.sin(((h - 6) / 18) * Math.PI)) + (h >= 18 && h <= 22 ? 0.5 : 0); };

export function createFakeHa({ token = "ha-token", seed = true } = {}) {
  const now = Date.now();
  const s = { entities: new Map(), calls: [], history: {}, requests: [] };
  const add = (entity_id, state, attributes = {}) => s.entities.set(entity_id, { entity_id, state: String(state), attributes, last_changed: iso(now - 600_000), last_updated: iso(now - 60_000) });
  if (seed) {
    for (const [room, t, h] of [["Salon", 20.4, 47], ["Chambre", 18.2, 52], ["Cuisine", 21.7, 58]]) {
      const k = room.toLowerCase();
      add(`sensor.${k}_temperature`, t, { friendly_name: `${room} température`, device_class: "temperature", unit_of_measurement: "°C", state_class: "measurement" });
      add(`sensor.${k}_humidite`, h, { friendly_name: `${room} humidité`, device_class: "humidity", unit_of_measurement: "%", state_class: "measurement" });
    }
    add("sensor.cave_temperature", "unavailable", { friendly_name: "Cave température", device_class: "temperature", unit_of_measurement: "°C" });
    add("sensor.compteur_puissance", 640, { friendly_name: "Compteur puissance instantanée", device_class: "power", unit_of_measurement: "W", state_class: "measurement" });
    add("sensor.compteur_energie_jour", 3.42, { friendly_name: "Compteur énergie du jour", device_class: "energy", unit_of_measurement: "kWh", state_class: "total_increasing" });
    add("sensor.cpu_temp_nas", 51, { friendly_name: "Température NAS", unit_of_measurement: "°C" });
    add("light.salon", "on", { friendly_name: "Salon lumière" });
    add("light.chambre", "off", { friendly_name: "Chambre lumière" });
    add("light.cuisine", "off", { friendly_name: "Cuisine plafonnier" });
    add("switch.prise_cafetiere", "off", { friendly_name: "Cuisine prise cafetière" });
    add("switch.prise_bureau", "on", { friendly_name: "Bureau prise multiprise" });
    add("input_boolean.mode_absent", "off", { friendly_name: "Mode absent" });
    add("cover.volet_salon", "open", { friendly_name: "Salon volet", current_position: 100 });
    add("scene.soiree", "scening", { friendly_name: "Scène soirée" });
    add("climate.thermostat_salon", "heat", { friendly_name: "Salon thermostat", temperature: 19, current_temperature: 20.4, min_temp: 7, max_temp: 28, hvac_modes: ["heat", "off"] });
    add("script.redemarrer_tout", "off", { friendly_name: "Script : redémarrer tout (jamais pilotable ici)" });
    add("lock.porte_entree", "locked", { friendly_name: "Entrée serrure (jamais pilotable ici)" });
  }
  // B3-05e recette only (FAKE_HA_EXTRA=1): a Zigbee fleet that is mostly unreachable, unknown values and orphaned entities — SYNTHETIC, never in the contract tests
  const extra = { devices: new Map(), integrations: [] };
  if (process.env.FAKE_HA_EXTRA === "1") {
    const rooms = ["Salon", "Chambre", "Cuisine", "Garage", "Bureau", "Cave"];
    for (let i = 0; i < 48; i++) { const room = rooms[i % rooms.length], id = `light.zigbee_${i}`; add(id, i < 40 ? "unavailable" : "on", { friendly_name: `${room} ampoule ${i}` }); extra.devices.set(id, { room, device: `Ampoule ${room} ${Math.floor(i / 2)}`, deviceId: `dev-${Math.floor(i / 2)}`, integration: "mqtt" }); }
    for (let i = 0; i < 14; i++) { const id = `sensor.valeur_${i}`; add(id, "unknown", { friendly_name: `Capteur ${i}` }); extra.devices.set(id, { room: rooms[i % rooms.length], device: `Capteur ${i}`, deviceId: `dev-s${i}`, integration: "mqtt" }); }
    for (let i = 0; i < 9; i++) { const id = `sensor.ancien_${i}`; add(id, "unavailable", { friendly_name: `Ancien capteur ${i}`, restored: true, supported_features: 0 }); extra.devices.set(id, { room: "", device: "", deviceId: "", integration: "" }); }
    add("binary_sensor.zigbee2mqtt_bridge_connection_state", "on", { friendly_name: "Zigbee2MQTT Bridge" });
  }
  const view = (e) => ({ ...e });

  // default history: step-wise power every 15 min; a daily energy counter that resets at local midnight
  const generate = (id, from, to) => {
    const e = s.entities.get(id);
    if (!e) return [];
    const out = [];
    if (id === "sensor.compteur_puissance") {
      for (let t = Math.ceil(from / (15 * 60_000)) * 15 * 60_000; t <= to; t += 15 * 60_000) out.push({ state: String(Math.round(profile(t) * 1000)), last_changed: iso(t) });
    } else if (id === "sensor.compteur_energie_jour") {
      let acc = 0, day = "";
      for (let t = Math.ceil(from / (30 * 60_000)) * 30 * 60_000; t <= to; t += 30 * 60_000) {
        const d = new Date(t).toDateString();
        if (d !== day) { day = d; acc = 0; }
        acc += profile(t) * 0.5;
        out.push({ state: acc.toFixed(3), last_changed: iso(t) });
      }
    } else if (e.attributes.unit_of_measurement) {
      for (let t = Math.ceil(from / HOUR) * HOUR; t <= to; t += 3 * HOUR) out.push({ state: String(e.state === "unavailable" ? "unavailable" : e.state), last_changed: iso(t) });
    }
    return out;
  };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://x");
    s.requests.push(`${req.method} ${url.pathname}`);
    if (req.headers.authorization !== `Bearer ${token}`) return json(res, 401, { message: "401: Unauthorized" });
    const p = url.pathname;
    let m;
    if (req.method === "GET" && p === "/api/") return json(res, 200, { message: "API running." });
    if (req.method === "GET" && p === "/api/config") return json(res, 200, { version: "2025.1.0-simulator", location_name: "Maison (simulateur)", time_zone: "Europe/Paris" });
    if (req.method === "GET" && p === "/api/states") return json(res, 200, [...s.entities.values()].map(view));
    // POST /api/template renders a read-only template: the simulator recognises the three fixed templates Squale sends (SYNTHETIC answers)
    if (req.method === "POST" && p === "/api/template") {
      const t = String((await readBody(req)).template ?? "");
      if (t.includes("integration_entities(c)")) { const by = {}; for (const [id, d] of extra.devices) if (d.integration) (by[d.integration] ??= []).push(id); return json(res, 200, JSON.stringify(Object.entries(by))); }
      if (t.includes("zigbee2mqtt_")) return json(res, 200, "24");
      return json(res, 200, JSON.stringify([...s.entities.values()].filter((e) => e.state === "unavailable" || e.state === "unknown").map((e) => { const d = extra.devices.get(e.entity_id); return [e.entity_id, e.state, d?.room ?? "", d?.device ?? "", d?.deviceId ?? "", e.attributes.restored === true]; })));
    }
    if (req.method === "GET" && (m = p.match(/^\/api\/states\/([a-z_]+\.[a-z0-9_]+)$/))) { const e = s.entities.get(m[1]); return e ? json(res, 200, view(e)) : json(res, 404, { message: "Entity not found." }); }
    if (req.method === "POST" && (m = p.match(/^\/api\/services\/([a-z_]+)\/([a-z_]+)$/))) {
      const [, domain, service] = m;
      const body = await readBody(req);
      s.calls.push({ domain, service, data: body });
      const id = body.entity_id;
      const e = s.entities.get(id);
      if (!e || !id.startsWith(domain + ".")) return json(res, 400, { message: "unknown entity" });
      const touch = () => { e.last_changed = e.last_updated = iso(Date.now()); };
      if (["light", "switch", "input_boolean"].includes(domain) && ["turn_on", "turn_off", "toggle"].includes(service)) {
        e.state = service === "toggle" ? (e.state === "on" ? "off" : "on") : service === "turn_on" ? "on" : "off"; touch(); return json(res, 200, [view(e)]);
      }
      if (domain === "cover" && ["open_cover", "close_cover"].includes(service)) { e.state = service === "open_cover" ? "open" : "closed"; e.attributes.current_position = service === "open_cover" ? 100 : 0; touch(); return json(res, 200, [view(e)]); }
      if (domain === "scene" && service === "turn_on") { touch(); return json(res, 200, [view(e)]); }
      if (domain === "climate" && service === "set_temperature") {
        const t = Number(body.temperature);
        if (!Number.isFinite(t) || t < e.attributes.min_temp || t > e.attributes.max_temp) return json(res, 400, { message: "temperature out of range" });
        e.attributes.temperature = t; touch(); return json(res, 200, [view(e)]);
      }
      // everything else is accepted by a real HA (e.g. lock.unlock, script.turn_on): the simulator records it so tests can prove Squale never sent it
      return json(res, 200, []);
    }
    if (req.method === "GET" && (m = p.match(/^\/api\/history\/period\/(.+)$/))) {
      const from = Date.parse(decodeURIComponent(m[1])), to = url.searchParams.has("end_time") ? Date.parse(url.searchParams.get("end_time")) : Date.now();
      const ids = (url.searchParams.get("filter_entity_id") ?? "").split(",").filter(Boolean);
      if (!Number.isFinite(from) || ids.length === 0) return json(res, 400, { message: "bad request" });
      return json(res, 200, ids.map((id) => {
        const pts = s.history[id] ?? generate(id, from, to);
        return pts.filter((x) => Date.parse(x.last_changed) <= to).map((x, i) => (i === 0 ? { entity_id: id, ...x } : x));
      }));
    }
    return json(res, 404, { message: "not found" });
  });
  return { server, token, state: s, set: (id, state, attrs = {}) => { const e = s.entities.get(id); if (e) { e.state = String(state); Object.assign(e.attributes, attrs); e.last_updated = iso(Date.now()); } else add(id, state, attrs); } };
}

export async function listen(server, port = 0) {
  await new Promise((r) => server.listen(port, "127.0.0.1", r));
  return `http://127.0.0.1:${server.address().port}`;
}

// CLI: node scripts/demo/fake-ha.mjs  (port 3103, token ha-token)
if (process.argv[1] && process.argv[1].endsWith("fake-ha.mjs")) {
  const ha = createFakeHa();
  await listen(ha.server, 3103);
  console.log("fake home assistant (SIMULATOR) http://127.0.0.1:3103 (token ha-token)");
}
