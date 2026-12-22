import { describe, expect, it } from 'vitest';
import { agoText } from '../backend/src/engines/health/resourceState.js';
describe('agoText — no raw seconds in user-facing messages', () => {
  it('scales from seconds to days', () => {
    expect(agoText(45_000)).toBe('45 s'); expect(agoText(10 * 60_000)).toBe('10 min'); expect(agoText(5 * 3_600_000 + 12 * 60_000)).toBe('5 h 12');
    expect(agoText(3 * 86_400_000 + 2 * 3_600_000)).toBe('3 j 2 h');
    expect(agoText(25_000_000_000)).not.toMatch(/\d{5,} s/);
  });
});
