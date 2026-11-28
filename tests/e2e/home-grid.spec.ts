import { test, expect } from '@playwright/test';
test('home: edit mode with button alternative, remove/add widget, reset, persisted via API', async ({ page }) => {
 let saved: { widgets: { id: string; visible: boolean }[] } | null = null;
 await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
 await page.routeWebSocket('**/*', socket => socket.close());
 await page.route(url => url.pathname.startsWith('/api/'), async route => {
  const p = new URL(route.request().url()).pathname; let body: unknown = {};
  if (p === '/api/auth/me') body = { user: { id: 'f', email: 'f@example.invalid', displayName: 'Fictif', role: 'admin' }, csrfToken: 'c' };
  else if (p === '/api/preferences/home-layout') { if (route.request().method() === 'PUT') { saved = route.request().postDataJSON(); body = { ok: true }; } else body = { layout: saved }; }
  else if (p === '/api/households/me') body = { households: [] };
  else if (p === '/api/org/spaces') body = { spaces: [] };
  else if (p === '/api/hosts') body = { hosts: [], generatedAt: '2026-01-01T00:00:00Z' }; else if (p === '/api/services') body = { services: [] };
  else if (p === '/api/events/alerts') body = { alerts: [] }; else if (p === '/api/events') body = { events: [] };
  else if (p === '/api/me/notifications') body = { notifications: [], unread: 0 }; else if (p === '/api/me/channels') body = { channels: [] };
  await route.fulfill({ json: body });
 });
 await page.goto('/');
 await page.getByRole('button', { name: 'Personnaliser' }).click();
 await expect(page.getByRole('button', { name: 'Descendre Tâches' })).toBeVisible();
 await page.getByRole('button', { name: 'Retirer Alertes' }).click();
 await expect.poll(() => saved?.widgets.find(w => w.id === 'alerts')?.visible).toBe(false);
 await expect(page.getByRole('group', { name: 'Widgets disponibles' }).getByRole('button', { name: '+ Alertes' })).toBeVisible();
 await page.getByRole('button', { name: '+ Alertes' }).click();
 await expect.poll(() => saved?.widgets.find(w => w.id === 'alerts')?.visible).toBe(true);
 await page.getByRole('button', { name: 'Réinitialiser' }).click();
 await page.getByRole('button', { name: 'Terminer' }).click();
 await expect(page.getByRole('button', { name: 'Personnaliser' })).toBeVisible();
});
