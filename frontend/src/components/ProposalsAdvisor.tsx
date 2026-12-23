import { useMemo, useState } from "react";
import { useLifecycle, useLifecycleActions, usePatchInfraNode, type ProposalAdvice as Advice } from "../api/hooks";
import { kindFr, plural } from "../lib/plural";
import { useToast } from "../store/toast";
import { ConfirmModal } from "./ConfirmModal";
import { InfoButton } from "./InfoButton";

// V4: each proposal says WHY it is proposed, what it resembles, what is recommended and what it changes — the operator still decides.
// Grouped by host so a whole Docker host can be reviewed at once; "certain" recommendations can be applied together after a summary.
// Nothing here runs on its own: every button is an explicit action, archiving hides (history kept, restorable), nothing is deleted.
const CERT = { certain: "certain", probable: "probable", to_check: "à vérifier" } as const;
const ACT = { accept: "Valider", archive: "Archiver", check: "À examiner" } as const;

export function ProposalsAdvisor({ canEdit }: { canEdit: boolean }) {
  const { data } = useLifecycle(true);
  const patch = usePatchInfraNode(); const life = useLifecycleActions(); const { push } = useToast();
  const [confirm, setConfirm] = useState<null | { kind: "accept" | "archive"; ids: string[]; names: string[] }>(null);
  const advice = data?.advice ?? [];
  // many proposals must not push the map three screens down: from 4 up they are folded behind "Examiner" (the bulk actions stay in the header)
  const [openList, setOpenList] = useState<boolean | null>(null); const expanded = openList ?? advice.length <= 3;
  const byId = useMemo(() => new Map((data?.items ?? []).map((i) => [i.id, i])), [data]);
  const groups = useMemo(() => {
    const m = new Map<string, Advice[]>();
    for (const a of advice) { const p = byId.get(a.id)?.parentId; const key = (p && byId.get(p)?.name) || "Sans hébergeur"; m.set(key, [...(m.get(key) ?? []), a]); }
    return [...m.entries()].sort((x, y) => x[0].localeCompare(y[0]));
  }, [advice, byId]);
  if (advice.length === 0) return null;
  const sure = (act: Advice["action"]) => advice.filter((a) => a.action === act && a.certainty === "certain");
  const names = (ids: string[]) => ids.map((id) => byId.get(id)?.name ?? id);
  const run = async () => {
    if (!confirm) return; const { kind, ids } = confirm; setConfirm(null);
    try {
      if (kind === "archive") { const r = await life.apply.mutateAsync({ action: "archive", ids }); push(r.refused ? "info" : "success", `${plural(r.applied, "ressource archivée", "ressources archivées")}${r.refused ? ` · ${r.refused} refusée(s)` : ""}`); }
      else { for (const id of ids) await patch.mutateAsync({ id, patch: { review: "accepted" } }); push("success", `${plural(ids.length, "ressource validée", "ressources validées")}`); }
    } catch (e) { push("error", e instanceof Error ? e.message : "Action impossible"); }
  };
  return (
    <div className="card" style={{ marginBottom: 12, padding: "10px 14px" }} data-testid="proposals-advisor">
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <span className="section-title" style={{ margin: 0, flex: 1 }}>{plural(advice.length, "proposition", "propositions")}
          <InfoButton title="Comment Squale propose">Chaque proposition est une ressource vue par la découverte et pas encore validée. Squale indique pourquoi, à quoi elle ressemble parmi vos ressources, ce qu’il recommande et ce que cela change. « Certain » = rien dans les données ne s’y oppose. Rien n’est appliqué sans votre action ; archiver masque seulement, l’historique est conservé et l’archive se restaure.</InfoButton></span>
        {advice.length > 3 && <button className="btn btn--sm btn--ghost" aria-expanded={expanded} onClick={() => setOpenList(!expanded)}>{expanded ? "Masquer le détail" : "Examiner"}</button>}
        {canEdit && sure("accept").length > 0 && <button className="btn btn--sm btn--primary" onClick={() => setConfirm({ kind: "accept", ids: sure("accept").map((a) => a.id), names: names(sure("accept").map((a) => a.id)) })}>Valider les propositions certaines ({sure("accept").length})</button>}
        {canEdit && sure("archive").length > 0 && <button className="btn btn--sm btn--ghost" onClick={() => setConfirm({ kind: "archive", ids: sure("archive").map((a) => a.id), names: names(sure("archive").map((a) => a.id)) })}>Archiver les anciennes copies ({sure("archive").length})</button>}
      </div>
      {expanded && groups.map(([host, list]) => (
        <div key={host} style={{ marginTop: 10 }}>
          <div className="text-tertiary" style={{ fontSize: 12.5, marginBottom: 4 }}>{host}</div>
          <div className="row-list">
            {list.map((a) => { const n = byId.get(a.id); return (
              <div className="row" key={a.id} data-testid="proposal-row">
                <span className="row__primary" style={{ overflowWrap: "anywhere" }}>{n?.name ?? a.id} <span className="text-tertiary">{n ? kindFr(n.kind) : ""}</span>
                  <div className="row__secondary">{a.why}{a.matches ? ` Ressemble à « ${a.matches.name} ».` : ""}</div>
                  <div className="row__secondary"><strong>{ACT[a.action]}</strong> · {CERT[a.certainty]}<InfoButton title="Conséquence">{a.consequence}</InfoButton></div></span>
                {canEdit && a.action === "accept" && <button className="btn btn--sm btn--primary" onClick={() => setConfirm({ kind: "accept", ids: [a.id], names: names([a.id]) })}>Valider</button>}
                {canEdit && a.action === "archive" && <button className="btn btn--sm btn--ghost" onClick={() => setConfirm({ kind: "archive", ids: [a.id], names: names([a.id]) })}>Archiver</button>}
              </div>); })}
          </div>
        </div>
      ))}
      {confirm && <ConfirmModal title={confirm.kind === "accept" ? `Valider ${plural(confirm.ids.length, "ressource", "ressources")} ?` : `Archiver ${plural(confirm.ids.length, "ressource", "ressources")} ?`}
        body={`${confirm.names.slice(0, 12).join(", ")}${confirm.names.length > 12 ? ` et ${confirm.names.length - 12} autres` : ""}. ${confirm.kind === "accept" ? "Elles rejoignent l’inventaire et la topologie ; aucune permission n’est accordée automatiquement." : "Elles sont masquées, leur historique est conservé et vous pouvez les restaurer."}`}
        confirmLabel={confirm.kind === "accept" ? "Valider" : "Archiver"} loading={life.apply.isPending || patch.isPending} onConfirm={run} onCancel={() => setConfirm(null)} />}
    </div>
  );
}
