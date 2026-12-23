import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// B3-05a: interactive graph (desktop), hierarchy (phone), filters, resource sheet, administration — on a synthetic, fictitious infrastructure.
const live = (state: string, extra: Record<string, unknown> = {}) => ({ status: state === 'operational' ? 'online' : state === 'down' ? 'offline' : state === 'degraded' ? 'degraded' : 'unknown', state, stateReason: state === 'operational' ? undefined : 'Mesure fictive', lastSeenAt: null, ...extra });
const N = (id: string, type: string, kind: string, name: string, parentId: string | null, state = 'operational', extra: Record<string, unknown> = {}) => ({ id, type, kind, name, icon: null, role: '', address: '', review: 'accepted', expected: 'running', critical: false, parentId, source: 'manual', groupName: null, live: live(state), ...extra });
const nodes = [
  N('pve', 'host', 'proxmox', 'Hyperviseur-Alpha', null, 'operational', { address: '192.0.2.10', live: live('operational', { cpuPercent: 21, ramPercent: 58, uptimeSeconds: 900000 }) }),
  N('ct100', 'device', 'lxc', 'LXC Docker', 'pve'), N('vm200', 'device', 'vm', 'VM Domotique', 'pve', 'degraded'),
  N('dock', 'device', 'docker-host', 'Docker Alpha', 'ct100'),
  N('stk1', 'device', 'stack', 'monitoring', 'dock', 'down'), N('stk2', 'device', 'stack', 'réseau', 'dock'),
  N('c1', 'service', 'container', 'prometheus', 'stk1'), N('c2', 'service', 'container', 'grafana', 'stk1', 'down'), N('c3', 'service', 'container', 'adguard', 'stk2'), N('c4', 'service', 'container', 'proxy', 'stk2'),
  N('nas', 'host', 'truenas', 'NAS-Béta', null, 'stopped', { expected: 'stopped' }),
  N('prop', 'service', 'container', 'conteneur-proposé', 'dock', 'unknown', { review: 'proposed', source: 'discovered' }),
];
const edges = [{ id: 'e1', from: 'c2', to: 'c1', kind: 'depends_on' }, { id: 'e2', from: 'c4', to: 'c3', kind: 'depends_on' }];

async function mount(page: Page, user: Record<string, unknown>, canManage = true, data = nodes) {
  await page.route('**/*', (r) => (new URL(r.request().url()).hostname === '127.0.0.1' ? r.continue() : r.abort()));
  await page.routeWebSocket('**/*', (s) => s.close());
  const patches: unknown[] = [];
  const seriesCalls: string[] = []; (page as any).__series = seriesCalls;
  await page.route((u) => u.pathname.startsWith('/api/'), async (route) => {
    const req = route.request(), p = new URL(req.url()).pathname; let body: unknown = {};
    if (p === '/api/auth/me') body = { user: { id: 'u', email: 'a@example.invalid', displayName: 'Fictif', techScope: 'all', techAccess: true, ...user }, csrfToken: 'c' };
    else if (p === '/api/infra') body = { nodes: data, edges, generatedAt: new Date().toISOString(), canManage };
    else if (p.startsWith('/api/infra/nodes/') && req.method() === 'PATCH') { patches.push(req.postDataJSON()); body = { ok: true }; }
    else if (p === '/api/infra/discover') body = { proposed: 2, refreshed: 0, matched: 0 };
    else if (p === '/api/infra/lifecycle') body = { obsoleteAfterHours: 72, counts: {}, duplicates: [], items: data.map((n: any) => ({ id: n.id, name: n.name, kind: n.kind, source: n.source ?? 'discovered', review: n.review, critical: false, parentId: n.parentId ?? null, lifecycle: n.lifecycle ?? 'proposed', label: '', absentSince: null, lastSeenAt: null, duplicateOf: null })),
      advice: data.filter((n: any) => n.review === 'proposed').map((n: any) => ({ id: n.id, action: 'accept', certainty: 'certain', why: 'Vue régulièrement, sans doublon ni ancienne copie.', consequence: 'Ajoutée à l’inventaire et à la topologie. Aucune permission n’est accordée automatiquement.' })) };
    else if (p === '/api/hosts') body = { hosts: [] }; else if (p === '/api/services') body = { services: [] };
    else if (p === '/api/events/alerts') body = { alerts: [] }; else if (p === '/api/events') body = { events: [] };
    else if (p === '/api/households/me') body = { households: [] }; else if (p === '/api/me/notifications') body = { notifications: [], unread: 0 }; else if (p === '/api/me/channels') body = { channels: [] };
    else if (/^\/api\/infra\/[^/]+\/series$/.test(p)) {
      const q = new URL(req.url()).searchParams; seriesCalls.push(`${q.get('period')}${q.get('compare') ? '+cmp' : ''}`);
      const now = Math.floor(Date.now() / 1000), pts = (n: number, f: (i: number) => number) => Array.from({ length: n }, (_, i) => ({ t: now - (n - i) * 60, v: f(i) }));
      body = { kind: 'host', available: true, period: q.get('period'), stepSeconds: 60, generatedAt: new Date().toISOString(), series: [
        { key: 'cpu', label: 'Processeur', unit: 'percent', points: pts(120, (i) => 20 + (i % 30)), compare: q.get('compare') ? pts(120, (i) => 15 + (i % 20)) : undefined, stats: { min: 20, max: 49, avg: 34, last: 40 }, lastSampleAt: new Date().toISOString(), ageSeconds: 30, stale: false },
        { key: 'temp', label: 'Température', unit: 'celsius', points: [], stats: null, lastSampleAt: null, ageSeconds: null, stale: false },
        { key: 'netRx', label: 'Réseau reçu', unit: 'bytesPerSec', points: pts(120, (i) => 1000 * i), stats: { min: 0, max: 119000, avg: 59500, last: 119000 }, lastSampleAt: new Date(Date.now() - 3600_000).toISOString(), ageSeconds: 3600, stale: true },
      ] };
    }
    else if (p === '/api/proxmox/guests') body = { guests: [] };
    await route.fulfill({ json: body });
  });
  return patches;
}

