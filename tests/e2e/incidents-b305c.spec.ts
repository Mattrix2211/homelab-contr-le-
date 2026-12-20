import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// B3-05c: incidents page, sources of measure, acknowledgement by role — on fictitious data, API mocked.
const now = Date.now(), iso = (m: number) => new Date(now - m * 60_000).toISOString();
const member = (id: string, name: string, rec: string | null = null) => ({ id, name, kind: 'container', firstDownAt: iso(30), recoveredAt: rec });
const incident = (over: Record<string, unknown>) => ({ id: 'i1', kind: 'outage', status: 'open', severity: 'critical', rootNodeId: 'pve', rootName: 'Hyperviseur-Alpha', rootConfirmed: true, cause: 'Hyperviseur-Alpha est en panne (mesure directe) ; 12 autres ressources hébergées ou dépendantes sont touchées : cause probable de l’ensemble',
  openedAt: iso(30), acknowledgedAt: null, acknowledgedBy: null, acknowledgedNote: null, resolvedAt: null, durationMs: 30 * 60_000, members: [member('pve', 'Hyperviseur-Alpha'), member('c1', 'grafana'), member('c2', 'prometheus')], ...over });
const disagree = incident({ id: 'i2', kind: 'probe-disagreement', severity: 'warning', rootNodeId: 'c1', rootName: 'grafana', rootConfirmed: false, cause: 'Vue interne seulement : Kuma LXC voit grafana en panne, Kuma HAOS le voit en ligne — défaut de la sonde interne ou du réseau interne probable, non confirmé', members: [member('c1', 'grafana')] });
const resolved = incident({ id: 'i3', status: 'resolved', resolvedAt: iso(300), openedAt: iso(360), durationMs: 60 * 60_000, rootName: 'NAS-Béta', members: [member('nas', 'NAS-Béta', iso(300))] });
const probes = (independent: boolean) => ({ configured: independent ? 2 : 1, independentConfigured: independent, disagreements: [{ nodeId: 'c1', name: 'grafana', cause: 'x', views: [{ instanceId: 'default', label: 'Kuma LXC', vantage: 'internal', monitor: 'grafana', status: 'down' }, { instanceId: 'kuma2', label: 'Kuma HAOS', vantage: 'independent', monitor: 'grafana', status: 'up' }] }],
  instances: [{ id: 'default', label: 'Kuma LXC', vantage: 'internal', available: true, error: null, checkedAt: iso(0), counts: { up: 7, down: 1, pending: 0, maintenance: 0 }, monitors: [] },
    ...(independent ? [{ id: 'kuma2', label: 'Kuma HAOS', vantage: 'independent', available: false, error: 'uptime kuma http 503', checkedAt: null, counts: { up: 0, down: 0, pending: 0, maintenance: 0 }, monitors: [] }] : [])] });

async function mount(page: Page, role: string, independent = true) {
  await page.route('**/*', (r) => (new URL(r.request().url()).hostname === '127.0.0.1' ? r.continue() : r.abort()));
  await page.routeWebSocket('**/*', (s) => s.close());
  const acks: unknown[] = [];
  await page.route((u) => u.pathname.startsWith('/api/'), async (route) => {
    const req = route.request(), u = new URL(req.url()), p = u.pathname; let body: unknown = {};
    if (p === '/api/auth/me') body = { user: { id: 'u', email: 'a@example.invalid', displayName: 'Fictif', role, techScope: 'all', techAccess: true }, csrfToken: 'c' };
    else if (p === '/api/incidents') body = { incidents: u.searchParams.get('status') === 'resolved' ? [resolved] : u.searchParams.get('status') === 'all' ? [incident({}), disagree, resolved] : [incident({}), disagree], neutral: false };
    else if (p === '/api/incidents/overview') body = { open: 2, acknowledged: 0, critical: 1, oldestOpenAt: iso(30), lastResolved: { resolvedAt: iso(300), durationMs: 3600_000 } };
    else if (p === '/api/incidents/probes') body = probes(independent);
    else if (p === '/api/incidents/availability') body = { days: 30, since: iso(43200), recordedSince: iso(20000), resources: [{ id: 'nas', name: 'NAS-Béta', kind: 'truenas', downMs: 3600_000, outages: 1, availability: 0.9986 }], probes: [{ instanceId: 'default', label: 'Kuma LXC', monitor: 'grafana', availability: 0.99 }] };
    else if (p === '/api/incidents/i1') body = { incident: incident({}), duration: '30 min', timeline: [{ at: iso(30), kind: 'opened', detail: 'x' }, { at: iso(30), kind: 'notified', detail: 'ouverture : 2 canaux' }] };
    else if (p === '/api/incidents/i1/ack' && req.method() === 'POST') { acks.push(req.postDataJSON()); body = { ok: true }; }
    else if (p === '/api/infra') body = { nodes: [{ id: 'nas', type: 'host', kind: 'truenas', name: 'NAS-Béta', icon: null, role: '', address: '', review: 'accepted', expected: 'stopped', critical: false, parentId: null, live: { status: 'offline', state: 'stopped' } }], edges: [], generatedAt: new Date().toISOString(), canManage: false };
    else if (p === '/api/hosts') body = { hosts: [] }; else if (p === '/api/services') body = { services: [] };
    else if (p === '/api/events/alerts') body = { alerts: [] }; else if (p === '/api/events') body = { events: [] };
    else if (p === '/api/households/me') body = { households: [] }; else if (p === '/api/me/notifications') body = { notifications: [], unread: 0 }; else if (p === '/api/me/channels') body = { channels: [] };
    await route.fulfill({ json: body });
  });
  return acks;
}

