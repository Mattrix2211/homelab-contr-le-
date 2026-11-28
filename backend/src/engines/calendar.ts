// Calendar accounts (per space), event cache and the UNIFIED AGENDA: tasks, project milestones, CalDAV events,
// finance schedules and any other module that registers an agenda source. Read-only with respect to CalDAV.
import { randomUUID } from "node:crypto";
import { db } from "../db/client.js";
import { decryptSecret, encryptSecret } from "../secrets/vault.js";
import { fetchEvents, listRemoteCalendars, validateServerUrl, type CalCredentials } from "../integrations/caldav.js";
import { canAccessSpace } from "./households.js";
import { financeEngine } from "./finance/pool.js";

export interface AgendaItem {
  id: string;
  source: "task" | "milestone" | "event" | "finance" | "asset" | "meal" | "other";
  title: string;
  start: string; // YYYY-MM-DD (all-day) or ISO datetime
  end: string | null;
  allDay: boolean;
  color?: string | null;
  calendar?: string | null;
  /** stable id of the CalDAV calendar the event comes from (filters, colours) */
  calendarKey?: string | null;
  location?: string | null;
  done?: boolean;
  ref?: Record<string, string>;
}

// Other modules plug in here (vehicles/pets/property register their due dates).
type Source = (ctx: { spaceId: string; userId: string; from: string; to: string }) => Promise<AgendaItem[]> | AgendaItem[];
const sources = new Map<string, Source>();
export function registerAgendaSource(name: string, fn: Source) { sources.set(name, fn); }

interface AccountRow { id: string; space_id: string; name: string; server_url: string; username: string; secret: string; last_sync_at: string | null; last_error: string | null }
const creds = (a: AccountRow): CalCredentials => ({ serverUrl: a.server_url, username: a.username, password: decryptSecret(a.secret) });

export function listAccounts(spaceId: string) {
  const rows = db.prepare("SELECT * FROM calendar_accounts WHERE space_id = ? ORDER BY created_at").all(spaceId) as AccountRow[];
  return rows.map((a) => ({
    id: a.id, name: a.name, serverUrl: a.server_url, username: a.username, lastSyncAt: a.last_sync_at, lastError: a.last_error, // the password is never returned
    calendars: db.prepare("SELECT calendar_url AS url, display_name AS name, color, enabled FROM calendar_selection WHERE account_id = ? ORDER BY display_name").all(a.id).map((c: any) => ({ ...c, enabled: !!c.enabled })),
  }));
}

export async function addAccount(spaceId: string, userId: string, i: { name: string; serverUrl: string; username: string; password: string }) {
  const bad = validateServerUrl(i.serverUrl);
  if (bad) throw new Error(bad);
  // Validate against the server BEFORE storing anything: a wrong password must not leave a half-configured account.
  const { calendars } = await listRemoteCalendars({ serverUrl: i.serverUrl, username: i.username, password: i.password });
  const id = randomUUID();
  db.transaction(() => {
    db.prepare("INSERT INTO calendar_accounts (id, space_id, name, server_url, username, secret, created_by, last_sync_at) VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))")
      .run(id, spaceId, i.name, i.serverUrl, i.username, encryptSecret(i.password), userId);
    for (const c of calendars) db.prepare("INSERT INTO calendar_selection (account_id, calendar_url, display_name, color, enabled) VALUES (?, ?, ?, ?, 1)").run(id, c.url, c.displayName, c.color);
  })();
  return { id, calendars: calendars.length };
}

export function accountInSpace(spaceId: string, id: string): AccountRow | undefined {
  return db.prepare("SELECT * FROM calendar_accounts WHERE id = ? AND space_id = ?").get(id, spaceId) as AccountRow | undefined;
}

export async function refreshCalendars(a: AccountRow) {
  try {
    const { calendars } = await listRemoteCalendars(creds(a));
    const known = new Map((db.prepare("SELECT calendar_url, enabled FROM calendar_selection WHERE account_id = ?").all(a.id) as any[]).map((r) => [r.calendar_url, r.enabled]));
    db.transaction(() => {
      for (const c of calendars) db.prepare("INSERT INTO calendar_selection (account_id, calendar_url, display_name, color, enabled) VALUES (?, ?, ?, ?, ?) ON CONFLICT(account_id, calendar_url) DO UPDATE SET display_name = excluded.display_name, color = excluded.color")
        .run(a.id, c.url, c.displayName, c.color, known.has(c.url) ? known.get(c.url) : 1);
      db.prepare("UPDATE calendar_accounts SET last_sync_at = datetime('now'), last_error = NULL WHERE id = ?").run(a.id);
    })();
    return { ok: true, calendars: calendars.length };
  } catch (e) {
    const message = e instanceof Error ? e.message : "caldav_error";
    db.prepare("UPDATE calendar_accounts SET last_error = ? WHERE id = ?").run(message, a.id);
    return { ok: false, error: message };
  }
}

