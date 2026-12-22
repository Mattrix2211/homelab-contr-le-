import { describe, expect, it } from 'vitest';
import { startedAtOf, uptimeSecondsSince } from '../agent/src/uptime.js';

// Synthetic values taken from the shape of the real discrepancy (a container created months ago and restarted yesterday).
const NOW = Date.parse('2026-12-22T12:00:00Z');

describe('container uptime = since the current start, not since creation', () => {
  it('a long-lived container restarted yesterday is up ~1 day, not its age', () => {
    const state = { Running: true, StartedAt: '2026-12-21T11:31:00.000000000Z' };       // Created would be 2026-04-11
    expect(uptimeSecondsSince(startedAtOf(state), NOW)).toBe(24 * 3600 + 29 * 60);
  });
  it('a container recreated this week but started today is up hours', () => {
    expect(uptimeSecondsSince(startedAtOf({ Running: true, StartedAt: '2026-12-22T09:00:00Z' }), NOW)).toBe(3 * 3600);
  });
  it('unknown, never invented: no inspect, not running, never started, garbage date', () => {
    expect(uptimeSecondsSince(startedAtOf(undefined), NOW)).toBeUndefined();
    expect(uptimeSecondsSince(startedAtOf(null), NOW)).toBeUndefined();
    expect(uptimeSecondsSince(startedAtOf({ Running: false, StartedAt: '2026-12-21T11:31:00Z' }), NOW)).toBeUndefined();
    expect(uptimeSecondsSince(startedAtOf({ Running: true, StartedAt: '0001-01-01T00:00:00Z' }), NOW)).toBeUndefined();
    expect(uptimeSecondsSince(startedAtOf({ Running: true, StartedAt: 'pas une date' }), NOW)).toBeUndefined();
  });
  it('a clock slightly behind the engine never gives a negative duration', () => {
    expect(uptimeSecondsSince('2026-12-22T12:00:05Z', NOW)).toBe(0);
  });
});