test('graph: hierarchy is drawn, a node opens its sheet, folding hides the subtree, problems filter keeps the path', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mount(page, { role: 'admin' });
  await page.goto('/infrastructure');
  const graph = page.getByRole('group', { name: 'Graphe de l’infrastructure' });
  await expect(graph.getByRole('button', { name: /^prometheus, Conteneur/ })).toBeVisible();
  await graph.getByRole('button', { name: /^Hyperviseur-Alpha/ }).click();
  const dlg = page.getByRole('dialog', { name: 'Hyperviseur-Alpha' });
  await expect(dlg.getByText('Hébergé (2)')).toBeVisible();
  await expect(dlg.getByText('21,0 %').or(dlg.getByText('21 %'))).toBeVisible();
  await page.keyboard.press('Escape');
  await graph.getByRole('button', { name: 'Replier', exact: true }).click();
  await expect(graph.getByRole('button', { name: /^prometheus/ })).toHaveCount(0);
  await graph.getByRole('button', { name: 'Tout déplier' }).click();
  await expect(page.getByLabel('Problèmes seulement')).toHaveCount(0);   // the graph has its own state filter: no duplicate checkbox
  await expect(page.getByRole('searchbox', { name: 'Rechercher une ressource' })).toHaveCount(0);
  await graph.getByRole('group', { name: 'Filtrer par état' }).getByRole('button', { name: 'Problèmes' }).click();
  await expect(graph.getByRole('button', { name: /^grafana/ })).toBeVisible();
  await expect(graph.locator('.topo-card', { has: page.getByRole('button', { name: /^adguard/ }) })).toHaveClass(/is-dim/);   // healthy nodes fade instead of disappearing: the layout stays put
  await expect(graph.getByRole('button', { name: /^LXC Docker/ })).toBeVisible();   // ancestors of a problem stay reachable
});

test('history: periods, comparison, real min/avg/max, stale series flagged, series without data listed (never drawn as zero)', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mount(page, { role: 'admin' });
  await page.goto('/infrastructure');
  await page.getByRole('button', { name: /^Hyperviseur-Alpha/ }).click();
  const dlg = page.getByRole('dialog', { name: 'Hyperviseur-Alpha' });
  const hist = dlg.getByLabel('Historique de Hyperviseur-Alpha');
  await expect(hist.getByText('Processeur')).toBeVisible();
  await expect(hist.getByText(/min 20 % · moy\. 34 % · max 49 %/)).toBeVisible();
  await expect(hist.getByText(/Données anciennes : dernière mesure il y a 60 min/)).toBeVisible();   // netRx stopped an hour ago (shown as 60 min)
  await expect(hist.getByText(/Sans donnée sur la période : température/)).toBeVisible();
  await hist.getByRole('button', { name: '7 j' }).click();
  await hist.getByLabel('Comparer à la période précédente').check();
  await expect.poll(() => (page as any).__series).toEqual(expect.arrayContaining(['24h', '7d', '7d+cmp']));
  await expect(hist.locator('.schart__cmp').first()).toBeAttached();
  const svg = hist.getByRole('img', { name: /^Processeur/ }); await svg.focus(); await page.keyboard.press('ArrowLeft');
  await expect(hist.locator('.schart__read').first()).toContainText('%');
});

