import { useState } from "react";
import { Link } from "react-router-dom";
import { useOrgMutations, useOrgOverview, useOrgProjects, useOrgSpaces, useOrgTasks, type OrgTask } from "../api/hooks";
import { ConfirmModal } from "../components/ConfirmModal";
import { EmptyState } from "../components/EmptyState";
import { formatDay, formatEuro, parseEuro } from "../lib/money";
import { useToast } from "../store/toast";

const todayIso = () => new Date().toISOString().slice(0, 10);
const REC: Record<string, string> = { none: "Une fois", daily: "Chaque jour", weekly: "Chaque semaine", monthly: "Chaque mois", yearly: "Chaque année" };
const PRIO = ["Basse", "Normale", "Haute"];

function dueTone(t: OrgTask) {
  if (!t.dueDate || t.doneAt) return undefined;
  return t.dueDate < todayIso() ? "var(--color-red)" : t.dueDate === todayIso() ? "var(--color-amber)" : undefined;
}

function TaskRow({ spaceId, t, canWrite, projects }: { spaceId: string; t: OrgTask; canWrite: boolean; projects: Map<string, string> }) {
  const m = useOrgMutations(spaceId);
  const { push } = useToast();
  const [confirm, setConfirm] = useState(false);
  const fail = (e: unknown) => push("error", e instanceof Error ? e.message : "Action impossible");
  return (
    <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
      <label className="row__primary" style={{ display: "flex", gap: 10, alignItems: "center", textDecoration: t.doneAt ? "line-through" : undefined }}>
        <input type="checkbox" checked={!!t.doneAt} disabled={!canWrite} aria-label={`${t.title} fait`}
          onChange={(e) => e.target.checked ? m.complete.mutate({ id: t.id, dueDate: t.dueDate }, { onSuccess: (r) => r.nextDue && push("success", `Prochaine occurrence : ${formatDay(r.nextDue)}`), onError: fail }) : m.reopen.mutate(t.id, { onError: fail })} />
        <span>
          {t.title}
          <div className="row__secondary">
            {t.recurrence !== "none" ? `${REC[t.recurrence]} · ` : ""}{t.projectId && projects.get(t.projectId) ? `${projects.get(t.projectId)} · ` : ""}{t.priority === 2 ? "Priorité haute" : ""}
          </div>
        </span>
      </label>
      {t.dueDate && <span className="mono" style={{ fontSize: 12, color: dueTone(t) }}>{formatDay(t.dueDate)}</span>}
      {canWrite && <button className="btn btn--sm btn--ghost" aria-label={`Supprimer ${t.title}`} onClick={() => setConfirm(true)}>Supprimer</button>}
      {confirm && <ConfirmModal title="Supprimer cette tâche ?" body={t.title} confirmLabel="Supprimer" critical onCancel={() => setConfirm(false)} onConfirm={() => m.deleteTask.mutate(t.id, { onSuccess: () => setConfirm(false), onError: fail })} />}
    </div>
  );
}

