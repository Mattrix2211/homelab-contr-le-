import { test, expect, type Page } from '@playwright/test';
// B3-02 design system behaviours on a real page (Organisation, synthetic data): creation dialog instead of a permanent form,
// first-field focus, double-submit protection, "⋯" menu keyboard + focus return, segmented control keyboard, full-screen dialog on phones.
let posts = 0; let puts: unknown[] = []; let saved: Record<string, string> = {};
async function mount(page: Page) {
 posts = 0; puts = [];
 await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
 await page.routeWebSocket('**/*', s => s.close());
 const tasks = [{ id: 't1', projectId: null, title: 'Tâche fictive', notes: '', dueDate: null, priority: 1, recurrence: 'none', remindDays: 0, assigneeId: null, doneAt: null }];
 await page.route(url => url.pathname.startsWith('/api/'), async route => {
  const req = route.request(); const p = new URL(req.url()).pathname; let body: unknown = {};
  if (p === '/api/auth/me') body = { user: { id: 'u1', email: 'a@example.invalid', displayName: 'Fictif', role: 'admin', techScope: 'all' }, csrfToken: 'c' };
  else if (p === '/api/preferences/space-choice' && req.method() === 'PUT') { const c = req.postDataJSON().choice; puts.push(c); saved = { ...saved, ...c }; body = { ok: true, choice: saved }; }
  else if (p === '/api/preferences/space-choice') body = { choice: saved };
  else if (p === '/api/org/spaces') body = { spaces: [{ spaceId: 's1', household: 'Foyer fictif', kind: 'common', canWrite: true }, { spaceId: 's2', household: 'Foyer fictif', kind: 'private', canWrite: true }] };
  else if (p === '/api/org/s1/tasks' && req.method() === 'POST') { posts++; await new Promise(r => setTimeout(r, 400)); return route.fulfill({ status: 201, json: { id: 't2' } }); }
  else if (p === '/api/org/s1/tasks') body = { tasks };
  else if (p === '/api/org/s1/overview') body = { overdue: 0, today: 0, next7: 1, open: 1 };
  else if (p === '/api/org/s1/projects') body = { projects: [] };
  else if (p === '/api/events/alerts') body = { alerts: [] }; else if (p === '/api/events') body = { events: [] };
  else if (p === '/api/households/me') body = { households: [] };
  else if (p === '/api/me/notifications') body = { notifications: [], unread: 0 }; else if (p === '/api/me/channels') body = { channels: [] };
  await route.fulfill({ json: body });
 });
 await page.goto('/organisation');
}

test('a creation dialog replaces the permanent form: focus on the title, submit locked until valid, one request on a double click', async ({ page }) => {
 await mount(page);
 await expect(page.getByLabel('Nouvelle tâche', { exact: true })).toHaveCount(0);            // no permanent form on the page
 await page.getByRole('button', { name: 'Nouvelle tâche' }).first().click();
 const dlg = page.getByRole('dialog', { name: 'Nouvelle tâche' });
 await expect(dlg).toBeVisible();
 await expect(dlg.getByLabel('Titre')).toBeFocused();
 const submit = dlg.getByRole('button', { name: 'Ajouter' });
 await expect(submit).toBeDisabled();
 await dlg.getByLabel('Titre').fill('Arroser les plantes');
 await expect(submit).toBeEnabled();
 await submit.dblclick();
 await expect(dlg).toHaveCount(0);
 expect(posts).toBe(1);
});

test('segmented control: arrow keys move the selection (roving tabindex)', async ({ page }) => {
 await mount(page);
 const tabs = page.getByRole('tablist', { name: 'Sections' });
 await tabs.getByRole('tab', { name: 'Tâches' }).focus();
 await page.keyboard.press('ArrowRight');
 await expect(tabs.getByRole('tab', { name: 'Projets' })).toHaveAttribute('aria-selected', 'true');
});

test('"⋯" menu: opens with the keyboard, Escape closes it and returns focus to its button', async ({ page }) => {
 await mount(page);
 const btn = page.getByRole('button', { name: 'Actions pour Tâche fictive' });
 await btn.focus(); await page.keyboard.press('Enter');
 await expect(page.getByRole('menu')).toBeVisible();
 await expect(page.getByRole('menuitem', { name: 'Supprimer' })).toBeFocused();
 await page.keyboard.press('Escape');
 await expect(page.getByRole('menu')).toHaveCount(0);
 await expect(btn).toBeFocused();
});

test('phone: the dialog takes the full screen and keeps the actions reachable', async ({ browser }) => {
 const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
 const page = await ctx.newPage(); await mount(page);
 await page.getByRole('button', { name: 'Nouvelle tâche' }).first().click();
 const dlg = page.getByRole('dialog', { name: 'Nouvelle tâche' });
 const b = (await dlg.boundingBox())!;
 expect(b.width).toBeGreaterThanOrEqual(388); expect(b.height).toBeGreaterThanOrEqual(840);
 await expect(dlg.getByRole('button', { name: 'Annuler' })).toBeInViewport();
 expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
 await ctx.close();
});

test('space selector: segmented Personnel / Commun (no drop-down, no badge), remembered per module, same on a phone', async ({ page }) => {
 saved = {};
 await mount(page);
 const group = page.getByRole('radiogroup', { name: 'Espace' });
 await expect(group.getByRole('radio')).toHaveText(['Personnel', 'Commun']);
 await expect(page.locator('select[aria-label="Espace"]')).toHaveCount(0);
 await expect(page.getByText('Personnel', { exact: true })).toHaveCount(1);          // the old redundant badge is gone
 await expect(group.getByRole('radio', { name: 'Commun' })).toBeChecked();           // module default
 await group.getByRole('radio', { name: 'Personnel' }).click();
 await expect(group.getByRole('radio', { name: 'Personnel' })).toBeChecked();
 await expect.poll(() => puts.length).toBe(1);
 expect(puts[0]).toEqual({ organisation: 'private' });                               // saved for THIS module only
 await page.reload();                                                                // the choice survives a reload
 await expect(page.getByRole('radiogroup', { name: 'Espace' }).getByRole('radio', { name: 'Personnel' })).toBeChecked();
 await page.setViewportSize({ width: 320, height: 700 });
 expect(await page.evaluate(() => document.documentElement.scrollWidth <= 320)).toBe(true);
});

test('phone with the on-screen keyboard open (viewport shrunk): the action bar and the focused field stay reachable', async ({ browser }) => {
 // EMULATION: Chromium shrinks the visual viewport like a keyboard does; it is not a real iOS keyboard (see docs/B3-02-DESIGN.md, limits).
 const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
 const page = await ctx.newPage(); await mount(page);
 await page.getByRole('button', { name: 'Nouvelle tâche' }).first().click();
 const dlg = page.getByRole('dialog', { name: 'Nouvelle tâche' });
 await dlg.getByLabel('Titre').focus();
 await page.setViewportSize({ width: 390, height: 420 });          // keyboard ≈ 424 px high
 await expect(dlg.getByRole('button', { name: 'Annuler' })).toBeInViewport();
 await expect(dlg.getByRole('button', { name: 'Ajouter' })).toBeInViewport();
 await expect(dlg.getByLabel('Titre')).toBeInViewport();
 const b = (await dlg.boundingBox())!; expect(b.height).toBeLessThanOrEqual(421);
 await ctx.close();
});
