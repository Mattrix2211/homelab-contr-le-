import { randomUUID } from "node:crypto";
import { db } from "../db/client.js";
import { memberRole, getSpace } from "./households.js";

export type Recurrence = "none" | "daily" | "weekly" | "monthly" | "yearly";
export interface TaskRow {
  id: string; space_id: string; project_id: string | null; title: string; notes: string; due_date: string | null; priority: number;
  recurrence: Recurrence; remind_days: number; assignee_user_id: string | null; created_by: string | null; done_at: string | null; last_done_at: string | null;
}

export function nextDue(due: string | null, rec: Recurrence, from = new Date()): string | null {
  if (rec === "none") return null;
  const base = due ? new Date(due + "T00:00:00Z") : new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()));
  const n = new Date(base);
  const step = () => {
    if (rec === "daily") n.setUTCDate(n.getUTCDate() + 1);
    else if (rec === "weekly") n.setUTCDate(n.getUTCDate() + 7);
    else if (rec === "monthly") { const d = n.getUTCDate(); n.setUTCDate(1); n.setUTCMonth(n.getUTCMonth() + 1); n.setUTCDate(Math.min(d, new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth() + 1, 0)).getUTCDate())); }
    else n.setUTCFullYear(n.getUTCFullYear() + 1);
  };
  step();
  // a task completed late must not come back already overdue several times over
  const today = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()));
  while (n < today) step();
  return n.toISOString().slice(0, 10);
}

// The assignee must be able to see the space: a member of its household (common space) or nobody (private space).
export function validAssignee(spaceId: string, userId: string | null): boolean {
  if (!userId) return true;
  const sp = getSpace(spaceId);
  if (!sp || sp.kind === "private") return false;
  return !!memberRole(sp.household_id, userId);
}

export function createTask(spaceId: string, userId: string, i: { title: string; notes?: string; dueDate?: string | null; priority?: number; recurrence?: Recurrence; remindDays?: number; projectId?: string | null; assigneeId?: string | null }): string {
  const id = randomUUID();
  db.prepare(`INSERT INTO org_tasks (id, space_id, project_id, title, notes, due_date, priority, recurrence, remind_days, assignee_user_id, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, spaceId, i.projectId ?? null, i.title, i.notes ?? "", i.dueDate ?? null, i.priority ?? 1, i.recurrence ?? "none", i.remindDays ?? 0, i.assigneeId ?? null, userId);
  return id;
}

// Completing is idempotent: a double click on an already completed one-off task changes nothing; a recurring task
// rolls to its next due date exactly once per completion of the *current* occurrence (guarded by the due date the client saw).
export function completeTask(spaceId: string, id: string, expectedDue?: string | null): { done: boolean; nextDue: string | null; noop: boolean } {
  const t = db.prepare("SELECT * FROM org_tasks WHERE id = ? AND space_id = ?").get(id, spaceId) as TaskRow | undefined;
  if (!t) throw new Error("not_found");
  if (t.done_at) return { done: true, nextDue: null, noop: true };
  if (t.recurrence !== "none") {
    if (expectedDue !== undefined && expectedDue !== t.due_date) return { done: false, nextDue: t.due_date, noop: true }; // already rolled by a previous click
    const next = nextDue(t.due_date, t.recurrence);
    db.prepare("UPDATE org_tasks SET due_date = ?, last_done_at = datetime('now') WHERE id = ?").run(next, id);
    return { done: false, nextDue: next, noop: false };
  }
  db.prepare("UPDATE org_tasks SET done_at = datetime('now'), last_done_at = datetime('now') WHERE id = ?").run(id);
  return { done: true, nextDue: null, noop: false };
}

export function overview(spaceId: string, today = new Date().toISOString().slice(0, 10)) {
  const week = new Date(Date.parse(today) + 7 * 86400000).toISOString().slice(0, 10);
  const q = (cond: string, ...args: unknown[]) => (db.prepare(`SELECT COUNT(*) n FROM org_tasks WHERE space_id = ? AND done_at IS NULL AND ${cond}`).get(spaceId, ...args) as { n: number }).n;
  return { overdue: q("due_date < ?", today), today: q("due_date = ?", today), next7: q("due_date > ? AND due_date <= ?", today, week), open: q("1=1") };
}

export function projectProgress(projectId: string) {
  const t = db.prepare("SELECT COUNT(*) total, SUM(done_at IS NOT NULL) done FROM org_tasks WHERE project_id = ?").get(projectId) as { total: number; done: number | null };
  const m = db.prepare("SELECT COUNT(*) total, SUM(done_at IS NOT NULL) done FROM org_milestones WHERE project_id = ?").get(projectId) as { total: number; done: number | null };
  const total = t.total + m.total, done = (t.done ?? 0) + (m.done ?? 0);
  return { tasks: t.total, tasksDone: t.done ?? 0, milestones: m.total, milestonesDone: m.done ?? 0, pct: total ? Math.round((done / total) * 100) : 0 };
}
