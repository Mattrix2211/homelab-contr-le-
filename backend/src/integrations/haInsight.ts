// Read-only Home Assistant enrichment (area, device, integration of each problem entity) through the template API: POST /api/template only RENDERS a
// template, it changes nothing. The templates are fixed strings; the only interpolated values are integration domain names validated against a strict pattern.
import { ha, homeAssistantAvailable } from "./homeassistant.js";
import type { EntityRow } from "../engines/haEntities.js";

const TPL_PROBLEMS = "{% set ns = namespace(r=[]) %}{% for s in states if s.state in ['unavailable','unknown'] %}{% set d = device_id(s.entity_id) %}{% set ns.r = ns.r + [[s.entity_id, s.state, area_name(s.entity_id) or '', (device_attr(d,'name_by_user') or device_attr(d,'name') or '') if d else '', d or '', s.attributes.restored == true]] %}{% endfor %}{{ ns.r | tojson }}";
// ha() already JSON-parses the body: a template that renders JSON comes back parsed, so serialise it again for the caller
async function render(tpl: string): Promise<string> { const v = await ha<unknown>("POST", "/api/template", { template: tpl }, 20000); return typeof v === "string" ? v : JSON.stringify(v); }
const SAFE = /^[a-z0-9_]{1,60}$/;

export interface HaHealthRaw { total: number; rows: EntityRow[]; integrationOf: Map<string, string> | null; integrationTotals: Map<string, number> | null; enrichment: "complete" | "partial" | "none" }
export async function readHaHealth(): Promise<HaHealthRaw | null> {
  if (!homeAssistantAvailable()) return null;
  const states = (await ha<any[]>("GET", "/api/states", undefined, 15000));
  const total = states.length; let rows: EntityRow[]; let enrichment: HaHealthRaw["enrichment"] = "complete";
  try { rows = (JSON.parse(await render(TPL_PROBLEMS)) as [string, string, string, string, string, boolean][]).map(([entityId, state, area, device, deviceId, restored]) => ({ entityId, state, area, device, deviceId, restored })); }
  catch { enrichment = "none"; rows = states.filter((s) => s.state === "unavailable" || s.state === "unknown").map((s) => ({ entityId: s.entity_id, state: s.state, area: "", device: "", deviceId: "", restored: s.attributes?.restored === true })); }
  let integrationOf: Map<string, string> | null = null, integrationTotals: Map<string, number> | null = null;
  try {
    const cfg = await ha<{ components?: string[] }>("GET", "/api/config");
    const names = (cfg.components ?? []).filter((c) => SAFE.test(c) && !c.includes(".")).slice(0, 400);
    const out = JSON.parse(await render(`{% set ns = namespace(r=[]) %}{% for c in ${JSON.stringify(names)} %}{% set l = integration_entities(c) %}{% if l | length > 0 %}{% set ns.r = ns.r + [[c, l]] %}{% endif %}{% endfor %}{{ ns.r | tojson }}`)) as [string, string[]][];
    integrationOf = new Map(); integrationTotals = new Map();
    for (const [i, list] of out) { integrationTotals.set(i, list.length); for (const id of list) if (!integrationOf.has(id)) integrationOf.set(id, i); }
  } catch { if (enrichment === "complete") enrichment = "partial"; }
  return { total, rows, integrationOf, integrationTotals, enrichment };
}
export const SAFE_NAME = SAFE;

// Zigbee2MQTT through Home Assistant's MQTT integration: no extra service, no second MQTT client, nothing to authenticate beyond the existing HA token.
// Zigbee2MQTT's own frontend serves a WebSocket on /api (not a REST list), so a plain HTTP read of /api/devices is only a best-effort path.
export interface ZigbeeViaHa { bridge: "online" | "offline" | "unknown"; devices: number | null }
export async function zigbeeViaHomeAssistant(): Promise<ZigbeeViaHa | null> {
  if (!homeAssistantAvailable()) return null;
  try {
    const states = await ha<any[]>("GET", "/api/states", undefined, 15000);
    const b = states.find((s) => /^(binary_sensor|sensor)\.zigbee2mqtt_bridge_(connection_state|state)$/.test(s.entity_id));
    const bridge = !b ? "unknown" : b.state === "on" || b.state === "online" ? "online" : b.state === "off" || b.state === "offline" ? "offline" : "unknown";
    let devices: number | null = null;
    try { const n = Number((await render("{% set ns = namespace(n=0) %}{% for d in integration_entities('mqtt') | map('device_id') | reject('none') | unique %}{% if 'zigbee2mqtt_' in (device_attr(d, 'identifiers') | string) %}{% set ns.n = ns.n + 1 %}{% endif %}{% endfor %}{{ ns.n }}")).trim()); devices = Number.isFinite(n) ? n : null; } catch { /* the count stays unknown */ }
    return b || devices ? { bridge, devices } : null;
  } catch { return null; }
}
