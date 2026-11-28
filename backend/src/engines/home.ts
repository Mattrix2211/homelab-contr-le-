// "Maison & énergie" domain logic over Home Assistant (single global instance; one household binds it).
// Home Assistant stays the engine: states, services and history are read/called live and never copied.
// SQLite only keeps what Master Dashboard owns: the entities the household chose to show, the command
// ALLOWLIST, the energy configuration (sensors + tariff) and threshold alert rules.
// The maths (energy deltas with counter resets, tariff pricing, alert evaluation, command policy) are pure
// functions, exported and unit-tested. Qualification: exercised against scripts/demo/fake-ha.mjs (a
// simulator), NOT against a real Home Assistant.

import { randomUUID } from "node:crypto";
import { db } from "../db/client.js";
import { ha, homeAssistantAvailable } from "../integrations/homeassistant.js";

// ---------------------------------------------------------------- kinds, domains, command policy

export const SENSOR_KINDS = ["temperature", "humidity", "power", "energy", "sensor"] as const;
export const KINDS = [...SENSOR_KINDS, "climate", "light", "switch", "cover", "scene"] as const;
export type Kind = (typeof KINDS)[number];

const KIND_DOMAINS: Record<Kind, string[]> = {
  temperature: ["sensor"], humidity: ["sensor"], power: ["sensor"], energy: ["sensor"], sensor: ["sensor"],
  climate: ["climate"], light: ["light"], switch: ["switch", "input_boolean"], cover: ["cover"], scene: ["scene"],
};
export const domainOf = (entityId: string) => entityId.split(".")[0] ?? "";
export const ENTITY_ID_RE = /^[a-z_]+\.[a-z0-9_]+$/;
export const kindMatchesDomain = (kind: Kind, entityId: string) => KIND_DOMAINS[kind]?.includes(domainOf(entityId)) ?? false;

// Closed set of commands: API command -> Home Assistant service, per domain. Anything else is refused.
const COMMANDS: Record<string, Record<string, string>> = {
  light: { turn_on: "turn_on", turn_off: "turn_off", toggle: "toggle" },
  switch: { turn_on: "turn_on", turn_off: "turn_off", toggle: "toggle" },
  input_boolean: { turn_on: "turn_on", turn_off: "turn_off", toggle: "toggle" },
  cover: { open: "open_cover", close: "close_cover" },
  scene: { activate: "turn_on" },
  climate: { set_temperature: "set_temperature" },
};
export const COMMAND_NAMES = ["turn_on", "turn_off", "toggle", "open", "close", "activate", "set_temperature"] as const;
export const SETPOINT_MIN = 5;
export const SETPOINT_MAX = 30;
export const isCommandableDomain = (domain: string) => domain in COMMANDS;

export interface ServiceCall { domain: string; service: string; data: Record<string, unknown> }
/** Pure policy: which Home Assistant service call a (entity, command, setpoint) maps to, or an Error with a stable code. */
export function resolveCommand(entityId: string, command: string, temperature?: number): ServiceCall {
  const domain = domainOf(entityId);
  const service = COMMANDS[domain]?.[command];
  if (!ENTITY_ID_RE.test(entityId) || !service) throw new Error("command_not_allowed");
  if (domain === "climate") {
    if (typeof temperature !== "number" || !Number.isFinite(temperature)) throw new Error("invalid_input");
    if (temperature < SETPOINT_MIN || temperature > SETPOINT_MAX) throw new Error("setpoint_out_of_range");
    return { domain, service, data: { entity_id: entityId, temperature } };
  }
  return { domain, service, data: { entity_id: entityId } };
}

// ---------------------------------------------------------------- Home Assistant states (short cache)

export interface HaState { entity_id: string; state: string; attributes?: Record<string, any>; last_updated?: string; last_changed?: string }
let statesCache: { at: number; map: Map<string, HaState> } | null = null;
const STATES_TTL_MS = 2000;
export function clearHomeCaches() { statesCache = null; historyCache.clear(); }

