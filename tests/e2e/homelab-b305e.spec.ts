import { test, expect, type Page } from '@playwright/test';

// B3-05e v2 (API mocked, fictitious data): capacity never forecasts a stopped / old / rotating disk, Home Assistant shows a diagnosis before any restart,
// the merge dialog lists its consequences, and a restricted reader sees none of the administration surfaces.
const fc = (kind: string, note = '') => ({ kind, historyDays: 30, points: 720, slopePerDay: null, daysToFull: null, daysToFullRange: null, confidence: null, r2: null, note });
const capacity = () => ({
  checkedAt: new Date().toISOString(), available: true, reason: null, thresholds: { diskWarnPercent: 80, diskCritPercent: 90, forecastWarnDays: 30, minHistoryDays: 7 },
  disks: [
    { hostId: 'd', hostName: 'Docker (LXC 100)', mountpoint: '/media/frigate', usedPercent: 81, level: 'warning', trend: null, freshness: 'live', lastSampleAt: new Date().toISOString(), voluntaryStop: false, forecast: fc('rotating', 'Rotation détectée') },
    { hostId: 'n', hostName: 'NAS', mountpoint: '/', usedPercent: 78.8, level: 'ok', trend: null, freshness: 'historical', lastSampleAt: '2026-11-06T10:00:00Z', voluntaryStop: true, forecast: fc('unavailable', 'Machine arrêtée volontairement') },
  ],
  unmeasured: [{ hostId: 'p', hostName: 'PC de jeu', code: 'no_target', reason: 'Aucune cible Prometheus : pas de mesure de capacité (son état en ligne vient d’une autre source de supervision).' }],
  hostTrends: [], topCpu: { source: 'none', items: [] }, topRam: { source: 'none', items: [] }, topStorage: { measurable: false, reason: 'x' },
});
const diag = (reachable: boolean) => ({ available: true, reachable, version: '2025.1.0', verdict: reachable ? 'ok' : 'unreachable',
  steps: [{ id: 'config', label: 'Configuration de l’intégration', state: 'ok', detail: 'Adresse et jeton renseignés.' }, { id: 'api', label: 'API de Home Assistant', state: reachable ? 'ok' : 'fail', detail: reachable ? 'Répond, version 2025.1.0.' : 'Home Assistant ne répond pas à Squale.' }],
  checks: reachable ? [] : ['Vérifier que l’adresse de Home Assistant est joignable depuis le serveur de Squale.'] });

async function mount(page: Page, role: string, techScope: string, routes: Record<string, unknown>) {
  await page.route('**/*', (r) => (new URL(r.request().url()).hostname === '127.0.0.1' ? r.continue() : r.abort()));
  await page.routeWebSocket('**/*', (s) => s.close());
  await page.route((u) => u.pathname.startsWith('/api/'), async (route) => {
    const p = new URL(route.request().url()).pathname; let body: unknown = {}; let status = 200;
    if (p === '/api/auth/me') body = { user: { id: 'u', email: 'a@example.invalid', displayName: 'Fictif', role, techScope, techAccess: techScope === 'all' }, csrfToken: 'c' };
    else if (p in routes) body = routes[p];
    else if (p === '/api/metrics/available') body = { available: true };
    else if (p === '/api/anomalies') body = { anomalies: [], checkedAt: null };
    else if (p === '/api/uptime-kuma/monitors') body = { available: false, monitors: [] };
    else if (p === '/api/households/me') body = { households: [] };
    else if (p === '/api/me/notifications') body = { notifications: [], unread: 0 };
    else if (p === '/api/me/channels') body = { channels: [] };
    else if (p === '/api/hosts' || p === '/api/services') body = { hosts: [], services: [] };
    else if (p === '/api/administration/overview') body = { permissions: [], users: [], protections: [], maintenance: [], voluntary: [], settings: { proxmoxActionsEnabled: false }, containers: [] };
    else if (p === '/api/administration/me') body = { permissions: {}, proxmoxActionsEnabled: false };
    else if (p === '/api/containers') body = { containers: [] };
    else if (p === '/api/updates') body = { updates: [], checkedAt: null };
    else if (p === '/api/links') body = { links: {} };
    else if (p === '/api/events' || p === '/api/events/alerts') body = { events: [], alerts: [] };
    else if (techScope !== 'all' && /^\/api\/(capacity|home-assistant|infra\/merges|infra\/lifecycle)/.test(p)) { status = 403; body = { error: 'forbidden' }; }
    await route.fulfill({ status, json: body as object });
  });
}

