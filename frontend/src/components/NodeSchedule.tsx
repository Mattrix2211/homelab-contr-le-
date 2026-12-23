import { useState } from "react";
import { useNodeSchedules, useScheduleActions, type NodeSchedule as Sched, type ScheduleInputBody } from "../api/hooks";
import { useToast } from "../store/toast";
import { FormDialog, Field } from "../ds/layout";
import { InfoButton } from "./InfoButton";

const DAYS = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];
const KINDS = [["off-weekly", "Arrêt récurrent"], ["on-weekly", "Heures de fonctionnement"], ["off-once", "Arrêt exceptionnel"], ["on-once", "Fonctionnement exceptionnel"]] as const;
const when = (iso: string) => new Date(iso).toLocaleString("fr-FR", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const dayText = (d: number[]) => (d.length === 7 ? "tous les jours" : d.length === 5 && d.every((x) => x <= 5) ? "du lundi au vendredi" : d.map((x) => DAYS[x - 1]).join(", "));
export const describeSchedule = (s: Sched) => s.kind === "once" ? `${s.mode === "on" ? "Fonctionnement" : "Arrêt"} exceptionnel du ${when(s.onceFrom!)} au ${when(s.onceTo!)}` : `${s.mode === "on" ? "Fonctionne" : "Arrêt"} ${dayText(s.days)}, ${s.start} → ${s.end}${s.tz === "Europe/Paris" ? "" : ` (${s.tz})`}`;
const localInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

/** Optional planning of a resource: recurring stop, expected operating hours, exceptional period. Reading: full technical access; writing: administrator (server-enforced). */
export function NodeSchedule({ nodeId, canEdit }: { nodeId: string; canEdit: boolean }) {
  const q = useNodeSchedules(nodeId); const act = useScheduleActions(nodeId); const { push } = useToast();
  const [dlg, setDlg] = useState(false);
  const tz0 = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Paris"; } catch { return "Europe/Paris"; } })();
  const [f, setF] = useState({ kind: "off-weekly", days: [1, 2, 3, 4, 5, 6, 7] as number[], start: "22:00", end: "07:00", tz: tz0, from: localInput(new Date()), to: localInput(new Date(Date.now() + 7 * 86_400_000)), grace: "", label: "" });
  const run = async (p: Promise<unknown>, ok: string) => { try { await p; push("success", ok); } catch (e) { push("error", e instanceof Error ? e.message : "Impossible d’enregistrer"); throw e; } };
  // a malformed or unexpected answer (older server, proxy error page) must never take the resource sheet down: show nothing
  if (q.isLoading || !q.data || !Array.isArray((q.data as { schedules?: unknown }).schedules)) return null;
  const o = q.data; const [mode, kind] = f.kind.split("-") as ["off" | "on", "weekly" | "once"];
  const body = (): ScheduleInputBody => ({ label: f.label || undefined, mode, kind, ...(kind === "weekly" ? { days: f.days, start: f.start, end: f.end, tz: f.tz } : { onceFrom: new Date(f.from).toISOString(), onceTo: new Date(f.to).toISOString() }), graceMinutes: f.grace === "" ? null : Number(f.grace) });
  return (
    <div className="drawer__section" role="region" aria-label="Planification de la ressource" data-testid="node-schedule">
      <div className="section-title" style={{ marginBottom: 8, display: "flex", gap: 6, alignItems: "center" }}>Planification
        <InfoButton title="Planification">Facultatif. Un <strong>arrêt récurrent</strong> (nuit, week-end) ou des <strong>heures de fonctionnement</strong> attendues : en dehors, la ressource n’est ni une panne, ni une alerte, et ce temps ne compte pas dans la disponibilité. Après chaque arrêt, la supervision reprend après le délai de reprise ({o.graceMinutes} min par défaut). Une période exceptionnelle (vacances, maintenance longue) s’ajoute au planning.</InfoButton>
      </div>
      {o.offNow ? <div className="ds-note" role="status">Arrêt prévu en ce moment, jusqu’à {when(o.offUntil!)}.</div>
        : o.next[0] ? <div className="ds-note">Prochain arrêt prévu : {when(o.next[0].from)} → {when(o.next[0].to)}</div> : null}
      {o.schedules.length === 0 && !canEdit && <div className="ds-note">Aucun planning.</div>}
      <div className="row-list">
        {o.schedules.map((s) => {
          const susp = !!s.suspendedUntil && Date.parse(s.suspendedUntil) > Date.now();
          return (
            <div className="row" key={s.id} style={{ flexWrap: "wrap" }}>
              <span className="row__primary">{s.label ? <strong>{s.label} · </strong> : null}{describeSchedule(s)}{!s.enabled ? " · désactivé" : susp ? ` · suspendu jusqu’au ${when(s.suspendedUntil!)}` : ""}</span>
              {canEdit && <span style={{ display: "flex", gap: 6 }}>
                {s.enabled && (susp
                  ? <button className="btn btn--sm btn--ghost" onClick={() => void run(act.patch.mutateAsync({ id: s.id, patch: { suspendedUntil: null } }), "Planning repris").catch(() => undefined)}>Reprendre</button>
                  : <button className="btn btn--sm btn--ghost" onClick={() => void run(act.patch.mutateAsync({ id: s.id, patch: { suspendedUntil: new Date(Date.now() + 86_400_000).toISOString() } }), "Planning suspendu 24 h").catch(() => undefined)}>Suspendre 24 h</button>)}
                <button className="btn btn--sm btn--ghost" onClick={() => void run(act.patch.mutateAsync({ id: s.id, patch: { enabled: !s.enabled } }), s.enabled ? "Planning désactivé" : "Planning activé").catch(() => undefined)}>{s.enabled ? "Désactiver" : "Activer"}</button>
                <button className="btn btn--sm btn--ghost" aria-label={`Supprimer : ${describeSchedule(s)}`} onClick={() => void run(act.remove.mutateAsync(s.id), "Planning supprimé").catch(() => undefined)}>Supprimer</button>
              </span>}
            </div>
          );
        })}
      </div>
      {canEdit && <div style={{ marginTop: 8 }}><button className="btn btn--sm" onClick={() => setDlg(true)}>Ajouter un planning</button></div>}
      {(o.log?.length ?? 0) > 0 && <details style={{ marginTop: 8 }}><summary>Historique ({o.log!.length})</summary>
        <ul className="ds-list" style={{ margin: "6px 0 0", paddingLeft: 18, fontSize: 13 }}>{o.log!.slice(0, 15).map((l, i) => <li key={i}>{new Date(l.at).toLocaleString("fr-FR")} · {l.actor || "—"} · {({ created: "créé", updated: "modifié", suspended: "suspendu", resumed: "repris", enabled: "activé", disabled: "désactivé", deleted: "supprimé" } as Record<string, string>)[l.action] ?? l.action}{l.detail ? ` — ${l.detail}` : ""}</li>)}</ul></details>}
      {dlg && (
        <FormDialog title="Ajouter un planning" onClose={() => setDlg(false)} submitLabel="Ajouter" disabled={kind === "weekly" ? f.days.length === 0 : !f.from || !f.to}
          onSubmit={() => run(act.create.mutateAsync(body()), "Planning ajouté").then(() => setDlg(false)).catch(() => undefined)}>
          <Field label="Type"><select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
          {kind === "weekly" ? (<>
            <div role="group" aria-label="Jours" style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {DAYS.map((d, i) => <button key={d} type="button" className={`btn btn--sm ${f.days.includes(i + 1) ? "btn--primary" : "btn--ghost"}`} aria-pressed={f.days.includes(i + 1)} onClick={() => setF({ ...f, days: f.days.includes(i + 1) ? f.days.filter((x) => x !== i + 1) : [...f.days, i + 1] })}>{d}</button>)}
            </div>
            <Field label={mode === "on" ? "De" : "Arrêt de"}><input type="time" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /></Field>
            <Field label="À"><input type="time" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} /></Field>
            <Field label="Fuseau horaire"><input value={f.tz} maxLength={64} onChange={(e) => setF({ ...f, tz: e.target.value })} /></Field>
          </>) : (<>
            <Field label="Du"><input type="datetime-local" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Field>
            <Field label="Au"><input type="datetime-local" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field>
          </>)}
          <Field label="Délai de reprise (min, facultatif)"><input type="number" min={0} max={1440} placeholder={`${o.graceMinutes} (règle globale)`} value={f.grace} onChange={(e) => setF({ ...f, grace: e.target.value })} /></Field>
          <Field label="Libellé (facultatif)"><input value={f.label} maxLength={80} onChange={(e) => setF({ ...f, label: e.target.value })} /></Field>
        </FormDialog>
      )}
    </div>
  );
}
