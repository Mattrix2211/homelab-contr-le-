import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { mockApi, newState } from './dashboard-fixtures';

// Shared design system: .btn--primary must stay readable (WCAG AA, 4.5:1) in both themes, for every accent preset,
// at rest, on hover and on keyboard focus.
const ACCENTS = ['#00b4d8', '#6366f1', '#10b981', '#f59e0b', '#ec4899', '#ef4444'];
for (const theme of ['light', 'dark'] as const) for (const accent of ACCENTS) {
  test(`btn--primary contrast ${theme} ${accent}`, async ({ page }) => {
    await mockApi(page, newState());
    await page.route('**/api/preferences/appearance', (r) => r.fulfill({ json: { appearance: { theme, accent, density: 'comfortable', navHidden: [], navOrder: [] } } }));   // registered last = wins
    await page.goto('/');
    await expect(page.getByRole('region', { name: 'Tâches' })).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe(theme);
    await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue('--accent'))).toBe(accent);
    await page.evaluate(() => { const d = document.createElement('div'); d.id = 'probe'; d.className = 'ds-card'; d.style.cssText = 'position:fixed;top:80px;left:80px;z-index:9999;padding:16px;display:flex;gap:12px'; d.innerHTML = '<button id="pp" class="btn btn--primary">Enregistrer</button><button class="btn btn--sm btn--primary">Créer</button>'; document.body.appendChild(d); });
    const scan = async (label: string) => {
      const r = await new AxeBuilder({ page }).include('#probe').withRules(['color-contrast']).analyze();
      expect(r.violations.map((v) => v.nodes.map((n) => n.any[0]?.message)), label).toEqual([]);
    };
    await scan('rest');
    await page.locator('#pp').hover(); await page.waitForTimeout(250); await scan('hover');
    await page.mouse.move(0, 0); await page.locator('#pp').focus(); await page.waitForTimeout(250); await scan('focus');
  });
}
