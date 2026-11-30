import { useState } from "react";
import { mdiPlus } from "@mdi/js";
import { useSpacesInActiveHousehold } from "../lib/activeHousehold";
import { SpaceSelect } from "../components/SpaceSelect";
import { useOrgMutations, useOrgOverview, useOrgProjects, useOrgSpaces, useOrgTasks, type OrgTask } from "../api/hooks";
import { ConfirmModal } from "../components/ConfirmModal";
import { formatDay, formatEuro, parseEuro } from "../lib/money";
import { useToast } from "../store/toast";
import { Card, DateQuick, Field, FormDialog, Icon, Kpi, KpiGrid, MenuButton, PageHeader, ProgressBar, Segmented } from "../ds";

const todayIso = () => new Date().toISOString().slice(0, 10);
const REC: Record<string, string> = { none: "Une fois", daily: "Chaque jour", weekly: "Chaque semaine", monthly: "Chaque mois", yearly: "Chaque année" };

function dueInfo(t: OrgTask): { tone?: "crit" | "warn"; label: string } | null {
  if (!t.dueDate) return null;
  if (t.doneAt) return { label: formatDay(t.dueDate) };
  return t.dueDate < todayIso() ? { tone: "crit", label: `En retard · ${formatDay(t.dueDate)}` } : t.dueDate === todayIso() ? { tone: "warn", label: "Aujourd’hui" } : { label: formatDay(t.dueDate) };
}

function TaskRow({ spaceId, t, canWrite, projects }: { spaceId: string; t: OrgTask; canWrite: boolean; projects: Map<string, string> }) {
  const m = useOrgMutations(spaceId);
  const { push } = useToast();
  const [confirm, setConfirm] = useState(false);
  const fail = (e: unknown) => push("error", e instanceof Error ? e.message : "Action impossible");
  const due = dueInfo(t);
  const meta = [t.recurrence !== "none" ? REC[t.recurrence] : "", t.projectId ? projects.get(t.projectId) ?? "" : ""].filter(Boolean).join(" · ");
  return (
    <div className={`ds-item ds-item--task${t.doneAt ? " is-done" : ""}`}>
      <input type="checkbox" className="ds-check" checked={!!t.doneAt} disabled={!canWrite} aria-label={`${t.title} fait`}
        onChange={(e) => e.target.checked ? m.complete.mutate({ id: t.id, dueDate: t.dueDate }, { onSuccess: (r) => r.nextDue && push("success", `Prochaine occurrence : ${formatDay(r.nextDue)}`), onError: fail }) : m.reopen.mutate(t.id, { onError: fail })} />
      <div className="ds-item__main"><span className="ds-item__title">{t.title}</span>{meta && <span className="ds-item__meta">{meta}</span>}</div>
      <span style={{ display: "flex", gap: 6, alignItems: "center" }}>
        {t.priority === 2 && <span className="ds-pill tone-warn">Prioritaire</span>}
        {due && <span className={`ds-pill${due.tone ? ` tone-${due.tone}` : ""}`}>{due.label}</span>}
      </span>
      {canWrite ? <MenuButton label={`Actions pour ${t.title}`} items={[{ label: "Supprimer", danger: true, onSelect: () => setConfirm(true) }]} /> : <span />}
      {confirm && <ConfirmModal title="Supprimer cette tâche ?" body={t.title} confirmLabel="Supprimer" critical onCancel={() => setConfirm(false)} onConfirm={() => m.deleteTask.mutate(t.id, { onSuccess: () => setConfirm(false), onError: fail })} />}
    </div>
  );
}

function NewTaskDialog({ spaceId, projects, onClose }: { spaceId: string; projects: { id: string; name: string }[]; onClose: () => void }) {
  const m = useOrgMutations(spaceId); const { push } = useToast();
  const [f, setF] = useState({ title: "", dueDate: "", recurrence: "none", priority: "1", projectId: "" });
  const needsDate = f.recurrence !== "none" && !f.dueDate;
  return (
    <FormDialog title="Nouvelle tâche" submitLabel="Ajouter" onClose={onClose} disabled={!f.title.trim() || needsDate}
      onSubmit={() => m.createTask.mutateAsync({ title: f.title.trim(), dueDate: f.dueDate || null, recurrence: f.recurrence as OrgTask["recurrence"], priority: Number(f.priority), projectId: f.projectId || null }).then(onClose, (e) => push("error", e instanceof Error ? e.message : "Création impossible"))}>
      <Field label="Titre"><input required maxLength={200} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Que faut-il faire ?" /></Field>
      <Field label="Échéance" group><DateQuick label="Échéance" value={f.dueDate} onChange={(v) => setF({ ...f, dueDate: v })} /></Field>
      <Field label="Répétition" hint={needsDate ? "Une tâche récurrente a besoin d’une échéance de départ." : undefined} group>
        <Segmented label="Répétition" value={f.recurrence} onChange={(v) => setF({ ...f, recurrence: v })} options={Object.entries(REC).map(([value, label]) => ({ value, label }))} />
      </Field>
      <Field label="Priorité" group><Segmented label="Priorité" value={f.priority} onChange={(v) => setF({ ...f, priority: v })} options={[{ value: "0", label: "Basse" }, { value: "1", label: "Normale" }, { value: "2", label: "Haute" }]} /></Field>
      {projects.length > 0 && <Field label="Projet"><select value={f.projectId} onChange={(e) => setF({ ...f, projectId: e.target.value })}><option value="">Aucun</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>}
    </FormDialog>
  );
}

