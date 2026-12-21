import { describe, it, expect } from 'vitest';
import { buildRows } from '../frontend/src/lib/chartRows.js';

// B3-05e v3: a hole in the data is never bridged, a misaligned scrape is interpolated only inside a normal step, nothing is invented outside the samples.
const s = (key: string, pts: [number, number][]) => ({ key, label: key, samples: pts.map(([t, v]) => ({ t, v })) });
describe('buildRows', () => {
  it('keeps real samples as they are', () => {
    const rows = buildRows([s('a', [[0, 1], [60, 2], [120, 3]])], 180);
    expect(rows.map((r) => r.a)).toEqual([1, 2, 3]);
  });
  it('puts a break (null) across a real hole instead of joining the two sides', () => {
    const rows = buildRows([s('a', [[0, 1], [60, 2], [1000, 9], [1060, 9]])], 180);
    expect(rows.some((r) => r.a === null)).toBe(true);                                   // explicit break between 60 and 1000
    expect(rows.filter((r) => r.a !== null).map((r) => r.a)).toEqual([1, 2, 9, 9]);
  });
  it('another series with different timestamps does not receive invented values beyond its own samples', () => {
    const rows = buildRows([s('a', [[0, 10], [60, 20]]), s('b', [[30, 5], [90, 7]])], 180);
    const at = (t: number) => rows.find((r) => r.t === t)!;
    expect(at(0).b).toBeNull(); expect(at(90).a).toBeNull();                                // before / after a series' own range: nothing
    expect(at(30).a).toBe(15); expect(at(60).b).toBeCloseTo(6);                             // inside a normal step: interpolated
  });
});
