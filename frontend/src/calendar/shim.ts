// Decouples Calendar Card Pro from Home Assistant: a minimal `hass` object whose calendar REST endpoint
// (`calendars/<entity>?start=&end=`) is served from Master Dashboard's OWN agenda API. Permissions, spaces,
// recurrence expansion and module filtering stay server-side: the component only ever sees what the API returned.
import type { AgendaItem } from "../api/calendar";

export interface CalEntity { entityId: string; name: string; color: string; sourceKey: string }
export interface HaEvent { summary: string; start: { date?: string; dateTime?: string }; end: { date?: string; dateTime?: string }; description?: string; location?: string; uid: string }

export const SOURCE_LABEL: Record<string, string> = {
  task: "Tâches", milestone: "Jalons de projet", finance: "Échéances financières", asset: "Véhicules, animaux, biens", meal: "Repas", other: "Autres",
};
const SOURCE_DEFAULT_COLOR: Record<string, string> = {
  task: "#f5a524", milestone: "#22c55e", finance: "#ef4444", asset: "#a78bfa", meal: "#f472b6", other: "#9ca3af",
};
export const defaultSourceColor = (s: string) => SOURCE_DEFAULT_COLOR[s] ?? "#9ca3af";

const addDay = (iso: string) => new Date(Date.parse(iso + "T00:00:00Z") + 86400000).toISOString().slice(0, 10);

// An agenda item as a Home Assistant calendar event. All-day ends are EXCLUSIVE (iCalendar / HA convention);
// timed events keep their absolute instant, so daylight-saving changes are the browser's job, not ours.
export function toHaEvent(i: AgendaItem): HaEvent {
  const base = { summary: i.title, uid: i.id, ...(i.location ? { location: i.location } : {}) };
  if (i.allDay) return { ...base, start: { date: i.start.slice(0, 10) }, end: { date: i.end ? i.end.slice(0, 10) : addDay(i.start.slice(0, 10)) } };
  const end = i.end ?? new Date(Date.parse(i.start) + 3600_000).toISOString();
  return { ...base, start: { dateTime: i.start }, end: { dateTime: end } };
}

export function entityOf(i: AgendaItem, byCalendarKey: Map<string, string>, prefix = "md"): string | null {
  if (i.source === "event") return i.calendarKey ? byCalendarKey.get(i.calendarKey) ?? null : null;
  return `calendar.${prefix}_${i.source}`;
}

export interface ShimOptions {
  entities: (CalEntity & { calendarKey?: string })[];
  fetchAgenda: (from: string, to: string) => Promise<AgendaItem[]>;
  dark: boolean;
  language?: string;
  timeZone?: string;
  /** scopes entity ids (user + space): the component caches per entity id, so ids must never collide across accounts or spaces */
  prefix?: string;
}

export function createHass(o: ShimOptions) {
  const byKey = new Map(o.entities.filter((e) => e.calendarKey).map((e) => [e.calendarKey!, e.entityId]));
  const memo = new Map<string, Promise<AgendaItem[]>>();
  const states = Object.fromEntries(o.entities.map((e) => [e.entityId, { entity_id: e.entityId, state: "off", attributes: { friendly_name: e.name, supported_features: 0 }, last_changed: "", last_updated: "", context: { id: "", parent_id: null, user_id: null } }]));

  return {
    states,
    language: o.language ?? "fr",
    locale: { language: o.language ?? "fr", time_format: "24", first_weekday: "language" },
    config: { time_zone: o.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone, country: "FR" },
    themes: { darkMode: o.dark },
    user: { id: "master-dashboard", name: "Moi", is_admin: false },
    callService: () => undefined,
    callApi: async (method: string, path: string) => {
      const m = /^calendars\/([^?]+)\?(.*)$/.exec(path);
      if (method.toUpperCase() !== "GET" || !m) throw new Error("not_supported");
      const params = new URLSearchParams(m[2]);
      const from = (params.get("start") ?? "").slice(0, 10);
      let to = (params.get("end") ?? "").slice(0, 10);
      if (!from || !to) throw new Error("invalid_range");
      // our API serves at most 100 days at once
      const max = new Date(Date.parse(from) + 99 * 86400000).toISOString().slice(0, 10);
      if (to > max) to = max;
      const k = `${from}|${to}`;
      if (!memo.has(k)) {
        const p = o.fetchAgenda(from, to);
        memo.set(k, p);
        setTimeout(() => memo.delete(k), 20_000); // one request serves every calendar of the card, then expires
        p.catch(() => memo.delete(k));
      }
      const items = await memo.get(k)!;
      return items.filter((i) => entityOf(i, byKey, o.prefix) === m[1]).map(toHaEvent);
    },
  };
}
