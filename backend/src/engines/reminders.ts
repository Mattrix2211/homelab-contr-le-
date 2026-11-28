// Reminders for due dates (tasks, project milestones, and any module that registers a due-date source).
// Idempotent: reminder_log has one row per (item, due date, stage, recipient), so running the loop twice — or
// restarting the server — never notifies twice. Recipients: private space -> its owner; common space -> the task
// assignee, else every member who can read the Organisation module.
import { db } from "../db/client.js";
import { getSpace } from "./households.js";
import { canAccessSpace } from "./households.js";
import { deliver, notify } from "./userNotify.js";

export interface DueItem { key: string; spaceId: string; title: string; dueDate: string; remindDays: number; assigneeId?: string | null; link: string; done?: boolean; /** module whose read access decides who is notified (default: organization) */ module?: string }
const dueSources: Array<() => DueItem[]> = [];
export function registerDueSource(fn: () => DueItem[]) { dueSources.push(fn); }

function collect(): DueItem[] {
  const items: DueItem[] = [];
  for (const t of db.prepare("SELECT id, space_id, title, due_date, remind_days, assignee_user_id FROM org_tasks WHERE done_at IS NULL AND due_date IS NOT NULL").all() as any[]) {
    items.push({ key: `task:${t.id}`, spaceId: t.space_id, title: t.title, dueDate: t.due_date, remindDays: t.remind_days, assigneeId: t.assignee_user_id, link: "/organisation" });
  }
  for (const m of db.prepare("SELECT m.id, m.title, m.due_date, p.space_id, p.name FROM org_milestones m JOIN org_projects p ON p.id = m.project_id WHERE m.done_at IS NULL AND m.due_date IS NOT NULL AND p.status = 'active'").all() as any[]) {
    items.push({ key: `milestone:${m.id}`, spaceId: m.space_id, title: `Jalon « ${m.title} » (${m.name})`, dueDate: m.due_date, remindDays: 3, link: "/organisation" });
  }
  for (const s of dueSources) items.push(...s());
  return items;
}

function recipients(it: DueItem): string[] {
  const space = getSpace(it.spaceId);
  if (!space) return [];
  if (space.kind === "private") return space.owner_user_id ? [space.owner_user_id] : [];
  if (it.assigneeId) return [it.assigneeId];
  const members = db.prepare("SELECT user_id FROM household_members WHERE household_id = ?").all(space.household_id) as { user_id: string }[];
  return members.map((m) => m.user_id).filter((u) => canAccessSpace(u, it.spaceId, it.module ?? "organization", "read"));
}

const addDays = (iso: string, n: number) => new Date(Date.parse(iso) + n * 86400000).toISOString().slice(0, 10);

export async function runReminders(today = new Date().toISOString().slice(0, 10)): Promise<{ sent: number; failed: number }> {
  let sent = 0, failed = 0;
  for (const it of collect()) {
    // stages: "soon" (remindDays before the due date, only when remindDays > 0), "today", "late"
    const stage = it.dueDate < today ? "late" : it.dueDate === today ? "today" : it.remindDays > 0 && today >= addDays(it.dueDate, -it.remindDays) ? "soon" : null;
    if (!stage) continue;
    for (const uid of recipients(it)) {
      const key = `${it.key}:${it.dueDate}:${stage}:${uid}`;
      if (db.prepare("SELECT 1 FROM reminder_log WHERE key = ?").get(key)) continue;
      db.prepare("INSERT INTO reminder_log (key) VALUES (?)").run(key); // claim first: a crash cannot cause a duplicate
      const title = stage === "late" ? `En retard : ${it.title}` : stage === "today" ? `Aujourd’hui : ${it.title}` : `Bientôt : ${it.title}`;
      const body = `Échéance le ${it.dueDate}`;
      notify(uid, { title, body, link: it.link });
      const res = await deliver(uid, title, body);
      sent++;
      failed += res.filter((r) => !r.ok).length;
    }
  }
  return { sent, failed };
}

export function startReminderLoop(): NodeJS.Timeout {
  const tick = () => runReminders().catch((e) => console.error("[reminders]", e instanceof Error ? e.message : e));
  const t = setInterval(tick, 15 * 60_000);
  t.unref();
  setTimeout(tick, 20_000).unref();
  return t;
}