function Tasks({ spaceId, canWrite }: { spaceId: string; canWrite: boolean }) {
  const [view, setView] = useState<"open" | "today" | "late" | "done">("open");
  const { data } = useOrgTasks(spaceId, view === "done" ? "done" : "open");
  const { data: ov } = useOrgOverview(spaceId);
  const { data: pr } = useOrgProjects(spaceId);
  const m = useOrgMutations(spaceId);
  const { push } = useToast();
  const fail = (e: unknown) => push("error", e instanceof Error ? e.message : "Action impossible");
  const [f, setF] = useState({ title: "", dueDate: "", recurrence: "none", priority: "1", projectId: "" });
  const projects = new Map((pr?.projects ?? []).map((p) => [p.id, p.name]));
  const all = data?.tasks ?? [];
  const tasks = all.filter((t) => view === "today" ? t.dueDate === todayIso() : view === "late" ? !!t.dueDate && t.dueDate < todayIso() : true);
  return (
    <div className="card">
      <div className="page__header" style={{ marginBottom: 8 }}>
        <div className="section-title">Tâches{ov ? ` · ${ov.open} à faire` : ""}</div>
        <div className="seg seg--scroll" role="group" aria-label="Vue">
          {([["open", "À faire"], ["today", `Aujourd’hui${ov?.today ? ` (${ov.today})` : ""}`], ["late", `En retard${ov?.overdue ? ` (${ov.overdue})` : ""}`], ["done", "Terminées"]] as const).map(([id, l]) => <button key={id} aria-pressed={view === id} onClick={() => setView(id)}>{l}</button>)}
        </div>
      </div>
      {canWrite && (
        <form style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }} onSubmit={(e) => {
          e.preventDefault();
          m.createTask.mutate({ title: f.title, dueDate: f.dueDate || null, recurrence: f.recurrence as OrgTask["recurrence"], priority: Number(f.priority), projectId: f.projectId || null }, { onSuccess: () => setF({ ...f, title: "" }), onError: fail });
        }}>
          <label className="field" style={{ flex: 1, minWidth: 180 }}>Nouvelle tâche<input required maxLength={200} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></label>
          <label className="field">Échéance<input type="date" value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} /></label>
          <label className="field">Répétition<select value={f.recurrence} onChange={(e) => setF({ ...f, recurrence: e.target.value })}>{Object.entries(REC).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label className="field">Priorité<select value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })}>{PRIO.map((p, i) => <option key={p} value={i}>{p}</option>)}</select></label>
          {(pr?.projects ?? []).length > 0 && <label className="field">Projet<select value={f.projectId} onChange={(e) => setF({ ...f, projectId: e.target.value })}><option value="">—</option>{pr!.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
          <button className="btn btn--sm btn--primary" type="submit" style={{ alignSelf: "end" }} disabled={f.recurrence !== "none" && !f.dueDate} title={f.recurrence !== "none" && !f.dueDate ? "Une tâche répétée a besoin d’une échéance" : undefined}>Ajouter</button>
        </form>
      )}
      {tasks.length === 0 ? <EmptyState title={view === "done" ? "Aucune tâche terminée" : "Rien à faire ici"} description={view === "open" ? "Ajoutez une tâche ci-dessus." : undefined} /> : (
        <div className="row-list">{tasks.map((t) => <TaskRow key={t.id} spaceId={spaceId} t={t} canWrite={canWrite} projects={projects} />)}</div>
      )}
    </div>
  );
}

