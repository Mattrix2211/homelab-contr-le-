import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// B3-05d: administration centre — protections, dedicated permissions, container actions. Fictitious data, API mocked.
const now = Date.now(), iso = (m: number) => new Date(now - m * 60_000).toISOString();
const ct = (id: string, name: string, state = 'running') => ({ id, name, image: 'registre.invalid/x:1', status: state === 'running' ? 'online' : 'offline', state, ports: [], createdAt: iso(5000), cpuPercent: 3, ramMb: 120, uptimeSeconds: 4000 });
const prot = [{ id: 'm:container:squale-backend', kind: 'container', ref: 'squale-backend', label: 'squale-backend', reason: 'Squale lui-même : l’arrêter couperait l’outil qui permet de le relancer', mandatory: true }];

async function mount(page: Page, role: string) {
  await page.route('**/*', (r) => (new URL(r.request().url()).hostname === '127.0.0.1' ? r.continue() : r.abort()));
  await page.routeWebSocket('**/*', (s) => s.close());
  const calls: { path: string; method: string; body: unknown }[] = [];
  let proxmox = false, customs: any[] = [];
  await page.route((u) => u.pathname.startsWith('/api/'), async (route) => {
    const req = route.request(), p = new URL(req.url()).pathname; let body: unknown = {};
    if (req.method() !== 'GET') calls.push({ path: p, method: req.method(), body: req.postDataJSON() });
    if (p === '/api/auth/me') body = { user: { id: 'u', email: 'a@example.invalid', displayName: 'Fictif', role, techScope: 'all', techAccess: true }, csrfToken: 'c' };
    else if (p === '/api/containers') body = { containers: [{ ...ct('c1', 'squale-backend'), guard: { kind: 'protected', reason: 'Squale lui-même', mandatory: true } }, ct('c2', 'jeu-test'), ct('c3', 'base-arretee', 'exited')], generatedAt: iso(0) };
    else if (p === '/api/administration/protections' && req.method() === 'GET') body = { protections: [...prot, ...customs] };
    else if (p === '/api/administration/protections' && req.method() === 'POST') { const b = req.postDataJSON(); customs.push({ id: 'x1', kind: b.kind, ref: b.ref, label: b.ref, reason: b.reason, mandatory: false }); body = { protection: customs[0] }; await route.fulfill({ status: 201, json: body }); return; }
    else if (p === '/api/administration/overview') body = {
      permissions: [{ key: 'logs.view', label: 'Consulter les journaux', defaults: {} }, { key: 'proxmox.actions', label: 'Actions Proxmox', defaults: {} }],
      users: [{ id: 'u', name: 'Fictif', role: 'admin', permissions: { 'logs.view': true, 'proxmox.actions': true } }, { id: 'v', name: 'Lecteur', role: 'viewer', permissions: { 'logs.view': false, 'proxmox.actions': false } }],
      protections: [...prot, ...customs], maintenance: [{ id: 'nas', name: 'NAS-Béta', kind: 'truenas', until: new Date(now + 3600_000).toISOString(), reason: 'Remplacement d’un disque' }], voluntary: [],
      settings: { proxmoxActionsEnabled: proxmox }, containers: [{ id: 'c1', name: 'squale-backend' }, { id: 'c2', name: 'jeu-test' }] };
    else if (p === '/api/administration/settings') { proxmox = req.postDataJSON().proxmoxActionsEnabled; body = { ok: true }; }
    else if (p === '/api/administration/permissions') body = { ok: true };
    else if (p === '/api/administration/changes') body = { changes: [{ id: 'a1', at: iso(5).replace('T', ' ').slice(0, 19), by: 'Fictif', action: 'container.stop', target: 'c2', result: 'success', error: null }, { id: 'a2', at: iso(9).replace('T', ' ').slice(0, 19), by: 'Fictif', action: 'container.stop', target: 'c1', result: 'denied', error: 'protected_resource:mandatory' }] };
    else if (p === '/api/administration/me') body = { permissions: { 'logs.view': true, 'proxmox.actions': false }, proxmoxActionsEnabled: false };
    else if (p === '/api/updates') body = { updates: [{ containerId: 'c2', containerName: 'jeu-test', image: 'x', updateAvailable: true, checkedAt: iso(10) }], checkedAt: iso(10) };
    else if (p === '/api/links') body = { links: { grafana: 'http://127.0.0.1:3000' } };
    else if (p === '/api/hosts') body = { hosts: [] }; else if (p === '/api/services') body = { services: [] };
    else if (p === '/api/events/alerts') body = { alerts: [] }; else if (p === '/api/events') body = { events: [] };
    else if (p === '/api/households/me') body = { households: [] }; else if (p === '/api/me/notifications') body = { notifications: [], unread: 0 }; else if (p === '/api/me/channels') body = { channels: [] };
    await route.fulfill({ json: body });
  });
  return calls;
}

