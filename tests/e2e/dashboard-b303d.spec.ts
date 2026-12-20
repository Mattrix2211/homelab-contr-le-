import { test, expect, type Page } from '@playwright/test';
import { mockApi, newState, type Config, type State } from './dashboard-fixtures';

const cfg = (items: [string, string, number][], extra: Partial<Config['items'][number]> = {}): Config => {
  let x = 0, y = 0;
  const desktop = items.map(([id, , w]) => { if (x + w > 12) { x = 0; y += 6; } const c = { i: id, x, y, w, h: 'auto' as const, hidden: false }; x += w; return c; });
  return { schema: 1, items: items.map(([id, type]) => ({ id, type, format: 'standard', settings: {}, ...extra })), layouts: { desktop, mobile: items.map(([id], order) => ({ i: id, order, hidden: false })) } };
};
const rawOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
// the grid animates cards into place for a moment after the first paint: report the overflow once the page has settled (lowest value within 5 s)
const overflow = async (page: Page) => { let best = Infinity; const t = Date.now(); while (Date.now() - t < 5000 && best > 0) { best = Math.min(best, await rawOverflow(page)); if (best > 0) await page.waitForTimeout(150); } return best; };

test('density: an automatic card never keeps more than one grid row of unused room (default Home, 1440 px)', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const s = newState(); await mockApi(page, s);
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Tâches' })).toBeVisible();
  await expect.poll(async () => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.widget--cell')].filter((el) => el.dataset.widgetType !== 'calendar').map((el) => {
    const body = el.querySelector('.widget__body') as HTMLElement, inner = el.querySelector('.widget__inner') as HTMLElement;
    return Math.round(body.clientHeight - inner.getBoundingClientRect().height);
  }).every((w) => w <= 56)), { timeout: 8000 }).toBe(true);
});

test('density: "Hauteur selon le contenu" gives a manually enlarged card its content height back, keeping place and width', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const s = newState(); s.dashboards[0].config.layouts.desktop.find((d) => d.i === 'household')!.h = 12;   // a height the user chose
  await mockApi(page, s);
  await page.goto('/');
  const card = page.getByRole('region', { name: 'Foyer' });
  const tall = (await card.boundingBox())!.height;
  expect(tall).toBeGreaterThan(500);
  await page.getByRole('button', { name: 'Personnaliser' }).click();
  await page.getByRole('button', { name: 'Actions pour Foyer' }).click();
  await page.getByRole('menuitem', { name: 'Hauteur selon le contenu' }).click();
  await expect.poll(async () => (await card.boundingBox())!.height).toBeLessThan(300);   // 656 px (12 rows) -> its content (the fixture's empty-state card, 5 rows)
  await expect.poll(() => s.puts.at(-1)?.layouts.desktop.find((d) => d.i === 'household')).toMatchObject({ h: 'auto', w: 4 });
  // the menu entry is offered only while the height is manual
  await page.getByRole('button', { name: 'Actions pour Foyer' }).click();
  await expect(page.getByRole('menuitem', { name: 'Hauteur selon le contenu' })).toHaveCount(0);
});

for (const width of [320, 375, 390, 430]) {
  test(`edit bar at ${width} px: "Ajouter" and "Terminer" share a line, nothing overflows, long names stay in their tab`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width, height: 800 }, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    const s = newState(); s.dashboards[0].name = 'Tableau avec un nom vraiment très long de quarante'; await mockApi(page, s);
    await page.goto('/');
    await expect(page.getByRole('region', { name: 'Tâches' })).toBeVisible();
    await page.getByRole('button', { name: 'Personnaliser' }).click();
    const add = page.getByRole('button', { name: 'Ajouter un widget' }), done = page.getByRole('button', { name: 'Terminer' });
    const a = (await add.boundingBox())!, d = (await done.boundingBox())!;
    expect(Math.abs(a.y - d.y)).toBeLessThan(4);                       // same line: the old layout left "Terminer" alone below
    expect(d.x + d.width).toBeLessThanOrEqual(width);
    expect(Math.min(a.height, d.height)).toBeGreaterThanOrEqual(36);  // finger-sized
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    await ctx.close();
  });
}

