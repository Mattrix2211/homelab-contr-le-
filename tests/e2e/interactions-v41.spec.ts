import { test, expect, type Page } from '@playwright/test';
import { mockApi, lab } from './dashboard-fixtures';

// V4.1 — real interaction checks on the Homelab pages (synthetic data): cards, drawers, menus, notification centre, tooltips, filters, search, close, scroll, resize.
const PAGES = ['/homelab', '/infrastructure', '/incidents', '/services', '/storage', '/network', '/home-assistant', '/monitoring', '/events', '/infrastructure/pve', '/parametres'];
// endpoints the shared lab fixture does not know, answered with the real response shapes (empty but valid)
async function extra(page: Page) {
  await page.route((u) => ['/api/administration/me', '/api/incidents', '/api/incidents/probes', '/api/incidents/availability', '/api/home-assistant/entities-health', '/api/home-assistant/diagnostic', '/api/incidents/overview'].includes(u.pathname), (r) => {
    const p = new URL(r.request().url()).pathname; const j = (b: unknown) => r.fulfill({ json: b });
    if (p === '/api/administration/me') return j({ permissions: { 'logs.view': true, 'proxmox.actions': false }, proxmoxActionsEnabled: false });
    if (p === '/api/incidents') return j({ incidents: [], neutral: true });
    if (p === '/api/incidents/probes') return j({ instances: [], disagreements: [] });
    if (p === '/api/incidents/availability') return j({ days: 30, since: new Date().toISOString(), recordedSince: null, resources: [], probes: [] });
    if (p === '/api/home-assistant/entities-health') return j({ available: false });
    if (p === '/api/home-assistant/diagnostic') return j({ available: false, steps: [], verdict: 'Non configuré', checks: [] });
    return j({});
  });
}
async function open(page: Page, path: string, w = 1440, h = 900) {
  const errors: string[] = []; page.on('pageerror', (e) => errors.push(String(e)));
  const s = lab(); s.notifications = [{ id: 'n1', title: 'Grafana est arrêté', body: 'Service critique', createdAt: new Date().toISOString(), readAt: null, link: '/services' }] as never;
  await mockApi(page, s); await extra(page); await page.setViewportSize({ width: w, height: h }); await page.goto(path); await page.waitForTimeout(600); return errors;
}
const inViewport = (page: Page, sel: string) => page.evaluate((q) => { const e = document.querySelector(q)!.getBoundingClientRect(); return e.left >= -0.5 && e.right <= innerWidth + 0.5 && e.top >= -0.5 && e.bottom <= innerHeight + 0.5; }, sel);

test.describe('interactions Homelab V4.1', () => {
  for (const [w, h] of [[1440, 900], [390, 844]] as const) {
    test(`chaque page Homelab se charge sans erreur ni débordement horizontal (${w}×${h})`, async ({ page }) => {
      const errors: string[] = []; page.on('pageerror', (e) => errors.push(String(e)));
      await mockApi(page, lab()); await extra(page); await page.setViewportSize({ width: w, height: h });
      for (const p of PAGES) {
        page.removeAllListeners('pageerror'); page.on('pageerror', (e) => errors.push(`${p}: ${String(e)}`));
        await page.goto(p); await page.waitForTimeout(350);
        const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        expect(over, `${p} déborde de ${over}px`).toBeLessThanOrEqual(1);
      }
      expect(errors).toEqual([]);
    });
  }
  for (const [w, h] of [[1440, 900], [360, 740]] as const) {
    test(`centre de notifications (${w}×${h}) : s’ouvre dans la fenêtre, se ferme par Échap, par clic extérieur, rend le focus`, async ({ page }) => {
      await open(page, '/services', w, h);
      const bell = page.getByRole('button', { name: 'Notifications' }); await bell.focus(); await bell.click();
      const panel = page.getByRole('region', { name: 'Notifications récentes' }); await expect(panel).toBeVisible();
      const box = await panel.boundingBox(); expect(box!.x).toBeGreaterThanOrEqual(0); expect(box!.x + box!.width).toBeLessThanOrEqual(w + 0.5);
      await page.keyboard.press('Escape'); await expect(panel).toBeHidden(); await expect(bell).toBeFocused();
      await bell.click(); await expect(panel).toBeVisible(); await page.mouse.click(5, h - 5); await expect(panel).toBeHidden();
    });
  }
  test('Services : filtre, recherche, fiche conteneur (Échap ferme, défilement restauré)', async ({ page }) => {
    await open(page, '/services');
    const search = page.getByRole('searchbox').first(); if (await search.count()) { await search.fill('graf'); await expect(page.getByText('grafana').first()).toBeVisible(); await search.fill(''); }
    await page.mouse.wheel(0, 150); const y0 = await page.evaluate(() => scrollY);
    await page.getByText('frigate').first().click(); const dlg = page.getByRole('dialog'); await expect(dlg).toBeVisible();
    await page.waitForTimeout(500); expect(await inViewport(page, '.drawer')).toBe(true);
    await page.keyboard.press('Escape'); await expect(dlg).toBeHidden(); expect(await page.evaluate(() => scrollY)).toBe(y0);
  });
  test('fiche ouverte puis fenêtre redimensionnée en téléphone : le panneau passe pleine largeur et reste utilisable', async ({ page }) => {
    await open(page, '/services'); await page.getByText('frigate').first().click(); await expect(page.getByRole('dialog')).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(300);
    const r = await page.evaluate(() => { const d = document.querySelector('.drawer')!.getBoundingClientRect(); return { w: Math.round(d.width), right: Math.round(d.right), vw: innerWidth }; });
    expect(r.w).toBe(r.vw); expect(r.right).toBe(r.vw);
    await page.locator('.drawer__close').click(); await expect(page.getByRole('dialog')).toBeHidden();
  });
  test('Infrastructure : carte du graphe → fiche, Échap ferme, la sélection ne bloque pas la page', async ({ page }) => {
    await open(page, '/infrastructure');
    const card = page.locator('.topo-card').first(); if (await card.count()) { await card.click(); await expect(page.getByRole('dialog')).toBeVisible(); await page.keyboard.press('Escape'); await expect(page.getByRole('dialog')).toBeHidden(); }
  });
  test('infobulle ⓘ : s’ouvre dans la fenêtre sur téléphone, Échap ferme, le focus revient', async ({ page }) => {
    let found = 0;
    for (const p of ['/homelab', '/incidents', '/services', '/monitoring', '/network', '/storage', '/infrastructure/pve', '/parametres']) {
      await open(page, p, 390, 844); const info = page.locator('button.info-btn').first(); if (await info.count() === 0) continue;
      found++; await info.scrollIntoViewIfNeeded(); await info.focus(); await info.click(); const pop = page.locator('dialog.info-pop[open]'); await expect(pop).toBeVisible(); await page.waitForTimeout(300);
      expect(await inViewport(page, 'dialog.info-pop[open]'), p).toBe(true); await page.keyboard.press('Escape'); await expect(pop).toBeHidden(); await expect(info).toBeFocused();
    }
    expect(found).toBeGreaterThan(0);
  });
  test('Cockpit : la palette Ctrl+K s’ouvre et se ferme depuis chaque page', async ({ page }) => {
    for (const p of ['/homelab', '/services', '/monitoring']) { await open(page, p); await page.keyboard.press('Control+k'); await expect(page.getByRole('dialog', { name: 'Recherche' })).toBeVisible(); await page.keyboard.press('Escape'); await expect(page.getByRole('dialog', { name: 'Recherche' })).toBeHidden(); }
  });
});
