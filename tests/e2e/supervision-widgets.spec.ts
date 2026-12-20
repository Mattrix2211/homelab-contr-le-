import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// B3-05b widgets on the Cockpit: every one reads a shared query, says what it does not know, never shows a value it was not given.
const TYPES = ['docker-summary', 'containers-anomalies', 'docker-disk', 'proxmox-summary', 'backups', 'certificates', 'adguard-summary', 'uptime-kuma-summary', 'host-history'];
const config = () => ({ schema: 1, items: TYPES.map((type, i) => ({ id: `w${i}`, type, format: 'standard', settings: type === 'host-history' ? { hostId: 'h1', metric: 'cpu', period: '24h' } : {} })),
  layouts: { desktop: TYPES.map((_, i) => ({ i: `w${i}`, x: (i % 3) * 4, y: Math.floor(i / 3) * 6, w: 4, h: 'auto', hidden: false })), mobile: TYPES.map((_, i) => ({ i: `w${i}`, order: i, hidden: false })) } });
const now = Math.floor(Date.now() / 1000);

async function mount(page: Page, o: { backupsOk?: boolean; hostSeries?: boolean } = {}) {
  const calls: Record<string, number> = {};
  await page.route('**/*', (r) => (new URL(r.request().url()).hostname === '127.0.0.1' ? r.continue() : r.abort()));
  await page.routeWebSocket('**/*', (s) => s.close());
  await page.route((u) => u.pathname.startsWith('/api/'), async (route) => {
    const p = new URL(route.request().url()).pathname; calls[p] = (calls[p] ?? 0) + 1; let body: any = {};
    const dash = { id: 'd', target: 'homelab', name: 'Cockpit', position: 0, isDefault: true, version: 1 };
    if (p === '/api/auth/me') body = { user: { id: 'u', email: 'a@example.invalid', displayName: 'Fictif', role: 'admin', techScope: 'all', techAccess: true }, csrfToken: 'c' };
    else if (p === '/api/dashboards') body = { dashboards: [dash], limits: { dashboards: 20 } };
    else if (p === '/api/dashboards/d') body = { dashboard: { ...dash, config: config() }, blocked: {} };
    else if (p === '/api/dashboards/catalog') body = { widgets: [] };
    else if (p === '/api/dashboards/templates') body = { templates: [] };
    else if (p === '/api/hosts') body = { hosts: [{ id: 'h1', name: 'Hôte-Alpha', role: 'Hyperviseur', ip: '192.0.2.10', kind: 'proxmox', status: 'online', state: 'operational', cpuPercent: 20, uptimeSeconds: 86400 }], generatedAt: new Date().toISOString() };
    else if (p === '/api/containers/summary') body = { summary: { total: 11, running: 9, stopped: 1, degraded: 1, restarting: 1, paused: 0, unhealthy: 1 }, abnormal: [{ id: 'a', name: 'conteneur-gourmand', reason: 'ram_near_limit', detail: '95 % de sa limite mémoire (950 / 1000 Mo)' }, { id: 'b', name: 'conteneur-boucle', reason: 'restarting', detail: 'Redémarre en boucle' }], thresholds: { ramOfLimitPercent: 90, cpuPercent: 90 } };
    else if (p === '/api/containers/usage') body = { available: true, usage: { images: { count: 9, sizeBytes: 5e9, unusedCount: 3, reclaimableBytes: 1.5e9, unused: [] }, buildCache: { count: 2, sizeBytes: 3e8, reclaimableBytes: 2e8 }, volumes: { count: 4, sizeBytes: 1e9, unusedCount: 1, reclaimableBytes: 1e8 }, measuredAt: new Date().toISOString() } };
    else if (p === '/api/proxmox/overview') body = { available: true, node: { status: 'online', uptime: 1000, cpu: 5, memory: { used: 4e9, total: 8e9 }, rootfs: { used: 1, total: 2 } },
      guests: [{ vmid: 100, name: 'invité-un', type: 'lxc', status: 'running', lock: null, uptime: 1, allocated: { memBytes: 2e9, diskBytes: 8e9 }, consumed: { cpuPercent: 3, memBytes: 1e9, diskBytes: 2e9 }, snapshots: 1, backupsKnown: o.backupsOk !== false, lastBackupAt: o.backupsOk === false ? null : new Date(Date.now() - 20 * 86400_000).toISOString() },
        { vmid: 101, name: 'invité-deux', type: 'qemu', status: 'stopped', lock: 'backup', uptime: 0, allocated: { memBytes: 1e9, diskBytes: 4e9 }, consumed: { cpuPercent: 0, memBytes: 0, diskBytes: 1e9 }, snapshots: null, backupsKnown: o.backupsOk !== false, lastBackupAt: null }],
      storages: { ok: true, items: [] }, backups: { ok: true, count: 1 }, tasks: { ok: true, items: [{ upid: 'u', type: 'vzdump', id: '100', user: 'root@pam', status: 'ERROR: x', startedAt: null, endedAt: null, failed: true }] } };
    else if (p === '/api/network/npm/certificates') body = { available: true, certificates: [{ id: 1, niceName: 'cert-bientot', domainNames: ['a.invalid'], expiresAt: new Date(Date.now() + 5 * 86400_000).toISOString(), provider: 'letsencrypt' }, { id: 2, niceName: 'cert-loin', domainNames: ['b.invalid'], expiresAt: new Date(Date.now() + 90 * 86400_000).toISOString(), provider: 'letsencrypt' }] };
    else if (p === '/api/network/adguard/stats') body = { available: true, stats: { numDnsQueries: 12345, numBlockedFiltering: 2000, blockedPercent: 21.3, protectionEnabled: true, topClients: [] } };
    else if (p === '/api/uptime-kuma/monitors') body = { available: true, monitors: [{ name: 'sonde-ok', up: true, status: 'up', responseTimeMs: 20 }, { name: 'sonde-panne', up: false, status: 'down', responseTimeMs: null }] };
    else if (/^\/api\/infra\/h1\/series$/.test(p)) body = o.hostSeries === false ? { kind: 'host', available: false, reason: 'Prometheus n’est pas configuré', period: '24h', stepSeconds: 360, generatedAt: '', series: [] }
      : { kind: 'host', available: true, period: '24h', stepSeconds: 360, generatedAt: new Date().toISOString(), series: [{ key: 'cpu', label: 'Processeur', unit: 'percent', points: Array.from({ length: 60 }, (_, i) => ({ t: now - (60 - i) * 360, v: 10 + (i % 25) })), stats: { min: 10, max: 34, avg: 22, last: 31 }, lastSampleAt: new Date().toISOString(), ageSeconds: 20, stale: false }] };
    else if (p === '/api/events/alerts') body = { alerts: [] }; else if (p === '/api/events') body = { events: [] };
    else if (p === '/api/services') body = { services: [] }; else if (p === '/api/containers') body = { containers: [], generatedAt: new Date().toISOString() };
    else if (p === '/api/households/me') body = { households: [] }; else if (p === '/api/me/notifications') body = { notifications: [], unread: 0 }; else if (p === '/api/me/channels') body = { channels: [] };
    else if (p === '/api/setup/checklist') body = { items: [], dismissed: true, complete: true };
    await route.fulfill({ json: body });
  });
  return calls;
}

