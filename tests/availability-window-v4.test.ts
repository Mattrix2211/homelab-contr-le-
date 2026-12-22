import { describe, expect, it } from 'vitest';
import { availability, observationWindow } from '../backend/src/engines/availabilityCore.js';

const D = 86_400_000, NOW = Date.parse('2026-12-22T12:00:00Z'), SINCE = NOW - 30 * D;
describe('observationWindow — availability only counts the time a resource was really observed', () => {
  it('a resource known for 2 days is judged over 2 days, not 30', () => {
    const w = observationWindow(SINCE, NOW, new Date(NOW - 2 * D).toISOString(), null);
    expect(w.days).toBeCloseTo(2, 5); expect(w.partial).toBe(true); expect(w.ended).toBe(false);
    // 12 h of confirmed downtime in those 2 days is 75 %, not the 98.3 % it would be spread over 30 days
    const a = availability([{ from: NOW - 12 * 3_600_000, to: NOW }], [], w.from, w.to).availability!;
    expect(a).toBeCloseTo(0.75, 5);
    expect(availability([{ from: NOW - 12 * 3_600_000, to: NOW }], [], SINCE, NOW).availability!).toBeGreaterThan(0.98);
  });
  it('a removed resource stops counting when it was last seen, and says so', () => {
    const w = observationWindow(SINCE, NOW, new Date(SINCE - 100 * D).toISOString(), new Date(NOW - 10 * D).toISOString());
    expect(w.to).toBe(NOW - 10 * D); expect(w.ended).toBe(true); expect(w.partial).toBe(true); expect(w.days).toBeCloseTo(20, 5);
  });
  it('a long-known, present resource keeps the full window and is not flagged partial', () => {
    const w = observationWindow(SINCE, NOW, new Date(SINCE - 200 * D).toISOString(), null);
    expect([w.from, w.to, w.partial, w.ended]).toEqual([SINCE, NOW, false, false]);
  });
  it('garbage or missing dates never produce a negative or inverted window', () => {
    const w = observationWindow(SINCE, NOW, 'n/a', 'n/a'); expect([w.from, w.to]).toEqual([SINCE, NOW]);
    expect(observationWindow(SINCE, NOW, new Date(NOW + D).toISOString(), null).from).toBe(NOW);
  });
});

describe('observationWindow — SQLite timestamps without a zone are UTC', () => {
  it('"2026-12-20 18:38:40" is read as UTC (the value the real instance stores), not in the server time zone', () => {
    const w = observationWindow(SINCE, NOW, '2026-12-20 18:38:40', null);
    expect(w.from).toBe(Date.parse('2026-12-20T18:38:40Z'));
  });
});
