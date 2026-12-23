import { test, expect, type Page } from '@playwright/test';
import { mockApi, lab } from './dashboard-fixtures';

// V4.2 — defects OBSERVED on the real installation (recette réelle), reproduced on synthetic fictitious data:
//  A3 30 proposals pushed the map three screens down · A5 voluntary-stop switch without a visible label · A6 Storage page without any disk of the machines · A8 images known only by digest.
const live = { status: 'online', state: 'operational', lastSeenAt: null, cpuPercent: 20, ramPercent: 40 };
const N = (id: string, type: string, kind: string, name: string, parentId: string | null, review = 'accepted') => ({ id, type, kind, name, icon: null, role: '', address: '', review, expected: 'running', source: 'discovered', externalRef: null, parentId, critical: false, meta: {}, live, maintenanceUntil: null, maintenanceReason: null, groupName: null, absentSince: null });
const nodes = [N('pve', 'host', 'proxmox', 'Hyperviseur-Alpha', null), N('svc', 'service', 'service', 'Service-A', 'pve'),
  ...Array.from({ length: 30 }, (_, i) => N(`p${i}`, 'service', 'container', `ancien-conteneur-${i}`, 'pve', 'proposed'))];
const advice = nodes.filter((n) => n.review === 'proposed').map((n, i) => ({ id: n.id, action: i < 12 ? 'archive' : 'accept', certainty: i < 6 || i >= 24 ? 'certain' : 'probable', why: 'Motif fictif.', consequence: 'Conséquence fictive.' }));
const cap = { checkedAt: new Date().toISOString(), thresholds: { diskWarnPercent: 80, diskCritPercent: 90, forecastWarnDays: 30, minHistoryDays: 3 }, available: true, reason: null, unmeasured: [], hostTrends: [], topCpu: { items: [], source: 'cadvisor' }, topRam: { items: [], source: 'cadvisor' }, topStorage: { items: [], source: 'cadvisor' },
  disks: [{ hostId: 'pve', hostName: 'Hyperviseur-Alpha', layer: { kind: 'physical_partition', label: 'Partition d’un disque physique', device: '/dev/sdz9', fstype: 'ext4' }, alsoMountedAt: ['/etc/hosts'], sizeBytes: 3e10, availBytes: 4e9, usedBytes: 2.6e10, usedPercent: 86.7, mountpoint: '/data', source: 'node_exporter (Prometheus)', freshness: 'fresh', level: 'warning', forecast: { kind: 'stable', note: 'x' } }] };
