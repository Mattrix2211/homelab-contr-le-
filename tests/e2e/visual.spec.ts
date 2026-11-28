import { test, expect, type Page } from '@playwright/test';

// Visual regression on a FEW stable screens (Playwright native snapshots). Rasterisation differs between machines/Chromium builds,
// so this suite is opt-in: `VISUAL=1 npx playwright test visual` (baselines in tests/e2e/visual.spec.ts-snapshots/).
// A failing diff must be LOOKED AT; never regenerate a baseline just to make a regression disappear.
test.skip(!process.env.VISUAL, 'opt-in: set VISUAL=1');
test.use({ viewport: { width: 1280, height: 800 }, locale: 'fr-FR', timezoneId: 'Europe/Paris' });

async function mock(page: Page) {
 await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
 await page.routeWebSocket('**/*', socket => socket.close());
 await page.route(url => url.pathname.startsWith('/api/'), async route => {
  const p = new URL(route.request().url()).pathname; let body: unknown = {};
  if (p === '/api/auth/me') body = { user: { id: 'f', email: 'f@example.invalid', displayName: 'Fictif', role: 'admin' }, csrfToken: 'c' };
  else if (p === '/api/households/me') body = { households: [] };
  else if (p === '/api/hosts') body = { hosts: [], generatedAt: '2026-01-01T00:00:00Z' }; else if (p === '/api/services') body = { services: [] };
  else if (p === '/api/events/alerts') body = { alerts: [] }; else if (p === '/api/events') body = { events: [] };
  else if (p === '/api/me/notifications') body = { notifications: [], unread: 0 }; else if (p === '/api/me/channels') body = { channels: [] };
  else if (p === '/api/preferences/cockpit-layout') body = { layout: null };
  await route.fulfill({ json: body });
 });
}
for (const theme of ['light', 'dark'] as const) {
 test.describe(theme, () => {
  test.use({ colorScheme: theme });
  test(`settings (${theme})`, async ({ page }) => {
   await mock(page); await page.goto('/parametres'); await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(600);
   await expect(page).toHaveScreenshot(`settings-${theme}.png`, { maxDiffPixelRatio: 0.002, animations: 'disabled' });
  });
  test(`info popover (${theme})`, async ({ page }) => {
   await mock(page); await page.goto('/parametres'); await page.getByRole('button', { name: 'Aide : Paramètres' }).click(); await page.waitForTimeout(300);
   await expect(page).toHaveScreenshot(`info-popover-${theme}.png`, { maxDiffPixelRatio: 0.002, animations: 'disabled' });
  });
 });
}
test('login page (dark)', async ({ page }) => {
 await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
 await page.route(url => url.pathname.startsWith('/api/'), route => route.fulfill({ status: 401, json: { error: 'unauthenticated' } }));
 await page.goto('/login'); await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(400);
 await expect(page).toHaveScreenshot('login.png', { maxDiffPixelRatio: 0.002, animations: 'disabled' });
});
