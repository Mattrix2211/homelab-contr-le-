import { test, expect, type Page } from '@playwright/test';
async function mockApi(page: Page) {
 await page.route(url => url.pathname.startsWith('/api/'), async route => {
  const p = new URL(route.request().url()).pathname; let body: unknown = {};
  if (p === '/api/auth/me') body = { user: { id: 'f', email: 'f@example.invalid', displayName: 'F', role: 'viewer' }, csrfToken: 'c' };
  else if (p === '/api/preferences/cockpit-layout') body = { layout: null };
  else if (p === '/api/households/me') body = { households: [] };
  else if (p === '/api/me/notifications') body = { notifications: [], unread: 0 };
  else if (p === '/api/me/channels') body = { channels: [] };
  else if (p === '/api/preferences/display') body = { settings: null };
  else if (p === '/api/hosts') body = { hosts: [], generatedAt: '2026-01-01T00:00:00Z' };
  else if (p === '/api/services') body = { services: [] };
  else if (p === '/api/events/alerts') body = { alerts: [] };
  else if (p === '/api/events') body = { events: [] };
  else if (p === '/api/preferences/notifications-last-seen') body = { lastSeenAt: null };
  await route.fulfill({ json: body });
 });
}
test.beforeEach(async ({ page }) => {
 await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
 await page.routeWebSocket('**/*', socket => socket.close());
 await mockApi(page);
});
test('InfoButton: keyboard open, Escape closes and returns focus, no page subtitle text', async ({ page }) => {
 await page.goto('/parametres');
 const btn = page.getByRole('button', { name: 'Aide : Paramètres' });
 await btn.focus(); await page.keyboard.press('Enter');
 const dlg = page.getByRole('dialog', { name: 'Paramètres' });
 await expect(dlg).toBeVisible();
 await expect(dlg).toContainText('enregistrés tout de suite');
 await page.keyboard.press('Escape');
 await expect(dlg).toBeHidden();
 await expect(btn).toBeFocused();
 expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
test('InfoButton on a phone is a bottom sheet that fits the viewport', async ({ browser }) => {
 const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
 const page = await ctx.newPage();
 await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
 await page.routeWebSocket('**/*', socket => socket.close());
 await mockApi(page);
 await page.goto('/parametres');
 await page.getByRole('button', { name: 'Aide : Paramètres' }).tap();
 const box = await page.getByRole('dialog', { name: 'Paramètres' }).boundingBox();
 expect(box!.x).toBe(0); expect(box!.width).toBeLessThanOrEqual(390); expect(box!.y + box!.height).toBeLessThanOrEqual(844);
 await page.getByRole('button', { name: 'Fermer' }).tap();
 await expect(page.getByRole('dialog')).toHaveCount(0);
 await ctx.close();
});