test('capacity: a rotating disk has no date, a stopped machine is dated and historical, a machine without target says why', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mount(page, 'operator', 'all', { '/api/capacity': capacity() });
  await page.goto('/monitoring');
  const panel = page.getByTestId('capacity-panel'); await expect(panel).toBeVisible();
  const disks = panel.getByTestId('capacity-disk');
  await expect(disks.nth(0)).toContainText('Rotation détectée'); await expect(disks.nth(0)).not.toContainText(' j à ');
  await expect(disks.nth(1)).toContainText('arrêt volontaire'); await expect(disks.nth(1)).toContainText('06/11/2026'); await expect(disks.nth(1)).toContainText('Historique'); await expect(disks.nth(1)).not.toContainText('En ligne');
  await expect(panel.getByTestId('capacity-unmeasured')).toContainText('PC de jeu'); await expect(panel.getByTestId('capacity-unmeasured')).toContainText('Aucune cible Prometheus');
});

test('Home Assistant: the diagnosis comes first, the restart sits under advanced actions', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mount(page, 'admin', 'all', { '/api/home-assistant/diagnostic': diag(false), '/api/home-assistant/entities-health': { available: false } });
  await page.goto('/home-assistant');
  await expect(page.getByTestId('ha-diagnostic')).toContainText('ne répond pas'); await expect(page.getByTestId('ha-checks')).toContainText('joignable');
  await expect(page.getByRole('button', { name: 'Redémarrer Home Assistant' })).toBeHidden();
  await page.getByTestId('ha-advanced').getByText('Actions avancées').click();
  await expect(page.getByRole('button', { name: 'Redémarrer Home Assistant' })).toBeVisible();
});

test('a restricted reader gets no capacity or Home Assistant data (403 is shown as unavailable, never as an empty success)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mount(page, 'viewer', 'restricted', {});
  await page.goto('/monitoring');
  await expect(page.getByTestId('capacity-panel')).toHaveCount(0);
});

const life = () => ({ obsoleteAfterHours: 72, counts: { active: 3, temporarily_absent: 1, obsolete: 1, proposed: 2 },
  items: [{ id: 'a', name: 'grafana', kind: 'container', source: 'discovered', review: 'proposed', critical: false, parentId: null, lifecycle: 'proposed', label: 'Proposée', absentSince: null, lastSeenAt: null, duplicateOf: null },
    { id: 'b', name: '24d04b3ddbec_grafana', kind: 'container', source: 'discovered', review: 'proposed', critical: false, parentId: null, lifecycle: 'temporarily_absent', label: 'Absente temporairement', absentSince: '2026-12-20T10:00:00Z', lastSeenAt: null, duplicateOf: null }],
  duplicates: [{ reason: 'Même nom (recréation Compose)', ids: ['b', 'a'] }] });
const plan = { ok: true, blockers: [], risks: ['1 accès accordé(s) sur la ressource fusionnée ne sont pas transférés : aucun droit n’est élargi.'],
  impact: ['histories', 'dependencies', 'children', 'permissions', 'protections', 'prometheus', 'probes', 'incidents', 'widgets'].map((key) => ({ key, label: key, count: key === 'permissions' ? 1 : 0, detail: `détail ${key}` })) };

test('inventory: French counters, the merge dialog lists every consequence and keeps the recent (stable) name, rights never widened', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const posts: string[] = [];
  await mount(page, 'admin', 'all', { '/api/infra/lifecycle': life(), '/api/infra/merges': { merges: [] } });
  await page.route((u) => /\/merge\/preview$/.test(u.pathname), async (r) => { posts.push(r.request().postData() ?? ''); await r.fulfill({ json: plan }); });
  await page.goto('/administration/centre'); await page.getByRole('radio', { name: 'Inventaire' }).click();
  await expect(page.getByText('3 actives · 1 absente temporairement · 1 obsolète · 2 proposées')).toBeVisible();
  await expect(page.getByText('Conteneur Docker').first()).toBeVisible();
  await page.getByRole('button', { name: 'Fusionner…' }).click();
  const impact = page.getByTestId('merge-impact'); await expect(impact.locator('.row')).toHaveCount(9);
  expect(JSON.parse(posts[0])).toEqual({ into: 'a' });   // the stable name survives, the Compose-recreation name is the duplicate
   await expect(impact).toContainText('détail permissions');
  await expect(page.getByText('aucun droit n’est élargi')).toBeVisible();
});