test('several boards with long names on a phone: tabs stay readable, scrollable, no overflow; the context menu is a bottom sheet inside the viewport', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 320, height: 700 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  const s = newState();
  for (let i = 0; i < 4; i++) s.dashboards.push({ id: 'x' + i, name: 'Un tableau au nom interminable numéro ' + i, isDefault: false, version: 1, position: i + 1, config: JSON.parse(JSON.stringify(s.dashboards[0].config)) });
  await mockApi(page, s);
  await page.goto('/');
  await expect(page.getByRole('tab').first()).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  for (const t of await page.getByRole('tab').all()) expect((await t.boundingBox())!.width).toBeLessThanOrEqual(230);
  await page.getByRole('tab').nth(2).click();
  await expect(page.getByRole('tab').nth(2)).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('button', { name: 'Personnaliser' }).click();
  await page.getByRole('button', { name: 'Actions pour Tâches' }).click();
  const menu = page.getByRole('menu');
  const b = (await menu.boundingBox())!;
  expect(b.x).toBeGreaterThanOrEqual(0); expect(b.x + b.width).toBeLessThanOrEqual(320); expect(b.y + b.height).toBeLessThanOrEqual(700);
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await ctx.close();
});

test('the "Nouveau tableau" and catalogue search fields use the design-system field style; with a short viewport (virtual keyboard) the form stays reachable', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 360 }, hasTouch: true, isMobile: true });   // 360 px high ≈ a phone with its keyboard open
  const page = await ctx.newPage();
  const s = newState(); await mockApi(page, s);
  await page.goto('/');
  await page.getByRole('button', { name: 'Personnaliser' }).click();
  await page.getByRole('button', { name: 'Plus d’actions' }).click();
  await page.getByRole('menuitem', { name: 'Mes tableaux…' }).click();
  const dlg = page.getByRole('dialog', { name: 'Tableaux de bord' });
  const field = dlg.getByLabel('Nouveau tableau');
  const style = await field.evaluate((el) => { const c = getComputedStyle(el); return { r: c.borderRadius, h: parseFloat(c.minHeight), bg: c.backgroundColor }; });
  expect(style.h).toBeGreaterThanOrEqual(40);                                // same 42 px field as every other form
  await field.fill('Soirée');
  const create = dlg.getByRole('button', { name: 'Créer' });
  await create.scrollIntoViewIfNeeded();
  await expect(create).toBeEnabled();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await ctx.close();
});

test('first-steps card: compact and collapsed on a phone (one line + next step), expandable, hidden for good, brought back from Paramètres', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  const s = newState();
  s.setup = { items: [{ id: 'password', label: 'Changer le mot de passe', path: '/parametres', done: false }, { id: 'modules', label: 'Choisir les modules du foyer', path: '/foyer', done: false }, { id: 'notifications', label: 'Recevoir mes rappels', path: '/parametres', done: true }], complete: false, dismissed: false };
  await mockApi(page, s);
  await page.goto('/');
  const card = page.getByRole('region', { name: 'Premiers pas' });
  await expect(card).toContainText('1/3');
  await expect(card.getByText('Prochaine étape')).toBeVisible();
  expect((await card.boundingBox())!.height).toBeLessThan(170);              // was a full screen of checklist
  await expect(card.getByRole('link', { name: 'Choisir les modules du foyer' })).toHaveCount(0);
  await card.getByRole('button', { name: 'Détails' }).click();
  await expect(card.getByRole('link', { name: 'Choisir les modules du foyer' })).toBeVisible();
  await card.getByRole('button', { name: 'Réduire' }).click();
  await page.reload();
  await expect(page.getByRole('region', { name: 'Premiers pas' }).getByText('Prochaine étape')).toBeVisible();   // the choice is remembered on this device
  await page.getByRole('region', { name: 'Premiers pas' }).getByRole('button', { name: 'Masquer' }).click();
  await expect(page.getByRole('region', { name: 'Premiers pas' })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('region', { name: 'Premiers pas' })).toHaveCount(0);      // persistent
  await ctx.close();
});

