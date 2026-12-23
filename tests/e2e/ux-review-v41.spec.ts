import { test, expect } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { mockApi, lab } from './dashboard-fixtures';

// V4.1 — graphic review at the seven requested resolutions (synthetic data). Always asserts "no horizontal overflow, no page error"; captures only with UX_SHOTS=<dir>.
const SIZES: [string, number, number][] = [['2560x1440', 2560, 1440], ['2048x1113', 2048, 1113], ['1920x1080', 1920, 1080], ['1440x900', 1440, 900], ['1366x768', 1366, 768], ['768x1024', 768, 1024], ['390x844', 390, 844]];
const PAGES: [string, string][] = [['cockpit', '/homelab'], ['infrastructure', '/infrastructure'], ['services', '/services'], ['supervision', '/monitoring'], ['incidents', '/incidents'], ['stockage', '/storage'], ['reseau', '/network'], ['evenements', '/events']];
const OUT = process.env.UX_SHOTS; if (OUT) mkdirSync(OUT, { recursive: true });
test.describe('revue graphique V4.1', () => {
  for (const [label, w, h] of SIZES) {
    test(`pages Homelab à ${label}`, async ({ page }) => {
      const errors: string[] = []; page.on('pageerror', (e) => errors.push(String(e)));
      await mockApi(page, lab());
      await page.route((u) => ['/api/administration/me', '/api/incidents', '/api/incidents/probes', '/api/incidents/availability'].includes(u.pathname), (r) => { const p = new URL(r.request().url()).pathname; r.fulfill({ json: p.endsWith('/me') ? { permissions: { 'logs.view': true, 'proxmox.actions': false }, proxmoxActionsEnabled: false } : p.endsWith('probes') ? { instances: [], disagreements: [] } : p.endsWith('availability') ? { days: 30, since: new Date().toISOString(), recordedSince: null, resources: [], probes: [] } : { incidents: [], neutral: true } }); });
      await page.setViewportSize({ width: w, height: h });
      for (const [name, path] of PAGES) {
        await page.goto(path); await page.waitForTimeout(500);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${name} @${label}`).toBeLessThanOrEqual(1);
        if (OUT) await page.screenshot({ path: `${OUT}/${name}-${label}.png` });
      }
      expect(errors).toEqual([]);
    });
  }
});
