import { test, expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

// V4.1 — topology: three layouts, drill-down navigation, search centring, large infrastructure. Synthetic, fictitious data only.
const live = (state: string) => ({ status: state === 'operational' ? 'online' : state === 'down' ? 'offline' : 'unknown', state, lastSeenAt: null, ...(state === 'operational' ? { cpuPercent: 20, ramPercent: 40 } : { stateReason: 'Mesure fictive' }) });
const N = (id: string, type: string, kind: string, name: string, parentId: string | null, state = 'operational', extra: Record<string, unknown> = {}) => ({ id, type, kind, name, icon: null, role: '', address: '', review: 'accepted', expected: 'running', critical: false, parentId, source: 'manual', groupName: null, live: live(state), ...extra });
const STACKS: Record<string, string[]> = { monitoring: ['prometheus', 'grafana', 'cadvisor', 'node-exporter', 'uptime-kuma', 'portainer'], reseau: ['adguardhome', 'npm', 'wg-easy'], cameras: ['frigate', 'go2rtc'] };
function infra(extraContainers = 0) {
  const out: any[] = [N('pve', 'host', 'proxmox', 'Hyperviseur-Alpha', null), N('lxc', 'device', 'lxc', 'LXC Docker', 'pve'), N('dock', 'device', 'docker-host', 'Docker Alpha', 'lxc'),
    N('ha', 'host', 'standalone', 'Domotique-Pi', null), N('haos', 'device', 'vm', 'HAOS', 'ha'), N('hass', 'service', 'service', 'Home Assistant', 'haos'), N('mqtt', 'service', 'service', 'Mosquitto', 'haos', 'unknown'),
    N('nas', 'host', 'truenas', 'NAS-Béta', null, 'stopped', { expected: 'stopped' })];
  for (const [st, list] of Object.entries(STACKS)) { out.push(N(`st-${st}`, 'device', 'stack', st, 'dock')); for (const c of list) out.push(N(`c-${c}`, 'service', 'container', c, `st-${st}`, c === 'grafana' ? 'down' : 'operational')); }
  for (let i = 0; i < extraContainers; i++) out.push(N(`x${i}`, 'service', 'container', `service-${String(i).padStart(3, '0')}`, 'dock'));
  return out;
}
const edges = [{ id: 'e1', from: 'c-grafana', to: 'c-prometheus', kind: 'depends_on' }, { id: 'e2', from: 'c-npm', to: 'c-adguardhome', kind: 'depends_on' }, { id: 'e3', from: 'hass', to: 'mqtt', kind: 'depends_on' }];

const posted: any[] = [];
async function mount(page: Page, nodes: any[]) {
  const schedules: any[] = [];
  await page.route('**/*', (r) => (new URL(r.request().url()).hostname === '127.0.0.1' ? r.continue() : r.abort()));
  await page.routeWebSocket('**/*', (s) => s.close());
  await page.route((u) => u.pathname.startsWith('/api/'), async (route) => {
    const p = new URL(route.request().url()).pathname; let body: unknown = {};
    if (p === '/api/auth/me') body = { user: { id: 'u', email: 'a@example.invalid', displayName: 'Fictif', role: 'admin', techScope: 'all', techAccess: true }, csrfToken: 'c' };
    else if (p === '/api/infra') body = { nodes, edges, generatedAt: new Date().toISOString(), canManage: true };
    else if (/^\/api\/infra\/nodes\/[^/]+\/schedules$/.test(p)) {
      if (route.request().method() === 'POST') { const b = route.request().postDataJSON(); posted.push(b); if (b.kind === 'weekly' && b.days?.length === 0) return route.fulfill({ status: 400, json: { error: 'days_required' } }); schedules.push({ id: schedules.length + 1, nodeId: 'x', label: b.label ?? '', mode: b.mode, kind: b.kind, days: b.days ?? [], start: b.start ?? null, end: b.end ?? null, tz: b.tz ?? 'Europe/Paris', onceFrom: b.onceFrom ?? null, onceTo: b.onceTo ?? null, graceMinutes: b.graceMinutes ?? null, enabled: true, suspendedUntil: null }); return route.fulfill({ status: 201, json: { id: schedules.length } }); }
      body = { schedules, offNow: false, offUntil: null, next: [], recent: [], graceMinutes: 10, log: [] };
    }
    else if (p === '/api/infra/lifecycle') body = { obsoleteAfterHours: 72, counts: {}, duplicates: [], items: [], advice: [] };
    else if (p === '/api/hosts') body = { hosts: [] }; else if (p === '/api/services') body = { services: [] };
    else if (p === '/api/events/alerts') body = { alerts: [] }; else if (p === '/api/events') body = { events: [] };
    else if (p === '/api/households/me') body = { households: [] }; else if (p === '/api/me/notifications') body = { notifications: [], unread: 0 }; else if (p === '/api/me/channels') body = { channels: [] };
    await route.fulfill({ json: body });
  });
}
const overlap = (page: Page) => page.evaluate(() => {
  const r = [...document.querySelectorAll('.topo-card')].map((e) => e.getBoundingClientRect()); let n = 0;
  for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) if (r[i].left < r[j].right - 1 && r[j].left < r[i].right - 1 && r[i].top < r[j].bottom - 1 && r[j].top < r[i].bottom - 1) n++;
  return { cards: r.length, overlaps: n };
});
const SHOTS = process.env.TOPO_SHOTS; if (SHOTS) mkdirSync(SHOTS, { recursive: true });

