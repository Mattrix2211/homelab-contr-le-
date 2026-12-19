// WCAG contrast helpers + the derived colours of the shared primary button (rest / hover / text), guaranteed >= 4.5:1
// for ANY accent, in both themes: the accent itself is nudged toward black or white only as far as needed.
type RGB = [number, number, number];
const parse = (hex: string): RGB | null => { const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim()); return m ? [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) as RGB : null; };
const toHex = (c: RGB) => "#" + c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("");
const lin = (v: number) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
export const luminance = (c: RGB) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
export const contrast = (a: RGB, b: RGB) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
const mix = (c: RGB, t: RGB, k: number): RGB => [c[0] + (t[0] - c[0]) * k, c[1] + (t[1] - c[1]) * k, c[2] + (t[2] - c[2]) * k];
const WHITE: RGB = [255, 255, 255]; const INK: RGB = [11, 15, 20];   // #0b0f14
export const MIN_CONTRAST = 4.5;

export function primaryButtonColors(accent: string): { bg: string; hover: string; fg: string } {
  const a = parse(accent) ?? [0, 180, 216];
  // keep the accent hue; text = whichever of ink/white reads better; darken (white text) or lighten (ink text) the fill if needed
  const useInk = contrast(a, INK) >= contrast(a, WHITE);
  const fg = useInk ? INK : WHITE;
  const toward = useInk ? WHITE : INK;
  let bg = a; let k = 0;
  while (contrast(bg, fg) < MIN_CONTRAST + 0.15 && k < 1) { k += 0.02; bg = mix(a, toward, k); }
  // hover: a small step in the same direction, only as far as the contrast margin allows
  let hv = bg; for (let s = 0.08; s > 0.005; s -= 0.01) { const t = mix(bg, toward, s); if (contrast(t, fg) >= MIN_CONTRAST + 0.05) { hv = t; break; } }
  if (hv === bg) hv = mix(bg, toward, 0.02);
  return { bg: toHex(bg), hover: toHex(hv), fg: toHex(fg) };
}