export async function fetchStates(): Promise<Map<string, HaState>> {
  if (!homeAssistantAvailable()) throw new Error("home_assistant_unavailable"); // never serve cached values once the integration is off
  if (statesCache && Date.now() - statesCache.at < STATES_TTL_MS) return statesCache.map;
  const raw = await ha<unknown>("GET", "/api/states");
  if (!Array.isArray(raw)) throw new Error("home_assistant_bad_response");
  const map = new Map<string, HaState>();
  for (const s of raw) if (s && typeof s.entity_id === "string") map.set(s.entity_id, { ...s, state: String(s.state ?? "") });
  statesCache = { at: Date.now(), map };
  return map;
}

// ---------------------------------------------------------------- configured entities (allowlist)

export interface HomeEntityRow { entityId: string; label: string; room: string; commandable: boolean; kind: Kind }
export function listEntities(householdId: string): HomeEntityRow[] {
  return (db.prepare("SELECT entity_id, label, room, commandable, kind FROM home_entities WHERE household_id = ? ORDER BY position, rowid").all(householdId) as any[])
    .map((r) => ({ entityId: r.entity_id, label: r.label, room: r.room, commandable: !!r.commandable, kind: r.kind }));
}
export function getEntity(householdId: string, entityId: string): HomeEntityRow | undefined {
  return listEntities(householdId).find((e) => e.entityId === entityId);
}

/** Validates and normalises a selection; commandable only makes sense for commandable domains. */
export function normalizeSelection(items: { entityId: string; label: string; room?: string; commandable?: boolean; kind: string }[]): HomeEntityRow[] {
  const seen = new Set<string>();
  return items.map((i) => {
    const kind = i.kind as Kind;
    if (!ENTITY_ID_RE.test(i.entityId) || !(KINDS as readonly string[]).includes(kind) || !kindMatchesDomain(kind, i.entityId) || seen.has(i.entityId)) throw new Error("invalid_input");
    seen.add(i.entityId);
    const commandable = !!i.commandable;
    if (commandable && !isCommandableDomain(domainOf(i.entityId))) throw new Error("not_commandable");
    return { entityId: i.entityId, label: i.label.trim() || i.entityId, room: (i.room ?? "").trim(), commandable, kind };
  });
}

export function replaceEntities(householdId: string, rows: HomeEntityRow[]): void {
  db.transaction(() => {
    db.prepare("DELETE FROM home_entities WHERE household_id = ?").run(householdId);
    const ins = db.prepare("INSERT INTO home_entities (household_id, entity_id, label, room, commandable, kind, position) VALUES (?, ?, ?, ?, ?, ?, ?)");
    rows.forEach((r, i) => ins.run(householdId, r.entityId, r.label, r.room, r.commandable ? 1 : 0, r.kind, i));
    const keep = new Set(rows.map((r) => r.entityId));
    // anything that referenced a de-selected entity goes with it (no dangling rules, no stale energy sensor)
    for (const rule of db.prepare("SELECT id, entity_id FROM home_alert_rules WHERE household_id = ?").all(householdId) as any[])
      if (!keep.has(rule.entity_id)) db.prepare("DELETE FROM home_alert_rules WHERE id = ?").run(rule.id);
    const s = db.prepare("SELECT power_entity, energy_entity FROM home_settings WHERE household_id = ?").get(householdId) as any;
    if (s) {
      if (s.power_entity && !keep.has(s.power_entity)) db.prepare("UPDATE home_settings SET power_entity = NULL WHERE household_id = ?").run(householdId);
      if (s.energy_entity && !keep.has(s.energy_entity)) db.prepare("UPDATE home_settings SET energy_entity = NULL WHERE household_id = ?").run(householdId);
    }
  })();
}

// ---------------------------------------------------------------- discovery (what could be selected)

const ROOMS = ["salle de bain", "salle de bains", "salon", "séjour", "chambre", "cuisine", "bureau", "garage", "entrée", "couloir", "buanderie", "cave", "jardin", "terrasse", "grenier", "living room", "bedroom", "kitchen", "office", "bathroom", "hallway", "garden"];
/** Suggestion only (the user edits it): home Assistant's REST states carry no area, so look at the area attribute then at the name. */
export function guessRoom(friendlyName: string, area?: unknown): string {
  if (typeof area === "string" && area.trim()) return area.trim();
  const n = friendlyName.toLowerCase();
  const hit = ROOMS.find((r) => n.includes(r));
  return hit ? hit.charAt(0).toUpperCase() + hit.slice(1) : "";
}

