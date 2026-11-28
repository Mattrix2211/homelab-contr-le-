import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

// Colours come from the design tokens (CSS variables) so themes and the accent colour apply to charts too.
const C = { bar: "var(--accent)", grid: "var(--color-border)", text: "var(--color-text-tertiary)" };
const tip = { contentStyle: { background: "var(--color-surface)", border: "1px solid var(--color-border)", borderRadius: 8, color: "var(--color-text-primary)" }, labelStyle: { color: "var(--color-text-secondary)" } };
const day = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });

export function EnergyChart({ daily }: { daily: { date: string; kwh: number | null }[] }) {
  const data = daily.map((d) => ({ name: day(d.date), "Consommation (kWh)": d.kwh }));
  return (
    <ResponsiveContainer width="100%" height={240}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid stroke={C.grid} vertical={false} />
        <XAxis dataKey="name" stroke={C.text} tickLine={false} interval="preserveStartEnd" minTickGap={24} />
        <YAxis stroke={C.text} tickLine={false} axisLine={false} width={36} />
        <Tooltip {...tip} cursor={{ fill: "var(--color-hover)" }} formatter={(v) => (v === null || v === undefined ? "Pas de données" : `${Number(v).toLocaleString("fr-FR")} kWh`)} />
        <Bar dataKey="Consommation (kWh)" fill={C.bar} radius={[4, 4, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}
