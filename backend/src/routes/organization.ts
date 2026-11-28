import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { db } from "../db/client.js";
import { auditRepo } from "../db/repo.js";
import { canAccessSpace, householdsOf, spacesVisibleTo, memberLevel } from "../engines/households.js";
import { completeTask, createTask, overview, projectProgress, validAssignee, type TaskRow } from "../engines/organization.js";

export const organizationRouter = Router();

organizationRouter.get("/spaces", (req, res) => {
  const uid = req.auth!.user.id;
  const out: { spaceId: string; householdId: string; household: string; kind: string; canWrite: boolean }[] = [];
  for (const h of householdsOf(uid)) for (const s of spacesVisibleTo(uid, h.id)) {
    if (!canAccessSpace(uid, s.id, "organization", "read")) continue;
    out.push({ spaceId: s.id, householdId: h.id, household: h.name, kind: s.kind, canWrite: canAccessSpace(uid, s.id, "organization", "write") && (s.kind === "private" || memberLevel(h.id, uid, "organization") === "write") });
  }
  res.json({ spaces: out });
});

function guard(need: "read" | "write") {
  return (req: Request, res: Response, next: NextFunction) => {
    const uid = req.auth!.user.id;
    const readable = canAccessSpace(uid, req.params.spaceId, "organization", "read");
    if (!readable) return res.status(404).json({ error: "not_found" });
    if (need === "write" && !canAccessSpace(uid, req.params.spaceId, "organization", "write")) return res.status(403).json({ error: "read_only" });
    next();
  };
}
const audit = (req: Request, action: string, params?: Record<string, unknown>) =>
  auditRepo.record({ userId: req.auth!.user.id, userDisplayName: req.auth!.user.display_name, action, target: req.params.spaceId, params, result: "success" });
const iso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const S = "/:spaceId";

const taskView = (t: TaskRow) => ({ id: t.id, projectId: t.project_id, title: t.title, notes: t.notes, dueDate: t.due_date, priority: t.priority, recurrence: t.recurrence, remindDays: t.remind_days, assigneeId: t.assignee_user_id, doneAt: t.done_at });
function projectInSpace(spaceId: string, projectId: string | null | undefined) {
  return !projectId || !!db.prepare("SELECT 1 FROM org_projects WHERE id = ? AND space_id = ?").get(projectId, spaceId);
}

organizationRouter.get(`${S}/overview`, guard("read"), (req, res) => { res.json(overview(req.params.spaceId)); });

organizationRouter.get(`${S}/tasks`, guard("read"), (req, res) => {
  const p = z.object({ status: z.enum(["open", "done", "all"]).default("open"), projectId: z.string().max(64).optional() }).safeParse(req.query);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  let sql = "SELECT * FROM org_tasks WHERE space_id = ?";
  const args: unknown[] = [req.params.spaceId];
  if (p.data.status === "open") sql += " AND done_at IS NULL"; else if (p.data.status === "done") sql += " AND done_at IS NOT NULL";
  if (p.data.projectId) { sql += " AND project_id = ?"; args.push(p.data.projectId); }
  sql += " ORDER BY (due_date IS NULL), due_date, priority DESC, created_at LIMIT 500";
  res.json({ tasks: (db.prepare(sql).all(...args) as TaskRow[]).map(taskView) });
});

const taskBody = z.object({
  title: z.string().min(1).max(200), notes: z.string().max(2000).optional(), dueDate: iso.nullable().optional(), priority: z.number().int().min(0).max(2).optional(),
  recurrence: z.enum(["none", "daily", "weekly", "monthly", "yearly"]).optional(), remindDays: z.number().int().min(0).max(60).optional(),
  projectId: z.string().max(64).nullable().optional(), assigneeId: z.string().max(64).nullable().optional(),
});
organizationRouter.post(`${S}/tasks`, guard("write"), (req, res) => {
  const p = taskBody.safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  if (!validAssignee(req.params.spaceId, p.data.assigneeId ?? null)) return res.status(400).json({ error: "invalid_assignee" });
  if (!projectInSpace(req.params.spaceId, p.data.projectId)) return res.status(400).json({ error: "invalid_project" });
  if (p.data.recurrence && p.data.recurrence !== "none" && !p.data.dueDate) return res.status(400).json({ error: "recurrence_needs_due_date" });
  const id = createTask(req.params.spaceId, req.auth!.user.id, p.data);
  audit(req, "org.task.create");
  res.status(201).json({ id });
});

organizationRouter.patch(`${S}/tasks/:id`, guard("write"), (req, res) => {
  const p = taskBody.partial().refine((v) => Object.keys(v).length > 0).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  if (p.data.assigneeId !== undefined && !validAssignee(req.params.spaceId, p.data.assigneeId)) return res.status(400).json({ error: "invalid_assignee" });
  if (!projectInSpace(req.params.spaceId, p.data.projectId)) return res.status(400).json({ error: "invalid_project" });
  const cols: Record<string, string> = { title: "title", notes: "notes", dueDate: "due_date", priority: "priority", recurrence: "recurrence", remindDays: "remind_days", projectId: "project_id", assigneeId: "assignee_user_id" };
  const sets = Object.keys(p.data).map((k) => `${cols[k]} = ?`);
  const r = db.prepare(`UPDATE org_tasks SET ${sets.join(", ")} WHERE id = ? AND space_id = ?`).run(...Object.values(p.data), req.params.id, req.params.spaceId);
  if (r.changes === 0) return res.status(404).json({ error: "not_found" });
  res.json({ ok: true });
});

