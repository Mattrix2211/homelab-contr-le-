import { test, expect } from '@playwright/test';
test.beforeEach(async ({ page }) => {
 await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
 await page.routeWebSocket('**/*', socket => socket.close());
});
test('Calendar Card Pro renders agenda items from Master Dashboard and the classic view stays available', async ({ page }) => {
 const today = new Date().toISOString().slice(0, 10);
 let prefs: unknown = null;
 await page.route(url => url.pathname.startsWith('/api/'), async route => {
  const u = new URL(route.request().url()); const p = u.pathname; let body: unknown;
  if (p === '/api/auth/me') body = { user: { id: 'f', email: 'f@example.invalid', displayName: 'Fictif', role: 'admin' }, csrfToken: 'c' };
  else if (p === '/api/org/spaces') body = { spaces: [{ spaceId: 's1', kind: 'common', household: 'Foyer', canWrite: true }] };
  else if (p === '/api/org/s1/agenda') body = { items: [{ id: 't1', source: 'task', title: 'Payer la cantine', start: today, end: null, allDay: true }], errors: [] };
  else if (p === '/api/org/s1/calendar-accounts') body = { accounts: [] };
  else if (p === '/api/preferences/calendar') { if (route.request().method() === 'PUT') { prefs = route.request().postDataJSON(); body = { ok: true }; } else body = { prefs }; }
  else if (p === '/api/preferences/display') body = { settings: null };
  else if (p === '/api/hosts') body = { hosts: [], generatedAt: '2026-01-01T00:00:00Z' };
  else if (p === '/api/services') body = { services: [] };
  else if (p === '/api/events/alerts') body = { alerts: [] };
  else if (p === '/api/events') body = { events: [] };
  else if (p === '/api/preferences/notifications-last-seen') body = { lastSeenAt: null };
  else return route.fulfill({ json: {} });
  await route.fulfill({ json: body });
 });
 await page.goto('/calendrier');
 await expect(page.getByTestId('calendar-card-pro')).toBeVisible();
 await expect(page.getByTestId('calendar-card-pro').locator('calendar-card-pro')).toBeAttached();
 await page.getByRole('button', { name: 'Vue classique' }).click();
 await expect(page.getByRole('grid')).toBeVisible();
 expect((prefs as { engine: string }).engine).toBe('classic');
});
