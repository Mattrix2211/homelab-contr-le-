import { test, expect } from '@playwright/test';
test('first steps card is shown, links to the right pages and can be hidden; password form validates inline', async ({ page }) => {
 let dismissed = false; let pwBody: { current: string; next: string } | null = null;
 await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
 await page.routeWebSocket('**/*', socket => socket.close());
 await page.route(url => url.pathname.startsWith('/api/'), async route => {
  const p = new URL(route.request().url()).pathname; let body: unknown = {};
  if (p === '/api/auth/me') body = { user: { id: 'f', email: 'f@example.invalid', displayName: 'Fictif', role: 'admin' }, csrfToken: 'c' };
  else if (p === '/api/setup/checklist') body = { items: [{ id: 'password', label: 'Changer le mot de passe', path: '/parametres', done: false }, { id: 'backup', label: 'Planifier les sauvegardes', path: '/administration', done: true }], complete: false, dismissed };
  else if (p === '/api/setup/dismiss') { dismissed = true; body = { ok: true }; }
  else if (p === '/api/auth/password') { pwBody = route.request().postDataJSON(); body = { ok: true, otherSessionsEnded: 2 }; }
  else if (p === '/api/households/me') body = { households: [] }; else if (p === '/api/org/spaces') body = { spaces: [] };
  else if (p === '/api/hosts') body = { hosts: [], generatedAt: '2026-01-01T00:00:00Z' }; else if (p === '/api/services') body = { services: [] };
  else if (p === '/api/events/alerts') body = { alerts: [] }; else if (p === '/api/events') body = { events: [] };
  else if (p === '/api/me/notifications') body = { notifications: [], unread: 0 }; else if (p === '/api/me/channels') body = { channels: [] };
  else if (p === '/api/preferences/cockpit-layout') body = { layout: null };
  await route.fulfill({ json: body });
 });
 await page.goto('/');
 const card = page.getByRole('region', { name: 'Premiers pas' });
 await expect(card).toContainText('1/2');
 await expect(card.getByRole('link', { name: 'Changer le mot de passe' })).toHaveAttribute('href', '/parametres');
 await expect(card.getByText('Planifier les sauvegardes')).toBeVisible();
 await card.getByRole('button', { name: 'Masquer' }).click();
 await expect(card).toHaveCount(0);
 expect(dismissed).toBe(true);
 await page.goto('/parametres');
 await page.getByLabel('Mot de passe actuel').fill('old-password-123');
 await page.getByLabel('Nouveau mot de passe').fill('short');
 await expect(page.getByText('12 caractères minimum')).toBeVisible();
 const submit = page.getByRole('button', { name: 'Changer le mot de passe' });
 await expect(submit).toBeDisabled();
 await page.getByLabel('Nouveau mot de passe').fill('a-new-long-password');
 await page.getByLabel('Confirmer').fill('different-password!');
 await expect(page.getByText('Les deux mots de passe diffèrent')).toBeVisible();
 await page.getByLabel('Confirmer').fill('a-new-long-password');
 await submit.click();
 await expect.poll(() => pwBody?.next).toBe('a-new-long-password');
 await expect(page.getByText(/2 autre\(s\) appareil/)).toBeVisible();
});
