import type { Page, BrowserContext } from '@playwright/test';

// In-memory stand-in for /api/dashboards with the same contract as backend/src/routes/dashboards.ts
// (version check -> 409, ownership, catalogue). The real server rules are covered by tests/dashboards*.test.ts.
export type Cell = { i: string; x: number; y: number; w: number; h: number | 'auto'; hidden: boolean };
export type MCell = { i: string; order: number; format?: string; hidden: boolean };
export type Config = { schema: 1; items: { id: string; type: string; format: string; settings: Record<string, unknown>; empty?: string }[]; layouts: { desktop: Cell[]; mobile: MCell[] } };
export interface Dash { id: string; name: string; isDefault: boolean; version: number; position: number; config: Config; target?: 'home' | 'homelab' }
export interface Setup { items: { id: string; label: string; path: string; done: boolean }[]; complete: boolean; dismissed: boolean }
export interface State {
  /** override of the signed-in account (permission tests) */
  user?: Record<string, unknown>;
  dashboards: Dash[]; blocked: Record<string, string>; puts: Config[]; failNext409: boolean; alerts: unknown[]; hosts: unknown[]; catalog?: string[];
  services?: unknown[]; containers?: unknown[]; events?: unknown[]; setup?: Setup; setupCalls?: string[]; creates?: Record<string, unknown>[];
  templates?: { id: string; title: string; description: string; widgets: number }[];
}

const T: Record<string, [string, string]> = { tasks: ['m', 'tasks'], calendar: ['m', 'calendar'], finance: ['s', 'finance-summary'], upcoming: ['s', 'finance-upcoming'], alerts: ['s', 'alerts'], homelab: ['s', 'homelab-summary'], household: ['s', 'household'], shortcuts: ['s', 'shortcuts'] };
const GEO: Record<string, { w: number; h: number }> = { tasks: { w: 6, h: 8 }, calendar: { w: 6, h: 8 }, finance: { w: 4, h: 5 }, upcoming: { w: 4, h: 7 }, alerts: { w: 4, h: 5 }, homelab: { w: 4, h: 5 }, household: { w: 4, h: 5 }, shortcuts: { w: 12, h: 5 } };
/** Default Home (what the lazy migration produces for a never-customised account). */
export function defaultConfig(): Config {
  const ids = Object.keys(T); let x = 0, y = 0, rowH = 0;
  const desktop: Cell[] = ids.map((id) => { const g = GEO[id]; if (x + g.w > 12) { x = 0; y += rowH; rowH = 0; } const c = { i: id, x, y, w: g.w, h: 'auto' as const, hidden: false }; x += g.w; rowH = Math.max(rowH, g.h); return c; });
  return { schema: 1, items: ids.map((id) => ({ id, type: T[id][1], format: id === 'shortcuts' || id === 'household' || id === 'homelab' ? 'compact' : 'standard', settings: {} })), layouts: { desktop, mobile: ids.map((id, order) => ({ i: id, order, hidden: false })) } };
}
export const newState = (): State => ({ dashboards: [{ id: 'd1', name: 'Accueil', isDefault: true, version: 1, position: 0, config: defaultConfig() }], blocked: {}, puts: [], failNext409: false, alerts: [], hosts: [{ id: 'h1', name: 'Serveur A', role: 'Hyperviseur', ip: '192.0.2.10', kind: 'standalone', status: 'online', cpuPercent: 31, ramPercent: 62, tempC: 48, uptimeSeconds: 864000 }] });

const CATALOG = [['alerts', 'Alertes', 'homelab', 'standard'], ['tasks', 'Tâches', 'organisation', 'standard'], ['calendar', 'Calendrier', 'organisation', 'standard'], ['finance-summary', 'Finances', 'finances', 'standard'], ['finance-upcoming', 'Échéances à venir', 'finances', 'standard'], ['host-metrics', 'Machine', 'homelab', 'standard'], ['critical-services', 'Services critiques', 'homelab', 'standard'], ['quick-actions', 'Actions rapides', 'outils', 'standard'], ['homelab-summary', 'Homelab', 'homelab', 'compact'], ['household', 'Foyer', 'foyer', 'compact'], ['shortcuts', 'Raccourcis', 'outils', 'compact'], ['setup-checklist', 'Premiers pas', 'outils', 'standard']];
const sum = (d: Dash) => ({ id: d.id, target: d.target ?? 'home', name: d.name, position: d.position, isDefault: d.isDefault, version: d.version });
const detail = (s: State, d: Dash) => ({ dashboard: { ...sum(d), config: d.config }, blocked: s.blocked });

