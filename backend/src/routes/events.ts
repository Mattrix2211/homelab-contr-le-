import { Router } from "express";
import { eventsRepo, auditRepo } from "../db/repo.js";
import { getSnapshot } from "../engines/monitoring.js";
import { groupEvents, type EventRow } from "../engines/eventGroups.js";
import { neutralAlertsFor, bySeverityThenDate } from "../engines/resourceAlerts.js";

export const eventsRouter = Router();

// A negative ?limit (Number(-1) is truthy) previously slipped through
// Math.min(-1, cap) === -1, and SQLite treats a negative LIMIT as
// "unlimited" - clamping to at least 1 closes that off.
function clampLimit(raw: unknown, fallback: number, cap: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(1, Math.min(n, cap));
}

eventsRouter.get("/", (req, res) => {
  const limit = clampLimit(req.query.limit, 200, 500);
  // restricted account: nothing, unless it holds the "alerts of my granted resources" permission (neutral alerts only, never the stored text)
  if (req.auth!.user.tech_scope !== "all") return res.json({ events: neutralAlertsFor(req.auth!.user, getSnapshot(), { history: true, limit }) });
  res.json({ events: eventsRepo.list(limit) });
});

eventsRouter.get("/grouped", (req, res) => {
  // B3-05e lot 6: repeated events grouped (count, first / last occurrence, still active or not). Full technical accounts only: restricted accounts keep the neutral list.
  if (req.auth!.user.tech_scope !== "all") return res.status(403).json({ error: "insufficient_scope" });
  const limit = clampLimit(req.query.limit, 500, 2000);
  const groups = groupEvents(eventsRepo.list(limit) as EventRow[]).filter((g) => g.category === "alert" || req.query.all === "1");
  res.json({ groups, activeGroups: groups.filter((g) => g.status === "active").length, scannedEvents: limit });
});

eventsRouter.get("/alerts", (req, res) => {
  if (req.auth!.user.tech_scope !== "all") return res.json({ alerts: neutralAlertsFor(req.auth!.user, getSnapshot()) });
  res.json({ alerts: (eventsRepo.activeAlerts() as any[]).sort(bySeverityThenDate) });
});

eventsRouter.get("/audit", (req, res) => {
  if (!req.auth || req.auth.user.role !== "admin") {
    return res.status(403).json({ error: "insufficient_role" });
  }
  const limit = clampLimit(req.query.limit, 100, 500);
  res.json({ entries: auditRepo.list(limit) });
});
