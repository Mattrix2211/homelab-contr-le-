// B3-05e lot 5 — declared state periods (voluntary stop, resume grace) kept next to the node, and the configurable resume rule.
import { db } from "../db/client.js";
import { getSetting } from "./permissions.js";
import type { Interval } from "./availabilityCore.js";
import { scheduledOffIntervals } from "./schedules.js";

export const RESUME_KEY = "supervision.resume_grace_minutes";
/** minutes during which a resource that has just been powered on again is not reported (services, probes and metrics need time to come back); 0 = immediate supervision */
export function resumeGraceMinutes(): number { const n = Number(getSetting(RESUME_KEY, "")); return getSetting(RESUME_KEY, "") !== "" && Number.isFinite(n) && n >= 0 && n <= 1440 ? Math.floor(n) : 10; }

const iso = (ms: number) => new Date(ms).toISOString();
export function openStop(nodeId: string, reason = "", at = Date.now()) {
  if (db.prepare("SELECT 1 FROM node_state_periods WHERE node_id = ? AND kind = 'stopped' AND ended_at IS NULL").get(nodeId)) return;
  db.prepare("INSERT INTO node_state_periods (node_id, kind, started_at, reason) VALUES (?, 'stopped', ?, ?)").run(nodeId, iso(at), reason);
}
/** closes the open stop and, when a resume rule applies, opens the grace period; returns the end of that grace (ms) or null */
export function closeStop(nodeId: string, at = Date.now()): number | null {
  const r = db.prepare("UPDATE node_state_periods SET ended_at = ? WHERE node_id = ? AND kind = 'stopped' AND ended_at IS NULL").run(iso(at), nodeId);
  const g = resumeGraceMinutes(); if (!r.changes || g <= 0) return null;
  const end = at + g * 60_000;
  db.prepare("INSERT INTO node_state_periods (node_id, kind, started_at, ended_at, reason) VALUES (?, 'resume', ?, ?, 'Reprise de supervision après arrêt volontaire')").run(nodeId, iso(at), iso(end));
  return end;
}
/** declared stops and resume grace + (optional) recurring schedules over the last `lookbackDays` */
export function periodsFor(nodeId: string, now = Date.now(), lookbackDays = 400): Interval[] {
  const declared = (db.prepare("SELECT started_at, ended_at FROM node_state_periods WHERE node_id = ?").all(nodeId) as { started_at: string; ended_at: string | null }[])
    .map((p) => ({ from: Date.parse(p.started_at), to: p.ended_at ? Date.parse(p.ended_at) : now }));
  return [...declared, ...scheduledOffIntervals(nodeId, now - lookbackDays * 86_400_000, now)];
}
export function periodsList(nodeId: string) { return db.prepare("SELECT kind, started_at AS startedAt, ended_at AS endedAt, reason FROM node_state_periods WHERE node_id = ? ORDER BY started_at DESC LIMIT 50").all(nodeId); }
