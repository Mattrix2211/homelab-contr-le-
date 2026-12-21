import { beforeAll, describe, expect, it, vi } from 'vitest';
import { env } from '../backend/src/config/env.js';
import { runMigrations } from '../backend/src/db/client.js';
import { createManualNode, updateNode } from '../backend/src/engines/infra.js';
import { getCapacity } from '../backend/src/engines/capacity.js';
import { refreshPromView } from '../backend/src/engines/promResolver.js';
import { findReleases, forecastDisk, forecastFill, DEFAULT_FORECAST } from '../backend/src/engines/capacityMath.js';

// B3-05e: the capacity view must never invent a measure. Every PromQL is filtered by instance; a machine without target, stopped, or stale is NOT forecast.
const DAY = 86400, NOW = Math.floor(Date.now() / 1000);
const seriesOf = (days: number, f: (d: number) => number, endAt = NOW) => { const out: { t: number; v: number }[] = []; for (let t = endAt - days * DAY; t <= endAt; t += 3600) out.push({ t, v: f((t - (endAt - days * DAY)) / DAY) }); return out; };
const opt = { ...DEFAULT_FORECAST, minHistoryDays: 7 };

describe('forecast of a disk is not a straight line', () => {
  it('a Frigate-like retention (growth then sweep, repeated) has no saturation forecast', () => {
    const f = forecastDisk(seriesOf(30, (d) => 60 + (d % 5) * 6), opt);   // grows 6 points/day, swept every 5 days
    expect(f.kind).toBe('rotating'); expect(f.daysToFull).toBeNull(); expect(f.note).toMatch(/rétention|Rotation/);
  });
  it('one big deletion restarts the history instead of annihilating or exaggerating the trend', () => {
    const s = seriesOf(20, (d) => (d < 12 ? 40 + 3 * d : 40 + 0.5 * (d - 12)));   // 40 → 76, then drop to 40 and slow growth
    expect(findReleases(s).length).toBe(1);
    const f = forecastDisk(s, opt); expect(f.restartedAfter).not.toBeNull();
    expect(f.kind === 'insufficient_history' || f.kind === 'stable' || f.kind === 'growing').toBe(true);
    if (f.kind === 'insufficient_history') expect(f.note).toMatch(/repart de zéro/);
  });
  it('a capacity change cuts the history at that moment', () => {
    const s = seriesOf(20, (d) => 50 + 0.8 * d);
    const f = forecastDisk(s, opt, NOW - 3 * DAY); expect(f.kind).toBe('insufficient_history'); expect(f.restartedAfter).toBe(NOW - 3 * DAY);
  });
  it('a steady growth is still forecast with a range, a stable or shrinking disk is not', () => {
    expect(forecastDisk(seriesOf(20, (d) => 40 + 1.5 * d + Math.sin(d * 40) * 0.3), opt).kind).toBe('growing');
    expect(forecastDisk(seriesOf(20, () => 55), opt).kind).toBe('stable');
    expect(forecastFill(seriesOf(20, (d) => 70 - 0.5 * d), opt).kind).toBe('shrinking');
  });
});

describe('capacity view over machines of every kind', () => {
  const queries: string[] = [];
  let live = '', stopped = '', noTarget = '';
  beforeAll(async () => {
    vi.stubGlobal('fetch', async (input: URL | string) => {
      const u = new URL(String(input)); const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
      if (u.pathname === '/api/v1/targets') return ok({ status: 'success', data: { activeTargets: [
        { labels: { job: 'node-a', instance: 'live.test:9100' }, discoveredLabels: { __address__: '192.0.2.61:9100' }, scrapeUrl: 'x', health: 'up', lastScrape: new Date().toISOString(), scrapeInterval: '15s', lastError: '' },
        { labels: { job: 'node-b', instance: '192.0.2.62:9100' }, discoveredLabels: { __address__: '192.0.2.62:9100' }, scrapeUrl: 'x', health: 'down', lastScrape: new Date(Date.now() - 40 * 86400_000).toISOString(), scrapeInterval: '15s', lastError: 'connection refused' }] } });
      const q = u.searchParams.get('query') ?? ''; queries.push(q);
      const inst = /instance="([^"]+)"/.exec(q)?.[1];
      const start = Number(u.searchParams.get('start')), end = Number(u.searchParams.get('end'));
      const step = Number(u.searchParams.get('step')); const mk = (endAt: number) => { const v: [number, string][] = []; for (let t = start; t <= Math.min(end, endAt); t += step) v.push([t, String(50 + 1.2 * ((t - start) / DAY))]); return v; };
      if (inst === 'live.test:9100') return ok({ data: { result: [{ metric: { mountpoint: '/', device: 'sda' }, values: mk(end) }] } });
      if (inst === '192.0.2.62:9100') return ok({ data: { result: [{ metric: { mountpoint: '/', device: 'sda' }, values: mk(end - 40 * DAY) }].filter((s) => s.values.length) } });   // measures older than 40 days: nothing in the last 30 days, found by the wider look-back
      return ok({ data: { result: [] } });   // any other instance: NOTHING (never another machine's series)
    });
    env.prometheus.enabled = true; env.prometheus.baseUrl = 'http://prometheus.invalid:9090';
    runMigrations();
    live = createManualNode({ type: 'host', kind: 'standalone', name: 'Machine vive', address: '192.0.2.61' });
    stopped = createManualNode({ type: 'host', kind: 'standalone', name: 'Machine arrêtée', address: '192.0.2.62' });
    noTarget = createManualNode({ type: 'host', kind: 'standalone', name: 'Machine sans cible', address: '192.0.2.63' });
    updateNode(stopped, { expected: 'stopped' } as any, 'test');
    await refreshPromView(true);
  });
  it('forecasts only what is measured live; a stopped machine is historical and dated; a machine without target is listed as unmeasured', async () => {
    const v = await getCapacity(true);
    const d = (id: string) => v.disks.filter((x) => x.hostId === id);
    expect(d(live)).toHaveLength(1); expect(d(live)[0]).toMatchObject({ freshness: 'live', voluntaryStop: false }); expect(d(live)[0].forecast.kind).toBe('growing');
    expect(d(stopped)).toHaveLength(1); expect(d(stopped)[0]).toMatchObject({ freshness: 'historical', voluntaryStop: true, level: 'ok' });
    expect(d(stopped)[0].forecast.kind).toBe('unavailable'); expect(d(stopped)[0].lastSampleAt).toBeTruthy(); expect(d(stopped)[0].trend).toBeNull();
    expect(d(noTarget)).toHaveLength(0);
    expect(v.unmeasured.find((u) => u.hostId === noTarget)).toMatchObject({ code: 'no_target' });
  });
  it('every disk query is filtered by one instance: no global series, no other machine', () => {
    const disk = queries.filter((q) => /node_filesystem/.test(q)); expect(disk.length).toBeGreaterThan(0);
    for (const q of disk) expect(q).toMatch(/instance="[^"]+"/);
    expect(queries.some((q) => /192\.0\.2\.63/.test(q))).toBe(false);   // the machine without target is never queried on a guessed address
  });
});