async function mount(page: Page, containers: any[] = []) {
  await page.route('**/*', (r) => (new URL(r.request().url()).hostname === '127.0.0.1' ? r.continue() : r.abort()));
  await page.routeWebSocket('**/*', (s) => s.close());
  await page.route((u) => u.pathname.startsWith('/api/'), async (route) => {
    const p = new URL(route.request().url()).pathname; let body: unknown = {};
    if (p === '/api/auth/me') body = { user: { id: 'u', email: 'a@example.invalid', displayName: 'Fictif', role: 'admin', techScope: 'all', techAccess: true }, csrfToken: 'c' };
    else if (p === '/api/infra') body = { nodes, edges: [], generatedAt: new Date().toISOString(), canManage: true };
    else if (p === '/api/infra/lifecycle') body = { obsoleteAfterHours: 72, counts: {}, duplicates: [], items: nodes.map((n) => ({ id: n.id, name: n.name, kind: n.kind, review: n.review, parentId: n.parentId, lifecycle: 'active' })), advice };
    else if (/^\/api\/infra\/nodes\/[^/]+\/schedules$/.test(p)) body = { schedules: [], offNow: false, offUntil: null, next: [], recent: [], graceMinutes: 10, log: [] };
    else if (p === '/api/capacity') body = cap;
    else if (p === '/api/containers') body = { containers, generatedAt: '2026-01-01T00:00:00Z' };
    else if (p === '/api/hosts') body = { hosts: [] }; else if (p === '/api/services') body = { services: [] };
    else if (p === '/api/events/alerts') body = { alerts: [] }; else if (p === '/api/events') body = { events: [] };
    else if (p === '/api/households/me') body = { households: [] }; else if (p === '/api/me/notifications') body = { notifications: [], unread: 0 }; else if (p === '/api/me/channels') body = { channels: [] };
    await route.fulfill({ json: body });
  });
}
test.describe('recette réelle V4.2', () => {
  test('A3 — 30 propositions : repliées, la carte reste dans le premier écran ; le détail s’ouvre à la demande', async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 }); await mount(page); await page.goto('/infrastructure');
    const adv = page.getByTestId('proposals-advisor'); await expect(adv).toContainText('30 propositions');
    await expect(page.getByTestId('proposal-row')).toHaveCount(0);
    await expect(adv.getByRole('button', { name: /Valider les propositions certaines/ })).toBeVisible();   // bulk actions stay reachable
    const top = await page.locator('.topo__canvas').evaluate((e) => e.getBoundingClientRect().top + scrollY);
    expect(top, 'the map must start within the first screen').toBeLessThan(500);
    await adv.getByRole('button', { name: 'Examiner' }).click(); await expect(page.getByTestId('proposal-row').first()).toBeVisible();
    await adv.getByRole('button', { name: 'Masquer le détail' }).click(); await expect(page.getByTestId('proposal-row')).toHaveCount(0);
  });
  test('A5 — l’interrupteur « Arrêt volontaire » porte un libellé visible', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 }); await mount(page); await page.goto('/infrastructure');
    await page.getByRole('button', { name: /^Service-A/ }).click();
    const dlg = page.getByRole('dialog', { name: 'Service-A' }); await expect(dlg.getByText('Arrêt volontaire', { exact: true })).toBeVisible();
    await expect(dlg.getByRole('switch', { name: 'Arrêt volontaire' })).toBeVisible();
  });
  test('A6 — la page Stockage montre les disques des machines mesurées, avec la partition réelle et un seul état', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 }); await mount(page); await page.goto('/storage');
    await expect(page.getByText('Hyperviseur-Alpha').first()).toBeVisible(); await expect(page.getByText('/data').first()).toBeVisible();
  });
  test('A8 — une image connue seulement par son empreinte est lisible', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const st = lab(); (st.containers as any[])[0].image = 'sha256:' + 'a'.repeat(64); await mockApi(page, st);
    await page.route((u) => u.pathname === '/api/administration/me', (r) => r.fulfill({ json: { permissions: { 'logs.view': true, 'proxmox.actions': false }, proxmoxActionsEnabled: false } }));
    await page.goto('/services'); await expect(page.getByText('image sans nom · aaaaaaaaaaaa')).toBeVisible(); await expect(page.getByText('sha256:' + 'a'.repeat(64))).toHaveCount(0);
  });
  test('A7 — Réseau : pas de « Aucun hôte proxy » tant que la réponse de NPM n’est pas arrivée', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockApi(page, lab());
    await page.route((u) => u.pathname === '/api/administration/me', (r) => r.fulfill({ json: { permissions: { 'logs.view': true, 'proxmox.actions': false }, proxmoxActionsEnabled: false } }));
    let release: () => void = () => undefined; const gate = new Promise<void>((res) => { release = res; });
    await page.route((u) => u.pathname === '/api/network/npm/proxies', async (r) => { await gate; await r.fulfill({ json: { available: true, proxies: [{ id: 1, domainNames: ['app.exemple.invalid'], enabled: true, forwardHost: 'app', forwardPort: 80, certificateId: null }] } }); });
    await page.route((u) => u.pathname === '/api/network/npm/certificates', (r) => r.fulfill({ json: { available: true, certificates: [] } }));
    await page.goto('/network'); await expect(page.getByText('Nginx Proxy Manager').first()).toBeVisible();
    await page.waitForTimeout(500); await expect(page.getByText('Aucun hôte proxy')).toHaveCount(0);
    release(); await expect(page.getByText('app.exemple.invalid')).toBeVisible(); await expect(page.getByText('Aucun hôte proxy')).toHaveCount(0);
  });
  test('Cockpit — le panneau d’une machine renvoie vers sa fiche dans l’infrastructure', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockApi(page, lab()); await page.goto('/homelab');
    await page.getByRole('button', { name: /Proxmox/ }).first().click();
    const link = page.getByTestId('open-in-infra'); await expect(link).toBeVisible(); await link.click(); await expect(page).toHaveURL(/\/infrastructure/);
  });
});
