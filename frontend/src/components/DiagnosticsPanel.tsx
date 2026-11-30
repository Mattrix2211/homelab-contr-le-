import { useMutation } from "@tanstack/react-query";
import { api } from "../api/client";
import { InfoButton } from "./InfoButton";
import { useToast } from "../store/toast";

type CheckStatus = "ok" | "warn" | "fail" | "skipped";
interface Check { id: string; group: "integration" | "pipeline" | "authorization" | "topology"; kind: "real" | "simulated"; label: string; status: CheckStatus; detail: string; durationMs?: number }
interface Report { generatedAt: string; version: string; overall: "ok" | "warn" | "fail"; summary: Record<CheckStatus, number>; checks: Check[]; counts: Record<string, number> }

const GROUPS: Record<Check["group"], string> = { integration: "Intégrations", pipeline: "Collecte", authorization: "Autorisations (simulation)", topology: "Topologie" };
const OVERALL: Record<Report["overall"], string> = { ok: "Tout est conforme", warn: "À vérifier", fail: "Échec détecté" };
const MARK: Record<CheckStatus, { text: string; color: string }> = {
  ok: { text: "OK", color: "var(--color-green)" }, warn: { text: "À vérifier", color: "var(--color-amber)" },
  fail: { text: "Échec", color: "var(--color-red)" }, skipped: { text: "Ignoré", color: "var(--color-text-tertiary)" },
};

// Read-only diagnostic of the whole chain (integration → collection → states → authorisation → topology). No password is ever asked;
// the export contains counts, states and timings only (no name, address, e-mail, URL or secret).
export function DiagnosticsPanel() {
  const { push } = useToast();
  const run = useMutation({ mutationFn: () => api.post<{ report: Report }>("/diagnostics/run"), onError: (e) => push("error", e instanceof Error ? e.message : "Diagnostic impossible") });
  const report = run.data?.report;
  return (
    <div className="card">
      <div className="page__header" style={{ marginBottom: 8 }}>
        <div className="section-title">Diagnostic<InfoButton title="Diagnostic non destructif">Vérifie en lecture seule la chaîne complète : intégrations, remontée des machines et conteneurs, fraîcheur, autorisations et cohérence de la topologie. Les contrôles « simulé » appliquent les règles d’autorisation à des droits synthétiques (aucun compte n’est touché) : ils prouvent la règle, pas le fonctionnement réel de votre infrastructure. L’export anonymisé ne contient ni nom, ni adresse, ni e-mail, ni URL, ni secret.</InfoButton></div>
        <div style={{ display: "flex", gap: 8 }}>
          <button className="btn btn--sm btn--primary" onClick={() => run.mutate()} disabled={run.isPending}>{run.isPending ? "Diagnostic en cours…" : "Lancer le diagnostic"}</button>
          <a className="btn btn--sm btn--ghost" href="/api/diagnostics/export" download>Exporter (anonymisé)</a>
        </div>
      </div>
      {!report ? <div className="text-tertiary" style={{ fontSize: 13 }}>Aucun diagnostic lancé.</div> : (<>
        <div style={{ display: "flex", gap: 16, flexWrap: "wrap", marginBottom: 8 }} role="status">
          <strong style={{ color: MARK[report.overall].color }}>Résultat global : {OVERALL[report.overall]}</strong>
          {(["ok", "warn", "fail", "skipped"] as CheckStatus[]).map((k) => <span key={k}><strong style={{ color: MARK[k].color }}>{report.summary[k]}</strong> {MARK[k].text.toLowerCase()}</span>)}
          <span className="text-tertiary">{new Date(report.generatedAt).toLocaleString("fr-FR")}</span>
        </div>
        {(Object.keys(GROUPS) as Check["group"][]).map((g) => {
          const items = report.checks.filter((c) => c.group === g);
          if (!items.length) return null;
          return (
            <div key={g} style={{ marginTop: 8 }}>
              <div className="stat__label" style={{ marginBottom: 4 }}>{GROUPS[g]}</div>
              <div className="row-list">
                {items.map((c) => (
                  <div className="row" key={c.id} style={{ alignItems: "flex-start" }}>
                    <span className="row__primary">{c.label}{c.kind === "simulated" && <span className="text-tertiary" style={{ marginLeft: 8, fontSize: 11 }} title="Calcul sur des données synthétiques : prouve la règle, pas le fonctionnement de votre infrastructure">· simulé</span>}<div className="row__secondary">{c.detail}{c.durationMs !== undefined ? ` · ${c.durationMs} ms` : ""}</div></span>
                    <strong style={{ color: MARK[c.status].color, whiteSpace: "nowrap" }}>{MARK[c.status].text}</strong>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </>)}
    </div>
  );
}
