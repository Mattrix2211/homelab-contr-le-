import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatEuro } from "../../lib/money";
import type { Forecast, MonthStats } from "../../api/hooks";

// Colours come from the design tokens (CSS variables) so themes and the accent colour apply to charts too.
const C = { income: "var(--color-green-tech)", expense: "var(--color-red)", accent: "var(--accent)", grid: "var(--color-border)", text: "var(--color-text-tertiary)" };
const tip = { contentStyle: { background: "var(--color-surface)", border: "1px solid var(--color-border)", borderRadius: 8, color: "var(--color-text-primary)" }, labelStyle: { color: "var(--color-text-secondary)" } };
const euro = (v: unknown) => formatEuro(Number(v));
const short = (m: string) => new Date(`${m}-01T00:00:00`).toLocaleDateString("fr-FR", { month: "short" });
// cents -> "2,5 k€" / "800 €"
const kEuro = (v: number) => (Math.abs(v) >= 100000 ? `${(Math.round(v / 10000) / 10).toString().replace(".", ",")} k€` : `${Math.round(v / 100)} €`);

export function IncomeExpenseChart({ months }: { months: MonthStats[] }) {
  const data = months.map((m) => ({ name: short(m.month), Revenus: m.income, Dépenses: m.expenses }));
  return (
    <ResponsiveContainer width="100%" height={240}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid stroke={C.grid} vertical={false} />
        <XAxis dataKey="name" stroke={C.text} tickLine={false} />
        <YAxis stroke={C.text} tickLine={false} axisLine={false} tickFormatter={kEuro} width={44} />
        <Tooltip {...tip} formatter={euro} cursor={{ fill: "var(--color-hover)" }} />
        <Legend wrapperStyle={{ color: "var(--color-text-secondary)", fontSize: 12 }} />
        <Bar dataKey="Revenus" fill={C.income} radius={[4, 4, 0, 0]} />
        <Bar dataKey="Dépenses" fill={C.expense} radius={[4, 4, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}

// Horizontal bars (readable labels, sorted) rather than a pie: easier to compare on a phone.
export function CategoryChart({ categories }: { categories: { name: string; amount: number }[] }) {
  const data = categories.slice(0, 8);
  if (data.length === 0) return null;
  return (
    <ResponsiveContainer width="100%" height={Math.max(160, data.length * 34)}>
      <BarChart data={data} layout="vertical" margin={{ top: 0, right: 16, left: 8, bottom: 0 }}>
        <XAxis type="number" hide />
        <YAxis type="category" dataKey="name" stroke={C.text} tickLine={false} axisLine={false} width={120} />
        <Tooltip {...tip} formatter={euro} cursor={{ fill: "var(--color-hover)" }} />
        <Bar dataKey="amount" name="Dépensé" radius={[0, 4, 4, 0]}>
          {data.map((d) => <Cell key={d.name} fill={d.name === "Non catégorisé" ? "var(--color-amber)" : C.accent} />)}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

export function ForecastChart({ forecast }: { forecast: Forecast }) {
  const data = forecast.series.map((s) => ({ name: short(s.month), Solde: s.balance }));
  return (
    <ResponsiveContainer width="100%" height={220}>
      <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <defs><linearGradient id="fc" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--accent)" stopOpacity={0.35} /><stop offset="100%" stopColor="var(--accent)" stopOpacity={0} /></linearGradient></defs>
        <CartesianGrid stroke={C.grid} vertical={false} />
        <XAxis dataKey="name" stroke={C.text} tickLine={false} />
        <YAxis stroke={C.text} tickLine={false} axisLine={false} tickFormatter={kEuro} width={44} />
        <Tooltip {...tip} formatter={euro} />
        <Area type="monotone" dataKey="Solde" stroke={C.accent} strokeWidth={2} fill="url(#fc)" />
      </AreaChart>
    </ResponsiveContainer>
  );
}