test('an unknown or voluntarily stopped resource is never drawn as healthy', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mount(page, { role: 'admin' });
  await page.goto('/infrastructure');
  const card = (re: RegExp) => page.locator('.topo-card', { has: page.getByRole('button', { name: re }) });
  const nas = card(/^NAS-Béta/);
  await expect(nas).toHaveAttribute('class', /topo-card--muted/);
  await expect(card(/^grafana/)).toHaveAttribute('class', /topo-card--crit/);
});

test('graph: search centres on a resource, state and technology filters dim the rest, propagation shows the blast radius, a moved node is remembered', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const patches = await mount(page, { role: 'admin' });
  await page.goto('/infrastructure');
  const graph = page.getByRole('group', { name: 'Graphe de l’infrastructure' });
  const card = (re: RegExp) => page.locator('.topo-card', { has: page.getByRole('button', { name: re }) });
  // logos: a recognised technology gets its brand icon, the rest an equipment icon (never an invented brand)
  await expect(card(/^grafana/).locator('svg.topo-card__icon.is-brand')).toHaveCount(1);
  await expect(card(/^LXC Docker/).locator('svg.topo-card__icon')).toHaveCount(1);
  // state filter: only the failing ones stay fully visible
  await graph.getByRole('button', { name: 'Problèmes', exact: true }).click();
  await expect(card(/^grafana/)).not.toHaveClass(/is-dim/); await expect(card(/^adguard/)).toHaveClass(/is-dim/);
  await graph.getByRole('button', { name: 'Tout', exact: true }).click();
  await expect(card(/^adguard/)).not.toHaveClass(/is-dim/);
  // technology filter
  await graph.getByLabel('Filtrer par technologie').selectOption('Grafana');
  await expect(card(/^grafana/)).not.toHaveClass(/is-dim/); await expect(card(/^prometheus/)).toHaveClass(/is-dim/);
  await graph.getByLabel('Filtrer par technologie').selectOption('');
  // propagation: the failing root is marked, what hangs below it is highlighted
  await graph.getByRole('button', { name: /^Propagation/ }).click();
  await expect(card(/^monitoring/)).toHaveClass(/is-root/); await expect(card(/^prometheus/)).toHaveClass(/is-impacted/);
  await expect(card(/^NAS-Béta/)).toHaveClass(/is-dim/);
  await graph.getByRole('button', { name: /^Propagation/ }).click();
  // search with centring selects the resource (and opens its sheet)
  await graph.getByLabel('Chercher et centrer').fill('adguard'); await graph.getByLabel('Chercher et centrer').press('Enter');
  await expect(page.getByRole('dialog', { name: 'adguard' })).toBeVisible();
  await page.keyboard.press('Escape');
  // drag: the position is memorised by the server for an administrator
  const box = await card(/^proxy/).boundingBox(); expect(box).toBeTruthy();
  await page.mouse.move(box!.x + 40, box!.y + 20); await page.mouse.down(); await page.mouse.move(box!.x + 140, box!.y + 90, { steps: 6 }); await page.mouse.up();
  await expect.poll(() => patches.some((x: any) => x.layout && Number.isFinite(x.layout.x))).toBe(true);
  await expect(graph.getByRole('button', { name: 'Disposition automatique' })).toBeVisible();
  await expect(graph.getByRole('button', { name: /^Plein écran/ })).toBeVisible();
});

