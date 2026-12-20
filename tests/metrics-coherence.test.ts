// Physical coherence of the supervision pipeline: every query the product builds, answered by the recette simulator, must stay within what the represented
// hardware can do (4 cores, 8 GiB, 1 Gb/s link…), and the unit declared by the catalogue must match the magnitude. Catches a mapping/unit confusion
// (e.g. a percentage read as a core count, or bytes read as a percentage) that no type system sees.
import { describe, expect, it } from 'vitest';
import { CONTAINER_SERIES, HOST_SERIES } from '../backend/src/engines/seriesCatalog';
import { HW, LINK_BYTES_PER_SEC, buildWorld, promSeries } from '../scripts/recette/synthetic-infra';

const w = buildWorld('functional'); const now = Math.floor(Date.now() / 1000);
const run = (q: string) => promSeries(q, now - 86400, now, 360, w).map(([, v]) => Number(v));
const stats = (a: number[]) => ({ min: Math.min(...a), max: Math.max(...a), avg: a.reduce((x, y) => x + y, 0) / a.length });

describe('host series are physically credible', () => {
  for (const [inst, hw] of Object.entries(HW)) for (const def of HOST_SERIES) it(`${inst} · ${def.key} (${def.unit})`, () => {
    const v = run(def.query(inst)); if (!v.length) { expect(def.key === 'temp' ? !hw.hasTemp : false).toBe(true); return; }
    const s = stats(v); expect(v.every(Number.isFinite)).toBe(true); expect(s.min).toBeGreaterThanOrEqual(0);
    if (def.unit === 'percent') expect(s.max).toBeLessThanOrEqual(100);
    if (def.unit === 'bytes') expect(s.max).toBeLessThanOrEqual(hw.ramBytes);
    if (def.unit === 'bytesPerSec') expect(s.max).toBeLessThanOrEqual(def.key.startsWith('net') ? LINK_BYTES_PER_SEC : 500_000_000);
    if (def.unit === 'celsius') { expect(s.min).toBeGreaterThan(15); expect(s.max).toBeLessThan(95); }
    if (def.unit === 'load') expect(s.max).toBeLessThanOrEqual(hw.cores * 3);
  });
  it('RAM percent and RAM bytes describe the same quantity', () => {
    const inst = '192.0.2.10:9100'; const pct = stats(run(HOST_SERIES.find((d) => d.key === 'ram')!.query(inst))).avg, by = stats(run(HOST_SERIES.find((d) => d.key === 'ramBytes')!.query(inst))).avg;
    expect(Math.abs((by / HW[inst].ramBytes) * 100 - pct)).toBeLessThan(2);
  });
  it('the host CPU series matches the instantaneous figure shown on the card', () => {
    const h = w.hosts.find((x) => x.ip === '192.0.2.10')!; const avg = stats(run(HOST_SERIES[0].query('192.0.2.10:9100'))).avg;
    expect(Math.abs(avg - h.cpuPercent)).toBeLessThan(h.cpuPercent * 0.25);
  });
  it('a machine without exporter returns no data (never a made-up series)', () => { expect(run(HOST_SERIES[0].query('192.0.2.22:9100'))).toEqual([]); });
});
describe('container series are physically credible', () => {
  for (const c of w.containers.filter((x) => x.state !== 'exited')) for (const def of CONTAINER_SERIES) it(`${c.name} · ${def.key}`, () => {
    const v = run(def.query(c.name)); expect(v.length).toBeGreaterThan(10); const s = stats(v);
    if (def.unit === 'cores') { expect(s.max).toBeLessThanOrEqual(4); expect(Math.abs(s.avg - c.cpuPercent / 100)).toBeLessThan(Math.max(0.01, (c.cpuPercent / 100) * 0.4)); }
    if (def.unit === 'bytes') { expect(s.max).toBeLessThanOrEqual(8 * 1024 ** 3); expect(Math.abs(s.avg / 1024 ** 2 - c.ramMb)).toBeLessThan(c.ramMb * 0.08); if (c.ramLimitMb) expect(s.max / 1024 ** 2).toBeLessThanOrEqual(c.ramLimitMb * 1.05 + 1); }
    if (def.unit === 'bytesPerSec') expect(s.max).toBeLessThanOrEqual(LINK_BYTES_PER_SEC);
  });
});