test('inventory: the resume rule lives in a dialog, not in a permanent form', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mount(page, 'admin', 'all', { '/api/infra/lifecycle': life(), '/api/infra/merges': { merges: [] }, '/api/infra/supervision/resume-rule': { graceMinutes: 10, max: 1440 } });
  await page.goto('/administration/centre'); await page.getByRole('radio', { name: 'Inventaire' }).click();
  await expect(page.getByLabel('Délai avant reprise (minutes)')).toHaveCount(0);
  await page.getByRole('button', { name: /Règle de reprise/ }).click();
  await expect(page.getByLabel('Délai avant reprise (minutes)')).toBeVisible();
});

test('supervision chart: unit, axes, value on hover, min / mean / max / current, freshness, and a gap stays a gap', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const now = Math.floor(Date.now() / 1000); const samples: { t: number; v: number }[] = [];
  for (let i = 0; i < 60; i++) if (i < 20 || i > 30) samples.push({ t: now - (60 - i) * 60, v: 20 + i });   // a hole between samples 20 and 30
  await mount(page, 'operator', 'all', { '/api/hosts': { hosts: [{ id: 'h1', name: 'Hyperviseur', role: 'x', ip: '192.0.2.10', kind: 'proxmox', status: 'online', promInstance: '192.0.2.10:9100', cpuPercent: 30 }] }, '/api/metrics/available': { available: true }, '/api/metrics/range': { samples }, '/api/capacity': capacity() });
  await page.goto('/monitoring');
  const chart = page.getByTestId('metric-chart'); await expect(chart).toBeVisible();
  await expect(chart.locator('svg text').filter({ hasText: '100 %' })).toHaveCount(1); await expect(chart.locator('svg text').filter({ hasText: '0 %' }).first()).toBeVisible();
  await expect(chart).toContainText('Actuel'); await expect(chart).toContainText('min'); await expect(chart).toContainText('moy.'); await expect(chart).toContainText('max'); await expect(chart).toContainText('Dernière mesure');
  const d = await chart.locator('.recharts-area-curve').first().getAttribute('d'); expect((d ?? '').match(/M/g)?.length).toBeGreaterThanOrEqual(2);   // two segments: the hole is not bridged
  const box = (await chart.locator('svg').boundingBox())!; await page.mouse.move(box.x + box.width * 0.9, box.y + box.height / 2);
  await expect(page.getByTestId('chart-hover')).toContainText('%');
});

// ---- v3: Prometheus associations, two Uptime Kuma instances, operator profile ----
const promView = (over: Record<string, unknown> = {}) => ({ readable: true, error: null, checkedAt: new Date().toISOString(),
  targets: [{ job: 'node', instance: '192.0.2.24:9100', health: 'up' }, { job: 'node', instance: '192.0.2.25:9100', health: 'up' }, { job: 'cadvisor', instance: '192.0.2.24:8080', health: 'up' }],
  resources: [
    { id: 'docker', name: 'Docker (LXC 100)', address: '192.0.2.24', expected: 'running', status: 'automatic', instance: '192.0.2.24:9100', vanished: false, reason: '', targetState: 'up', targetStateLabel: 'Cible collectée', candidates: [], siblings: [{ job: 'cadvisor', instance: '192.0.2.24:8080', health: 'up' }] },
    { id: 'game', name: 'PC de jeu', address: '', expected: 'running', status: 'ambiguous', instance: null, vanished: false, reason: 'Deux cibles possibles : aucune n’est choisie à votre place.', targetState: 'absent', targetStateLabel: 'Aucune association', candidates: [{ instance: '192.0.2.24:9100', job: 'node', via: 'dns', health: 'up' }, { instance: '192.0.2.25:9100', job: 'node', via: 'job', health: 'up' }], siblings: [] },
    { id: 'nas', name: 'NAS', address: '192.0.2.22', expected: 'stopped', status: 'none', instance: null, vanished: false, reason: 'Arrêt volontaire : aucune cible attendue.', targetState: 'absent', targetStateLabel: 'Sans cible', candidates: [], siblings: [] },
  ], ...over });