test.describe('topologie V4.1', () => {
  for (const mode of ['Arbre', 'Vertical', 'Par machine']) {
    test(`disposition « ${mode} » : aucune carte ne se chevauche, la disposition est mémorisée`, async ({ page }) => {
      await page.setViewportSize({ width: 1920, height: 1080 }); await mount(page, infra(10));
      await page.goto('/infrastructure'); await page.waitForSelector('.topo-card');
      await page.getByRole('group', { name: 'Disposition' }).getByRole('button', { name: mode, exact: true }).click(); await page.waitForTimeout(500);
      const o = await overlap(page); expect(o.cards).toBeGreaterThan(5); expect(o.overlaps).toBe(0);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/${mode.replace(' ', '-')}-1920.png` });
      await page.reload(); await page.waitForSelector('.topo-card');
      await expect(page.getByRole('group', { name: 'Disposition' }).getByRole('button', { name: mode, exact: true })).toHaveAttribute('aria-pressed', 'true');
    });
  }
  test('« Par machine » utilise la largeur : plusieurs machines côte à côte sur grand écran', async ({ page }) => {
    await page.setViewportSize({ width: 2560, height: 1440 }); await mount(page, infra(0));
    await page.goto('/infrastructure'); await page.waitForSelector('.topo-card');
    await page.getByRole('group', { name: 'Disposition' }).getByRole('button', { name: 'Par machine', exact: true }).click(); await page.waitForTimeout(500);
    const xs = await page.evaluate(() => ['Hyperviseur-Alpha', 'Domotique-Pi', 'NAS-Béta'].map((t) => { const e = [...document.querySelectorAll('.topo-card')].find((c) => c.textContent?.includes(t)); return e ? Math.round(e.getBoundingClientRect().left) : -1; }));
    expect(xs.every((x) => x >= 0)).toBe(true); expect(new Set(xs).size).toBeGreaterThan(1);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/Par-machine-2560.png` });
  });
  test('recherche : centre la carte et déplie le chemin', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 }); await mount(page, infra(0));
    await page.goto('/infrastructure'); await page.waitForSelector('.topo-card');
    const find = page.getByLabel('Chercher et centrer'); await find.fill('wg-easy'); await find.press('Enter');
    await expect(page.getByRole('dialog', { name: 'wg-easy' })).toBeVisible({ timeout: 5000 });
    await page.keyboard.press('Escape'); await page.waitForTimeout(500);
    const c = await page.evaluate(() => { const cv = document.querySelector('.topo__canvas')!.getBoundingClientRect(); const e = [...document.querySelectorAll('.topo-card')].find((x) => x.textContent?.includes('wg-easy'))!.getBoundingClientRect(); return { dx: Math.abs(e.left + e.width / 2 - (cv.left + cv.width / 2)), dy: Math.abs(e.top + e.height / 2 - (cv.top + cv.height / 2)) }; });
    expect(c.dx).toBeLessThan(80); expect(c.dy).toBeLessThan(80);
  });
  test('grande infrastructure (400 ressources) : rendu fluide, aucune erreur', async ({ page }) => {
    const errors: string[] = []; page.on('pageerror', (e) => errors.push(String(e)));
    await page.setViewportSize({ width: 1920, height: 1080 }); await mount(page, infra(400));
    const t = Date.now(); await page.goto('/infrastructure'); await page.waitForSelector('.topo-card'); const ms = Date.now() - t;
    expect(ms).toBeLessThan(8000); expect(errors).toEqual([]);
  });
  test('téléphone : ouvre sur « Naviguer », descend machine → hôte → pile → conteneur, remonte par le fil d’Ariane, ouvre la fiche', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 }); await mount(page, infra(0));
    await page.goto('/infrastructure');
    const nav = page.getByRole('region', { name: 'Navigation dans l’infrastructure' }); await expect(nav).toBeVisible();
    await expect(nav.getByRole('button', { name: /Hyperviseur-Alpha/ })).toBeVisible();
    await nav.getByRole('button', { name: /Hyperviseur-Alpha/ }).click(); await nav.getByRole('button', { name: /LXC Docker/ }).click(); await nav.getByRole('button', { name: /Docker Alpha/ }).click(); await nav.getByRole('button', { name: /monitoring/ }).click();
    await expect(nav.getByRole('button', { name: /grafana/ })).toBeVisible();
    await nav.getByRole('button', { name: /grafana/ }).click();
    await expect(nav.getByRole('region', { name: 'Dépend de' }).getByRole('button', { name: /prometheus/ })).toBeVisible();
    await nav.getByRole('region', { name: 'Dépend de' }).getByRole('button', { name: /prometheus/ }).click();
    await expect(nav.getByRole('region', { name: 'Utilisé par' }).getByRole('button', { name: /grafana/ })).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/navigation-390.png` });
    await nav.getByRole('navigation', { name: 'Chemin' }).getByRole('button', { name: 'LXC Docker' }).click();
    await expect(nav.getByRole('button', { name: /Docker Alpha/ })).toBeVisible();
    await nav.getByRole('button', { name: 'Détails' }).click(); await expect(page.getByRole('dialog', { name: 'LXC Docker' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
  test('planification : ajout d’un arrêt récurrent depuis la fiche, jours à choisir, fuseau envoyé, liste mise à jour', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 }); await mount(page, infra(0)); posted.length = 0;
    await page.goto('/infrastructure'); await page.waitForSelector('.topo-card');
    await page.locator('.topo-card', { hasText: 'Hyperviseur-Alpha' }).click();
    const sec = page.getByRole('region', { name: 'Planification de la ressource' }); await expect(sec).toBeVisible();
    await sec.getByRole('button', { name: 'Ajouter un planning' }).click();
    const dlg = page.getByRole('dialog').last(); await dlg.getByRole('button', { name: 'Ven' }).click(); await dlg.getByRole('button', { name: 'Sam' }).click();
    await dlg.getByLabel('Libellé (facultatif)').fill('Nuit'); await dlg.getByRole('button', { name: 'Ajouter', exact: true }).click();
    await expect(sec.getByText(/Nuit/)).toBeVisible({ timeout: 5000 });
    expect(posted[0]).toMatchObject({ mode: 'off', kind: 'weekly', start: '22:00', end: '07:00' }); expect(typeof posted[0].tz).toBe('string');
    expect(posted[0].days).toEqual([1, 2, 3, 4, 7]);
  });
});