export function suggestKind(entityId: string, attrs: Record<string, any> = {}): Kind | null {
  const d = domainOf(entityId);
  if (d === "sensor") {
    const dc = String(attrs.device_class ?? "");
    if (dc === "temperature" || dc === "humidity" || dc === "power" || dc === "energy") return dc;
    const u = String(attrs.unit_of_measurement ?? "");
    if (u === "°C" || u === "°F") return "temperature";
    if (u === "%" && dc === "") return null;
    if (["W", "kW"].includes(u)) return "power";
    if (["kWh", "Wh", "MWh"].includes(u)) return "energy";
    return null;
  }
  if (d === "climate" || d === "light" || d === "cover" || d === "scene") return d;
  if (d === "switch" || d === "input_boolean") return "switch";
  return null;
}

export interface Discovered { entityId: string; name: string; domain: string; kind: Kind; room: string; state: string; unit: string; commandable: boolean }
export async function discover(): Promise<Discovered[]> {
  const states = await fetchStates();
  const out: Discovered[] = [];
  for (const s of states.values()) {
    const kind = suggestKind(s.entity_id, s.attributes);
    if (!kind) continue;
    const name = String(s.attributes?.friendly_name ?? s.entity_id);
    out.push({ entityId: s.entity_id, name, domain: domainOf(s.entity_id), kind, room: guessRoom(name, s.attributes?.area), state: s.state, unit: String(s.attributes?.unit_of_measurement ?? ""), commandable: isCommandableDomain(domainOf(s.entity_id)) });
  }
  return out.sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name, "fr")).slice(0, 600);
}

// ---------------------------------------------------------------- dashboard

export type EntityStatus = "ok" | "unavailable" | "stale" | "missing";
export const STALE_MS = 12 * 3600_000;
export interface DashEntity {
  entityId: string; label: string; room: string; kind: Kind; commandable: boolean;
  status: EntityStatus; state: string | null; value: number | null; unit: string; lastUpdated: string | null;
  target: number | null; current: number | null; hvacMode: string | null; position: number | null; minTemp: number; maxTemp: number;
}
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null);

/** Honest status: a missing entity, an unavailable/unknown one or a silent sensor is never shown as a value. */
export function classifyState(kind: Kind, s: HaState | undefined, now: number): EntityStatus {
  if (!s) return "missing";
  if (s.state === "unavailable" || s.state === "unknown" || s.state === "") return "unavailable";
  if ((SENSOR_KINDS as readonly string[]).includes(kind)) {
    const t = Date.parse(s.last_updated ?? s.last_changed ?? "");
    if (Number.isFinite(t) && now - t > STALE_MS) return "stale";
    if (num(s.state) === null) return "unavailable";
  }
  return "ok";
}

export function toDashEntity(e: HomeEntityRow, s: HaState | undefined, now: number): DashEntity {
  const status = classifyState(e.kind, s, now);
  const shown = status === "ok" || status === "stale";
  const a = s?.attributes ?? {};
  const isSensor = (SENSOR_KINDS as readonly string[]).includes(e.kind);
  return {
    ...e, status,
    state: shown && s ? s.state : null,
    value: shown && isSensor && s ? num(s.state) : null,
    unit: String(a.unit_of_measurement ?? ""),
    lastUpdated: s?.last_updated ?? s?.last_changed ?? null,
    target: e.kind === "climate" && shown ? num(a.temperature) : null,
    current: e.kind === "climate" && shown ? num(a.current_temperature) : null,
    hvacMode: e.kind === "climate" && shown && typeof s?.state === "string" ? s.state : null,
    position: e.kind === "cover" && shown ? num(a.current_position) : null,
    minTemp: Math.max(SETPOINT_MIN, num(a.min_temp) ?? SETPOINT_MIN),
    maxTemp: Math.min(SETPOINT_MAX, num(a.max_temp) ?? SETPOINT_MAX),
  };
}

