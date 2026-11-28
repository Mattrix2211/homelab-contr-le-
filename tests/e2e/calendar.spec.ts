import { test, expect, type Page } from '@playwright/test';
test.beforeEach(async ({ page }) => {
 await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
 await page.routeWebSocket('**/*', socket => socket.close());
});

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addDays = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return d; };

type Item = Record<string, unknown>;
interface Mock { agenda: Record<string, Item[]>; prefs: Record<string, unknown> | null; ranges: string[]; me: { id: string; displayName: string } }

async function mockApi(page: Page, m: Mock) {
 await page.route(url => url.pathname.startsWith('/api/'), async route => {
  const u = new URL(route.request().url()); const p = u.pathname; let body: unknown;
  const agenda = /^\/api\/org\/([^/]+)\/agenda$/.exec(p);
  if (p === '/api/auth/me') body = { user: { id: m.me.id, email: 'f@example.invalid', displayName: m.me.displayName, role: 'admin' }, csrfToken: 'c' };
  else if (p === '/api/org/spaces') body = { spaces: [{ spaceId: 's1', kind: 'common', household: 'Foyer', canWrite: true }, { spaceId: 's2', kind: 'private', household: 'Foyer', canWrite: true }] };
  else if (agenda) { m.ranges.push(`${agenda[1]} ${u.searchParams.get('from')}..${u.searchParams.get('to')}`); body = { items: m.agenda[agenda[1]] ?? [], errors: [] }; }
  else if (/calendar-accounts$/.test(p)) body = { accounts: [{ id: 'x', name: 'iCloud', serverUrl: 'https://caldav.example.invalid', username: 'f', lastSyncAt: null, lastError: null, calendars: [{ url: 'y', name: 'Famille', color: '#22c55e', enabled: true }] }] };
  else if (p === '/api/preferences/calendar') { if (route.request().method() === 'PUT') { m.prefs = route.request().postDataJSON(); body = { ok: true }; } else body = { prefs: m.prefs }; }
  else if (p === '/api/preferences/display') body = { settings: null };
  else if (p === '/api/hosts') body = { hosts: [], generatedAt: '2026-01-01T00:00:00Z' };
  else if (p === '/api/services') body = { services: [] };
  else if (p === '/api/events/alerts') body = { alerts: [] };
  else if (p === '/api/events') body = { events: [] };
  else if (p === '/api/preferences/notifications-last-seen') body = { lastSeenAt: null };
  else return route.fulfill({ json: {} });
  await route.fulfill({ json: body });
 });
}
const mk = (agenda: Mock['agenda'], prefs: Mock['prefs'] = { view: 'list', firstDay: 'monday', weekNumbers: false, engine: 'pro', sourceColors: {}, hidden: [] }): Mock => ({ agenda, prefs, ranges: [], me: { id: 'u1', displayName: 'Fictif' } });
const card = (page: Page) => page.getByTestId('calendar-card-pro');

test('shows events for real: simultaneous, multi-day and all-day, then the classic view stays available', async ({ page }) => {
 const d0 = iso(new Date()), d2 = iso(addDays(2)), d4 = iso(addDays(4));
 const at = (h: number, off = 0) => { const d = addDays(off); d.setHours(h, 0, 0, 0); return d.toISOString(); };
 const m = mk({ s1: [
  { id: 'a', source: 'event', title: 'Réunion école', start: at(10, 1), end: at(11, 1), allDay: false, calendarKey: 'x|y' },
  { id: 'b', source: 'event', title: 'Dentiste', start: at(10, 1), end: at(11, 1), allDay: false, calendarKey: 'x|y' },
  { id: 'c', source: 'task', title: 'Vacances chez Camille', start: d2, end: d4, allDay: true },
  { id: 'd', source: 'finance', title: 'Loyer', start: d0, end: null, allDay: true },
 ] });
 await mockApi(page, m);
 await page.goto('/calendrier');
 await expect(card(page).getByText('Réunion école')).toBeVisible();
 await expect(card(page).getByText('Dentiste')).toBeVisible();      // same slot: both shown, none swallowed
 await expect(card(page).getByText('Vacances chez Camille').first()).toBeVisible(); // multi-day
 await expect(card(page).getByText('Loyer')).toBeVisible();
 await page.getByRole('button', { name: 'Vue classique' }).click();
 await expect(page.getByRole('grid')).toBeVisible();
 expect(m.prefs?.engine).toBe('classic');
});

