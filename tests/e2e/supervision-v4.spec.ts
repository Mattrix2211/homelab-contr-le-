import { test, expect } from '@playwright/test';
import { mockApi, newState } from './dashboard-fixtures';

// V4: on the real installation the Supervision page opened on the NAS whose Prometheus target is down (state "degraded", no measure) — an empty chart.
test('Supervision opens on a machine that really reports a measure, not on a degraded one without any figure', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const s = newState();
  s.hosts = [
    { id: 'nas', name: 'NAS fictif', role: 'Stockage', ip: '192.0.2.11', kind: 'standalone', status: 'degraded', state: 'degraded', stateReason: 'cible arrêtée' } as never,
    { id: 'pve', name: 'Hyperviseur fictif', role: 'Hyperviseur', ip: '192.0.2.10', kind: 'standalone', status: 'online', state: 'operational', cpuPercent: 8, ramPercent: 55 } as never,
  ];
  await mockApi(page, s);
  await page.goto('/monitoring');
  await expect(page.getByRole('button', { name: 'Hyperviseur fictif' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'NAS fictif' })).toHaveAttribute('aria-pressed', 'false');
  // an explicit choice always wins afterwards
  await page.getByRole('button', { name: 'NAS fictif' }).click();
  await expect(page.getByRole('button', { name: 'NAS fictif' })).toHaveAttribute('aria-pressed', 'true');
});