export async function dashboard(householdId: string) {
  const states = await fetchStates();
  const now = Date.now();
  const entities = listEntities(householdId).map((e) => toDashEntity(e, states.get(e.entityId), now));
  const rooms = new Map<string, DashEntity[]>();
  for (const e of entities) { const k = e.room || "Autres"; rooms.set(k, [...(rooms.get(k) ?? []), e]); }
  const ordered = [...rooms.entries()].sort(([a], [b]) => (a === "Autres" ? 1 : b === "Autres" ? -1 : a.localeCompare(b, "fr")));
  return { fetchedAt: new Date(now).toISOString(), rooms: ordered.map(([room, list]) => ({ room, entities: list })), alerts: breachesFor(householdId, states) };
}

export async function runCommand(call: ServiceCall): Promise<void> {
  await ha("POST", `/api/services/${call.domain}/${call.service}`, call.data);
  statesCache = null;
}

// ---------------------------------------------------------------- alerts

export interface AlertRule { id: string; entityId: string; op: "lt" | "gt"; threshold: number; enabled: boolean }
export interface Breach { ruleId: string; entityId: string; label: string; op: "lt" | "gt"; threshold: number; value: number; unit: string }

export function listRules(householdId: string): AlertRule[] {
  return (db.prepare("SELECT id, entity_id, op, threshold, enabled FROM home_alert_rules WHERE household_id = ? ORDER BY created_at, rowid").all(householdId) as any[])
    .map((r) => ({ id: r.id, entityId: r.entity_id, op: r.op, threshold: r.threshold, enabled: !!r.enabled }));
}
export function addRule(householdId: string, entityId: string, op: "lt" | "gt", threshold: number): string {
  const e = getEntity(householdId, entityId);
  if (!e || !(SENSOR_KINDS as readonly string[]).includes(e.kind)) throw new Error("entity_not_selected");
  const id = randomUUID();
  db.prepare("INSERT INTO home_alert_rules (id, household_id, entity_id, op, threshold) VALUES (?, ?, ?, ?, ?)").run(id, householdId, entityId, op, threshold);
  return id;
}
export function setRuleEnabled(householdId: string, id: string, enabled: boolean): boolean {
  return db.prepare("UPDATE home_alert_rules SET enabled = ? WHERE id = ? AND household_id = ?").run(enabled ? 1 : 0, id, householdId).changes > 0;
}
export function deleteRule(householdId: string, id: string): boolean {
  return db.prepare("DELETE FROM home_alert_rules WHERE id = ? AND household_id = ?").run(id, householdId).changes > 0;
}

/** Pure: only enabled rules whose current numeric value crosses the threshold. Unavailable/unknown values are not breaches. */
export function evaluateRules(rules: AlertRule[], labelOf: (entityId: string) => string, states: ReadonlyMap<string, HaState>): Breach[] {
  const out: Breach[] = [];
  for (const r of rules) {
    if (!r.enabled) continue;
    const s = states.get(r.entityId);
    if (!s || s.state === "unavailable" || s.state === "unknown") continue;
    const v = num(s.state);
    if (v === null) continue;
    if (r.op === "lt" ? v < r.threshold : v > r.threshold)
      out.push({ ruleId: r.id, entityId: r.entityId, label: labelOf(r.entityId), op: r.op, threshold: r.threshold, value: v, unit: String(s.attributes?.unit_of_measurement ?? "") });
  }
  return out;
}
function breachesFor(householdId: string, states: ReadonlyMap<string, HaState>): Breach[] {
  const labels = new Map(listEntities(householdId).map((e) => [e.entityId, e.label]));
  return evaluateRules(listRules(householdId), (id) => labels.get(id) ?? id, states);
}
/** Current threshold breaches of a household. Throws home_assistant_unavailable/unreachable when the engine cannot be read. */
export async function evaluateHomeAlerts(householdId: string): Promise<Breach[]> {
  return breachesFor(householdId, await fetchStates());
}

export interface HomeSignal { entityId: string; label: string; value: number | string | null; unit: string }
/** Live values of the household's selected entities (for the automation engine). Async because it reads Home Assistant;
 *  resolves to [] when Home Assistant cannot be read (no invented values); an unavailable entity has value null. */