test('a protected container shows no stop or restart; an ordinary one still asks for confirmation; a stopped one can be started', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const calls = await mount(page, 'admin');
  await page.goto('/administration/centre');
  await expect(page.getByRole('heading', { name: 'Centre d’administration' })).toBeVisible();
  const prow = page.locator('.row', { hasText: 'squale-backend' });
  await expect(prow.getByText('Protégé')).toBeVisible(); await expect(prow.getByRole('button', { name: 'Arrêter' })).toHaveCount(0);
  const row = page.locator('.row', { hasText: 'jeu-test' });
  await row.getByRole('button', { name: 'Arrêter' }).click();
  await expect(page.getByRole('alertdialog')).toBeVisible(); expect(calls).toEqual([]);
  await page.getByRole('alertdialog').getByRole('button', { name: 'Arrêter' }).click();
  await expect.poll(() => calls.at(-1)?.path).toBe('/api/containers/c2/actions');
  await expect(page.locator('.row', { hasText: 'base-arretee' }).getByRole('button', { name: 'Démarrer' })).toBeVisible();
});

test('protections: mandatory ones cannot be removed, an administrator adds one; permissions and the Proxmox switch are explicit', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const calls = await mount(page, 'admin');
  await page.goto('/administration/centre');
  await page.getByRole('radio', { name: /Protections/ }).click();
  const m = page.locator('.row', { hasText: 'squale-backend' }); await expect(m.getByText('Obligatoire')).toBeVisible(); await expect(m.getByRole('button', { name: 'Retirer' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Protéger…' }).click();
  await page.getByRole('dialog').locator('select').selectOption('jeu-test');
  await page.getByRole('dialog').getByLabel('Motif').fill('Jeu de test protégé');
  await page.getByRole('dialog').getByRole('button', { name: 'Protéger' }).click();
  await expect.poll(() => calls.find((c) => c.path === '/api/administration/protections')?.body).toMatchObject({ kind: 'container', ref: 'jeu-test' });
  await page.getByRole('radio', { name: 'Permissions' }).click();
  const sw = page.getByRole('switch', { name: /Autoriser le démarrage, l’arrêt/ }); await expect(sw).not.toBeChecked(); await sw.click();
  await expect.poll(() => calls.find((c) => c.path === '/api/administration/settings')?.body).toMatchObject({ proxmoxActionsEnabled: true });
  await page.getByRole('switch', { name: 'Consulter les journaux — Lecteur' }).click();
  await expect.poll(() => calls.find((c) => c.path === '/api/administration/permissions')?.body).toMatchObject({ userId: 'v', permission: 'logs.view', granted: true });
});

test('maintenance, updates, changes and native links are all reachable; a non-admin gets a closed door', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mount(page, 'admin');
  await page.goto('/administration/centre');
  await page.getByRole('radio', { name: /Maintenance/ }).click(); await expect(page.getByText('Remplacement d’un disque')).toBeVisible();
  await page.getByRole('radio', { name: 'Mises à jour' }).click(); await expect(page.getByText('jeu-test')).toBeVisible();
  await page.getByRole('radio', { name: 'Changements' }).click(); await expect(page.getByText('Refusé')).toBeVisible();
  await page.getByRole('radio', { name: 'Interfaces natives' }).click(); await expect(page.getByRole('link', { name: /Grafana/ })).toBeVisible();
  const p2 = await page.context().newPage(); await mount(p2, 'operator'); await p2.goto('/administration/centre');
  await expect(p2.getByText('Accès administrateur requis')).toBeVisible();
});

for (const theme of ['dark', 'light'] as const) {
  test(`a11y (axe) on every section, ${theme} theme, and no horizontal overflow on a phone`, async ({ page }) => {
    await page.addInitScript((t) => localStorage.setItem('theme', t), theme);
    await page.setViewportSize({ width: 390, height: 844 });
    await mount(page, 'admin'); await page.goto('/administration/centre');
    for (const name of [/Conteneurs/, /Maintenance/, 'Mises à jour', /Protections/, 'Permissions', 'Changements', 'Interfaces natives']) {
      await page.getByRole('radio', { name }).click(); await page.waitForTimeout(150);
      const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
    }
  });
}
