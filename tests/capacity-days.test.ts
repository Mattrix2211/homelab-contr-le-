import { describe, it, expect } from 'vitest';
import { daysPhrase } from '../backend/src/engines/capacity.js';

// B3-05e v3: one phrasing for the saturation estimate on every page — whole days, a range, never a decimal.
describe('daysPhrase', () => {
  it('rounds to whole days and keeps the range', () => { expect(daysPhrase([19.5, 26.4])).toBe('20 à 26 jours'); });
  it('collapses an empty range', () => { expect(daysPhrase([12.2, 12.4])).toBe('environ 12 jours'); expect(daysPhrase([1.1, 1.2])).toBe('environ 1 jour'); });
  it('is open-ended without an upper bound', () => { expect(daysPhrase([40, null])).toBe('plus de 40 jours'); });
  it('gets coarser far away', () => { expect(daysPhrase([212, 268])).toBe('210 à 270 jours'); });
});