export async function homeSignals(householdId: string): Promise<HomeSignal[]> {
  let states: Map<string, HaState>;
  try { states = await fetchStates(); } catch { return []; }
  return listEntities(householdId).map((e) => {
    const s = states.get(e.entityId);
    const unit = String(s?.attributes?.unit_of_measurement ?? "");
    if (!s || s.state === "unavailable" || s.state === "unknown") return { entityId: e.entityId, label: e.label, value: null, unit };
    return { entityId: e.entityId, label: e.label, value: (SENSOR_KINDS as readonly string[]).includes(e.kind) ? num(s.state) : s.state, unit };
  });
}

// ---------------------------------------------------------------- energy: settings

export interface Tariff { priceKwh: number | null; offpeak: { priceKwh: number; start: string; end: string } | null }
export interface EnergySettings { powerEntity: string | null; energyEntity: string | null; tariff: Tariff }
export const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export function getSettings(householdId: string): EnergySettings {
  const r = db.prepare("SELECT * FROM home_settings WHERE household_id = ?").get(householdId) as any;
  if (!r) return { powerEntity: null, energyEntity: null, tariff: { priceKwh: null, offpeak: null } };
  const offpeak = r.offpeak_price_kwh != null && r.offpeak_start && r.offpeak_end ? { priceKwh: r.offpeak_price_kwh, start: r.offpeak_start, end: r.offpeak_end } : null;
  return { powerEntity: r.power_entity, energyEntity: r.energy_entity, tariff: { priceKwh: r.price_kwh, offpeak } };
}
export function saveSettings(householdId: string, s: EnergySettings): void {
  const sel = (id: string | null, kind: Kind) => {
    if (id === null) return;
    const e = getEntity(householdId, id);
    if (!e || e.kind !== kind) throw new Error("entity_not_selected");
  };
  sel(s.powerEntity, "power"); sel(s.energyEntity, "energy");
  const o = s.tariff.offpeak;
  if (o && (!HHMM.test(o.start) || !HHMM.test(o.end) || o.start === o.end || !(o.priceKwh >= 0 && o.priceKwh <= 10))) throw new Error("invalid_input");
  if (s.tariff.priceKwh !== null && !(s.tariff.priceKwh >= 0 && s.tariff.priceKwh <= 10)) throw new Error("invalid_input");
  db.prepare(`INSERT INTO home_settings (household_id, power_entity, energy_entity, price_kwh, offpeak_price_kwh, offpeak_start, offpeak_end, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
    ON CONFLICT(household_id) DO UPDATE SET power_entity = excluded.power_entity, energy_entity = excluded.energy_entity, price_kwh = excluded.price_kwh,
      offpeak_price_kwh = excluded.offpeak_price_kwh, offpeak_start = excluded.offpeak_start, offpeak_end = excluded.offpeak_end, updated_at = excluded.updated_at`)
    .run(householdId, s.powerEntity, s.energyEntity, s.tariff.priceKwh, o?.priceKwh ?? null, o?.start ?? null, o?.end ?? null);
}

// ---------------------------------------------------------------- energy: pure maths

export interface HistPoint { t: number; v: number | null }
export interface Inc { t0: number; t1: number; kwh: number }
const HOUR = 3600_000, DAY = 24 * HOUR, SLICE = 30 * 60_000;

/** Home Assistant history (minimal_response) -> sorted points. Non numeric states (unavailable/unknown) become v = null. Defensive on any shape. */
export function parseHistory(raw: unknown): HistPoint[] {
  const series = Array.isArray(raw) && Array.isArray(raw[0]) ? (raw[0] as any[]) : [];
  const pts: HistPoint[] = [];
  for (const p of series) {
    const t = Date.parse(String(p?.last_changed ?? p?.last_updated ?? ""));
    if (!Number.isFinite(t)) continue;
    pts.push({ t, v: num(p?.state) });
  }
  return pts.sort((a, b) => a.t - b.t);
}

