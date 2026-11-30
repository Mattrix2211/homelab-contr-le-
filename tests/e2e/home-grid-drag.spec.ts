import { test, expect, type Page, type BrowserContext } from '@playwright/test';

type Layout = { widgets: { id: string; visible: boolean; size: string; x?: number; y?: number; w?: number; h?: number }[]; mobileOrder?: string[] } | null;
async function setup(ctx: BrowserContext, state: { layout: Layout }): Promise<Page> {
 const page = await ctx.newPage();
 await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
 await page.routeWebSocket('**/*', socket => socket.close());
 await page.route(url => url.pathname.startsWith('/api/'), async route => {
  const p = new URL(route.request().url()).pathname; let body: unknown = {};
  if (p === '/api/auth/me') body = { user: { id: 'f', email: 'f@example.invalid', displayName: 'Fictif', role: 'admin' }, csrfToken: 'c' };
  else if (p === '/api/preferences/home-layout') { if (route.request().method() === 'PUT') { state.layout = route.request().postDataJSON(); body = { ok: true }; } else body = { layout: state.layout }; }
  else if (p === '/api/households/me') body = { households: [] }; else if (p === '/api/org/spaces') body = { spaces: [] };
  else if (p === '/api/hosts') body = { hosts: [], generatedAt: '2026-01-01T00:00:00Z' }; else if (p === '/api/services') body = { services: [] };
  else if (p === '/api/events/alerts') body = { alerts: [] }; else if (p === '/api/events') body = { events: [] };
  else if (p === '/api/me/notifications') body = { notifications: [], unread: 0 }; else if (p === '/api/me/channels') body = { channels: [] };
  await route.fulfill({ json: body });
 });
 return page;
}
const box = async (page: Page, name: string) => (await page.getByRole('region', { name }).boundingBox())!;

test('desktop: really drag and resize a widget, layout survives a reload; a phone reorder leaves the desktop layout intact', async ({ browser }) => {
 const state: { layout: Layout } = { layout: null };
 const desk = await browser.newContext({ viewport: { width: 1280, height: 1400 } });   // tall enough to drag the resize handle without leaving the viewport
 const page = await setup(desk, state);
 await page.goto('/');
 await page.getByRole('button', { name: 'Personnaliser' }).click();
 const before = await box(page, 'Finances');
 // drag by the header (not by a button) to the right/down
 const head = page.getByRole('region', { name: 'Finances' }).locator('.widget__head--drag');
 const hb = (await head.boundingBox())!;
 await page.mouse.move(hb.x + 20, hb.y + 10); await page.mouse.down();
 await page.mouse.move(hb.x + 420, hb.y + 140, { steps: 12 }); await page.mouse.up();
 await expect.poll(() => state.layout?.widgets.find(w => w.id === 'finance')?.x ?? -1).toBeGreaterThan(0);
 const moved = await box(page, 'Finances');
 expect(Math.abs(moved.x - before.x) + Math.abs(moved.y - before.y)).toBeGreaterThan(50);
 await page.waitForTimeout(600); // the grid animates the drop: grab the handle only once it stopped moving
 // resize with the corner handle
 const fin = page.getByRole('region', { name: 'Finances' });
 const handle = (await fin.locator('.react-resizable-handle-se').boundingBox())!;
 const h0 = (await box(page, 'Finances')).height; // grow DOWNWARDS: the widget may already touch the right edge after the drag
 await page.mouse.move(handle.x + 5, handle.y + 5); await page.mouse.down();
 await page.mouse.move(handle.x + 5, handle.y + 160, { steps: 10 }); await page.mouse.up();
 await expect.poll(async () => (await box(page, 'Finances')).height).toBeGreaterThan(h0 + 50);
 await expect.poll(() => state.layout?.widgets.find(w => w.id === 'finance')?.h ?? 0).toBeGreaterThan(5);
 await page.getByRole('button', { name: 'Terminer' }).click();
 const saved = JSON.parse(JSON.stringify(state.layout));
 await page.waitForTimeout(500); // let the grid finish snapping before measuring
 const finBox = await box(page, 'Finances');
 await page.reload();
 await expect.poll(async () => Math.round((await box(page, 'Finances')).x)).toBe(Math.round(finBox.x));
 expect(Math.round((await box(page, 'Finances')).height)).toBe(Math.round(finBox.height));
 // phone: reorder on a phone only changes mobileOrder
 const ph = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
 const mp = await setup(ph, state);
 await mp.goto('/');
 await mp.getByRole('button', { name: 'Personnaliser' }).click();
 await mp.getByRole('button', { name: 'Descendre Tâches' }).click();
 await expect.poll(() => state.layout?.mobileOrder?.length ?? 0).toBeGreaterThan(0);
 expect(state.layout!.widgets).toEqual(saved.widgets); // desktop coordinates byte-for-byte unchanged
 await desk.close(); await ph.close();
});