function Projects({ spaceId, canWrite }: { spaceId: string; canWrite: boolean }) {
  const { data } = useOrgProjects(spaceId);
  const m = useOrgMutations(spaceId);
  const { push } = useToast();
  const fail = (e: unknown) => push("error", e instanceof Error ? e.message : "Action impossible");
  const [f, setF] = useState({ name: "", dueDate: "", budget: "" });
  const [ms, setMs] = useState<Record<string, string>>({});
  return (
    <>
      {(data?.projects ?? []).length === 0 && <div className="card"><EmptyState title="Aucun projet" description="Ex. travaux, déménagement, voyage : regroupez tâches, jalons et budget." /></div>}
      <div className="grid grid--two">
        {data?.projects.map((p) => (
          <div className="card" key={p.id} style={{ display: "grid", gap: 8 }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><strong>{p.name}</strong><span className="mono">{p.pct} %</span></div>
            <div role="progressbar" aria-valuenow={p.pct} aria-valuemin={0} aria-valuemax={100} aria-label={`Avancement de ${p.name}`} style={{ height: 8, background: "var(--color-border)", borderRadius: 4, overflow: "hidden" }}><div style={{ width: `${p.pct}%`, height: "100%", background: "var(--accent)" }} /></div>
            <div className="text-tertiary" style={{ fontSize: 12 }}>{p.tasksDone}/{p.tasks} tâches · {p.milestonesDone}/{p.milestones} jalons{p.dueDate ? ` · pour le ${formatDay(p.dueDate)}` : ""}{p.budgetCents ? ` · budget ${formatEuro(p.budgetCents)}` : ""}</div>
            <div className="row-list">
              {p.milestoneList.map((x) => (
                <label className="row" key={x.id} style={{ gap: 10 }}>
                  <input type="checkbox" checked={!!x.doneAt} disabled={!canWrite} onChange={(e) => m.setMilestone.mutate({ id: x.id, done: e.target.checked }, { onError: fail })} aria-label={`${x.title} atteint`} />
                  <span className="row__primary" style={{ textDecoration: x.doneAt ? "line-through" : undefined }}>{x.title}</span>
                  {x.dueDate && <span className="mono" style={{ fontSize: 12 }}>{formatDay(x.dueDate)}</span>}
                </label>
              ))}
            </div>
            {canWrite && (
              <form style={{ display: "flex", gap: 8 }} onSubmit={(e) => { e.preventDefault(); m.addMilestone.mutate({ projectId: p.id, title: ms[p.id] }, { onSuccess: () => setMs({ ...ms, [p.id]: "" }), onError: fail }); }}>
                <input aria-label={`Nouveau jalon pour ${p.name}`} placeholder="Nouveau jalon…" required value={ms[p.id] ?? ""} onChange={(e) => setMs({ ...ms, [p.id]: e.target.value })} style={{ flex: 1 }} />
                <button className="btn btn--sm btn--ghost" type="submit">Ajouter</button>
                <button className="btn btn--sm btn--ghost" type="button" onClick={() => m.deleteProject.mutate(p.id, { onError: fail })}>Supprimer</button>
              </form>
            )}
          </div>
        ))}
      </div>
      {canWrite && (
        <div className="card">
          <form style={{ display: "flex", gap: 8, flexWrap: "wrap" }} onSubmit={(e) => {
            e.preventDefault();
            const b = f.budget ? parseEuro(f.budget) : null;
            if (f.budget && b === null) return fail(new Error("Budget invalide"));
            m.createProject.mutate({ name: f.name, dueDate: f.dueDate || null, budgetCents: b }, { onSuccess: () => setF({ name: "", dueDate: "", budget: "" }), onError: fail });
          }}>
            <label className="field" style={{ flex: 1, minWidth: 180 }}>Nouveau projet<input required maxLength={120} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
            <label className="field">Échéance<input type="date" value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} /></label>
            <label className="field" style={{ width: 120 }}>Budget (€)<input inputMode="decimal" value={f.budget} onChange={(e) => setF({ ...f, budget: e.target.value })} /></label>
            <button className="btn btn--sm btn--primary" type="submit" style={{ alignSelf: "end" }}>Créer</button>
          </form>
        </div>
      )}
    </>
  );
}

export function Organization() {
  const { data, isLoading } = useOrgSpaces();
  const spaces = data?.spaces ?? [];
  const [spaceId, setSpaceId] = useState<string | undefined>();
  const [tab, setTab] = useState<"tasks" | "projects">("tasks");
  const space = spaces.find((s) => s.spaceId === spaceId) ?? spaces.find((s) => s.kind === "common") ?? spaces[0];
  return (
    <div className="page">
      <div className="page__header">
        <div><div className="page__title">Organisation</div><div className="page__subtitle">Tâches, échéances et projets du foyer</div></div>
        {spaces.length > 0 && (
          <label className="field">Espace
            <select value={space?.spaceId} onChange={(e) => setSpaceId(e.target.value)}>{spaces.map((s) => <option key={s.spaceId} value={s.spaceId}>{s.kind === "private" ? "Personnel" : "Commun"} · {s.household}</option>)}</select>
          </label>
        )}
      </div>
      {!isLoading && !space && <div className="card"><EmptyState title="Module Organisation non disponible" description="Le responsable du foyer doit l’activer et vous donner accès." /><p style={{ textAlign: "center" }}><Link to="/foyer">Ouvrir le foyer</Link></p></div>}
      {space && (
        <>
          <div className="seg seg--scroll" role="tablist" aria-label="Sections">
            {([["tasks", "Tâches"], ["projects", "Projets"]] as const).map(([id, l]) => <button key={id} role="tab" aria-pressed={tab === id} onClick={() => setTab(id)}>{l}</button>)}
          </div>
          {!space.canWrite && <div className="text-tertiary" style={{ fontSize: 12 }}>Lecture seule dans cet espace.</div>}
          {tab === "tasks" ? <Tasks key={space.spaceId} spaceId={space.spaceId} canWrite={space.canWrite} /> : <Projects key={space.spaceId} spaceId={space.spaceId} canWrite={space.canWrite} />}
        </>
      )}
    </div>
  );
}
