import { describe, expect, it } from "vitest";
import { consumptionTrend, forecastFill, linearFit } from "../backend/src/engines/capacityMath.js";

const day = 86400;
const series = (days: number, f: (d: number) => number, stepH = 1) => { const out = []; for (let t = 0; t <= days * day; t += stepH * 3600) out.push({ t: 1_700_000_000 + t, v: f(t / day) }); return out; };

describe("capacity forecast: honest by construction", () => {
  it("refuses to estimate with less than the minimum history", () => {
    const f = forecastFill(series(3, (d) => 50 + d));
    expect(f.kind).toBe("insufficient_history"); expect(f.daysToFull).toBeNull(); expect(f.note).toMatch(/Historique insuffisant/);
  });
  it("fits a clean linear growth and gives a range around the date, never a point alone", () => {
    const noise = (d: number) => 40 + 1.5 * d + Math.sin(d * 40) * 0.4;
    const f = forecastFill(series(20, noise));
    expect(f.kind).toBe("growing"); expect(f.confidence).toBe("correcte");
    const last = noise(20); const expected = (100 - last) / 1.5;
    expect(f.daysToFull!).toBeGreaterThan(expected * 0.9); expect(f.daysToFull!).toBeLessThan(expected * 1.1);
    const [lo, hi] = f.daysToFullRange!; expect(lo!).toBeLessThanOrEqual(f.daysToFull!); expect(hi!).toBeGreaterThanOrEqual(f.daysToFull!);
    expect(f.note).toMatch(/pas une certitude/);
    expect(lo!).toBeLessThanOrEqual(f.daysToFull! * 0.86); expect(hi!).toBeGreaterThanOrEqual(f.daysToFull! * 1.14);   // never a one-day band, however clean the fit
  });
  it("a flat or shrinking series gives no saturation date", () => {
    expect(forecastFill(series(14, () => 55)).kind).toBe("stable");
    expect(forecastFill(series(14, (d) => 70 - d)).kind).toBe("shrinking");
  });
  it("an erratic series yields a trend only, no date (low confidence)", () => {
    let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const f = forecastFill(series(14, (d) => 50 + 0.3 * d + (rnd() - 0.5) * 40));
    expect(f.kind === "unreliable" || f.kind === "stable").toBe(true); expect(f.daysToFull).toBeNull();
  });
  it("linearFit needs enough points", () => { expect(linearFit([{ t: 1, v: 1 }])).toBeNull(); });
  it("average-consumption trend flags a large shift only", () => {
    const up = consumptionTrend(series(14, (d) => (d < 7 ? 30 : 60)));
    expect(up?.abnormal).toBe(true); expect(up!.delta).toBeGreaterThan(20);
    const flat = consumptionTrend(series(14, (d) => 30 + Math.sin(d * 20)));
    expect(flat?.abnormal).toBe(false);
    expect(consumptionTrend(series(5, () => 30))).toBeNull();
  });
});