function Tasks({ spaceId, canWrite }: { spaceId: string; canWrite: boolean }) {
  const [view, setView] = useState<"open" | "today" | "late" | "done">("open");
  const [adding, setAdding] = useState(false);
  const { data } = useOrgTasks(spaceId, view === "done" ? "done" : "open");
  const { data: ov } = useOrgOverview(spaceId);
  const { data: pr } = useOrgProjects(spaceId);
  const projects = new Map((pr?.projects ?? []).map((p) => [p.id, p.name]));
  const all = data?.tasks ?? [];
  const tasks = all.filter((t) => view === "today" ? t.dueDate === todayIso() : view === "late" ? !!t.dueDate && t.dueDate < todayIso() : true);
  return (
    <>
      {ov && (
        <Card><KpiGrid cols={3}>
          <Kpi label="À faire" value={ov.open} />
          <Kpi label="Aujourd’hui" value={ov.today} tone={ov.today ? "warn" : "muted"} />
          <Kpi label="En retard" value={ov.overdue} tone={ov.overdue ? "crit" : "muted"} />
        </KpiGrid></Card>
      )}
      <Card heading={<Segmented mode="tabs" label="Vue" value={view} onChange={setView} size="sm" options={[{ value: "open", label: "À faire" }, { value: "today", label: "Aujourd’hui", count: ov?.today }, { value: "late", label: "En retard", count: ov?.overdue }, { value: "done", label: "Terminées" }]} />}
        actions={canWrite && <button className="btn btn--primary btn--sm" onClick={() => setAdding(true)}><Icon path={mdiPlus} size={16} /> Nouvelle tâche</button>}>
        {tasks.length === 0 ? (
          <div className="ds-empty"><strong>{view === "done" ? "Aucune tâche terminée" : "Rien à faire ici"}</strong>{view === "open" && canWrite && <button className="btn btn--sm" onClick={() => setAdding(true)}>Ajouter une tâche</button>}</div>
        ) : <div className="ds-list">{tasks.map((t) => <TaskRow key={t.id} spaceId={spaceId} t={t} canWrite={canWrite} projects={projects} />)}</div>}
      </Card>
      {adding && <NewTaskDialog spaceId={spaceId} projects={pr?.projects ?? []} onClose={() => setAdding(false)} />}
    </>
  );
}

function NewProjectDialog({ spaceId, onClose }: { spaceId: string; onClose: () => void }) {
  const m = useOrgMutations(spaceId); const { push } = useToast();
  const [f, setF] = useState({ name: "", dueDate: "", budget: "" });
  return (
    <FormDialog title="Nouveau projet" submitLabel="Créer" onClose={onClose} disabled={!f.name.trim()}
      onSubmit={async () => {
        const b = f.budget ? parseEuro(f.budget) : null;
        if (f.budget && b === null) return push("error", "Budget invalide");
        await m.createProject.mutateAsync({ name: f.name.trim(), dueDate: f.dueDate || null, budgetCents: b }).then(onClose, (e) => push("error", e instanceof Error ? e.message : "Création impossible"));
      }}>
      <Field label="Nom"><input required maxLength={120} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Travaux, voyage, déménagement…" /></Field>
      <Field label="Échéance" group><DateQuick label="Échéance du projet" value={f.dueDate} onChange={(v) => setF({ ...f, dueDate: v })} /></Field>
      <Field label="Budget (€)" hint="Facultatif"><input inputMode="decimal" value={f.budget} onChange={(e) => setF({ ...f, budget: e.target.value })} /></Field>
    </FormDialog>
  );
}

