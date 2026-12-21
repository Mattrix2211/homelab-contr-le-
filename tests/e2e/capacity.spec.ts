import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Capacity panel (Supervision): honest forecast (range + confidence, or "insufficient history"), rankings with their source, storage "not measurable". API mocked, fictitious data.
const view = (over: Record<string, unknown> = {}) => ({
  checkedAt: new Date().toISOString(), available: true, reason: null,
  thresholds: { diskWarnPercent: 80, diskCritPercent: 90, forecastWarnDays: 30, minHistoryDays: 7 },
  disks: [
    { hostId: 'h1', hostName: 'Docker (LXC)', mountpoint: '/', usedPercent: 71.4, level: 'ok', trend: { recentAvg: 70, priorAvg: 63, delta: 7, abnormal: false },
      forecast: { kind: 'growing', historyDays: 30, points: 720, slopePerDay: 0.9, daysToFull: 31.8, daysToFullRange: [24.2, 44.9], confidence: 'correcte', r2: 0.93, note: 'Estimation…' } },
    { hostId: 'h1', hostName: 'Docker (LXC)', mountpoint: '/mnt/data', usedPercent: 41, level: 'ok', trend: null, forecast: { kind: 'stable', historyDays: 30, points: 720, slopePerDay: 0.01, daysToFull: null, daysToFullRange: null, confidence: null, r2: 0.1, note: 'Stable' } },
    { hostId: 'h2', hostName: 'NAS', mountpoint: '/mnt/tank', usedPercent: 55, level: 'ok', trend: null, forecast: { kind: 'insufficient_history', historyDays: 2.1, points: 50, slopePerDay: null, daysToFull: null, daysToFullRange: null, confidence: null, r2: null, note: 'Historique insuffisant' } },
  ],
  hostTrends: [{ hostId: 'h1', hostName: 'Docker (LXC)', metric: 'cpu', trend: { recentAvg: 58, priorAvg: 31, delta: 27, abnormal: true } }],
  topCpu: { source: 'cadvisor', items: [{ name: 'frigate', value: 38.5 }, { name: 'grafana', value: 3.1 }] },
  topRam: { source: 'agent', items: [{ name: 'frigate', value: 1900 }, { name: 'mealie', value: 280 }] },
  topStorage: { measurable: false, reason: 'Il faudrait « docker system df -v » côté agent Docker.' }, ...over,
});

async function mount(page: Page, role: string, cap: unknown, status = 200) {
  await page.route('**/*', (r) => (new URL(r.request().url()).hostname === '127.0.0.1' ? r.continue() : r.abort()));
  await page.routeWebSocket('**/*', (s) => s.close());
  const puts: unknown[] = [];
  await page.route((u) => u.pathname.startsWith('/api/'), async (route) => {
    const req = route.request(), p = new URL(req.url()).pathname; let body: unknown = {};
    if (p === '/api/auth/me') body = { user: { id: 'u', email: 'a@example.invalid', displayName: 'Fictif', role, techScope: 'all', techAccess: true }, csrfToken: 'c' };
    else if (p === '/api/capacity/thresholds') { puts.push(req.postDataJSON()); body = { thresholds: {}, view: view({ thresholds: { diskWarnPercent: 70, diskCritPercent: 85, forecastWarnDays: 30, minHistoryDays: 7 } }) }; }
    else if (p === '/api/capacity') { await route.fulfill({ status, json: cap as object }); return; }
    else if (p === '/api/metrics/available') body = { available: true };
    else if (p === '/api/hosts') body = { hosts: [] };
    else if (p === '/api/anomalies') body = { anomalies: [], checkedAt: null };
    else if (p === '/api/uptime-kuma/monitors') body = { available: false, monitors: [] };
    else if (p === '/api/households/me') body = { households: [] };
    else if (p === '/api/me/notifications') body = { notifications: [], unread: 0 };
    else if (p === '/api/me/channels') body = { channels: [] };
    await route.fulfill({ json: body });
  });
  return puts;
}

test('capacity: a date is always a range with its confidence; short history gives no date; storage ranking says it is not measurable', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mount(page, 'operator', view());
  await page.goto('/monitoring');
  const panel = page.getByTestId('capacity-panel');
  await expect(panel).toBeVisible();
  const disks = panel.getByTestId('capacity-disk');
  await expect(disks).toHaveCount(3);
  await expect(disks.nth(0)).toContainText('24 à 45 jours'); await expect(disks.nth(0)).toContainText('confiance correcte');
  await expect(disks.nth(1)).toContainText('Stable');
  await expect(disks.nth(2)).toContainText('historique trop court'); await expect(disks.nth(2)).not.toContainText(/\d+ j à/);
  await expect(panel.getByTestId('capacity-abnormal')).toContainText('31 % → 58 %');
  await expect(panel).toContainText('source cAdvisor'); await expect(panel).toContainText('source agent Docker');
  await expect(panel.getByTestId('capacity-storage-note')).toContainText('non mesurable');
  await expect(panel.getByRole('button', { name: 'Seuils d’alerte' })).toHaveCount(0);   // not an administrator
  const r = await new AxeBuilder({ page }).include('[data-testid="capacity-panel"]').withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
});

test('capacity: an administrator edits the thresholds; without Prometheus the panel says why instead of inventing figures; a failure is not an empty state', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const puts = await mount(page, 'admin', view());
  await page.goto('/monitoring');
  await page.getByRole('button', { name: 'Seuils d’alerte' }).click();
  await page.getByLabel('Avertissement disque (%)').fill('70'); await page.getByLabel('Critique disque (%)').fill('85');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect.poll(() => puts.length).toBe(1);
  expect(puts[0]).toMatchObject({ diskWarnPercent: 70, diskCritPercent: 85, forecastWarnDays: 30, minHistoryDays: 7 });

  const p2 = await page.context().newPage(); await mount(p2, 'operator', view({ available: false, reason: 'Prometheus n’est pas configuré : pas d’historique, donc ni prévision ni tendance.', disks: [], hostTrends: [] }));
  await p2.goto('/monitoring'); await expect(p2.getByTestId('capacity-reason')).toContainText('Prometheus n’est pas configuré'); await expect(p2.getByTestId('capacity-disk')).toHaveCount(0);

  const p3 = await page.context().newPage(); await mount(p3, 'operator', { error: 'boom' }, 502);
  await p3.goto('/monitoring'); await expect(p3.getByTestId('capacity-error')).toContainText('indisponibles');
});

test('capacity: no horizontal overflow on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mount(page, 'operator', view());
  await page.goto('/monitoring'); await page.getByRole('radio', { name: /Capacité/ }).click(); await expect(page.getByTestId('capacity-panel')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
});
