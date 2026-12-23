// V4.1 — recurring schedules per resource (optional). Persistence, history and the three consumers: "is it expected off now" (alerts), excluded intervals (availability), preview.
import { db } from "../db/client.js";
import { expectedOff, isOffAt, validTime, validTz, windows, type Schedule } from "./scheduleCore.js";
import { resumeGraceMinutes } from "./statePeriods.js";
import type { Interval } from "./availabilityCore.js";

interface Row { id: number; node_id: string; label: string; mode: "off" | "on"; kind: "weekly" | "once"; days: string; start_time: string | null; end_time: string | null; tz: string; once_from: string | null; once_to: string | null; grace_minutes: number | null; enabled: number; suspended_until: string | null; created_by: string; created_at: string; updated_at: string }
const toSchedule = (r: Row): Schedule => ({ id: r.id, nodeId: r.node_id, label: r.label, mode: r.mode, kind: r.kind, days: r.days ? r.days.split(",").map(Number).filter((n) => n >= 1 && n <= 7) : [], start: r.start_time, end: r.end_time, tz: r.tz, onceFrom: r.once_from, onceTo: r.once_to, graceMinutes: r.grace_minutes, enabled: r.enabled === 1, suspendedUntil: r.suspended_until });
export const schedulesOf = (nodeId: string): Schedule[] => (db.prepare("SELECT * FROM node_schedules WHERE node_id = ? ORDER BY id").all(nodeId) as Row[]).map(toSchedule);
export const getSchedule = (id: number): Schedule | null => { const r = db.prepare("SELECT * FROM node_schedules WHERE id = ?").get(id) as Row | undefined; return r ? toSchedule(r) : null; };

export interface ScheduleInput { label?: string; mode: "off" | "on"; kind: "weekly" | "once"; days?: number[]; start?: string | null; end?: string | null; tz?: string; onceFrom?: string | null; onceTo?: string | null; graceMinutes?: number | null }
/** null = valid, otherwise a stable error code */
export function validateSchedule(i: ScheduleInput): string | null {
  if (i.kind === "weekly") {
    if (!i.days?.length || i.days.some((d) => !Number.isInteger(d) || d < 1 || d > 7)) return "days_required";
    if (!validTime(i.start ?? null) || !validTime(i.end ?? null)) return "time_invalid";
    if (i.start === i.end) return "empty_window";
    if (!validTz(i.tz ?? "Europe/Paris")) return "timezone_invalid";
  } else {
    const f = Date.parse(i.onceFrom ?? ""), t = Date.parse(i.onceTo ?? ""); if (!Number.isFinite(f) || !Number.isFinite(t)) return "period_invalid"; if (t <= f) return "period_order";
  }
  if (i.graceMinutes != null && (!Number.isInteger(i.graceMinutes) || i.graceMinutes < 0 || i.graceMinutes > 1440)) return "grace_invalid";
  return null;
}
const log = (scheduleId: number | null, nodeId: string, actor: string, action: string, detail = "") => db.prepare("INSERT INTO node_schedule_log (schedule_id, node_id, actor, action, detail) VALUES (?, ?, ?, ?, ?)").run(scheduleId, nodeId, actor, action, detail);
export const describe = (s: Schedule | ScheduleInput): string => s.kind === "once" ? `${s.mode === "on" ? "Fonctionnement exceptionnel" : "Arrêt exceptionnel"} du ${(s as any).onceFrom} au ${(s as any).onceTo}` : `${s.mode === "on" ? "Fonctionne" : "Arrêt"} ${(s.days ?? []).join(",")} de ${s.start} à ${s.end} (${s.tz ?? "Europe/Paris"})`;

export function createSchedule(nodeId: string, i: ScheduleInput, actor: string): number {
  const id = Number(db.prepare("INSERT INTO node_schedules (node_id, label, mode, kind, days, start_time, end_time, tz, once_from, once_to, grace_minutes, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .run(nodeId, (i.label ?? "").trim().slice(0, 80), i.mode, i.kind, i.kind === "weekly" ? [...new Set(i.days)].sort().join(",") : "", i.kind === "weekly" ? i.start : null, i.kind === "weekly" ? i.end : null, i.tz ?? "Europe/Paris", i.kind === "once" ? new Date(i.onceFrom!).toISOString() : null, i.kind === "once" ? new Date(i.onceTo!).toISOString() : null, i.graceMinutes ?? null, actor).lastInsertRowid);
  log(id, nodeId, actor, "created", describe(i)); return id;
}
export function patchSchedule(id: number, p: { enabled?: boolean; suspendedUntil?: string | null; label?: string; graceMinutes?: number | null }, actor: string): boolean {
  const cur = getSchedule(id); if (!cur) return false;
  if (p.enabled !== undefined) { db.prepare("UPDATE node_schedules SET enabled = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(p.enabled ? 1 : 0, id); log(id, cur.nodeId, actor, p.enabled ? "enabled" : "disabled"); }
  if (p.suspendedUntil !== undefined) { db.prepare("UPDATE node_schedules SET suspended_until = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(p.suspendedUntil, id); log(id, cur.nodeId, actor, p.suspendedUntil ? "suspended" : "resumed", p.suspendedUntil ?? ""); }
  if (p.label !== undefined) { db.prepare("UPDATE node_schedules SET label = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(p.label.trim().slice(0, 80), id); log(id, cur.nodeId, actor, "updated", "libellé"); }
  if (p.graceMinutes !== undefined) { db.prepare("UPDATE node_schedules SET grace_minutes = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(p.graceMinutes, id); log(id, cur.nodeId, actor, "updated", `délai de reprise ${p.graceMinutes ?? "règle globale"}`); }
  return true;
}
export function deleteSchedule(id: number, actor: string): boolean { const cur = getSchedule(id); if (!cur) return false; db.prepare("DELETE FROM node_schedules WHERE id = ?").run(id); log(id, cur.nodeId, actor, "deleted", describe(cur)); return true; }
export const scheduleLog = (nodeId: string) => db.prepare("SELECT at, actor, action, detail, schedule_id AS scheduleId FROM node_schedule_log WHERE node_id = ? ORDER BY at DESC, id DESC LIMIT 40").all(nodeId);

/** consumer 1 — alerts: is this resource expected off (or resuming) right now? Cheap: one indexed read, nothing else when there is no schedule. */
export function scheduledOffNow(nodeId: string, now = Date.now()): boolean { const l = schedulesOf(nodeId); return l.length > 0 && isOffAt(l, now, resumeGraceMinutes()); }
/** consumer 2 — availability: the same intervals, over any range */
export function scheduledOffIntervals(nodeId: string, from: number, to: number): Interval[] { const l = schedulesOf(nodeId); return l.length ? expectedOff(l, from, to, resumeGraceMinutes()) : []; }
/** consumer 3 — display: what applies now, the next and the last windows */
export function scheduleOverview(nodeId: string, now = Date.now()) {
  const list = schedulesOf(nodeId); const g = resumeGraceMinutes();
  const off = expectedOff(list, now - 7 * 86_400_000, now + 14 * 86_400_000, g);
  const current = off.find((i) => now >= i.from && now < i.to) ?? null;
  return { schedules: list, offNow: !!current, offUntil: current ? new Date(current.to).toISOString() : null, next: off.filter((i) => i.from > now).slice(0, 5).map((i) => ({ from: new Date(i.from).toISOString(), to: new Date(i.to).toISOString() })), recent: off.filter((i) => i.to <= now).slice(-5).map((i) => ({ from: new Date(i.from).toISOString(), to: new Date(i.to).toISOString() })), graceMinutes: g };
}
export { windows };
