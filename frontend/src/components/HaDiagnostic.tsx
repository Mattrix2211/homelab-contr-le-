import { useQuery } from "@tanstack/react-query";
import { api } from "../api/client";
import { Card } from "../ds/layout";
import { InfoButton } from "./InfoButton";
import { StatusBadge } from "./StatusBadge";

// B3-05e v2: what is really known about the Home Assistant collection, step by step, and the non-destructive checks to try first.
interface Step { id: string; label: string; state: "ok" | "warn" | "fail" | "skip"; detail: string }
interface Diag { available: boolean; reachable?: boolean; version?: string; steps: Step[]; verdict: string; checks: string[] }
export const useHaDiagnostic = () => useQuery({ queryKey: ["ha-diagnostic"], queryFn: () => api.get<Diag>("/home-assistant/diagnostic"), staleTime: 60_000 });
const TONE = { ok: "online", warn: "warning", fail: "offline", skip: "unknown" } as const;
const LABEL = { ok: "Conforme", warn: "Partiel", fail: "En échec", skip: "Non applicable" } as const;

export function HaDiagnostic() {
  const { data, isLoading } = useHaDiagnostic();
  if (isLoading || !data) return null;
  return (
    <Card title="Collecte Home Assistant" actions={<InfoButton title="À propos du diagnostic">Chaque étape est une lecture seule. Redémarrer Home Assistant n’est jamais proposé comme première réponse : les vérifications ci-dessous passent d’abord.</InfoButton>}>
      <div className="row-list" data-testid="ha-diagnostic">
        {data.steps.map((s) => (
          <div className="row" key={s.id}>
            <span className="row__primary">{s.label}</span>
            <span className="text-tertiary" style={{ flex: 1, fontSize: 13 }}>{s.detail}</span>
            <StatusBadge status={TONE[s.state]} label={LABEL[s.state]} />
          </div>
        ))}
      </div>
      {data.checks.length > 0 && (
        <div data-testid="ha-checks" style={{ marginTop: 12 }}>
          <div className="text-tertiary" style={{ fontSize: 12.5, marginBottom: 4 }}>Vérifications à faire d’abord</div>
          <ul style={{ margin: 0, paddingLeft: 18 }}>{data.checks.map((c) => <li key={c} style={{ fontSize: 13 }}>{c}</li>)}</ul>
        </div>
      )}
    </Card>
  );
}
