import { test, expect } from '@playwright/test';
// Regression: the shared Modal must stay open (it used to close itself under React StrictMode) and close on Cancel / Esc / ×.
test('household rename dialog opens, stays open, and closes on Cancel, Escape and the close button', async ({ page }) => {
 await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
 await page.routeWebSocket('**/*', socket => socket.close());
 const household = { id: 'h1', name: 'Foyer fictif', role: 'owner', spaces: [], modules: [] };
 await page.route(url => url.pathname.startsWith('/api/'), async route => {
  const p = new URL(route.request().url()).pathname; let body: unknown = {};
  if (p === '/api/auth/me') body = { user: { id: 'u1', email: 'a@example.invalid', displayName: 'Fictif', role: 'admin', techScope: 'all' }, csrfToken: 'c' };
  else if (p === '/api/households/me') body = { households: [household] };
  else if (p === '/api/households/h1/members') body = { members: [{ id: 'u1', displayName: 'Fictif', role: 'owner' }] };
  else if (p === '/api/events/alerts') body = { alerts: [] }; else if (p === '/api/events') body = { events: [] };
  else if (p === '/api/me/notifications') body = { notifications: [], unread: 0 }; else if (p === '/api/me/channels') body = { channels: [] };
  await route.fulfill({ json: body });
 });
 await page.goto('/foyer');
 const open = async () => { await page.getByRole('button', { name: 'Actions pour le foyer Foyer fictif' }).click(); await page.getByRole('menuitem', { name: 'Renommer' }).click(); };
 await open();
 const dlg = page.getByRole('dialog', { name: 'Renommer le foyer' });
 await expect(dlg).toBeVisible();
 await page.waitForTimeout(600);                       // would have closed by now with the StrictMode defect
 await expect(dlg).toBeVisible();
 await dlg.getByRole('button', { name: 'Annuler' }).click(); await expect(dlg).toHaveCount(0);
 await open(); await expect(dlg).toBeVisible(); await page.keyboard.press('Escape'); await expect(dlg).toHaveCount(0);
 await open(); await dlg.getByRole('button', { name: 'Fermer' }).click(); await expect(dlg).toHaveCount(0);
});
