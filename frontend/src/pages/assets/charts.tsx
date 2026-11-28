import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis, Legend } from "recharts";
import type { AssetSummary } from "../../api/assets";
import { formatEuro } from "../../lib/money";

// Couleurs issues des tokens (variables CSS) : thèmes clair/sombre et accent s'appliquent aux graphiques.
const C = { accent: "var(--accent)", green: "var(--color-green-tech)", red: "var(--color-red)", amber: "var(--color-amber)", grid: "var(--color-border)", text: "var(--color-text-tertiary)" };
const tip = { contentStyle: { background: "var(--color-surface)", border: "1px solid var(--color-border)", borderRadius: 8, color: "var(--color-text-primary)" }, labelStyle: { color: "var(--color-text-secondary)" } };
const day = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
const month = (m: string) => new Date(`${m}-01T00:00:00`).toLocaleDateString("fr-FR", { month: "short" });
const kEuro = (v: number) => (Math.abs(v) >= 100000 ? `${Math.round(v / 10000) / 10} k€`.replace(".", ",") : `${Math.round(v / 100)} €`);

function Line1({ data, x, y, name, unit, color = C.accent, domain }: { data: Record<string, unknown>[]; x: string; y: string; name: string; unit: string; color?: string; domain?: [string | number, string | number] }) {
  if (data.length < 2) return <div className="text-tertiary" style={{ fontSize: 12.5 }}>Au moins deux relevés sont nécessaires pour tracer la courbe.</div>;
  return (
    <ResponsiveContainer width="100%" height={200}>
      <LineChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid stroke={C.grid} vertical={false} />
        <XAxis dataKey={x} stroke={C.text} tickLine={false} tickFormatter={day} minTickGap={24} />
        <YAxis stroke={C.text} tickLine={false} axisLine={false} width={58} domain={domain ?? ["auto", "auto"]} />
        <Tooltip {...tip} labelFormatter={(l) => day(String(l))} formatter={(v) => [`${v} ${unit}`, name]} />
        <Line type="monotone" dataKey={y} stroke={color} strokeWidth={2} dot={{ r: 3, fill: color }} />
      </LineChart>
    </ResponsiveContainer>
  );
}

export const ConsumptionChart = ({ s }: { s: AssetSummary }) => <Line1 data={s.consumptionSeries ?? []} x="date" y="l100" name="Consommation" unit="L/100 km" />;
export const WeightChart = ({ s }: { s: AssetSummary }) => <Line1 data={s.weightSeries ?? []} x="date" y="kg" name="Poids" unit="kg" color={C.green} domain={["dataMin - 1", "dataMax + 1"]} />;

export function CashflowChart({ s }: { s: AssetSummary }) {
  const data = (s.monthly ?? []).slice(-12).map((m) => ({ name: month(m.month), Loyers: m.rent, "Dépenses": m.out }));
  if (data.length === 0) return <div className="text-tertiary" style={{ fontSize: 12.5 }}>Ajoutez des loyers et des charges pour voir la trésorerie mensuelle.</div>;
  return (
    <ResponsiveContainer width="100%" height={220}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid stroke={C.grid} vertical={false} />
        <XAxis dataKey="name" stroke={C.text} tickLine={false} />
        <YAxis stroke={C.text} tickLine={false} axisLine={false} tickFormatter={kEuro} width={58} />
        <Tooltip {...tip} formatter={(v) => formatEuro(Number(v))} cursor={{ fill: "var(--color-hover)" }} />
        <Legend wrapperStyle={{ color: "var(--color-text-secondary)", fontSize: 12 }} />
        <Bar dataKey="Loyers" fill={C.green} radius={[4, 4, 0, 0]} />
        <Bar dataKey="Dépenses" fill={C.red} radius={[4, 4, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}

const KIND_FR: Record<string, string> = { fuel: "Carburant", maintenance: "Entretien", insurance: "Assurance", inspection: "Contrôle technique", expense: "Autres" };
export function CostBreakdownChart({ s }: { s: AssetSummary }) {
  const data = Object.entries(s.costByKind ?? {}).map(([k, v]) => ({ name: KIND_FR[k] ?? k, v })).sort((a, b) => b.v - a.v);
  if (data.length === 0) return null;
  return (
    <ResponsiveContainer width="100%" height={Math.max(140, data.length * 36)}>
      <BarChart data={data} layout="vertical" margin={{ top: 0, right: 16, left: 8, bottom: 0 }}>
        <XAxis type="number" hide />
        <YAxis type="category" dataKey="name" stroke={C.text} tickLine={false} axisLine={false} width={110} />
        <Tooltip {...tip} formatter={(v) => formatEuro(Number(v))} cursor={{ fill: "var(--color-hover)" }} />
        <Bar dataKey="v" name="Coût" fill={C.accent} radius={[0, 4, 4, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}