export async function mockApi(ctx: BrowserContext | Page, s: State): Promise<void> {
  await ctx.route('**/*', (route) => (new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort()));
  await ctx.route((url) => url.pathname.startsWith('/api/'), async (route) => {
    const req = route.request(), p = new URL(req.url()).pathname, m = req.method();
    const json = (body: unknown, status = 200) => route.fulfill({ status, json: body });
    if (p === '/api/auth/me') return json({ user: s.user ?? { id: 'f', email: 'f@example.invalid', displayName: 'Fictif', role: 'admin' }, csrfToken: 'c' });
    if (p.startsWith('/api/dashboards')) {
      const rest = p.slice('/api/dashboards'.length).split('/').filter(Boolean);
      const target = new URL(req.url()).searchParams.get('target') ?? 'home';
      if (rest[0] === 'templates') return json({ templates: s.templates ?? [] });
      if (rest[0] === 'catalog') return json({ widgets: CATALOG.filter((c) => !s.catalog || s.catalog.includes(c[0])).map(([type, title, category, defaultFormat]) => ({ type, title, category, defaultFormat, empty: 'show' })) });
      if (rest.length === 0 && m === 'GET') return json({ dashboards: s.dashboards.filter((d) => (d.target ?? 'home') === target).sort((a, b) => a.position - b.position).map(sum), limits: { dashboards: 20 } });
      if (rest.length === 0 && m === 'POST') { const b = req.postDataJSON(); (s.creates ??= []).push(b); const d: Dash = { id: 'd' + (s.dashboards.length + 1) + Math.random().toString(36).slice(2, 5), target: b.target, name: b.name, isDefault: false, version: 1, position: s.dashboards.length, config: b.template ? { schema: 1, items: [{ id: 't1', type: 'tasks', format: 'standard', settings: {} }], layouts: { desktop: [{ i: 't1', x: 0, y: 0, w: 6, h: 'auto', hidden: false }], mobile: [{ i: 't1', order: 0, hidden: false }] } } : b.copyFrom ? JSON.parse(JSON.stringify(s.dashboards.find((x) => x.id === b.copyFrom)!.config)) : { schema: 1, items: [], layouts: { desktop: [], mobile: [] } } }; s.dashboards.push(d); return json(detail(s, d), 201); }
      if (rest[0] === 'order') { const ids: string[] = req.postDataJSON().ids; ids.forEach((id, i) => { s.dashboards.find((d) => d.id === id)!.position = i; }); return json({ ok: true }); }
      const d = s.dashboards.find((x) => x.id === rest[0]);
      if (!d) return json({ error: 'not_found' }, 404);
      if (rest[1] === 'duplicate') { const c: Dash = { ...JSON.parse(JSON.stringify(d)), id: d.id + 'c', name: d.name + ' (copie)', isDefault: false, version: 1, position: s.dashboards.length }; s.dashboards.push(c); return json(detail(s, c), 201); }
      if (rest[1] === 'default') { s.dashboards.forEach((x) => { x.isDefault = x.id === d.id; }); return json({ ok: true }); }
      if (m === 'DELETE') { if (s.dashboards.length === 1) return json({ error: 'last_dashboard' }, 409); s.dashboards = s.dashboards.filter((x) => x.id !== d.id); if (d.isDefault) s.dashboards[0].isDefault = true; return json({ ok: true }); }
      if (m === 'PUT') {
        const b = req.postDataJSON();
        if (s.failNext409 || b.version !== d.version) { s.failNext409 = false; d.version += s.failNext409 ? 0 : 1; return json({ error: 'version_conflict', version: d.version }, 409); }
        if (b.name) d.name = b.name;
        if (b.config) { d.config = b.config; s.puts.push(b.config); }
        d.version += 1; return json(detail(s, d));
      }
      return json(detail(s, d));
    }
    const body: Record<string, unknown> = {
      '/api/households/me': { households: [] }, '/api/org/spaces': { spaces: [] }, '/api/finance/spaces': { spaces: [] },
      '/api/hosts': { hosts: s.hosts, generatedAt: '2026-01-01T00:00:00Z' }, '/api/services': { services: s.services ?? [] }, '/api/containers': { containers: s.containers ?? [], generatedAt: '2026-01-01T00:00:00Z' },
      '/api/events/alerts': { alerts: s.alerts }, '/api/events': { events: s.events ?? [] }, '/api/me/notifications': { notifications: [], unread: 0 }, '/api/me/channels': { channels: [] },
      '/api/quick-actions': { quickActions: [] }, '/api/setup/checklist': s.setup ?? { items: [], dismissed: true, complete: true },
    };
    if (p === '/api/setup/dismiss' || p === '/api/setup/restore') { (s.setupCalls ??= []).push(p); if (s.setup) s.setup.dismissed = p.endsWith('dismiss'); return json({ ok: true }); }
    return json(body[p] ?? {});
  });
  await ctx.routeWebSocket('**/*', (socket) => socket.close());
}

// shared Cockpit fixtures (also used by overlays-v4.spec.ts)
export const cfg = (items: [string, string, number][], extra: Partial<Config['items'][number]> = {}): Config => {
  let x = 0, y = 0;
  const desktop = items.map(([id, , w]) => { if (x + w > 12) { x = 0; y += 6; } const c = { i: id, x, y, w, h: 'auto' as const, hidden: false }; x += w; return c; });
  return { schema: 1, items: items.map(([id, type]) => ({ id, type, format: 'standard', settings: {}, ...extra })), layouts: { desktop, mobile: items.map(([id], order) => ({ i: id, order, hidden: false })) } };
};
export const lab = (): State => {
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

