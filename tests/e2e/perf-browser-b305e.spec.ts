import { test, type Page } from '@playwright/test';
import { appendFileSync } from 'node:fs';
import { mockApi, newState } from './dashboard-fixtures';

// Manual browser measurement (PERF=1, config playwright.perf.config.ts): the same file runs against the reference build and the new build.
// It prints one JSON line per page and size, asserts nothing (a timing is not a pass/fail). Mocked API, fictitious data, production build (vite preview).
const RUN = process.env.PERF === '1'; const SIZES = (process.env.PERF_SIZES ?? '15,600').split(',').map(Number); const OUT = process.env.PERF_OUT ?? 'perf-browser.jsonl'; const LABEL = process.env.PERF_LABEL ?? 'new';
const live = (state: string) => ({ status: state === 'operational' ? 'online' : 'unknown', state, lastSeenAt: null, cpuPercent: 12, ramPercent: 40 });
const N = (id: string, type: string, kind: string, name: string, parentId: string | null) => ({ id, type, kind, name, icon: null, role: '', address: '', review: 'accepted', expected: 'running', critical: false, parentId, source: 'manual', groupName: null, live: live('operational') });
const world = (n: number) => {
  const nodes = [N('pve', 'host', 'proxmox', 'Hyperviseur', null), N('dock', 'device', 'docker-host', 'Docker', 'pve')];
  const hosts = [{ id: 'h1', name: 'Hyperviseur', role: 'x', ip: '192.0.2.10', kind: 'proxmox', status: 'online', state: 'operational', cpuPercent: 20, ramPercent: 50, uptimeSeconds: 900000, promInstance: '192.0.2.10:9100' }];
  const containers: unknown[] = [];
  for (let i = 0; i < n; i++) { if (i % 5 === 0) nodes.push(N(`s${i}`, 'device', 'stack', `pile-${i / 5}`, 'dock')); nodes.push(N(`c${i}`, 'service', 'container', `conteneur-${i}`, `s${i - (i % 5)}`)); containers.push({ id: `c${i}`, name: `conteneur-${i}`, image: 'x/y:1', status: 'online', state: 'running', ports: [], cpuPercent: 1, ramMb: 50, uptimeSeconds: 1000 }); }
  return { nodes, hosts, containers };
};
async function measure(page: Page, label: string, size: number, path: string, ready: string) {
  const cdp = await page.context().newCDPSession(page); await cdp.send('Performance.enable');
  let reqs = 0, bytes = 0; page.on('response', async (r) => { if (new URL(r.url()).pathname.startsWith('/api/')) reqs++; try { bytes += (await r.body()).length; } catch { /* aborted */ } });
  const t0 = Date.now(); await page.goto(path); await page.waitForSelector(ready, { timeout: 60000 }); const ready_ms = Date.now() - t0;
  await page.waitForTimeout(1500);
  const m = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value]));
  const nav = await page.evaluate(() => { const n = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming; return { dcl: Math.round(n.domContentLoadedEventEnd), load: Math.round(n.loadEventEnd) }; });
  appendFileSync(OUT, JSON.stringify({ build: LABEL, page: label, resources: size, readyMs: ready_ms, ...nav, heapMB: Math.round((m.JSHeapUsedSize / 1048576) * 10) / 10, cpuTaskS: Math.round(m.TaskDuration * 100) / 100, scriptS: Math.round(m.ScriptDuration * 100) / 100, layouts: m.LayoutCount, nodes: m.Nodes, apiRequests: reqs, transferKB: Math.round(bytes / 1024) }) + '\n');
}
test.describe('browser perf', () => {
  test.skip(!RUN, 'manual (PERF=1)');
  for (const size of SIZES) {
    test(`cockpit ${size}`, async ({ page }) => {
      test.setTimeout(120000); const w = world(size); const s = newState(); s.hosts = w.hosts; s.containers = w.containers; s.services = [];
      s.dashboards = [{ id: 'hl', name: 'Cockpit', isDefault: true, version: 1, position: 0, target: 'homelab', config: { schema: 1, items: ['cockpit-status', 'cockpit-machines', 'cockpit-containers', 'cockpit-resources'].map((t, i) => ({ id: `w${i}`, type: t, format: 'standard', settings: {} })), layouts: { desktop: ['w0', 'w1', 'w2', 'w3'].map((i, k) => ({ i, x: (k % 2) * 6, y: Math.floor(k / 2) * 6, w: 6, h: 'auto' as const, hidden: false })), mobile: ['w0', 'w1', 'w2', 'w3'].map((i, order) => ({ i, order, hidden: false })) } } }];
      await mockApi(page, s); await measure(page, 'cockpit', size, '/homelab', 'text=Machines opérationnelles');
    });
    test(`infrastructure ${size}`, async ({ page }) => {
      test.setTimeout(120000); const w = world(size); const s = newState(); s.hosts = w.hosts; s.containers = w.containers; await mockApi(page, s);
      await page.route((u) => u.pathname === '/api/infra', (r) => r.fulfill({ json: { nodes: w.nodes, edges: [], generatedAt: new Date().toISOString(), canManage: true } }));
      await measure(page, 'infrastructure', size, '/infrastructure', '.topo-card');
    });
    test(`supervision ${size}`, async ({ page }) => {
      test.setTimeout(120000); const w = world(size); const s = newState(); s.hosts = w.hosts; await mockApi(page, s); const now = Math.floor(Date.now() / 1000);
      await page.route((u) => u.pathname === '/api/metrics/available', (r) => r.fulfill({ json: { available: true } }));
      await page.route((u) => u.pathname === '/api/metrics/range', (r) => r.fulfill({ json: { available: true, samples: Array.from({ length: 360 }, (_, i) => ({ t: now - (360 - i) * 60, v: 30 + (i % 20) })) } }));
      await measure(page, 'supervision', size, '/monitoring', 'svg');
    });
    test(`infrastructure with unavailable integrations ${size}`, async ({ page }) => {
      test.setTimeout(120000); const w = world(size); const s = newState(); s.hosts = w.hosts; await mockApi(page, s);
      await page.route((u) => /^\/api\/(capacity|metrics|uptime-kuma|home-assistant|infra\/prometheus|proxmox)/.test(u.pathname), (r) => r.fulfill({ status: 502, json: { error: 'integration_unavailable' } }));   // every integration down: the page must still answer
      await page.route((u) => u.pathname === '/api/infra', (r) => r.fulfill({ json: { nodes: w.nodes, edges: [], generatedAt: new Date().toISOString(), canManage: true } }));
      await measure(page, 'infrastructure-integrations-down', size, '/infrastructure', '.topo-card');
    });
  }
});
