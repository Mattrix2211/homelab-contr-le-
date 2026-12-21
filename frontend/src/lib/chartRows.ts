// Pure helper of the metric chart (unit-tested): the rows Recharts draws from real samples.
export interface Sample { t: number; v: number }
export interface ChartSeries { key: string; label: string; samples: Sample[] }

/** Rows for Recharts: one row per timestamp, a series' value interpolated only INSIDE a normal step (misaligned scrapes), null across a real hole. */
export function buildRows(list: ChartSeries[], gap: number): Record<string, number | null>[] {
  const ts = [...new Set(list.flatMap((s) => s.samples.map((p) => p.t)))].sort((a, b) => a - b);
  const extra: number[] = [];
  const rows = ts.map((t) => ({ t } as Record<string, number | null>));
  for (const s of list) {
    const sm = s.samples; let j = 0;
    for (const row of rows) {
      const t = row.t as number; while (j < sm.length - 1 && sm[j + 1].t <= t) j++;
      const a = sm[j], b = sm[j + 1];
      if (a.t === t) row[s.key] = a.v;
      else if (a.t < t && b && b.t - a.t <= gap) row[s.key] = a.v + ((b.v - a.v) * (t - a.t)) / (b.t - a.t);
      else row[s.key] = null;
    }
    for (let i = 1; i < sm.length; i++) if (sm[i].t - sm[i - 1].t > gap) extra.push(sm[i - 1].t + 1);   // an explicit break the line cannot bridge
  }
  for (const t of extra) if (!ts.includes(t)) { const r: Record<string, number | null> = { t }; for (const s of list) r[s.key] = null; rows.push(r); }
  return rows.sort((a, b) => (a.t as number) - (b.t as number));
}