/**
 * Consumption increments (kWh) over [from, to].
 *  - "energy": a total_increasing counter. Increase = consumption; a clear drop (below 90 % of the previous value)
 *    is a counter reset, the new reading counts as consumption since the reset; a small drop is sensor noise
 *    and ignored (same tolerance idea as Home Assistant). Unavailable readings are skipped, the next valid one
 *    closes the gap. An increment is spread uniformly over the time between the two readings.
 *  - "power": watts are integrated as a step function (a value holds until the next reading, the last one until
 *    `to`); unavailable readings contribute 0.
 *  Values must already be in kWh (energy) or W (power).
 */
export function energyIncrements(points: HistPoint[], source: "energy" | "power", from: number, to: number): Inc[] {
  const pts = [...points].filter((p) => p.t <= to).sort((a, b) => a.t - b.t);
  const out: Inc[] = [];
  if (source === "power") {
    pts.forEach((p, i) => {
      const start = Math.max(p.t, from);
      const end = Math.min(pts[i + 1]?.t ?? to, to);
      if (p.v === null || end <= start) return;
      out.push({ t0: start, t1: end, kwh: (Math.max(0, p.v) / 1000) * ((end - start) / HOUR) });
    });
    return out;
  }
  let prev: { t: number; v: number } | null = null;
  for (const p of pts) {
    if (p.v === null) continue;
    if (!prev) { prev = { t: p.t, v: p.v }; continue; }
    let inc: number;
    if (p.v >= prev.v) inc = p.v - prev.v;
    else if (p.v >= prev.v * 0.9) continue; // noise: keep the reference, avoid counting the recovery twice
    else inc = p.v; // reset
    const span = p.t - prev.t;
    if (span <= 0) { if (p.t >= from && p.t <= to) out.push({ t0: p.t, t1: p.t, kwh: inc }); }
    else {
      const overlap = Math.min(p.t, to) - Math.max(prev.t, from);
      if (overlap > 0) out.push({ t0: Math.max(prev.t, from), t1: Math.min(p.t, to), kwh: (inc * overlap) / span });
    }
    prev = { t: p.t, v: p.v };
  }
  return out;
}

/** Cuts increments on clock-aligned 30 minute slices (proportionally) so day boundaries and tariff windows are respected. */
export function toSlices(incs: Inc[]): { t: number; kwh: number }[] {
  const out: { t: number; kwh: number }[] = [];
  for (const i of incs) {
    const span = i.t1 - i.t0;
    if (span <= 0) { out.push({ t: i.t0, kwh: i.kwh }); continue; }
    let cur = i.t0;
    while (cur < i.t1) {
      const next = Math.min(i.t1, (Math.floor(cur / SLICE) + 1) * SLICE);
      out.push({ t: (cur + next) / 2, kwh: (i.kwh * (next - cur)) / span });
      cur = next;
    }
  }
  return out;
}

/** Price (EUR/kWh) at an instant, local time; an off-peak window may cross midnight. null when no price is configured. */
export function priceAt(tariff: Tariff, t: number): number | null {
  if (tariff.priceKwh === null) return null;
  const o = tariff.offpeak;
  if (!o) return tariff.priceKwh;
  const d = new Date(t);
  const m = d.getHours() * 60 + d.getMinutes();
  const mm = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
  const [a, b] = [mm(o.start), mm(o.end)];
  const inside = a < b ? m >= a && m < b : m >= a || m < b;
  return inside ? o.priceKwh : tariff.priceKwh;
}

export const startOfDay = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
export const startOfMonth = (t: number) => { const d = new Date(t); d.setDate(1); d.setHours(0, 0, 0, 0); return d.getTime(); };
export const dayKey = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

