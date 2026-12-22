import { test, expect, type Page } from '@playwright/test';
import { mockApi, lab } from './dashboard-fixtures';

// V4 regression: the Cockpit machine panel used to render INSIDE its widget. react-grid-layout moves every widget with a CSS
// transform, which turns a `position: fixed` descendant into "fixed to the widget": the top of the panel went under the top
// bar, sibling cards painted over it and the scrim stopped at the widget edge (worse once the page was scrolled).
// Every drawer / modal / palette now goes through components/ModalLayer (portal in <body>, inert page behind, focus kept).

const VIEWPORTS = [
  { name: 'bureau', width: 1440, height: 900 },
  { name: 'tablette', width: 820, height: 1100 },
  { name: 'téléphone', width: 390, height: 844 },
] as const;

async function setTheme(page: Page, theme: 'light' | 'dark') {
  await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
}

// what really sits at a point of the window (not what the CSS claims)
const hit = (page: Page, x: number, y: number) => page.evaluate(([px, py]) => {
  const el = document.elementFromPoint(px, py) as HTMLElement | null;
  return { inDrawer: !!el?.closest('.drawer'), isOverlay: !!el?.classList.contains('overlay'), inCard: !!el?.closest('.react-grid-item') };
}, [x, y]);

for (const vp of VIEWPORTS) {
  for (const theme of ['dark', 'light'] as const) {
    test(`panneau machine du Cockpit après défilement — ${vp.name}, thème ${theme}`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await mockApi(page, lab());
      await page.goto('/homelab');
      await expect(page.getByRole('heading', { name: 'Cockpit' })).toBeVisible();
      await setTheme(page, theme);

      const machine = page.getByRole('region', { name: 'Machines' }).getByText('Proxmox').first();
      await machine.scrollIntoViewIfNeeded();
      await page.mouse.wheel(0, 260);
      await page.waitForTimeout(200);
      const before = await page.evaluate(() => ({ y: window.scrollY, h: document.documentElement.scrollHeight }));
      await machine.click();

      const dlg = page.getByRole('dialog', { name: 'Proxmox' });
      await expect(dlg).toBeVisible();
      await expect(dlg).toContainText('Actif depuis');
      await page.waitForTimeout(400);                                     // slide-in animation

      // 1. structure: the layer is a direct child of <body>, whatever the dashboard grid does
      expect(await dlg.evaluate((d) => d.closest('.overlay')?.parentElement === document.body)).toBe(true);

      // 2. geometry: anchored to the right edge, full visible height, scrim over the whole window
      const box = (await dlg.boundingBox())!;
      expect(Math.round(box.x + box.width)).toBe(vp.width);
      expect(Math.round(box.y)).toBe(0);
      expect(Math.round(box.height)).toBe(vp.height);
      const ov = await page.locator('.overlay').evaluate((o) => { const r = o.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; });
      expect(ov).toEqual([0, 0, vp.width, vp.height]);

      // 3. real stacking: the header (title + close) is what the user clicks, nothing paints over the panel
      const close = dlg.getByRole('button', { name: 'Fermer' });
      const cb = (await close.boundingBox())!;
      expect(cb.y).toBeGreaterThanOrEqual(0);
      expect((await hit(page, cb.x + cb.width / 2, cb.y + cb.height / 2)).inDrawer).toBe(true);
      for (const fy of [0.05, 0.3, 0.6, 0.95]) expect((await hit(page, box.x + box.width / 2, box.y + box.height * fy)).inDrawer).toBe(true);

      // 4. nothing behind can be reached: the scrim catches the click, the page is inert, the scroll position is frozen
      if (box.x > 30) {
        const h = await hit(page, 8, vp.height / 2);
        expect(h.isOverlay).toBe(true);
        expect(h.inCard).toBe(false);
      }
      expect(await page.evaluate(() => document.getElementById('root')!.hasAttribute('inert'))).toBe(true);
      expect(await page.evaluate(() => window.scrollY)).toBe(before.y);

      // 5. focus is inside the dialog and Tab never leaves it
      for (let i = 0; i < 6; i++) { await page.keyboard.press('Tab'); expect(await page.evaluate(() => !!document.activeElement?.closest('.drawer'))).toBe(true); }

      // 6. Escape closes, focus and scroll come back
      await page.keyboard.press('Escape');
      await expect(dlg).toHaveCount(0);
      expect(await page.evaluate(() => document.getElementById('root')!.hasAttribute('inert'))).toBe(false);
      expect(await page.evaluate(() => window.scrollY)).toBe(before.y);
      expect(await page.evaluate(() => document.documentElement.style.overflow)).toBe('');
      expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(before.h);
    });
  }
}

test('le panneau se ferme au clic extérieur, et un clic dans le panneau ne le ferme pas', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockApi(page, lab());
  await page.goto('/homelab');
  await page.getByRole('region', { name: 'Machines' }).getByText('NAS').first().click();
  const dlg = page.getByRole('dialog', { name: 'NAS' });
  await expect(dlg).toBeVisible();
  await dlg.getByText('Actif depuis').click();
  await expect(dlg).toBeVisible();
  await page.mouse.click(10, 450);
  await expect(dlg).toHaveCount(0);
});

test('une carte du Cockpit ne peut pas recouvrir le panneau, même en le rouvrant après défilement', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 700 });
  await mockApi(page, lab());
  await page.goto('/homelab');
  for (const y of [0, 300, 900]) {
    await page.evaluate((v) => window.scrollTo(0, v), y);
    const machine = page.getByRole('region', { name: 'Machines' }).getByText('Proxmox').first();
    await machine.scrollIntoViewIfNeeded();
    await machine.click();
    const dlg = page.getByRole('dialog', { name: 'Proxmox' });
    await expect(dlg).toBeVisible();
    await page.waitForTimeout(350);
    const box = (await dlg.boundingBox())!;
    for (const fy of [0.02, 0.5, 0.98]) expect((await hit(page, box.x + 40, box.y + box.height * fy)).inCard).toBe(false);
    await page.keyboard.press('Escape');
    await expect(dlg).toHaveCount(0);
  }
});

test('la palette de recherche (Ctrl+K) utilise la même couche : fermeture par Échap et retour du focus', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockApi(page, lab());
  await page.goto('/homelab');
  await expect(page.getByRole('heading', { name: 'Cockpit' })).toBeVisible();
  await page.keyboard.press('Control+k');
  const dlg = page.getByRole('dialog', { name: 'Recherche' });
  await expect(dlg).toBeVisible();
  await expect(dlg.locator('input')).toBeFocused();
  expect(await dlg.evaluate((d) => d.closest('.overlay')?.parentElement === document.body)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(dlg).toHaveCount(0);
});
