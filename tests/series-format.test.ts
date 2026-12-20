import { describe, expect, it } from 'vitest';
import { ageText, formatUnit, nearestIndex, yRange } from '../frontend/src/lib/series';

describe('history formatting (real values only)', () => {
  it('formats each unit in French and never invents a number for a missing one', () => {
    expect(formatUnit(42.4, 'percent')).toBe('42 %'); expect(formatUnit(3.14, 'percent')).toBe('3,1 %'); expect(formatUnit(undefined, 'percent')).toBe('—'); expect(formatUnit(NaN, 'bytes')).toBe('—');
    expect(formatUnit(1536, 'bytes')).toBe('1,5 Kio'); expect(formatUnit(5 * 1024 ** 3, 'bytes')).toBe('5 Gio'); expect(formatUnit(2048, 'bytesPerSec')).toBe('2 ko/s');
    expect(formatUnit(1, 'cores')).toBe('1 cœur'); expect(formatUnit(2.5, 'cores')).toBe('2,5 cœurs'); expect(formatUnit(47.6, 'celsius')).toBe('48 °C');
  });
  it('draws percentages on 0-100 and other units on the real range', () => {
    expect(yRange([{ t: 1, v: 3 }, { t: 2, v: 4 }], undefined, 'percent')).toEqual([0, 100]);
    const [lo, hi] = yRange([{ t: 1, v: 10 }, { t: 2, v: 20 }], [{ t: 1, v: 30 }], 'bytes'); expect(lo).toBe(0); expect(hi).toBeGreaterThan(30);
    expect(yRange([], undefined, 'bytes')).toEqual([0, 1]);
  });
  it('finds the nearest real sample', () => {
    const p = [{ t: 0, v: 1 }, { t: 10, v: 2 }, { t: 20, v: 3 }]; expect(nearestIndex(p, 12)).toBe(1); expect(nearestIndex(p, 16)).toBe(2); expect(nearestIndex(p, -5)).toBe(0); expect(nearestIndex([], 1)).toBe(-1);
  });
  it('says how old the last measure is', () => {
    expect(ageText(null)).toBe('aucune mesure'); expect(ageText(30)).toBe('à l’instant'); expect(ageText(600)).toBe('il y a 10 min'); expect(ageText(7200)).toBe('il y a 2 h'); expect(ageText(3 * 86400)).toBe('il y a 3 j');
  });
});

describe('unit conversions: binary sizes, decimal rates', () => {
  it('sizes are powers of 1024, rates powers of 1000, never mixed', () => {
    expect(formatUnit(1024 ** 2, 'bytes')).toBe('1 Mio');
    expect(formatUnit(8 * 1024 ** 3, 'bytes')).toBe('8 Gio');
    expect(formatUnit(1000, 'bytesPerSec')).toBe('1 ko/s');
    expect(formatUnit(125_000_000, 'bytesPerSec')).toBe('125 Mo/s');
    expect(formatUnit(0.3846, 'cores')).toBe('0,38 cœur');
    expect(formatUnit(2.5, 'cores')).toBe('2,5 cœurs');
    expect(formatUnit(52.4, 'celsius')).toBe('52 °C');
    expect(formatUnit(34.2, 'percent')).toBe('34 %');
  });
});
