import { test, expect } from '@playwright/test';
import { mockApi, newState } from './dashboard-fixtures';

// Confidentialité côté interface : la navigation Homelab disparaît sans droit technique, l'accès direct est expliqué,
// et un compte restreint ne voit des compteurs d'alertes que si la permission lui a été donnée (le serveur filtre dans tous les cas).
const viewer = (extra: Record<string, unknown>) => ({ id: 'v', email: 'v@example.invalid', displayName: 'Lectrice', role: 'viewer', techScope: 'restricted', ...extra });
const withCockpit = (s: ReturnType<typeof newState>) => { s.dashboards = [{ id: 'hl', name: 'Cockpit', isDefault: true, version: 1, position: 0, target: 'homelab', config: { schema: 1, items: [{ id: 'st', type: 'cockpit-status', format: 'standard', settings: {} }], layouts: { desktop: [{ i: 'st', x: 0, y: 0, w: 12, h: 'auto', hidden: false }], mobile: [{ i: 'st', order: 0, hidden: false }] } } }]; };
const alert = (id: number, severity: string) => ({ id, category: 'alert', severity, source: 'host:h1', message: 'Serveur A : état', created_at: '2026-01-01T00:00:00Z', active: 1 });

test('restricted account WITHOUT the alerts permission: no alert counter in the Cockpit', async ({ page }) => {
  const s = newState(); s.user = viewer({ techAccess: true, alertsView: false }); s.alerts = [alert(1, 'critical')] as never;
  withCockpit(s); await mockApi(page, s); await page.goto('/homelab');
  await expect(page.getByText('Machines opérationnelles').first()).toBeVisible();
  await expect(page.getByText('Alertes critiques')).toHaveCount(0);
  await expect(page.getByText('Avertissements')).toHaveCount(0);
});

test('restricted account WITH the alerts permission sees the counters', async ({ page }) => {
  const s = newState(); s.user = viewer({ techAccess: true, alertsView: true }); s.alerts = [alert(1, 'critical')] as never;
  withCockpit(s); await mockApi(page, s); await page.goto('/homelab');
  await expect(page.getByText('Alertes critiques').first()).toBeVisible();
});

test('account without any technical right: no Homelab navigation, direct access explained', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const s = newState(); s.user = viewer({ techAccess: false, alertsView: false });
  await mockApi(page, s); await page.goto('/homelab');
  await expect(page.getByText('Vous n’avez accès à aucune ressource Homelab.')).toBeVisible();
  await expect(page.getByRole('navigation').getByRole('link', { name: /Infrastructure|Services|Cockpit/ })).toHaveCount(0);
  await page.goto('/events');
  await expect(page.getByText('Vous n’avez accès à aucune ressource Homelab.')).toBeVisible();
});