test('every supervision widget shows real data, states what it estimates, and shares its queries', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const calls = await mount(page);
  await page.goto('/homelab');
  await expect(page.getByRole('region', { name: 'Docker' }).getByText('9').first()).toBeVisible();
  await expect(page.getByRole('region', { name: 'Conteneurs en anomalie' }).getByText('conteneur-boucle')).toBeVisible();
  const anomalies = await page.getByRole('region', { name: 'Conteneurs en anomalie' }).locator('.ds-item__title').allInnerTexts();
  expect(anomalies).toEqual(['conteneur-boucle', 'conteneur-gourmand']);   // restart loop (critical) before memory pressure
  await expect(page.getByRole('region', { name: 'Espace Docker récupérable' }).getByText(/rien n’est supprimé automatiquement/)).toBeVisible();
  await expect(page.getByRole('region', { name: 'Proxmox' }).getByText('1 / 2')).toBeVisible();
  const backups = page.getByRole('region', { name: 'Sauvegardes' });
  await expect(backups.getByText('invité-deux')).toBeVisible(); await expect(backups.getByText('Aucune sauvegarde')).toBeVisible(); await expect(backups.getByText('invité-un')).toBeVisible();
  const certs = page.getByRole('region', { name: 'Certificats à renouveler' });
  await expect(certs.getByText('cert-bientot')).toBeVisible(); await expect(certs.getByText('cert-loin')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'AdGuard Home' }).getByText('Active')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Uptime Kuma' }).getByText('sonde-panne')).toBeVisible();
  const hh = page.getByRole('region', { name: 'Mesure d’une machine' });
  await expect(hh.getByText('Hôte-Alpha')).toBeVisible(); await expect(hh.getByText(/Dernière mesure/)).toBeVisible(); await expect(hh.getByText('31 %')).toBeVisible();
  // one request per source for the whole page, however many cards read it
  expect(calls['/api/containers/summary']).toBe(1); expect(calls['/api/proxmox/overview']).toBe(1); expect(calls['/api/infra/h1/series']).toBe(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test('when sources fail, widgets say so instead of showing zeros or a calm state', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await mount(page, { backupsOk: false, hostSeries: false });
  await page.goto('/homelab');
  await expect(page.getByRole('region', { name: 'Sauvegardes' }).getByText('Les sauvegardes n’ont pas pu être lues.')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Mesure d’une machine' }).getByText('Prometheus n’est pas configuré')).toBeVisible();
});

test('axe, dark and light', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await mount(page);
  await page.goto('/homelab'); await expect(page.getByRole('region', { name: 'Docker', exact: true })).toBeVisible(); await expect(page.getByRole('region', { name: 'Mesure d’une machine' }).getByText('31 %')).toBeVisible();
  for (const theme of ['dark', 'light']) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme); await page.waitForTimeout(600);
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`), theme).toEqual([]);
  }
});