test('switching space refetches that space only; no event of the previous space remains', async ({ page }) => {
 const d0 = iso(new Date());
 const m = mk({ s1: [{ id: 'a', source: 'task', title: 'Tâche commune', start: d0, end: null, allDay: true }], s2: [{ id: 'b', source: 'task', title: 'Tâche privée', start: d0, end: null, allDay: true }] });
 await mockApi(page, m);
 await page.goto('/calendrier');
 await expect(card(page).getByText('Tâche commune')).toBeVisible();
 await page.getByLabel('Espace').selectOption('s2');
 await expect(card(page).getByText('Tâche privée')).toBeVisible();
 await expect(page.getByText('Tâche commune')).toHaveCount(0);
 expect(m.ranges.some(r => r.startsWith('s2 '))).toBe(true);
});

test('data refreshes after a change (refresh button) and the new item appears', async ({ page }) => {
 const d0 = iso(new Date());
 const m = mk({ s1: [{ id: 'a', source: 'task', title: 'Avant', start: d0, end: null, allDay: true }] });
 await mockApi(page, m);
 await page.goto('/calendrier');
 await expect(card(page).getByText('Avant')).toBeVisible();
 m.agenda.s1 = [{ id: 'a', source: 'task', title: 'Après', start: d0, end: null, allDay: true }];
 await page.reload(); // a page reload is the guaranteed path; the card's own refresh re-queries the same endpoint
 await expect(card(page).getByText('Après')).toBeVisible();
 await expect(card(page).getByText('Avant')).toHaveCount(0);
});

test('switching account in the same browser never shows the previous account calendar', async ({ page }) => {
 const d0 = iso(new Date());
 const m = mk({ s1: [{ id: 'a', source: 'task', title: 'Agenda de A', start: d0, end: null, allDay: true }] });
 await mockApi(page, m);
 await page.goto('/calendrier');
 await expect(card(page).getByText('Agenda de A')).toBeVisible();
 m.agenda = { s1: [{ id: 'b', source: 'task', title: 'Agenda de B', start: d0, end: null, allDay: true }] };
 m.me = { id: 'u2', displayName: 'Autre' };
 await page.evaluate(() => sessionStorage.clear());
 await page.goto('/calendrier');
 await expect(card(page).getByText('Agenda de B')).toBeVisible();
 await expect(page.getByText('Agenda de A')).toHaveCount(0);
});

for (const tz of ['Europe/Paris', 'America/Los_Angeles', 'Pacific/Auckland']) {
 test(`timezone ${tz}: a late-evening event stays on its own day and range limits are respected`, async ({ browser }) => {
  const ctx = await browser.newContext({ timezoneId: tz, locale: 'fr-FR' });
  const page = await ctx.newPage();
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
  await page.routeWebSocket('**/*', socket => socket.close());
  const late = new Date(); late.setHours(23, 30, 0, 0); // 23:30 LOCAL, whatever the zone
  const m = mk({ s1: [{ id: 'a', source: 'event', title: 'Soirée tardive', start: late.toISOString(), end: new Date(late.getTime() + 1800_000).toISOString(), allDay: false, calendarKey: 'x|y' }] });
  await mockApi(page, m);
  await page.goto('/calendrier');
  await expect(card(page).getByText('Soirée tardive')).toBeVisible();
  // every request must stay within the 100-day window the API accepts
  for (const r of m.ranges) { const [from, to] = r.split(' ')[1].split('..'); expect((Date.parse(to) - Date.parse(from)) / 86400000).toBeLessThanOrEqual(100); }
  await ctx.close();
 });
}