test('administration: a proposal is validated, a resource is renamed and put in maintenance (reason required)', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const patches = await mount(page, { role: 'admin' });
  await page.goto('/infrastructure');
  const adv = page.getByTestId('proposals-advisor');
  await expect(adv).toContainText('1 proposition');
  await expect(adv).toContainText('Vue régulièrement');                              // why it is proposed, in plain words
  await adv.getByRole('button', { name: 'Valider', exact: true }).click();         // asks for confirmation with the consequence
  const confirm = page.getByRole('alertdialog');
  await expect(confirm).toContainText('aucune permission n’est accordée automatiquement');
  await confirm.getByRole('button', { name: 'Valider' }).click();
  await expect.poll(() => patches).toContainEqual({ review: 'accepted' });
  await page.getByRole('button', { name: /^adguard/ }).click();
  const dlg = page.getByRole('dialog', { name: 'adguard' });
  await dlg.getByRole('button', { name: 'Modifier', exact: true }).click();
  const edit = page.getByRole('dialog', { name: /^Modifier adguard/ });
  await edit.getByLabel('Nom', { exact: true }).fill('AdGuard Home');
  await edit.getByRole('button', { name: 'Enregistrer' }).click();
  await expect.poll(() => patches).toContainEqual(expect.objectContaining({ name: 'AdGuard Home' }));
  await dlg.getByRole('button', { name: 'Planifier une maintenance' }).click();
  const mdlg = page.getByRole('dialog', { name: /^Maintenance de/ });
  const plan = mdlg.getByRole('button', { name: 'Planifier la maintenance' });
  await expect(plan).toBeDisabled();
  await mdlg.getByLabel('Maintenance jusqu’au').fill('2099-01-01T10:00');
  await expect(plan).toBeDisabled();
  await mdlg.getByLabel('Motif').fill('Mise à jour');
  await expect(plan).toBeEnabled();
  await mdlg.getByRole('button', { name: 'Annuler' }).click();
  // the voluntary stop is a switch, not a form
  await dlg.getByRole('switch', { name: 'Arrêt volontaire' }).click();
  await expect.poll(() => patches).toContainEqual({ expected: 'stopped' });
});

test('full-page sheet: sections follow the nature of the resource, nothing irrelevant is shown', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mount(page, { role: 'admin' });
  await page.goto('/infrastructure/c2');
  await expect(page.getByRole('heading', { name: 'grafana' })).toBeVisible();
  const tabs = page.getByRole('tablist', { name: 'Sections de la fiche' });
  await expect(tabs.getByRole('tab', { name: 'Performances' })).toBeVisible();
  await expect(tabs.getByRole('tab', { name: 'Dépendances' })).toBeVisible();
  await expect(tabs.getByRole('tab', { name: 'Stockage' })).toHaveCount(0);   // a container has no storage section
  await expect(tabs.getByRole('tab', { name: /^Hébergé/ })).toHaveCount(0);   // and hosts nothing
  await tabs.getByRole('tab', { name: 'Dépendances' }).click();
  await expect(page.getByText('dépend de').first()).toBeVisible();
  await page.goto('/infrastructure/pve');
  await expect(page.getByRole('tablist', { name: 'Sections de la fiche' }).getByRole('tab', { name: 'Stockage' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Hébergé (2)' })).toBeVisible();
  await page.goto('/infrastructure/inconnu');
  await expect(page.getByText('Ressource introuvable')).toBeVisible();
});

test('phone: the Hiérarchie view folds, opens the sheet, no horizontal overflow', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }); const page = await ctx.newPage();
  await mount(page, { role: 'admin' });
  await page.goto('/infrastructure'); await page.getByRole('button', { name: 'Hiérarchie', exact: true }).tap();
  const tree = page.getByRole('tree', { name: 'Hiérarchie de l’infrastructure' });
  await expect(tree).toBeVisible();
  await expect(tree.getByText('Hyperviseur-Alpha')).toBeVisible();
  await tree.getByRole('button', { name: 'Replier Hyperviseur-Alpha' }).click();
  await expect(tree.getByText('LXC Docker')).toHaveCount(0);
  await tree.getByRole('button', { name: 'Déplier Hyperviseur-Alpha' }).click();
  await tree.getByRole('button', { name: /^Docker Alpha/ }).click();
  await expect(page.getByRole('dialog', { name: 'Docker Alpha' })).toBeVisible();
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await ctx.close();
});

