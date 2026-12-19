import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { mockApi, newState } from './dashboard-fixtures';

// Automated checks only: not a WCAG conformance proof (keyboard behaviour is covered by the functional specs).
for (const theme of ['light', 'dark'] as const) {
  test(`axe (${theme}): dashboard, edit mode, catalogue and settings dialogs have no serious/critical violation`, async ({ browser }) => {
    const ctx = await browser.newContext({ colorScheme: theme, viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage(); await mockApi(page, newState());
    await page.addInitScript((t) => localStorage.setItem('squale-theme', t), theme);
    const scan = async (label: string) => {
      // automatic heights settle a few frames after the first paint (cards are measured): scan once the card sizes stopped changing
      let prev = '', same = 0;
      for (let k = 0; k < 40 && same < 3; k++) {
        const now = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.widget--cell')].map((e) => Math.round(e.getBoundingClientRect().height)).join(','));
        same = now === prev ? same + 1 : 0; prev = now; await page.waitForTimeout(150);
      }
      const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
      const bad = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
      expect(bad, label).toEqual([]);
    };
    await page.goto('/');
    await expect(page.getByRole('region', { name: 'Tâches' })).toBeVisible();
    await scan('view');
    await page.getByRole('button', { name: 'Personnaliser' }).click();
    await scan('edit mode');
    await page.getByRole('button', { name: 'Ajouter un widget' }).click();
    await scan('catalogue');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Actions pour Alertes' }).click();
    await page.getByRole('menuitem', { name: 'Réglages' }).click();
    await scan('settings');
    await ctx.close();
  });
}

test('keyboard only: every editing gesture has a button alternative and the menu closes with Escape', async ({ page }) => {
  await mockApi(page, newState());
  await page.goto('/');
  const perso = page.getByRole('button', { name: 'Personnaliser' });
  await expect(perso).toBeEnabled(); await perso.focus(); await page.keyboard.press('Enter');
  const menu = page.getByRole('button', { name: 'Actions pour Tâches' });
  await menu.focus(); await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitem', { name: 'Réglages' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menuitem', { name: 'Réglages' })).toHaveCount(0);
  await expect(menu).toBeFocused();
  await expect(page.getByRole('button', { name: 'Monter Tâches' })).toBeDisabled();         // first
  await expect(page.getByRole('button', { name: 'Descendre Tâches' })).toBeEnabled();
  await page.getByRole('button', { name: 'Descendre Tâches' }).focus(); await page.keyboard.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: '' }).first()).toBeAttached();
  await page.keyboard.press('Control+z');
  await expect(page.getByRole('button', { name: 'Rétablir' })).toBeEnabled();
});