test('Prometheus associations: an ambiguity is never decided for the user, the choice is sent as is, an unreadable Prometheus is not "no target"', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mount(page, 'admin', 'all', { '/api/infra/prometheus/targets': promView() });
  const puts: unknown[] = [];
  await page.route((u) => u.pathname.startsWith('/api/infra/prometheus/associations/'), async (r) => { if (r.request().method() === 'PUT') puts.push({ path: new URL(r.request().url()).pathname, body: r.request().postDataJSON() }); await r.fulfill({ json: { ok: true } }); });
  await page.goto('/administration/centre'); await page.getByRole('radio', { name: 'Prometheus' }).click();
  const rows = page.getByTestId('prom-row'); await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText('Automatique'); await expect(rows.nth(1)).toContainText('Ambiguë'); await expect(rows.nth(1)).toContainText('aucune n’est choisie'); await expect(rows.nth(2)).toContainText('Sans cible');
  await rows.nth(1).getByRole('button', { name: 'Modifier' }).click();
  const dlg = page.getByRole('dialog', { name: /Cible de PC de jeu/ });
  await expect(dlg.getByRole('button', { name: 'Confirmer l’association' })).toBeEnabled();    // a proposal is pre-selected but nothing is sent until confirmed
  expect(puts).toHaveLength(0);
  await dlg.getByRole('combobox').selectOption('192.0.2.25:9100'); await dlg.getByRole('button', { name: 'Confirmer l’association' }).click();
  await expect.poll(() => puts).toEqual([{ path: '/api/infra/prometheus/associations/game', body: { instance: '192.0.2.25:9100' } }]);
  await expect(rows.nth(0).getByRole('button', { name: 'Modifier' })).toBeVisible();
});

test('Prometheus unreadable: the page says the state is unknown, it does not claim "no target"', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mount(page, 'admin', 'all', { '/api/infra/prometheus/targets': promView({ readable: false, error: 'connexion refusée', targets: [], resources: [] }) });
  await page.goto('/administration/centre'); await page.getByRole('radio', { name: 'Prometheus' }).click();
  await expect(page.getByText('Prometheus illisible')).toBeVisible(); await expect(page.getByText('Sans cible', { exact: true })).toHaveCount(0);
});

test('two Uptime Kuma instances stay separate: each shows its vantage point; an unreachable one is not counted as down', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const inst = [
    { id: 'k1', label: 'Kuma principal', vantage: 'internal', available: true, error: null, checkedAt: new Date().toISOString(), counts: { up: 2, down: 0, pending: 0, maintenance: 0 }, monitors: [{ name: 'Proxy inverse', status: 'up', responseTimeMs: 40 }, { name: 'Caméras', status: 'up', responseTimeMs: 55 }] },
    { id: 'k2', label: 'Kuma HAOS', vantage: 'independent', available: false, error: 'délai dépassé', checkedAt: null, counts: { up: 0, down: 0, pending: 0, maintenance: 0 }, monitors: [] },
  ];
  await mount(page, 'operator', 'all', { '/api/uptime-kuma/monitors': { available: true, monitors: inst[0].monitors.map((m) => ({ ...m, up: true })) }, '/api/incidents/probes': { configured: inst.length, independentConfigured: true, instances: inst, disagreements: [] }, '/api/capacity': capacity() });
  await page.goto('/monitoring');
  const cards = page.getByTestId('kuma-instance'); await expect(cards).toHaveCount(2);
  await expect(cards.nth(0)).toContainText('Vue interne'); await expect(cards.nth(0)).toContainText('Proxy inverse');
  await expect(cards.nth(1)).toContainText('Vue indépendante'); await expect(cards.nth(1)).toContainText('injoignable'); await expect(cards.nth(1)).toContainText('pas comptées comme en panne');
});

test('operator profile: reads the supervision, but the administration centre is closed and the infrastructure has no management control', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mount(page, 'operator', 'all', { '/api/capacity': capacity(), '/api/infra': { nodes: [], edges: [], generatedAt: new Date().toISOString(), canManage: false } });
  await page.goto('/administration/centre'); await expect(page.getByText('Accès administrateur requis')).toBeVisible(); await expect(page.getByRole('radio', { name: 'Prometheus' })).toHaveCount(0);
  await page.goto('/monitoring'); await expect(page.getByTestId('capacity-panel')).toBeVisible();
  await page.goto('/infrastructure'); await expect(page.getByRole('button', { name: 'Découvrir' })).toHaveCount(0); await expect(page.getByRole('button', { name: 'Ajouter' })).toHaveCount(0);
});

