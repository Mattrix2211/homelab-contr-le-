import { describe, expect, it, vi, beforeEach } from 'vitest';

// Uptime Kuma, several instances: each probe stays attributed to its instance (id, label, vantage), statuses keep their meaning, one dead instance never hides the others.
const METRICS = (rows: [string, number, number][]) => rows.map(([n, s, t]) => `monitor_status{monitor_name="${n}",monitor_type="http"} ${s}\nmonitor_response_time{monitor_name="${n}",monitor_type="http"} ${t}`).join('\n');
describe('uptime kuma instances', () => {
  beforeEach(() => { vi.resetModules(); });
  const load = async (env: Record<string, string>) => { Object.assign(process.env, env); const { clearSharedCache } = await import('../backend/src/engines/sharedCache.js'); clearSharedCache(); return import('../backend/src/integrations/uptimeKuma.js'); };
  it('parses the four Kuma statuses and the "no measure" latency', async () => {
    const m = await load({});
    const out = m.parseMetrics(METRICS([['a', 1, 40], ['b', 0, -1], ['c', 2, 5], ['d', 3, 5]]));
    expect(out.map((x) => [x.name, x.status, x.up, x.responseTimeMs])).toEqual([['a', 'up', true, 40], ['b', 'down', false, null], ['c', 'pending', false, 5], ['d', 'maintenance', false, 5]]);
  });
  it('lists the configured instances with their own identity and vantage point (historical one first); a half-configured one is ignored', async () => {
    const m = await load({ UPTIME_KUMA_ENABLED: 'true', UPTIME_KUMA_URL: 'http://kuma-a.invalid', UPTIME_KUMA_API_KEY: 'k1', UPTIME_KUMA_LABEL: 'Kuma LXC',
      UPTIME_KUMA_2_ENABLED: 'true', UPTIME_KUMA_2_URL: 'http://kuma-b.invalid', UPTIME_KUMA_2_API_KEY: 'k2', UPTIME_KUMA_2_LABEL: 'Kuma HAOS', UPTIME_KUMA_2_VANTAGE: 'independent',
      UPTIME_KUMA_3_ENABLED: 'true', UPTIME_KUMA_3_URL: 'http://kuma-c.invalid' });
    expect(m.kumaInstances().map((i) => [i.id, i.label, i.vantage])).toEqual([['default', 'Kuma LXC', 'internal'], ['kuma2', 'Kuma HAOS', 'independent']]);
    expect(m.uptimeKumaAvailable()).toBe(true);
  });
});