export interface Amount { kwh: number; cost: number | null }
export interface EnergyReport {
  today: Amount; month: Amount; last30: Amount;
  daily: { date: string; kwh: number | null; cost: number | null }[];
  dataSince: string | null;
}
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Pure: points (already in kWh / W) -> today / month / last 30 days consumption, cost and a 30 day daily series. */
export function buildEnergyReport(points: HistPoint[], source: "energy" | "power", tariff: Tariff, now: number): EnergyReport {
  const monthStart = startOfMonth(now), dayStart = startOfDay(now), d30 = now - 30 * DAY;
  const from = Math.min(monthStart, d30);
  const slices = toSlices(energyIncrements(points, source, from, now));
  const priced = tariff.priceKwh !== null;
  const acc = { today: [0, 0], month: [0, 0], last30: [0, 0] };
  const perDay = new Map<string, [number, number]>();
  for (const s of slices) {
    const cost = s.kwh * (priceAt(tariff, s.t) ?? 0);
    if (s.t >= dayStart) { acc.today[0] += s.kwh; acc.today[1] += cost; }
    if (s.t >= monthStart) { acc.month[0] += s.kwh; acc.month[1] += cost; }
    if (s.t >= d30) { acc.last30[0] += s.kwh; acc.last30[1] += cost; }
    const k = dayKey(s.t); const cur = perDay.get(k) ?? [0, 0]; cur[0] += s.kwh; cur[1] += cost; perDay.set(k, cur);
  }
  const amt = ([k, c]: number[]): Amount => ({ kwh: r3(k), cost: priced ? r2(c) : null });
  const firstValid = points.find((p) => p.v !== null)?.t ?? null;
  const dataSince = firstValid;
  const sinceKey = dataSince === null ? null : dayKey(dataSince);
  const daily: EnergyReport["daily"] = [];
  for (let i = 29; i >= 0; i--) {
    const d = new Date(now); d.setDate(d.getDate() - i);
    const k = dayKey(d.getTime());
    const v = perDay.get(k);
    if (sinceKey === null || k < sinceKey) daily.push({ date: k, kwh: null, cost: null }); // no data yet, never a fake zero
    else daily.push({ date: k, kwh: r3(v?.[0] ?? 0), cost: priced ? r2(v?.[1] ?? 0) : null });
  }
  return { today: amt(acc.today), month: amt(acc.month), last30: amt(acc.last30), daily, dataSince: dataSince === null ? null : new Date(dataSince).toISOString() };
}

// ---------------------------------------------------------------- energy: live

const historyCache = new Map<string, { at: number; points: HistPoint[] }>();
const HISTORY_TTL_MS = 60_000;
async function history(entityId: string, from: number, to: number): Promise<HistPoint[]> {
  const key = `${entityId}:${Math.floor(from / HOUR)}`;
  const hit = historyCache.get(key);
  if (hit && Date.now() - hit.at < HISTORY_TTL_MS) return hit.points;
  const path = `/api/history/period/${new Date(from).toISOString()}?filter_entity_id=${encodeURIComponent(entityId)}&end_time=${encodeURIComponent(new Date(to).toISOString())}&minimal_response&significant_changes_only`;
  const points = parseHistory(await ha<unknown>("GET", path, undefined, 20_000));
  historyCache.set(key, { at: Date.now(), points });
  return points;
}
const ENERGY_FACTOR: Record<string, number> = { kWh: 1, Wh: 0.001, MWh: 1000 };
const POWER_FACTOR: Record<string, number> = { W: 1, kW: 1000 };

export async function energyReport(householdId: string, now = Date.now()) {
  const settings = getSettings(householdId);
  const source = settings.energyEntity ? "energy" : settings.powerEntity ? "power" : null;
  if (!source) return { configured: false as const, settings };
  const entityId = (source === "energy" ? settings.energyEntity : settings.powerEntity)!;
  const states = await fetchStates();
  const unit = String(states.get(entityId)?.attributes?.unit_of_measurement ?? (source === "energy" ? "kWh" : "W"));
  const factor = (source === "energy" ? ENERGY_FACTOR : POWER_FACTOR)[unit];
  if (factor === undefined) return { configured: true as const, settings, source, entityId, error: "unsupported_unit" as const, unit };
  const from = Math.min(startOfMonth(now), now - 30 * DAY);
  const points = (await history(entityId, from, now)).map((p) => ({ t: p.t, v: p.v === null ? null : p.v * factor }));
  const report = buildEnergyReport(points, source, settings.tariff, now);
  const pw = settings.powerEntity ? states.get(settings.powerEntity) : undefined;
  const pf = POWER_FACTOR[String(pw?.attributes?.unit_of_measurement ?? "W")] ?? 1;
  const live = pw && pw.state !== "unavailable" && pw.state !== "unknown" ? num(pw.state) : null;
  return { configured: true as const, settings, source, entityId, unit, ...report, currentPowerW: live === null ? null : Math.round(live * pf) };
}
