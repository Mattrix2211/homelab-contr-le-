export function formatUptime(seconds?: number): string {
  if (seconds === undefined || seconds === null || Number.isNaN(seconds)) return "—";
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d > 0) return `${d} j ${String(h).padStart(2, "0")} h`;
  if (h > 0) return `${h} h ${String(m).padStart(2, "0")} min`;
  return `${m} min`;
}

export function formatPercent(v?: number): string {
  if (v === undefined || v === null || Number.isNaN(v)) return "—";
  return `${Math.round(v)} %`;
}

// Docker reports container CPU as a share of ONE core, so a busy multi-threaded
// container legitimately exceeds 100%. Say how many cores that is.
export function cpuCoresHint(v?: number): string | null {
  if (v === undefined || v === null || Number.isNaN(v) || v <= 100) return null;
  return `≈${(v / 100).toFixed(1)} cœurs`;
}

// Service categories come from the backend registry in English/mixed form.
const CATEGORY_LABELS: Record<string, string> = {
  domotique: "domotique",
  platform: "plateforme",
  network: "réseau",
  media: "média",
  monitoring: "supervision",
  storage: "stockage",
  reseau: "réseau",
  securite: "sécurité",
  supervision: "supervision",
  maison: "maison",
  home: "maison",
  squale: "Squale",
  garmin: "santé",
  outils: "outils",
};

export function formatCategory(category: string): string {
  return CATEGORY_LABELS[category] ?? category;
}

export function formatMb(mb?: number): string {
  if (mb === undefined || mb === null || Number.isNaN(mb)) return "—";
  if (mb >= 1024) return `${(mb / 1024).toLocaleString("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} Gio`;
  return `${Math.round(mb)} Mio`;
}

export function formatBytes(bytes?: number): string {
  if (bytes === undefined || bytes === null || Number.isNaN(bytes)) return "—";
  const units = ["o", "Kio", "Mio", "Gio", "Tio"];   // binary sizes, IEC symbols, decimal comma (see lib/series.ts)
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toLocaleString("fr-FR", { minimumFractionDigits: unit === 0 ? 0 : 1, maximumFractionDigits: unit === 0 ? 0 : 1 })} ${units[unit]}`;
}

export function formatRelativeTime(iso: string): string {
  const date = new Date(iso.endsWith("Z") || iso.includes("+") ? iso : `${iso}Z`);
  const diffMs = Date.now() - date.getTime();
  const diffSec = Math.floor(diffMs / 1000);
  if (diffSec < 60) return "à l’instant";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `il y a ${diffMin} min`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `il y a ${diffHour} h`;
  const diffDay = Math.floor(diffHour / 24);
  return `il y a ${diffDay} j`;
}

export function formatClock(iso: string): string {
  const date = new Date(iso.endsWith("Z") || iso.includes("+") ? iso : `${iso}Z`);
  return date.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

/** Mean of the measured values only; `undefined` when nothing was measured (never a fake 0 %). */
export function averageMeasured(values: Array<number | undefined | null>): number | undefined {
  const v = values.filter((x): x is number => typeof x === "number" && Number.isFinite(x));
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : undefined;
}
/** "x/y" counter, or "—" when the denominator is 0 (no data, not "0/0"). */
export function formatRatio(part: number, total: number): string {
  return total > 0 ? `${part}/${total}` : "—";
}

/** An image Docker only knows by its digest ("sha256:759e…", no repository tag — typical of images pulled by a Compose file or pruned of their tag) is unreadable:
 *  say what it is, keep the short digest for whoever needs it. A tagged image is returned unchanged. */
export function formatImage(image?: string): string {
  if (!image) return "—";
  const m = /^(?:sha256:)?([0-9a-f]{64})$/i.exec(image);
  return m ? `image sans nom · ${m[1].slice(0, 12)}` : image;
}
