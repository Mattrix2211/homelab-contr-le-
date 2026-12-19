import { test, expect } from '@playwright/test';
import { mockApi, newState } from './dashboard-fixtures';

test('home renders the migrated default; edit mode: add, settings, remove, undo/redo, autosave, finish', async ({ page }) => {
  const s = newState(); await mockApi(page, s);
  await page.goto('/');
  for (const t of ['Tâches', 'Calendrier', 'Finances', 'Alertes', 'Homelab', 'Foyer', 'Raccourcis']) await expect(page.getByRole('region', { name: t })).toBeVisible();
  await page.getByRole('button', { name: 'Personnaliser' }).click();
  await expect(page.getByRole('button', { name: 'Descendre Tâches' })).toBeVisible();
  // catalogue: search, synthetic preview labelled, add a machine widget then configure it
  await page.getByRole('button', { name: 'Ajouter un widget' }).click();
  await page.getByRole('searchbox', { name: 'Rechercher un widget' }).fill('machine');
  await expect(page.getByLabel('Exemple de Machine (données synthétiques)')).toBeVisible();
  await page.getByRole('button', { name: 'Ajouter Machine' }).click();
  await expect(page.getByRole('region', { name: 'Machine' })).toBeVisible();
  await page.getByRole('button', { name: 'Actions pour Machine' }).click();
  await page.getByRole('menuitem', { name: 'Réglages' }).click();
  const set = page.getByRole('dialog', { name: 'Réglages · Machine' });
  await set.getByRole('combobox').selectOption('h1');
  await set.getByRole('radio', { name: 'Jauges' }).click();
  await set.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('region', { name: 'Machine' }).getByText('Serveur A')).toBeVisible();
  await expect.poll(() => s.puts.at(-1)?.items.find((i) => i.type === 'host-metrics')?.settings).toEqual({ hostId: 'h1', variant: 'gauge' });
  // remove then undo / redo
  await page.getByRole('button', { name: 'Actions pour Alertes' }).click();
  await page.getByRole('menuitem', { name: 'Supprimer' }).click();
  await expect(page.getByRole('region', { name: 'Alertes' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Annuler', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Alertes' })).toBeVisible();
  await page.getByRole('button', { name: 'Rétablir' }).click();
  await expect(page.getByRole('region', { name: 'Alertes' })).toHaveCount(0);
  await expect.poll(() => s.puts.at(-1)?.items.some((i) => i.type === 'alerts')).toBe(false);
  await page.getByRole('button', { name: 'Terminer' }).click();
  await expect(page.getByRole('button', { name: 'Personnaliser' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('region', { name: 'Machine' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Alertes' })).toHaveCount(0);
});

test('mobile preview edits only the phone layout; desktop layout is byte-identical', async ({ page }) => {
  const s = newState(); await mockApi(page, s);
  await page.setViewportSize({ width: 1280, height: 1400 });
  await page.goto('/');
  const desk = JSON.stringify(s.dashboards[0].config.layouts.desktop);
  await page.getByRole('button', { name: 'Personnaliser' }).click();
  await page.getByRole('radio', { name: /Téléphone/ }).click();
  await expect(page.locator('[data-preview="mobile"]')).toBeVisible();
  await page.getByRole('button', { name: 'Descendre Tâches' }).click();
  await page.getByRole('button', { name: 'Actions pour Finances' }).click();
  await page.getByRole('menuitem', { name: 'Masquer sur téléphone' }).click();
  await expect.poll(() => s.puts.length).toBeGreaterThan(0);
  const saved = s.puts.at(-1)!;
  expect(JSON.stringify(saved.layouts.desktop)).toBe(desk);
  expect(saved.layouts.mobile.find((m) => m.i === 'finance')!.hidden).toBe(true);
  expect(saved.layouts.mobile.filter((m) => !m.hidden).sort((a, b) => a.order - b.order)[1].i).toBe('tasks');
  await page.getByRole('radio', { name: /Ordinateur/ }).click();
  await expect(page.getByRole('region', { name: 'Finances' })).toBeVisible();   // still on the desktop layout
});

test('real phone: reorder with the buttons, no horizontal overflow at 320 and 390', async ({ browser }) => {
  for (const width of [320, 390]) {
    const ctx = await browser.newContext({ viewport: { width, height: 844 }, hasTouch: true, isMobile: true });
    const s = newState(); const page = await ctx.newPage(); await mockApi(page, s);
    await page.goto('/');
    await expect(page.getByRole('region', { name: 'Tâches' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await page.getByRole('button', { name: 'Personnaliser' }).click();
    await page.getByRole('button', { name: 'Descendre Tâches' }).click();
    await expect.poll(() => s.puts.length).toBeGreaterThan(0);
    expect(s.puts.at(-1)!.layouts.mobile.sort((a, b) => a.order - b.order)[0].i).toBe('calendar');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await ctx.close();
  }
});

test('conflict between two devices: never overwritten silently; reload or keep explicitly', async ({ page }) => {
  const s = newState(); await mockApi(page, s);
  await page.goto('/');
  await page.getByRole('button', { name: 'Personnaliser' }).click();
  s.dashboards[0].version = 5;   // another device saved meanwhile
  await page.getByRole('button', { name: 'Actions pour Alertes' }).click();
  await page.getByRole('menuitem', { name: 'Supprimer' }).click();
  const dlg = page.getByRole('dialog', { name: 'Tableau modifié ailleurs' });
  await expect(dlg).toBeVisible();
  expect(s.puts).toHaveLength(0);                                   // nothing was written
  await dlg.getByRole('button', { name: 'Recharger la version enregistrée' }).click();
  await expect(page.getByRole('region', { name: 'Alertes' })).toBeVisible();    // their version wins
  await page.getByRole('button', { name: 'Personnaliser' }).click();
  s.dashboards[0].version = 9;
  await page.getByRole('button', { name: 'Actions pour Alertes' }).click();
  await page.getByRole('menuitem', { name: 'Supprimer' }).click();
  await page.getByRole('button', { name: 'Garder mes modifications' }).click();
  await expect.poll(() => s.puts.length).toBe(1);                   // explicit choice: saved on top of the new version
  expect(s.puts[0].items.some((i) => i.type === 'alerts')).toBe(false);
});

test('blocked widgets show a neutral message (no name/address); empty policies reduce or hide', async ({ page }) => {
  const s = newState(); s.blocked = { household: 'resource_unavailable' }; s.hosts = [];
  s.dashboards[0].config.items.find((i) => i.id === 'alerts')!.empty = 'hide';
  s.dashboards[0].config.items.find((i) => i.id === 'homelab')!.empty = 'reduce';
  await mockApi(page, s);
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Foyer' }).getByText(/Cette ressource n’est pas accessible/)).toBeVisible();
  await expect(page.getByRole('region', { name: 'Alertes' })).toHaveCount(0);               // hidden while empty
  const home = page.getByRole('region', { name: 'Homelab' });
  await expect(home).toContainText('Aucune machine visible');
  await expect.poll(async () => (await home.boundingBox())?.height ?? 999).toBeLessThan(200);     // reduced (was 264 px: 5 rows)
  await page.getByRole('button', { name: 'Personnaliser' }).click();
  await expect(page.getByRole('region', { name: 'Alertes' })).toBeVisible();                // the editor always shows everything
});

test('several dashboards: tabs, create from a copy, rename, default, delete, never the last one', async ({ page }) => {
  const s = newState(); await mockApi(page, s);
  await page.goto('/');
  await expect(page.getByRole('tab')).toHaveCount(0);
  await page.getByRole('button', { name: 'Personnaliser' }).click();
  await page.getByRole('button', { name: 'Plus d’actions' }).click();
  await page.getByRole('menuitem', { name: 'Mes tableaux…' }).click();
  const dlg = page.getByRole('dialog', { name: 'Tableaux de bord' });
  await expect(dlg.getByRole('button', { name: 'Actions pour Accueil' })).toBeVisible();
  await expect(dlg.getByRole('button', { name: 'Actions pour Accueil' })).toBeVisible();
  await dlg.getByLabel('Nouveau tableau').fill('Soirée');
  await dlg.getByRole('radio', { name: 'Copie' }).click();
  await dlg.getByRole('button', { name: 'Créer' }).click();
  await expect.poll(() => s.dashboards.length).toBe(2);
  expect(s.dashboards[1].config.items).toHaveLength(8);
  await expect(page.getByRole('tab', { name: 'Soirée' })).toHaveAttribute('aria-selected', 'true');   // opened right after creation, editing closed
  await expect(page.getByRole('tab', { name: 'Accueil' })).toBeVisible();
  // rename + default + delete from the manager
  await page.getByRole('button', { name: 'Personnaliser' }).click();
  await page.getByRole('button', { name: 'Plus d’actions' }).click();
  await page.getByRole('menuitem', { name: 'Mes tableaux…' }).click();
  await dlg.getByLabel('Nom du tableau Soirée').fill('Week-end');
  await dlg.getByLabel('Nom du tableau Soirée').blur();
  await expect.poll(() => s.dashboards[1].name).toBe('Week-end');
  await dlg.getByRole('button', { name: 'Actions pour Week-end' }).click();
  await page.getByRole('menuitem', { name: 'Définir par défaut' }).click();
  await expect.poll(() => s.dashboards[1].isDefault).toBe(true);
  await dlg.getByRole('button', { name: 'Actions pour Accueil' }).click();
  await page.getByRole('menuitem', { name: 'Supprimer' }).click();
  await page.getByRole('alertdialog', { name: 'Supprimer ce tableau ?' }).getByRole('button', { name: 'Supprimer' }).click();
  await expect.poll(() => s.dashboards.length).toBe(1);
  await expect(dlg.getByRole('button', { name: 'Actions pour Week-end' })).toBeVisible();
  await dlg.getByRole('button', { name: 'Actions pour Week-end' }).click();
  await expect(page.getByRole('menuitem', { name: 'Supprimer' })).toBeDisabled();             // the last dashboard cannot be deleted
});

test('manage modal on a 390 px phone stays inside the viewport', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const s = newState(); const page = await ctx.newPage(); await mockApi(page, s);
  await page.goto('/');
  await page.getByRole('button', { name: 'Personnaliser' }).click();
  await page.getByRole('button', { name: 'Plus d’actions' }).click();
  await page.getByRole('menuitem', { name: 'Mes tableaux…' }).click();
  const dlg = page.getByRole('dialog', { name: 'Tableaux de bord' });
  await expect(dlg).toBeVisible();
  const over = await dlg.evaluate((el) => [...el.querySelectorAll('*')].filter((n) => n.getBoundingClientRect().right > el.getBoundingClientRect().right + 1).map((n) => n.tagName + '.' + n.className + ' ' + Math.round(n.getBoundingClientRect().right - el.getBoundingClientRect().right)));
  expect(over).toEqual([]);
  await ctx.close();
});

test('tablet portrait (768) uses the single-column layout (no squeezed 3-column cards); 1280 keeps the desktop grid', async ({ browser }) => {
  for (const [width, single] of [[768, true], [1280, false]] as const) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 } });
    const s = newState(); const page = await ctx.newPage(); await mockApi(page, s);
    await page.goto('/');
    const a = (await page.getByRole('region', { name: 'Tâches' }).boundingBox())!; const b = (await page.getByRole('region', { name: 'Calendrier' }).boundingBox())!;
    if (single) { expect(Math.abs(a.x - b.x)).toBeLessThan(2); expect(a.width).toBeGreaterThan(width * 0.7); }
    else expect(Math.abs(a.x - b.x)).toBeGreaterThan(100);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), { message: `no horizontal overflow once the layout has settled at ${width}px`, timeout: 5000 }).toBeLessThanOrEqual(0);
    await ctx.close();
  }
});