export function setEnabled(accountId: string, urls: string[]) {
  db.transaction(() => {
    db.prepare("UPDATE calendar_selection SET enabled = 0 WHERE account_id = ?").run(accountId);
    for (const u of urls) db.prepare("UPDATE calendar_selection SET enabled = 1 WHERE account_id = ? AND calendar_url = ?").run(accountId, u);
  })();
}

export function setColors(accountId: string, colors: Record<string, string>) {
  db.transaction(() => {
    for (const [url, color] of Object.entries(colors)) db.prepare("UPDATE calendar_selection SET color = ? WHERE account_id = ? AND calendar_url = ?").run(color, accountId, url);
  })();
}

export function removeAccount(spaceId: string, id: string): boolean {
  return db.prepare("DELETE FROM calendar_accounts WHERE id = ? AND space_id = ?").run(id, spaceId).changes > 0;
}

const cache = new Map<string, { at: number; events: any[] }>();
const TTL = 5 * 60_000;
export function clearCalendarCache() { cache.clear(); }

async function eventsFor(a: AccountRow, url: string, from: Date, to: Date) {
  const key = `${a.id}|${url}|${from.toISOString().slice(0, 10)}|${to.toISOString().slice(0, 10)}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.events;
  const events = await fetchEvents(creds(a), url, from, to);
  cache.set(key, { at: Date.now(), events });
  return events;
}

export async function agenda(spaceId: string, userId: string, from: string, to: string): Promise<{ items: AgendaItem[]; errors: { source: string; error: string }[] }> {
  const items: AgendaItem[] = [];
  const errors: { source: string; error: string }[] = [];
  const f = new Date(from + "T00:00:00Z"), t = new Date(to + "T23:59:59Z");

  for (const r of db.prepare("SELECT id, title, due_date, done_at, project_id FROM org_tasks WHERE space_id = ? AND due_date BETWEEN ? AND ?").all(spaceId, from, to) as any[]) {
    items.push({ id: `task:${r.id}`, source: "task", title: r.title, start: r.due_date, end: null, allDay: true, done: !!r.done_at, ref: { taskId: r.id } });
  }
  for (const r of db.prepare("SELECT m.id, m.title, m.due_date, m.done_at, p.name AS project FROM org_milestones m JOIN org_projects p ON p.id = m.project_id WHERE p.space_id = ? AND m.due_date BETWEEN ? AND ?").all(spaceId, from, to) as any[]) {
    items.push({ id: `milestone:${r.id}`, source: "milestone", title: `${r.title} · ${r.project}`, start: r.due_date, end: null, allDay: true, done: !!r.done_at });
  }
  // CalDAV events of the calendars enabled for THIS space only
  for (const a of db.prepare("SELECT * FROM calendar_accounts WHERE space_id = ?").all(spaceId) as AccountRow[]) {
    const cals = db.prepare("SELECT calendar_url, display_name, color FROM calendar_selection WHERE account_id = ? AND enabled = 1").all(a.id) as any[];
    for (const c of cals) {
      try {
        for (const e of await eventsFor(a, c.calendar_url, f, t)) items.push({ id: `event:${a.id}:${e.uid}:${e.start}`, source: "event", title: e.title, start: e.start, end: e.end, allDay: e.allDay, color: c.color, calendar: `${a.name} · ${c.display_name}`, calendarKey: `${a.id}|${c.calendar_url}`, location: e.location });
        db.prepare("UPDATE calendar_accounts SET last_error = NULL WHERE id = ?").run(a.id);
      } catch (e) {
        const message = e instanceof Error ? e.message : "caldav_error";
        db.prepare("UPDATE calendar_accounts SET last_error = ? WHERE id = ?").run(message, a.id);
        errors.push({ source: `${a.name} · ${c.display_name}`, error: message });
      }
    }
  }
  // Finance schedules (subscriptions, rent, salary…) only if the caller may read finance in this space
  if (canAccessSpace(userId, spaceId, "finance", "read")) {
    try {
      const fc = await financeEngine().call<any>(spaceId, "forecast", { months: 3 });
      for (const u of fc.upcoming ?? []) if (u.date >= from && u.date <= to) items.push({ id: `finance:${u.date}:${u.name}`, source: "finance", title: `${u.name} · ${(u.amount / 100).toFixed(2).replace(".", ",")} €`, start: u.date, end: null, allDay: true });
    } catch { /* finance engine unavailable: the agenda still works */ }
  }
  for (const [name, fn] of sources) {
    try { items.push(...(await fn({ spaceId, userId, from, to }))); } catch (e) { errors.push({ source: name, error: e instanceof Error ? e.message : "error" }); }
  }
  items.sort((a, b) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title, "fr"));
  return { items, errors };
}