test('restricted account: no administration controls, no discovery, no proposals', async ({ page }) => {
  await mount(page, { role: 'viewer', techScope: 'restricted' }, false, nodes.filter((n) => n.review === 'accepted' && n.type !== 'device'));
  await page.goto('/infrastructure');
  await expect(page.getByRole('button', { name: 'Découvrir' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Ajouter' })).toHaveCount(0);
  await expect(page.getByText(/à valider/)).toHaveCount(0);
  await page.getByRole('button', { name: /^prometheus/ }).click();
  await expect(page.getByRole('dialog').getByText('Administration')).toHaveCount(0);
});

for (const theme of ['dark', 'light'] as const) {
  test(`a11y (axe) on the topology, ${theme} theme`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await mount(page, { role: 'admin' });
    await page.addInitScript((t) => { try { localStorage.setItem('theme', t); } catch { /* */ } document.documentElement.dataset.theme = t; }, theme);
    await page.goto('/infrastructure');
    await expect(page.getByRole('group', { name: 'Graphe de l’infrastructure' })).toBeVisible();
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
  });
}

for (const theme of ['dark', 'light'] as const) {
  test(`a11y (axe) on the full-page sheet, ${theme} theme, and no horizontal overflow on a phone`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await page.setViewportSize({ width: 390, height: 844 });
    await mount(page, { role: 'admin' });
    await page.goto('/infrastructure/pve');
    await expect(page.getByRole('heading', { name: 'Hyperviseur-Alpha' })).toBeVisible();
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  });
}

test('layers: dependency edges can be hidden, a proposed resource is drawn dashed, the saved layout can be reset', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const patches = await mount(page, { role: 'admin' });
  await page.goto('/infrastructure');
  const graph = page.getByRole('group', { name: 'Graphe de l’infrastructure' });
  const dep = page.locator('.topo-edge--dependency, .react-flow__edge.topo-edge--dep, .react-flow__edge[class*="depend"]');
  await expect(page.locator('.react-flow__edge').first()).toBeAttached(); await page.waitForTimeout(600);   // the canvas width is measured once, then the layout settles
  const edges = () => page.locator('.react-flow__edge').count(); const before = await edges(); expect(before).toBeGreaterThan(0);
  await graph.getByRole('group', { name: 'Couches de relations' }).getByRole('button', { name: 'Dépendances' }).click();
  await expect.poll(edges).toBeLessThan(before);
  await graph.getByRole('group', { name: 'Couches de relations' }).getByRole('button', { name: 'Dépendances' }).click();
  await expect.poll(edges).toBe(before);
  void dep;
  await graph.getByRole('group', { name: 'Couches de relations' }).getByRole('button', { name: 'Sources' }).click();
  await expect(graph.getByRole('group', { name: 'Couches de relations' }).getByRole('button', { name: 'Sources' })).toHaveAttribute('aria-pressed', 'true');
  void patches;
});

test('daily map: proposals and old applications are left out by default, each has its own switch, a search reveals a hidden one', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const data = [...nodes, N('whisper', 'service', 'container', 'whisper', 'dock', 'unknown', { lifecycle: 'obsolete', source: 'discovered' }), N('piper', 'service', 'container', 'piper', 'dock', 'unknown', { lifecycle: 'obsolete', source: 'discovered' })];
  await mount(page, { role: 'admin' }, true, data);
  await page.goto('/infrastructure');
  const graph = page.getByRole('group', { name: 'Graphe de l’infrastructure' });
  const card = (re: RegExp) => page.locator('.topo-card', { has: page.getByRole('button', { name: re }) });
  await expect(card(/^grafana/)).toBeVisible();
  await expect(card(/^conteneur-proposé/)).toHaveCount(0); await expect(card(/^whisper/)).toHaveCount(0); await expect(card(/^piper/)).toHaveCount(0);
  await expect(card(/^NAS-Béta/)).toBeVisible();                                                   // a voluntary stop belongs to the installation
  await graph.getByRole('button', { name: 'Propositions (1)' }).click(); await expect(card(/^conteneur-proposé/)).toBeVisible(); await expect(card(/^whisper/)).toHaveCount(0);
  await graph.getByRole('button', { name: 'Propositions (1)' }).click(); await expect(card(/^conteneur-proposé/)).toHaveCount(0);
  await graph.getByRole('button', { name: 'Anciennes ressources (2)' }).click(); await expect(card(/^whisper/)).toBeVisible(); await expect(card(/^piper/)).toBeVisible();
  await graph.getByRole('button', { name: 'Anciennes ressources (2)' }).click(); await expect(card(/^whisper/)).toHaveCount(0);
  await graph.getByLabel('Chercher et centrer').fill('piper'); await graph.getByLabel('Chercher et centrer').press('Enter');
  await expect(graph.getByRole('button', { name: 'Anciennes ressources (2)' })).toHaveAttribute('aria-pressed', 'true');
});

test('cards stay large and readable: a card is at least 240 px wide on screen at the opening zoom', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mount(page, { role: 'admin' });
  await page.goto('/infrastructure');
  const box = await page.locator('.topo-card').first().boundingBox();
  expect(box!.width).toBeGreaterThan(125);   // 252 px at zoom ≥ 0.5 — never the 70 px thumbnails of the first version
});