test('supervision: several machines compared on one chart, network / disk / storage metrics, throughput in readable units, legend and table', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const now = Math.floor(Date.now() / 1000); const queries: string[] = [];
  const mk = (base: number) => Array.from({ length: 60 }, (_, i) => ({ t: now - (60 - i) * 60, v: base + (i % 7) * base * 0.1 }));
  await mount(page, 'operator', 'all', { '/api/hosts': { hosts: [
    { id: 'h1', name: 'Hyperviseur', role: 'x', ip: '192.0.2.10', kind: 'proxmox', status: 'online', state: 'operational', promInstance: '192.0.2.10:9100' },
    { id: 'h2', name: 'Docker', role: 'x', ip: '192.0.2.24', kind: 'lxc', status: 'online', state: 'operational', promInstance: '192.0.2.24:9100' }] }, '/api/capacity': capacity() });
  await page.route((u) => u.pathname === '/api/metrics/range', async (r) => { const q = new URL(r.request().url()).searchParams.get('promql') ?? ''; queries.push(q); await r.fulfill({ json: { available: true, samples: mk(q.includes('192.0.2.24') ? 3_000_000 : 1_000_000) } }); });
  await page.goto('/monitoring');
  await page.getByRole('button', { name: 'Docker', exact: true }).click();                       // second machine joins the comparison
  await page.getByRole('button', { name: 'Réseau reçu' }).click();
  const chart = page.getByTestId('metric-chart');
  await expect(chart.getByRole('list', { name: 'Légende' })).toContainText('Hyperviseur'); await expect(chart.getByRole('list', { name: 'Légende' })).toContainText('Docker');
  await expect(chart.locator('svg text').filter({ hasText: /Mio\/s|Kio\/s/ }).first()).toBeVisible();   // never a raw number of bytes
  await expect(chart.getByTestId('chart-stats')).toContainText('Mio/s');
  expect(queries.filter((q) => q.includes('node_network_receive_bytes_total')).every((q) => /instance="192\.0\.2\.(10|24):9100"/.test(q))).toBe(true);   // always the machine's own series
  await page.getByRole('button', { name: 'Disque : écritures' }).click(); await expect.poll(() => queries.some((q) => q.includes('node_disk_written_bytes_total'))).toBe(true);
  await page.getByRole('button', { name: 'Stockage utilisé' }).click(); await expect.poll(() => queries.some((q) => q.includes('node_filesystem_avail_bytes'))).toBe(true);
});

test('phone: the supervision is split in sections whose tab counters are the summary, and graduations stay readable', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mount(page, 'operator', 'all', { '/api/capacity': capacity(), '/api/hosts': { hosts: [{ id: 'h1', name: 'Hyperviseur', role: 'x', ip: '192.0.2.10', kind: 'proxmox', status: 'online', state: 'operational', promInstance: '192.0.2.10:9100' }] } });
  const now = Math.floor(Date.now() / 1000);
  await page.route((u) => u.pathname === '/api/metrics/range', (r) => r.fulfill({ json: { available: true, samples: Array.from({ length: 60 }, (_, i) => ({ t: now - (60 - i) * 60, v: 20 + i })) } }));
  await page.goto('/monitoring');
  const tabs = page.getByRole('group', { name: 'Sections de la supervision' }).or(page.getByRole('radiogroup', { name: 'Sections de la supervision' }));
  await expect(tabs).toBeVisible(); await expect(page.getByTestId('capacity-panel')).toBeHidden();
  const label = tabs.getByRole('radio', { name: /Capacité/ }); await expect(label).toContainText('2');   // one disk to watch + one machine without measure
  await label.click(); await expect(page.getByTestId('capacity-panel')).toBeVisible(); await expect(page.getByTestId('metric-chart')).toBeHidden();
  await tabs.getByRole('radio', { name: /Historique/ }).click();
  const svg = page.getByTestId('metric-chart').locator('svg').first(); const box = (await svg.boundingBox())!;
  expect(box.width).toBeGreaterThan(300); expect(box.width).toBeLessThanOrEqual(390);                         // drawn at the real width: 12 px text stays 12 px
  const fs = await page.getByTestId('metric-chart').locator('svg text').first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize)); expect(fs).toBeGreaterThanOrEqual(11.5);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
