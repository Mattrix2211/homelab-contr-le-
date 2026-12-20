import { test, expect, type Page } from '@playwright/test';
import { mockApi, newState } from './dashboard-fixtures';

const box = async (page: Page, name: string) => (await page.getByRole('region', { name }).boundingBox())!;

test('desktop: really drag and resize a widget (stored as numbers), layout survives a reload', async ({ browser }) => {
  const s = newState();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 1400 } });   // tall enough to reach the resize handle
  const page = await ctx.newPage(); await mockApi(page, s);
  await page.goto('/');
  await page.getByRole('button', { name: 'Personnaliser' }).click();
  const before = await box(page, 'Finances');
  const head = page.getByRole('region', { name: 'Finances' }).locator('.widget__head--drag');
  await expect(page.getByRole('button', { name: 'Terminer' })).toBeVisible();
  await page.waitForTimeout(400);   // edit mode: the grid only becomes draggable after it re-rendered
  const fx = () => s.puts.at(-1)?.layouts.desktop.find((c) => c.i === 'finance')?.x ?? -1;
  // a gesture started on the very frame the grid switches mode can be ignored: repeat the same real gesture until the move is stored
  for (let attempt = 0; attempt < 3 && fx() <= 0; attempt++) {
    const hb = (await head.boundingBox())!;
    await page.mouse.move(hb.x + 20, hb.y + 10); await page.mouse.down();
    await page.mouse.move(hb.x + 420, hb.y + 140, { steps: 12 }); await page.mouse.up();
    await page.waitForTimeout(500);
  }
  await expect.poll(fx).toBeGreaterThan(0);
  // the grid animates the move (CSS transform transition): measure once it settles instead of at the first frame
  await expect.poll(async () => { const m = await box(page, 'Finances'); return Math.abs(m.x - before.x) + Math.abs(m.y - before.y); }, { timeout: 5000 }).toBeGreaterThan(50);
  await page.waitForTimeout(600);
  const handle = (await page.locator('.react-grid-item', { has: page.getByRole('region', { name: 'Finances' }) }).locator('.react-resizable-handle-se').boundingBox())!;
  const h0 = (await box(page, 'Finances')).height;
  await page.mouse.move(handle.x + 5, handle.y + 5); await page.mouse.down();
  await page.mouse.move(handle.x + 5, handle.y + 160, { steps: 10 }); await page.mouse.up();
  await expect.poll(async () => (await box(page, 'Finances')).height).toBeGreaterThan(h0 + 50);
  await expect.poll(() => s.puts.at(-1)?.layouts.desktop.find((c) => c.i === 'finance')?.h).toBeGreaterThan(5);
  await page.getByRole('button', { name: 'Terminer' }).click();
  await page.waitForTimeout(500);
  const finBox = await box(page, 'Finances');
  await page.reload();
  await expect.poll(async () => Math.round((await box(page, 'Finances')).x)).toBe(Math.round(finBox.x));
  expect(Math.round((await box(page, 'Finances')).height)).toBe(Math.round(finBox.height));
  await ctx.close();
});

test('automatic height follows the content: a tall list grows its card without any manual resize', async ({ page }) => {
  const s = newState();
  s.alerts = Array.from({ length: 9 }, (_, i) => ({ id: 'a' + i, severity: 'warning', message: 'Alerte exemple ' + i, created_at: '2026-01-01T00:00:00Z' }));
  const cfg = s.dashboards[0].config;
  cfg.items.find((i) => i.id === 'alerts')!.settings = { limit: 9 };
  cfg.layouts.desktop.find((c) => c.i === 'alerts')!.h = 'auto';
  await mockApi(page, s);
  await page.setViewportSize({ width: 1280, height: 1400 });
  await page.goto('/');
  await expect(page.getByText('Alerte exemple 8')).toBeVisible();
  const r = page.getByRole('region', { name: 'Alertes' });
  await expect.poll(async () => (await r.boundingBox())!.height).toBeGreaterThan(300);
  await expect(page.getByText('Alerte exemple 8')).toBeInViewport();                // nothing is clipped
  await expect.poll(() => r.locator('.widget__body').evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);   // settled: nothing clipped
});