test('first-steps card: shown only on the default board; as a widget it is movable/removable and vanishes by itself when everything is done', async ({ page }) => {
  const s = newState();
  s.dashboards.push({ id: 'd2', name: 'Autre', isDefault: false, version: 1, position: 1, config: JSON.parse(JSON.stringify(s.dashboards[0].config)) });
  s.setup = { items: [{ id: 'password', label: 'Changer le mot de passe', path: '/parametres', done: false }], complete: false, dismissed: false };
  await mockApi(page, s);
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Premiers pas' })).toBeVisible();
  await page.getByRole('tab', { name: 'Autre' }).click();
  await expect(page.getByRole('region', { name: 'Tâches' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Premiers pas' })).toHaveCount(0);       // not on the other boards
  // as a widget of the default board
  s.dashboards[0].config = cfg([['setup', 'setup-checklist', 12], ['t', 'tasks', 6]]);
  await page.reload();
  const card = page.getByRole('region', { name: 'Premiers pas' });
  await expect(card).toHaveCount(1);
  await page.getByRole('button', { name: 'Personnaliser' }).click();
  await expect(page.getByRole('button', { name: 'Actions pour Premiers pas' })).toBeVisible();   // movable / removable like any widget
  await page.getByRole('button', { name: 'Terminer' }).click();
  s.setup.complete = true;
  await page.reload();
  await expect(page.getByRole('region', { name: 'Premiers pas' })).toHaveCount(0);       // done: gone, no empty frame
  await expect(page.getByRole('region', { name: 'Tâches' })).toBeVisible();
});

test('blocked widgets: each reason has its own neutral text, a compact card, and "Retirer" works outside edit mode (config otherwise untouched)', async ({ page }) => {
  const s = newState(); s.blocked = { tasks: 'module_disabled', calendar: 'type_unavailable', household: 'resource_unavailable' };
  await mockApi(page, s);
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Tâches' })).toContainText('Le module de ce widget est désactivé.');
  await expect(page.getByRole('region', { name: 'Calendrier' })).toContainText('Vous n’avez plus accès à ce widget.');
  await expect(page.getByRole('region', { name: 'Foyer' })).toContainText('Cette ressource n’est pas accessible');
  await expect.poll(async () => (await page.getByRole('region', { name: 'Tâches' }).boundingBox())!.height).toBeLessThan(200);   // compact (3 rows), not an 8-row empty card
  expect(await page.content()).not.toMatch(/192\.0\.2|Serveur A/);
  const before = s.dashboards[0].config.items.length;
  await page.getByRole('region', { name: 'Calendrier' }).getByRole('button', { name: /Retirer/ }).click();
  await expect.poll(() => s.puts.at(-1)?.items.length).toBe(before - 1);
  expect(s.puts.at(-1)!.items.map((i) => i.id)).not.toContain('calendar');
  expect(s.puts.at(-1)!.items.map((i) => i.id)).toEqual(expect.arrayContaining(['tasks', 'household', 'alerts']));   // nothing else was dropped
  await expect(page.getByRole('region', { name: 'Calendrier' })).toHaveCount(0);
});

test('a temporarily unavailable machine keeps its widget and says so (no deletion, no "forbidden")', async ({ page }) => {
  const s = newState(); s.hosts = [];
  s.dashboards[0].config = { ...cfg([['m', 'host-metrics', 4]]), items: [{ id: 'm', type: 'host-metrics', format: 'standard', settings: { hostId: 'h1' } }] };
  await mockApi(page, s);
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Machine' })).toContainText('Machine indisponible pour le moment');
  expect(s.puts).toHaveLength(0);
});

test('several instances of the same widget with different settings', async ({ page }) => {
  const s = newState();
  s.hosts = [{ id: 'h1', name: 'Serveur A', role: 'Hyperviseur', ip: '192.0.2.10', kind: 'standalone', status: 'online', cpuPercent: 31, ramPercent: 62, uptimeSeconds: 100 }, { id: 'h2', name: 'Serveur B', role: 'NAS', ip: '192.0.2.11', kind: 'standalone', status: 'online', cpuPercent: 12, ramPercent: 40, uptimeSeconds: 100 }];
  const c = cfg([['a', 'host-metrics', 6], ['b', 'host-metrics', 6]]);
  c.items[0].settings = { hostId: 'h1', variant: 'gauge' }; c.items[1].settings = { hostId: 'h2', variant: 'bars' };
  s.dashboards[0].config = c;
  await mockApi(page, s);
  await page.goto('/');
  const cards = page.getByRole('region', { name: 'Machine' });
  await expect(cards).toHaveCount(2);
  await expect(cards.nth(0)).toContainText('Serveur A'); await expect(cards.nth(1)).toContainText('Serveur B');
  await expect(cards.nth(0).locator('svg').first()).toBeVisible();      // gauges
  await expect(cards.nth(1).locator('.ds-mbar').first()).toBeVisible();
});

test('templates: offered from the board manager, built server-side, never imposed', async ({ page }) => {
  const s = newState(); s.templates = [{ id: 'my-day', title: 'Ma journée', description: 'Tâches, calendrier.', widgets: 3 }, { id: 'finances', title: 'Finances', description: 'Chiffres.', widgets: 2 }];
  await mockApi(page, s);
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Tâches' })).toBeVisible();      // the board is the user's own: no template was applied
  await page.getByRole('button', { name: 'Personnaliser' }).click();
  await page.getByRole('button', { name: 'Plus d’actions' }).click();
  await page.getByRole('menuitem', { name: 'Mes tableaux…' }).click();
  const dlg = page.getByRole('dialog', { name: 'Tableaux de bord' });
  await dlg.getByLabel('Nouveau tableau').fill('Ma journée');
  await dlg.getByRole('radio', { name: 'Modèle' }).click();
  await expect(dlg.getByRole('button', { name: 'Créer' })).toBeEnabled();
  await dlg.getByRole('button', { name: 'Finances' }).click();
  await dlg.getByRole('button', { name: 'Créer' }).click();
  await expect.poll(() => s.creates?.at(-1)).toMatchObject({ target: 'home', name: 'Ma journée', template: 'finances' });
});

// ---- Cockpit Homelab on the widget engine ----
const lab = (): State => {
  const s = newState();
  s.hosts = [
    { id: 'pve', name: 'Proxmox', role: 'Hyperviseur', ip: '192.0.2.10', kind: 'standalone', status: 'online', state: 'operational', cpuPercent: 31, ramPercent: 62, tempC: 48, uptimeSeconds: 864000 },
    { id: 'nas', name: 'NAS', role: 'Stockage', ip: '192.0.2.11', kind: 'standalone', status: 'degraded', state: 'degraded', cpuPercent: 12, ramPercent: 88, uptimeSeconds: 432000 },
  ];
  s.services = [{ id: 'ag', name: 'AdGuard', category: 'network', status: 'online', state: 'operational', critical: true, hostId: 'pve' }, { id: 'gr', name: 'Grafana', category: 'monitoring', status: 'offline', state: 'failed', critical: true, hostId: 'pve' }];
  s.containers = [
    { id: 'c1', name: 'adguard', image: 'adguard/adguardhome', status: 'online', state: 'running', cpuPercent: 1.2, ramMb: 120, ports: [], createdAt: '2026-01-01T00:00:00Z' },
    { id: 'c2', name: 'grafana', image: 'grafana/grafana', status: 'offline', state: 'exited', ports: [], createdAt: '2026-01-01T00:00:00Z' },
    { id: 'c3', name: 'frigate', image: 'frigate', status: 'online', state: 'running', cpuPercent: 40, ramMb: 900, ports: [], createdAt: '2026-01-01T00:00:00Z' },
  ];
  s.alerts = [{ id: 'a1', severity: 'critical', category: 'service', message: 'Grafana est arrêté', source: 'gr', created_at: new Date().toISOString() }];
  s.events = [{ id: 'e1', severity: 'warning', category: 'service', message: 'Grafana est arrêté', source: 'gr', created_at: new Date().toISOString() }];
  s.dashboards = [{ id: 'k1', target: 'homelab', name: 'Cockpit', isDefault: true, version: 1, position: 0,
    config: cfg([['status', 'cockpit-status', 12], ['alerts', 'alerts', 6], ['activity', 'cockpit-activity', 6], ['machines', 'cockpit-machines', 12], ['containers', 'cockpit-containers', 6], ['services', 'cockpit-services', 6], ['resources', 'cockpit-resources', 12]]) }];
  return s;
};

test('Cockpit: global state, alerts, machines, containers, critical services, resources and activity on the engine; nothing invented', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const s = lab(); await mockApi(page, s);
  await page.goto('/homelab');
  await expect(page.getByRole('heading', { name: 'Cockpit' })).toBeVisible();
  const status = page.getByRole('region', { name: 'État global' });
  await expect(status).toContainText('Machines opérationnelles'); await expect(status).toContainText('1 / 2');
  await expect(status).toContainText('Alertes critiques');
  await expect(page.getByRole('region', { name: 'Alertes' })).toContainText('Grafana est arrêté');
  await expect(page.getByRole('region', { name: 'Machines' })).toContainText('Proxmox');
  await expect(page.getByRole('region', { name: 'Machines' })).toContainText('NAS');
  const cont = page.getByRole('region', { name: 'Conteneurs Docker' });
  await expect(cont).toContainText(/2\s*\/\s*3 en cours d’exécution/);
  await expect(cont.locator('.ds-item__title').first()).toHaveText('grafana');           // problems first
  await expect(cont).toContainText('—');                                                  // grafana reports no measure: never a made-up 0
  await expect(page.getByRole('region', { name: 'Services critiques' })).toContainText('AdGuard');
  await expect(page.getByRole('region', { name: 'Ressources globales' })).toContainText('CPU moyen');
  await expect(page.getByRole('region', { name: 'Activité récente' })).toContainText('Grafana est arrêté');
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  // opening a machine keeps the former drawer
  await page.getByRole('region', { name: 'Machines' }).getByText('Proxmox').first().click();
  await expect(page.getByRole('dialog').or(page.locator('.drawer'))).toContainText('Actif depuis');
});

test('Cockpit is denser than the Home: more information above the fold at 1440 px, and no horizontal overflow on a phone', async ({ page, browser }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const s = lab(); await mockApi(page, s);
  await page.goto('/homelab');
  await expect(page.getByRole('region', { name: 'Conteneurs Docker' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.widget--cell')].filter((el) => el.getBoundingClientRect().top < 900).length), { timeout: 8000 }).toBeGreaterThanOrEqual(6);   // status, alerts, activity, machines, containers, services
  const ctx = await browser.newContext({ viewport: { width: 320, height: 800 }, hasTouch: true, isMobile: true });
  const p2 = await ctx.newPage(); await mockApi(p2, lab());
  await p2.goto('/homelab');
  await expect(p2.getByRole('region', { name: 'Conteneurs Docker' })).toBeVisible();
  expect(await overflow(p2)).toBeLessThanOrEqual(0);
  await ctx.close();
});

test('Cockpit: unreachable sources say so (no invented state) and the layout is customisable like the Home', async ({ page }) => {
  const s = lab(); await mockApi(page, s);
  await page.route('**/api/containers', (r) => r.fulfill({ status: 500, json: { error: 'x' } }));
  await page.goto('/homelab');
  await expect(page.getByRole('region', { name: 'Conteneurs Docker' })).toContainText('Conteneurs indisponibles');
  await page.getByRole('button', { name: 'Personnaliser' }).click();
  await page.getByRole('button', { name: 'Actions pour Conteneurs Docker' }).click();
  await page.getByRole('menuitem', { name: 'Réglages' }).click();
  await expect(page.getByRole('dialog', { name: 'Réglages · Conteneurs Docker' }).getByText('Seulement les conteneurs en difficulté')).toBeVisible();
});

test('Cockpit: a card hidden because it is empty leaves no gap — the cards below move up', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const s = lab(); s.alerts = []; s.events = [];
  const c = s.dashboards[0].config;
  c.items = c.items.filter((i) => ['status', 'alerts', 'machines'].includes(i.id)).map((i) => (i.id === 'alerts' ? { ...i, empty: 'hide' as const } : i));
  c.layouts.desktop = [{ i: 'status', x: 0, y: 0, w: 12, h: 'auto', hidden: false }, { i: 'alerts', x: 0, y: 3, w: 12, h: 'auto', hidden: false }, { i: 'machines', x: 0, y: 9, w: 12, h: 'auto', hidden: false }];
  c.layouts.mobile = c.layouts.mobile.filter((m) => ['status', 'alerts', 'machines'].includes(m.i));
  await mockApi(page, s);
  await page.goto('/homelab');
  const status = page.getByRole('region', { name: 'État global' }), machines = page.getByRole('region', { name: 'Machines' });
  await expect(machines).toBeVisible();
  await expect(page.getByRole('region', { name: 'Alertes' })).toHaveCount(0);
  await expect.poll(async () => { const a = (await status.boundingBox())!, b = (await machines.boundingBox())!; return Math.round(b.y - (a.y + a.height)); }, { timeout: 8000 }).toBeLessThanOrEqual(20);
});