test('incidents: grouped outage with a cause that says what it is, disagreement between probes, sources, voluntary stop apart', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mount(page, 'admin');
  await page.goto('/incidents');
  await expect(page.getByRole('heading', { name: 'Incidents' })).toBeVisible();
  const out = page.getByRole('article', { name: 'Hyperviseur-Alpha en panne' });
  await expect(out).toContainText('Cause probable · mesure directe'); await expect(out).toContainText('12 autres ressources');
  await expect(out.getByRole('link', { name: 'grafana' })).toBeVisible();
  const dis = page.getByRole('article', { name: 'Sondes en désaccord : grafana' });
  await expect(dis).toContainText('Hypothèse'); await expect(dis).toContainText('Vue interne seulement');   // a hypothesis is never worded as a certainty
  await expect(page.getByText('Kuma HAOS', { exact: true })).toBeVisible(); await expect(page.getByText('Injoignable : uptime kuma http 503')).toBeVisible();
  await expect(page.getByText('Vue indépendante').first()).toBeVisible();
  await expect(page.getByText('NAS-Béta').first()).toBeVisible(); await expect(page.getByText('arrêt volontaire').first()).toBeVisible();
  await page.getByRole('tab', { name: /Rétablis/ }).click();
  await expect(page.getByRole('article', { name: 'NAS-Béta en panne' })).toContainText('Rétabli');
  await expect(page.getByText('99,86 %')).toBeVisible();
});

test('incidents: acknowledgement is offered to an operator, not to a viewer', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const acks = await mount(page, 'operator');
  await page.goto('/incidents');
  await page.getByRole('article', { name: 'Hyperviseur-Alpha en panne' }).getByRole('button', { name: 'Prendre en compte' }).click();
  await page.getByLabel('Note (facultative)').fill('je regarde');
  await page.getByRole('dialog').getByRole('button', { name: 'Prendre en compte' }).click();
  await expect.poll(() => acks).toContainEqual({ note: 'je regarde' });
  const v = await page.context().newPage(); await mount(v, 'viewer'); await v.setViewportSize({ width: 1440, height: 900 }); await v.goto('/incidents');
  await expect(v.getByRole('article', { name: 'Hyperviseur-Alpha en panne' })).toBeVisible(); await expect(v.getByRole('button', { name: 'Prendre en compte' })).toHaveCount(0);
});

test('incidents: without an independent probe the page says nothing can report a Squale outage; detail shows the timeline', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mount(page, 'admin', false);
  await page.goto('/incidents');
  await expect(page.getByText('Aucune sonde indépendante')).toBeVisible();
  await page.getByRole('article', { name: 'Hyperviseur-Alpha en panne' }).getByRole('button', { name: 'Détail' }).click();
  const dlg = page.getByRole('dialog'); await expect(dlg).toContainText('Notification'); await expect(dlg).toContainText('ouverture : 2 canaux');
});

for (const [theme, w] of [['dark', 1440], ['light', 390]] as const) {
  test(`incidents a11y (axe) ${theme} ${w}px and no horizontal overflow`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme }); await page.setViewportSize({ width: w, height: 900 });
    await mount(page, 'admin'); await page.goto('/incidents');
    await expect(page.getByRole('heading', { name: 'Incidents' })).toBeVisible();
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  });
}