function Projects({ spaceId, canWrite }: { spaceId: string; canWrite: boolean }) {
  const { data } = useOrgProjects(spaceId);
  const m = useOrgMutations(spaceId);
  const { push } = useToast();
  const fail = (e: unknown) => push("error", e instanceof Error ? e.message : "Action impossible");
  const [adding, setAdding] = useState(false);
  const [del, setDel] = useState<{ id: string; name: string } | null>(null);
  const [ms, setMs] = useState<Record<string, string>>({});
  const list = data?.projects ?? [];
  return (
    <>
      <div style={{ display: "flex", justifyContent: "flex-end" }}>{canWrite && <button className="btn btn--primary btn--sm" onClick={() => setAdding(true)}><Icon path={mdiPlus} size={16} /> Nouveau projet</button>}</div>
      {list.length === 0 && <Card><div className="ds-empty"><strong>Aucun projet</strong><span>Regroupez tâches, jalons et budget (travaux, voyage, déménagement).</span></div></Card>}
      <div className="grid grid--two">
        {list.map((p) => (
          <Card key={p.id} title={p.name} actions={<>{<span className="num">{p.pct} %</span>}{canWrite && <MenuButton label={`Actions pour ${p.name}`} items={[{ label: "Supprimer le projet", danger: true, onSelect: () => setDel({ id: p.id, name: p.name }) }]} />}</>}>
            <div style={{ display: "grid", gap: 10 }}>
              <ProgressBar value={p.pct} label={`Avancement de ${p.name}`} tone={p.pct >= 100 ? "ok" : "accent"} />
              <div className="ds-item__meta">{p.tasksDone}/{p.tasks} tâches · {p.milestonesDone}/{p.milestones} jalons{p.dueDate ? ` · pour le ${formatDay(p.dueDate)}` : ""}{p.budgetCents != null ? ` · budget ${formatEuro(p.budgetCents)}` : ""}</div>
              <div className="ds-list">
                {p.milestoneList.map((x) => (
                  <label className={`ds-item${x.doneAt ? " is-done" : ""}`} key={x.id} style={{ gridTemplateColumns: "auto minmax(0,1fr) auto" }}>
                    <input type="checkbox" className="ds-check" checked={!!x.doneAt} disabled={!canWrite} onChange={(e) => m.setMilestone.mutate({ id: x.id, done: e.target.checked }, { onError: fail })} aria-label={`${x.title} atteint`} />
                    <span className="ds-item__title">{x.title}</span>{x.dueDate && <span className="ds-pill">{formatDay(x.dueDate)}</span>}
                  </label>
                ))}
              </div>
              {canWrite && (
                <form style={{ display: "flex", gap: 8 }} onSubmit={(e) => { e.preventDefault(); m.addMilestone.mutate({ projectId: p.id, title: ms[p.id] }, { onSuccess: () => setMs({ ...ms, [p.id]: "" }), onError: fail }); }}>
                  <input aria-label={`Nouveau jalon pour ${p.name}`} placeholder="Nouveau jalon…" required value={ms[p.id] ?? ""} onChange={(e) => setMs({ ...ms, [p.id]: e.target.value })} className="ds-inline-input" />
                  <button className="btn btn--sm btn--ghost" type="submit">Ajouter</button>
                </form>
              )}
            </div>
          </Card>
        ))}
      </div>
      {adding && <NewProjectDialog spaceId={spaceId} onClose={() => setAdding(false)} />}
      {del && <ConfirmModal title="Supprimer ce projet ?" body={`${del.name} : ses jalons seront supprimés.`} confirmLabel="Supprimer" critical onCancel={() => setDel(null)} onConfirm={() => m.deleteProject.mutate(del.id, { onSuccess: () => setDel(null), onError: fail })} />}
    </>
  );
}

export function Organization() {
  const { data, isLoading } = useOrgSpaces();
  const spaces = useSpacesInActiveHousehold(data?.spaces ?? []);
  const [spaceId, setSpaceId] = useState<string | undefined>();
  const [tab, setTab] = useState<"tasks" | "projects">("tasks");
  const space = spaces.find((s) => s.spaceId === spaceId) ?? spaces.find((s) => s.kind === "common") ?? spaces[0];
  return (
    <div className="page">
      <PageHeader title="Organisation" actions={<SpaceSelect spaces={spaces} value={space?.spaceId} onChange={setSpaceId} />} />
      {!isLoading && !space && <Card><div className="ds-empty"><strong>Module Organisation non disponible</strong><span>Le responsable du foyer doit l’activer et vous donner accès.</span></div></Card>}
      {space && (
        <>
          <div><Segmented mode="tabs" label="Sections" value={tab} onChange={setTab} options={[{ value: "tasks", label: "Tâches" }, { value: "projects", label: "Projets" }]} /></div>
          {!space.canWrite && <div role="status" className="ds-note">Lecture seule dans cet espace.</div>}
          {tab === "tasks" ? <Tasks key={space.spaceId} spaceId={space.spaceId} canWrite={space.canWrite} /> : <Projects key={space.spaceId} spaceId={space.spaceId} canWrite={space.canWrite} />}
        </>
      )}
    </div>
  );
}
