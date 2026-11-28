import { test, expect } from '@playwright/test';
test('phone: bottom navigation is visible, "Plus" opens the full menu, no horizontal overflow', async ({ browser }) => {
 const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
 const page = await ctx.newPage();
 await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
 await page.routeWebSocket('**/*', socket => socket.close());
 await page.route(url => url.pathname.startsWith('/api/'), async route => {
  const p = new URL(route.request().url()).pathname; let body: unknown = {};
  if (p === '/api/auth/me') body = { user: { id: 'f', email: 'f@example.invalid', displayName: 'F', role: 'viewer' }, csrfToken: 'c' };
  else if (p === '/api/households/me') body = { households: [] };
  else if (p === '/api/hosts') body = { hosts: [] }; else if (p === '/api/services') body = { services: [] };
  else if (p === '/api/events/alerts') body = { alerts: [] }; else if (p === '/api/events') body = { events: [] };
  else if (p === '/api/me/notifications') body = { notifications: [], unread: 0 }; else if (p === '/api/me/channels') body = { channels: [] };
  else if (p === '/api/preferences/cockpit-layout') body = { layout: null };
  await route.fulfill({ json: body });
 });
 await page.goto('/parametres');
 const nav = page.getByRole('navigation', { name: 'Navigation rapide' });
 await expect(nav).toBeVisible();
 await expect(nav.getByRole('link', { name: 'Accueil' })).toBeVisible();
 expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
 await nav.getByRole('button', { name: 'Plus' }).tap();
 await expect(page.getByRole('link', { name: 'Paramètres' }).first()).toBeVisible();
 await ctx.close();
});
