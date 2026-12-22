import { test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { mockApi, newState, lab } from './dashboard-fixtures';

// Manual before/after captures (COMPARE=1, config playwright.perf.config.ts): the SAME mocked, fictitious API drives the reference build (e8a5127) and the new build,
// so each pair differs by the product only. Nothing here is a qualification: it is the visual comparison asked for the review.
const RUN = process.env.COMPARE === '1'; const LABEL = process.env.COMPARE_LABEL ?? 'apres'; const OUT = (process.env.COMPARE_OUT ?? '../compare') + '/' + LABEL;
const live = (state: string, extra: Record<string, unknown> = {}) => ({ status: state === 'operational' ? 'online' : state === 'stopped' ? 'offline' : 'unknown', state, lastSeenAt: null, ...extra });
const N = (id: string, type: string, kind: string, name: string, parentId: string | null, extra: Record<string, unknown> = {}, state = 'operational') => ({ id, type, kind, name, icon: null, role: '', address: '', review: 'accepted', expected: 'running', critical: false, parentId, source: 'manual', groupName: null, live: live(state, { cpuPercent: 12, ramPercent: 41 }), ...extra });
const STACKS: Record<string, string[]> = { squale: ['squale-frontend', 'squale-backend', 'squale-docker-agent'], monitoring: ['prometheus', 'grafana', 'cadvisor', 'node-exporter', 'uptime-kuma', 'portainer'], reseau: ['npm', 'adguardhome'], maison: ['grocy', 'mealie'], securite: ['frigate-old-old'], garmin: ['garmin-mcp'] };
const OLD = ['whisper', 'piper', 'homarr', 'glances', 'garminia', 'homelab-control-center'];
const nodes = () => {
  const out = [N('pve', 'host', 'proxmox', 'Hyperviseur M83', null, { address: '192.168.1.23', critical: true }), N('lxc', 'host', 'lxc', 'Docker (LXC 100)', 'pve', { address: '192.168.1.24', critical: true }),
    N('ha', 'host', 'standalone', 'Home Assistant (Raspberry Pi)', null, { address: '192.168.1.152', critical: true }), N('nas', 'host', 'truenas', 'NAS M710q', null, { address: '192.168.1.22', expected: 'stopped' }, 'stopped'),
    N('lxc-prop', 'device', 'lxc', 'docker', 'pve', { review: 'proposed', source: 'discovered', live: live('unknown') })];
  for (const [st, list] of Object.entries(STACKS)) { out.push(N(`st-${st}`, 'device', 'stack', st, 'lxc')); for (const c of list) out.push(N(`c-${c}`, 'service', 'container', c, `st-${st}`)); }
  for (const c of OLD) out.push(N(`o-${c}`, 'service', 'container', c, 'lxc', { review: 'proposed', source: 'discovered', lifecycle: 'obsolete', live: live('unknown') }));
  return out;
};
const edges = [{ id: 'e1', from: 'c-grafana', to: 'c-prometheus', kind: 'depends_on' }, { id: 'e2', from: 'c-npm', to: 'c-adguardhome', kind: 'depends_on' }, { id: 'e3', from: 'c-squale-backend', to: 'c-prometheus', kind: 'depends_on' }];
async function scene(page: Page, w: number, h: number, theme: 'dark' | 'light') {
  await page.setViewportSize({ width: w, height: h });
  await page.addInitScript((t) => { try { localStorage.setItem('theme', t); } catch { /* */ } document.documentElement.dataset.theme = t; }, theme);
}
test.describe('before / after', () => {
  test.skip(!RUN, 'manual (COMPARE=1)');
  mkdirSync(OUT, { recursive: true });
  for (const theme of ['dark', 'light'] as const) {
    test(`topologie ${theme}`, async ({ page }) => {
      const s = newState(); await mockApi(page, s); await scene(page, 1440, 900, theme);
      await page.route((u) => u.pathname === '/api/infra', (r) => r.fulfill({ json: { nodes: nodes(), edges, generatedAt: new Date().toISOString(), canManage: true } }));
      await page.goto('/infrastructure'); await page.waitForSelector('.topo-card'); await page.waitForTimeout(900);
      await page.screenshot({ path: `${OUT}/topologie-${theme}.png` });
      if (LABEL === 'apres') {
        await page.getByRole('button', { name: /^Propositions/ }).click(); await page.waitForTimeout(500); await page.screenshot({ path: `${OUT}/topologie-propositions-affichees-${theme}.png` });
        await page.getByRole('button', { name: /^Anciennes ressources/ }).click(); await page.waitForTimeout(500); await page.screenshot({ path: `${OUT}/topologie-anciennes-ressources-${theme}.png` });
        await page.getByRole('button', { name: /^Propositions/ }).click(); await page.getByRole('button', { name: /^Anciennes ressources/ }).click(); await page.waitForTimeout(300);
        const layers = page.getByRole('group', { name: 'Couches de relations' });
        await layers.getByRole('button', { name: 'Hébergement' }).click(); await layers.getByRole('button', { name: 'Réseau' }).click(); await page.waitForTimeout(400); await page.screenshot({ path: `${OUT}/topologie-couche-dependances-${theme}.png` });
        await layers.getByRole('button', { name: 'Hébergement' }).click(); await layers.getByRole('button', { name: 'Dépendances' }).click(); await layers.getByRole('button', { name: 'Sources' }).click(); await page.waitForTimeout(400); await page.screenshot({ path: `${OUT}/topologie-couche-hebergement-sources-${theme}.png` });
      }
    });
  }
  test('topologie téléphone', async ({ page }) => {
    const s = newState(); await mockApi(page, s); await scene(page, 390, 844, 'dark');
    await page.route((u) => u.pathname === '/api/infra', (r) => r.fulfill({ json: { nodes: nodes(), edges, generatedAt: new Date().toISOString(), canManage: true } }));
    await page.goto('/infrastructure'); await page.waitForTimeout(1200); await page.screenshot({ path: `${OUT}/topologie-telephone-dark.png`, fullPage: true });
  });
  for (const [dev, w, h] of [['bureau', 1440, 900], ['telephone', 390, 844]] as const) {
    test(`cockpit ${dev}`, async ({ page }) => {
      const s = newState(); const mk = (id: string, name: string, role: string, ip: string, cpu: number, ram: number, temp?: number) => ({ id, name, role, ip, kind: 'standalone', status: 'online', state: 'operational', cpuPercent: cpu, ramPercent: ram, tempC: temp, uptimeSeconds: 2_900_000, promInstance: `${ip}:9100`, timestamps: { lastSampleAt: new Date().toISOString() } });
      s.hosts = [mk('h1', 'Hyperviseur', 'Virtualisation', '192.168.1.23', 34, 67, 52), mk('h2', 'Docker (LXC 100)', 'Hôte Docker', '192.168.1.24', 29, 61), mk('h3', 'Home Assistant', 'Passerelle domotique', '192.168.1.152', 11, 38, 49), { id: 'h4', name: 'NAS', role: 'Stockage', ip: '192.168.1.22', kind: 'truenas', status: 'offline', state: 'stopped', expected: 'stopped' }];
      s.alerts = [{ id: 1, category: 'alert', severity: 'warning', source: 'capacity:h2:/', message: LABEL === 'apres' ? 'Docker (LXC 100) : saturation estimée dans 20 à 26 jours (disque /)' : 'Docker (LXC 100) : disque / saturé dans 19.5 à 26.4 jours si la tendance se poursuit (confiance correcte)', created_at: new Date().toISOString(), active: 1 }] as never;
      s.dashboards = [{ id: 'hl', name: 'Cockpit', isDefault: true, version: 1, position: 0, target: 'homelab', config: { schema: 1, items: ['cockpit-status', 'cockpit-machines', 'cockpit-containers'].map((t, i) => ({ id: `w${i}`, type: t, format: 'standard', settings: {} })), layouts: { desktop: [{ i: 'w0', x: 0, y: 0, w: 12, h: 'auto', hidden: false }, { i: 'w1', x: 0, y: 1, w: 12, h: 'auto', hidden: false }, { i: 'w2', x: 0, y: 2, w: 12, h: 'auto', hidden: false }], mobile: ['w0', 'w1', 'w2'].map((i, order) => ({ i, order, hidden: false })) } } }];
      await mockApi(page, s); await scene(page, w, h, 'dark'); await page.goto('/homelab'); await page.waitForSelector('text=Machines opérationnelles'); await page.waitForTimeout(1200); await page.screenshot({ path: `${OUT}/cockpit-${dev}-dark.png`, fullPage: true });
    });
  }
  test('graphique téléphone', async ({ page }) => {
    const s = newState(); s.hosts = [{ id: 'h1', name: 'Hyperviseur', role: 'x', ip: '192.168.1.23', kind: 'proxmox', status: 'online', state: 'operational', promInstance: '192.168.1.23:9100' }]; await mockApi(page, s); await scene(page, 390, 844, 'dark'); const now = Math.floor(Date.now() / 1000);
    await page.route((u) => u.pathname === '/api/capacity', (r) => r.fulfill({ json: { checkedAt: new Date().toISOString(), available: true, reason: null, thresholds: { diskWarnPercent: 80, diskCritPercent: 90, forecastWarnDays: 30, minHistoryDays: 7 }, disks: [], unmeasured: [], hostTrends: [], topCpu: { source: 'none', items: [] }, topRam: { source: 'none', items: [] }, topStorage: { measurable: false, reason: '' } } }));
    await page.route((u) => u.pathname === '/api/metrics/available', (r) => r.fulfill({ json: { available: true } }));
    await page.route((u) => u.pathname === '/api/metrics/range', (r) => r.fulfill({ json: { available: true, samples: Array.from({ length: 180 }, (_, i) => ({ t: now - (180 - i) * 120, v: 35 + 18 * Math.sin(i / 14) })) } }));
    await page.goto('/monitoring'); await page.waitForSelector('svg'); await page.waitForTimeout(800); await page.screenshot({ path: `${OUT}/graphique-telephone-dark.png`, fullPage: true });
  });
  test('graphique bureau', async ({ page }) => {
    const s = newState(); s.hosts = [{ id: 'h1', name: 'Hyperviseur', role: 'x', ip: '192.168.1.23', kind: 'proxmox', status: 'online', state: 'operational', promInstance: '192.168.1.23:9100' }]; await mockApi(page, s); await scene(page, 1440, 900, 'dark'); const now = Math.floor(Date.now() / 1000);
    await page.route((u) => u.pathname === '/api/capacity', (r) => r.fulfill({ json: { checkedAt: new Date().toISOString(), available: true, reason: null, thresholds: { diskWarnPercent: 80, diskCritPercent: 90, forecastWarnDays: 30, minHistoryDays: 7 }, disks: [], unmeasured: [], hostTrends: [], topCpu: { source: 'none', items: [] }, topRam: { source: 'none', items: [] }, topStorage: { measurable: false, reason: '' } } }));
    await page.route((u) => u.pathname === '/api/metrics/available', (r) => r.fulfill({ json: { available: true } }));
    await page.route((u) => u.pathname === '/api/metrics/range', (r) => r.fulfill({ json: { available: true, samples: Array.from({ length: 180 }, (_, i) => ({ t: now - (180 - i) * 120, v: 35 + 18 * Math.sin(i / 14) })) } }));
    await page.goto('/monitoring'); await page.waitForSelector('svg'); await page.waitForTimeout(800); await page.screenshot({ path: `${OUT}/graphique-bureau-dark.png` });
  });
});

test.describe('V4 panneau latéral du Cockpit, avant / après', () => {
  test.skip(!RUN, 'manual (COMPARE=1)');
  mkdirSync(OUT, { recursive: true });
  for (const [name, w, h, theme] of [['bureau-sombre', 1440, 900, 'dark'], ['bureau-clair', 1440, 900, 'light'], ['telephone-sombre', 390, 844, 'dark']] as const) {
    test(`panneau cockpit ${name}`, async ({ page }) => {
      await mockApi(page, lab()); await scene(page, w, h, theme);
      await page.goto('/homelab'); await page.getByRole('region', { name: 'Machines' }).waitFor(); await page.waitForTimeout(700);
      const card = page.getByRole('region', { name: 'Machines' }).getByText('Proxmox').first(); await card.scrollIntoViewIfNeeded(); await page.mouse.wheel(0, 240); await page.waitForTimeout(250);
      await card.click(); await page.waitForTimeout(800);
      await page.screenshot({ path: `${OUT}/cockpit-panneau-${name}.png` });
    });
  }
});
