import { describe, expect, it } from 'vitest';
import { primaryButtonColors, contrast } from '../frontend/src/lib/contrast.js';
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
const hsl = (h: number, s: number, l: number) => { const a = s * Math.min(l, 1 - l); const f = (n: number) => { const k = (n + h / 30) % 12; return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); }; return '#' + [f(0), f(8), f(4)].map((v) => v.toString(16).padStart(2, '0')).join(''); };
describe('primary button colours', () => {
  it('rest and hover keep WCAG AA (4.5:1) for presets and for 1,000+ arbitrary accents', () => {
    const accents = ['#00b4d8', '#6366f1', '#10b981', '#f59e0b', '#ec4899', '#ef4444', '#000000', '#ffffff', '#808080', 'nope'];
    for (let h = 0; h < 360; h += 5) for (const s of [0.4, 0.8, 1]) for (const l of [0.15, 0.3, 0.5, 0.7, 0.9]) accents.push(hsl(h, s, l));
    expect(accents.length).toBeGreaterThan(1000);
    for (const a of accents) { const c = primaryButtonColors(a); expect(contrast(rgb(c.bg), rgb(c.fg)), a + ' rest').toBeGreaterThanOrEqual(4.5); expect(contrast(rgb(c.hover), rgb(c.fg)), a + ' hover').toBeGreaterThanOrEqual(4.5); }
  });
  it('keeps the accent unchanged when it already reads well', () => { expect(primaryButtonColors('#00b4d8').bg).toBe('#00b4d8'); });
});
