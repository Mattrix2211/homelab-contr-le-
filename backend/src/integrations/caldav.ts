// CalDAV client (tsdav, MIT) + iCalendar parsing (ical.js, MPL-2.0). READ ONLY: events are fetched and
// expanded, never written. Qualified against the simulator only (scripts/demo/fake-caldav.mjs); Apple iCloud
// (caldav.icloud.com, app-specific password) has not been tested.
import { createDAVClient, type DAVCalendar } from "tsdav";
import ICAL from "ical.js";

export interface CalCredentials { serverUrl: string; username: string; password: string }
export interface RemoteCalendar { url: string; displayName: string; color: string | null }
export interface RemoteEvent { uid: string; title: string; start: string; end: string | null; allDay: boolean; location: string | null }

export function validateServerUrl(raw: string): string | null {
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" && u.protocol !== "http:") return "invalid_url_scheme";
    if (u.username || u.password) return "url_must_not_contain_credentials";
    if (/^169\.254\./.test(u.hostname)) return "forbidden_host"; // cloud metadata endpoints
    return null;
  } catch {
    return "invalid_url";
  }
}

const withTimeout = <T>(p: Promise<T>, ms = 20_000): Promise<T> =>
  Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error("caldav_timeout")), ms).unref())]);

// tsdav reports a rejected password as a generic discovery failure; probe first so the user gets a precise error.
async function probeAuth(c: CalCredentials) {
  let res: Response;
  try {
    res = await fetch(c.serverUrl, { method: "PROPFIND", headers: { authorization: `Basic ${Buffer.from(`${c.username}:${c.password}`).toString("base64")}`, depth: "0", "content-type": "application/xml" }, body: '<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/></d:prop></d:propfind>', signal: AbortSignal.timeout(15_000) });
  } catch {
    throw new Error("caldav_connect_failed");
  }
  if (res.status === 401 || res.status === 403) throw new Error("caldav_unauthorized");
}

async function client(c: CalCredentials) {
  await probeAuth(c);
  try {
    return await withTimeout(createDAVClient({ serverUrl: c.serverUrl, credentials: { username: c.username, password: c.password }, authMethod: "Basic", defaultAccountType: "caldav" }));
  } catch (e) {
    const m = e instanceof Error ? e.message : "";
    throw new Error(/401|unauthor/i.test(m) ? "caldav_unauthorized" : m === "caldav_timeout" ? m : "caldav_connect_failed");
  }
}

export async function listRemoteCalendars(c: CalCredentials): Promise<{ calendars: RemoteCalendar[]; handles: DAVCalendar[] }> {
  const cl = await client(c);
  const cals = await withTimeout(cl.fetchCalendars());
  const handles = cals.filter((x) => !x.components || x.components.includes("VEVENT"));
  return { handles, calendars: handles.map((x) => ({ url: x.url, displayName: String(x.displayName ?? "Calendrier"), color: (x as any).calendarColor ?? null })) };
}

const MAX_EVENTS = 500;

export function parseEvents(ics: string, from: Date, to: Date): RemoteEvent[] {
  const out: RemoteEvent[] = [];
  let comp: ICAL.Component;
  try { comp = new ICAL.Component(ICAL.parse(ics)); } catch { return out; }
  for (const v of comp.getAllSubcomponents("vevent")) {
    const ev = new ICAL.Event(v);
    if (!ev.startDate) continue;
    const allDay = ev.startDate.isDate;
    const dur = ev.duration;
    const push = (start: Date) => {
      const end = new Date(start.getTime() + dur.toSeconds() * 1000);
      if (end < from && start < from) return;
      if (start > to) return;
      out.push({ uid: ev.uid, title: ev.summary || "(sans titre)", start: allDay ? start.toISOString().slice(0, 10) : start.toISOString(), end: allDay ? end.toISOString().slice(0, 10) : end.toISOString(), allDay, location: ev.location || null });
    };
    if (ev.isRecurring()) {
      const it = ev.iterator();
      let n = 0, next: ICAL.Time | null;
      while ((next = it.next()) && n++ < 2000) {
        const s = next.toJSDate();
        if (s > to) break;
        push(s);
        if (out.length >= MAX_EVENTS) break;
      }
    } else push(ev.startDate.toJSDate());
  }
  return out;
}

export async function fetchEvents(c: CalCredentials, calendarUrl: string, from: Date, to: Date): Promise<RemoteEvent[]> {
  const cl = await client(c);
  const { handles } = await listRemoteCalendarsWith(cl);
  const cal = handles.find((h) => h.url === calendarUrl);
  if (!cal) throw new Error("caldav_calendar_not_found");
  const objects = await withTimeout(cl.fetchCalendarObjects({ calendar: cal, timeRange: { start: from.toISOString(), end: to.toISOString() } }), 30_000);
  const events = objects.flatMap((o) => (typeof o.data === "string" ? parseEvents(o.data, from, to) : []));
  return events.sort((a, b) => a.start.localeCompare(b.start)).slice(0, MAX_EVENTS);
}

async function listRemoteCalendarsWith(cl: Awaited<ReturnType<typeof client>>) {
  const handles = (await withTimeout(cl.fetchCalendars())).filter((x) => !x.components || x.components.includes("VEVENT"));
  return { handles };
}
