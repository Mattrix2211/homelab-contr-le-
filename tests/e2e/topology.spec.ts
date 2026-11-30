import { test, expect, type Page } from '@playwright/test';
// A-18: the Infrastructure page must show ONLY what /api/infra returns for the signed-in user. Nothing about the home lab is
// written in the frontend, so a viewer without access sees no machine, name, address or relation at all.
const FORBIDDEN = [/INTERNET/, /FREEBOX/i, /\bM83\b/, /\bM710Q\b/, /\bRPI\b/, /LXC 100/, /Proxmox VE/, /TrueNAS Scale/, /192\.168\.\d+\.\d+/, /Domotique/];

async function mount(page: Page, infra: unknown, user: Record<string, unknown>) {
 await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
 await page.routeWebSocket('**/*', socket => socket.close());
 await page.route(url => url.pathname.startsWith('/api/'), async route => {
  const p = new URL(route.request().url()).pathname; let body: unknown = {};
  if (p === '/api/auth/me') body = { user: { id: 'u1', email: 'a@example.invalid', displayName: 'Fictif', ...user }, csrfToken: 'c' };
  else if (p === '/api/infra') body = infra;
  else if (p === '/api/hosts') body = { hosts: [] }; else if (p === '/api/services') body = { services: [] };
  else if (p === '/api/events/alerts') body = { alerts: [] }; else if (p === '/api/events') body = { events: [] };
  else if (p === '/api/households/me') body = { households: [] };
  else if (p === '/api/me/notifications') body = { notifications: [], unread: 0 }; else if (p === '/api/me/channels') body = { channels: [] };
  await route.fulfill({ json: body });
 });
}
const live = (status: string, state: string) => ({ status, state, stateReason: 'Mesure fictive', lastSeenAt: null });

test('viewer without any grant sees no topology at all', async ({ page }) => {
 await mount(page, { nodes: [], edges: [], generatedAt: new Date().toISOString(), canManage: false }, { role: 'viewer', techScope: 'restricted' });
 await page.goto('/infrastructure');
 await expect(page.getByText('Aucune ressource accordée à votre profil')).toBeVisible();
 const text = await page.locator('main, .page').first().innerText();
 for (const re of FORBIDDEN) expect(text, String(re)).not.toMatch(re);
});

test('viewer with a limited grant sees only the granted resources and the relations between them', async ({ page }) => {
 const nodes = [
  { id: 'ctx', type: 'host', kind: 'host', name: 'Hôte-contexte', icon: null, role: '', address: '', review: 'accepted', expected: 'running', critical: false, parentId: null, contextOnly: true, live: live('online', 'operational') },
  { id: 'svc', type: 'service', kind: 'service', name: 'Service accordé', icon: null, role: 'media', address: '', review: 'accepted', expected: 'running', critical: false, parentId: 'ctx', live: live('online', 'operational') },
 ];
 await mount(page, { nodes, edges: [{ id: 'e1', from: 'svc', to: 'ctx', kind: 'hosted_on' }], generatedAt: new Date().toISOString(), canManage: false }, { role: 'viewer', techScope: 'restricted' });
 await page.goto('/infrastructure');
 await expect(page.getByText('Service accordé').first()).toBeVisible();
 await expect(page.getByText('Hôte-contexte').first()).toBeVisible();
 const text = await page.locator('main, .page').first().innerText();
 for (const re of FORBIDDEN) expect(text, String(re)).not.toMatch(re);
 await page.getByRole('button', { name: 'Relations' }).click();
 await expect(page.getByText('hébergé sur')).toBeVisible();
 // mobile: no horizontal scroll caused by the topology
 await page.setViewportSize({ width: 390, height: 844 });
 expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