organizationRouter.post(`${S}/tasks/:id/complete`, guard("write"), (req, res) => {
  try {
    const r = completeTask(req.params.spaceId, req.params.id, typeof req.body?.dueDate === "string" || req.body?.dueDate === null ? req.body.dueDate : undefined);
    if (!r.noop) audit(req, "org.task.complete");
    res.json(r);
  } catch { res.status(404).json({ error: "not_found" }); }
});
organizationRouter.post(`${S}/tasks/:id/reopen`, guard("write"), (req, res) => {
  const r = db.prepare("UPDATE org_tasks SET done_at = NULL WHERE id = ? AND space_id = ?").run(req.params.id, req.params.spaceId);
  res.status(r.changes ? 200 : 404).json(r.changes ? { ok: true } : { error: "not_found" });
});
organizationRouter.delete(`${S}/tasks/:id`, guard("write"), (req, res) => {
  const r = db.prepare("DELETE FROM org_tasks WHERE id = ? AND space_id = ?").run(req.params.id, req.params.spaceId);
  if (!r.changes) return res.status(404).json({ error: "not_found" });
  audit(req, "org.task.delete");
  res.json({ ok: true });
});

// ---------- projects & milestones ----------
organizationRouter.get(`${S}/projects`, guard("read"), (req, res) => {
  const rows = db.prepare("SELECT * FROM org_projects WHERE space_id = ? AND status != 'archived' ORDER BY status, due_date IS NULL, due_date, created_at").all(req.params.spaceId) as any[];
  res.json({
    projects: rows.map((r) => ({
      id: r.id, name: r.name, status: r.status, dueDate: r.due_date, budgetCents: r.budget_cents, notes: r.notes, ...projectProgress(r.id),
      milestoneList: (db.prepare("SELECT id, title, due_date AS dueDate, done_at AS doneAt FROM org_milestones WHERE project_id = ? ORDER BY due_date IS NULL, due_date").all(r.id)),
    })),
  });
});
const projectBody = z.object({ name: z.string().min(1).max(120), dueDate: iso.nullable().optional(), budgetCents: z.number().int().min(0).max(1e12).nullable().optional(), notes: z.string().max(2000).optional(), status: z.enum(["active", "done", "archived"]).optional() });
organizationRouter.post(`${S}/projects`, guard("write"), (req, res) => {
  const p = projectBody.safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  const id = randomUUID();
  db.prepare("INSERT INTO org_projects (id, space_id, name, due_date, budget_cents, notes) VALUES (?, ?, ?, ?, ?, ?)").run(id, req.params.spaceId, p.data.name, p.data.dueDate ?? null, p.data.budgetCents ?? null, p.data.notes ?? "");
  audit(req, "org.project.create");
  res.status(201).json({ id });
});
organizationRouter.patch(`${S}/projects/:id`, guard("write"), (req, res) => {
  const p = projectBody.partial().refine((v) => Object.keys(v).length > 0).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  const cols: Record<string, string> = { name: "name", dueDate: "due_date", budgetCents: "budget_cents", notes: "notes", status: "status" };
  const r = db.prepare(`UPDATE org_projects SET ${Object.keys(p.data).map((k) => `${cols[k]} = ?`).join(", ")} WHERE id = ? AND space_id = ?`).run(...Object.values(p.data), req.params.id, req.params.spaceId);
  res.status(r.changes ? 200 : 404).json(r.changes ? { ok: true } : { error: "not_found" });
});
organizationRouter.delete(`${S}/projects/:id`, guard("write"), (req, res) => {
  const r = db.prepare("DELETE FROM org_projects WHERE id = ? AND space_id = ?").run(req.params.id, req.params.spaceId);
  if (!r.changes) return res.status(404).json({ error: "not_found" });
  audit(req, "org.project.delete");
  res.json({ ok: true });
});
organizationRouter.post(`${S}/projects/:id/milestones`, guard("write"), (req, res) => {
  const p = z.object({ title: z.string().min(1).max(160), dueDate: iso.nullable().optional() }).safeParse(req.body);
  if (!p.success || !projectInSpace(req.params.spaceId, req.params.id)) return res.status(p.success ? 404 : 400).json({ error: p.success ? "not_found" : "invalid_input" });
  const id = randomUUID();
  db.prepare("INSERT INTO org_milestones (id, project_id, title, due_date) VALUES (?, ?, ?, ?)").run(id, req.params.id, p.data.title, p.data.dueDate ?? null);
  res.status(201).json({ id });
});
organizationRouter.put(`${S}/milestones/:id`, guard("write"), (req, res) => {
  const p = z.object({ done: z.boolean() }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  const r = db.prepare(`UPDATE org_milestones SET done_at = ${p.data.done ? "COALESCE(done_at, datetime('now'))" : "NULL"} WHERE id = ? AND project_id IN (SELECT id FROM org_projects WHERE space_id = ?)`).run(req.params.id, req.params.spaceId);
  res.status(r.changes ? 200 : 404).json(r.changes ? { ok: true } : { error: "not_found" });
});
organizationRouter.delete(`${S}/milestones/:id`, guard("write"), (req, res) => {
  const r = db.prepare("DELETE FROM org_milestones WHERE id = ? AND project_id IN (SELECT id FROM org_projects WHERE space_id = ?)").run(req.params.id, req.params.spaceId);
  res.status(r.changes ? 200 : 404).json(r.changes ? { ok: true } : { error: "not_found" });
});
