// Formatting and geometry for history charts. Pure: values come from the server's real samples, nothing is interpolated or invented here.
export type Unit = "percent" | "bytes" | "bytesPerSec" | "celsius" | "load" | "cores";
export interface Point { t: number; v: number }
export const PERIOD_LABEL = { "1h": "1 h", "6h": "6 h", "24h": "24 h", "7d": "7 j", "30d": "30 j" } as const;
export type Period = keyof typeof PERIOD_LABEL;
export const PERIODS = Object.keys(PERIOD_LABEL) as Period[];

const fr = (n: number, d = 1) => n.toLocaleString("fr-FR", { minimumFractionDigits: 0, maximumFractionDigits: d });
// Sizes (memory, disks, volumes) are BINARY and labelled with the IEC symbols (Kio, Mio, Gio, Tio = powers of 1024); transfer rates are DECIMAL (ko/s, Mo/s, Go/s =
// powers of 1000), as network equipment and Prometheus rate() figures are quoted. Never mixed on one value.
function scale(v: number, units: string[], base = 1024) { let i = 0, x = Math.abs(v); while (x >= base && i < units.length - 1) { x /= base; i++; } return `${fr(v < 0 ? -x : x, x >= 100 ? 0 : 1)} ${units[i]}`; }
export function formatUnit(v: number | null | undefined, unit: Unit): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  switch (unit) {
    case "percent": return `${fr(v, v >= 10 ? 0 : 1)} %`;
    case "celsius": return `${fr(v, 0)} °C`;
    case "load": return fr(v, 2);
    case "cores": return `${fr(v, 2)} cœur${v >= 2 ? "s" : ""}`;
    case "bytes": return scale(v, ["o", "Kio", "Mio", "Gio", "Tio"]);
    case "bytesPerSec": return scale(v, ["o/s", "ko/s", "Mo/s", "Go/s"], 1000);
  }
}
/** Y range: percentages are drawn on 0-100 so that a flat 3 % never looks like a crisis; everything else on the real min/max with a margin. */
export function yRange(points: Point[], compare: Point[] | undefined, unit: Unit): [number, number] {
  const all = [...points, ...(compare ?? [])].map((p) => p.v);
  if (!all.length) return [0, 1];
  if (unit === "percent") return [0, 100];
  const lo = Math.min(0, ...all), hi = Math.max(...all);
  return [lo, hi === lo ? lo + 1 : hi + (hi - lo) * 0.08];
}
export function xLabel(t: number, period: Period): string {
  const d = new Date(t * 1000);
  return period === "1h" || period === "6h" ? d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }) : period === "24h" ? d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }) : d.toLocaleDateString("fr-FR", { day: "2-digit", month: "short" });
}
export const nearestIndex = (points: Point[], t: number): number => {
  if (!points.length) return -1;
  let lo = 0, hi = points.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (points[m].t < t) lo = m + 1; else hi = m; }
  return lo > 0 && Math.abs(points[lo - 1].t - t) <= Math.abs(points[lo].t - t) ? lo - 1 : lo;
};
export const ageText = (s: number | null): string => (s === null ? "aucune mesure" : s < 90 ? "à l’instant" : s < 5400 ? `il y a ${Math.round(s / 60)} min` : s < 129600 ? `il y a ${Math.round(s / 3600)} h` : `il y a ${Math.round(s / 86400)} j`);
