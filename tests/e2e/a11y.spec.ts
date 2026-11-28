import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Automated checks catch only part of WCAG 2.2 AA (contrast, names, roles, landmarks...): they are NOT a conformance proof.
const today = new Date().toISOString().slice(0, 10);
async function mockApi(page: Page) {
 await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
 await page.routeWebSocket('**/*', socket => socket.close());
 await page.route(url => url.pathname.startsWith('/api/'), async route => {
  const p = new URL(route.request().url()).pathname; let body: unknown = {};
  if (p === '/api/auth/me') body = { user: { id: 'f', email: 'f@example.invalid', displayName: 'Fictif', role: 'admin' }, csrfToken: 'c' };
  else if (p === '/api/households/me') body = { households: [{ id: 'h', name: 'Foyer', role: 'owner', modules: [{ id: 'organization', enabled: true, implemented: true, level: 'write' }] }] };
  else if (p === '/api/org/spaces') body = { spaces: [{ spaceId: 's1', kind: 'common', household: 'Foyer', canWrite: true }] };
  else if (/\/agenda$/.test(p)) body = { items: [{ id: 't', source: 'task', title: 'Payer la cantine', start: today, end: null, allDay: true }], errors: [] };
  else if (/calendar-accounts$/.test(p)) body = { accounts: [] };
  else if (/\/org\/s1\/overview$/.test(p)) body = { overdue: 0, today: 1, next7: 2 };
  else if (/\/org\/s1\/tasks/.test(p)) body = { tasks: [] };
  else if (p === '/api/hosts') body = { hosts: [], generatedAt: '2026-01-01T00:00:00Z' };
  else if (p === '/api/services') body = { services: [] };
  else if (p === '/api/events/alerts') body = { alerts: [] }; else if (p === '/api/events') body = { events: [] };
  else if (p === '/api/me/notifications') body = { notifications: [], unread: 0 }; else if (p === '/api/me/channels') body = { channels: [] };
  else if (p === '/api/preferences/cockpit-layout') body = { layout: null };
  else if (p === '/api/preferences/calendar') body = { prefs: null };
  await route.fulfill({ json: body });
 });
}
for (const theme of ['light', 'dark'] as const) {
 for (const path of ['/', '/calendrier', '/parametres']) {
  test(`axe: ${path} (${theme}) has no automatically detectable serious/critical violation`, async ({ browser }) => {
   const ctx = await browser.newContext({ colorScheme: theme, viewport: { width: 1280, height: 800 } });
   const page = await ctx.newPage(); await mockApi(page);
   await page.goto(path); await page.waitForTimeout(1200);
   const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
   // Tolerated inside Calendar Card Pro, and ONLY these two upstream behaviours (anything else in the card still fails):
   //  1. aria-required-children on its own month rows (role=row containing buttons);
   //  2. contrast of the day numbers that belong to ANOTHER month than the displayed one, which the component dims on purpose
   //     (inactive elements are exempt from WCAG 1.4.3).
   const thisMonth = new Date().toISOString().slice(0, 7);
   const tolerated = (id: string, target: string) => {
    if (!target.includes('calendar-card-pro')) return false;
    if (id === 'aria-required-children') return true;
    const m = /calendar-card-day-(\d{4}-\d{2})-\d{2} > \.(?:day|month-date-month)/.exec(target);
    return id === 'color-contrast' && !!m && m[1] !== thisMonth;
   };
   const bad = r.violations
    .map(v => ({ ...v, nodes: v.nodes.filter(n => !tolerated(v.id, n.target.join(' '))) }))
    .filter(v => v.nodes.length > 0 && (v.impact === 'serious' || v.impact === 'critical'));
   expect(bad.map(v => `${v.id}: ${v.nodes.slice(0, 3).map(n => n.target.join(' ')).join(' | ')}`)).toEqual([]);
   await ctx.close();
  });
 }
}
for (const w of [320, 375, 430]) {
 test(`no horizontal overflow at ${w}px on representative pages`, async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: w, height: 800 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage(); await mockApi(page);
  for (const path of ['/', '/calendrier', '/parametres']) {
   await page.goto(path); await page.waitForTimeout(800);
   expect(await page.evaluate(() => document.documentElement.scrollWidth), `${path} @${w}`).toBeLessThanOrEqual(w);
  }
  await ctx.close();
 });
}
