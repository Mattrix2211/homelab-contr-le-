import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { auditRepo } from "../db/repo.js";
import { canAccessSpace } from "../engines/households.js";
import { accountInSpace, addAccount, agenda, clearCalendarCache, listAccounts, refreshCalendars, removeAccount, setColors, setEnabled } from "../engines/calendar.js";
import { getChannels, listNotifications, markAllRead, removeChannel, setChannel, testChannel } from "../engines/userNotify.js";

export const calendarRouter = Router();
const S = "/:spaceId";
function guard(need: "read" | "write") {
  return (req: Request, res: Response, next: NextFunction) => {
    const uid = req.auth!.user.id;
    if (!canAccessSpace(uid, req.params.spaceId, "organization", "read")) return res.status(404).json({ error: "not_found" });
    if (need === "write" && !canAccessSpace(uid, req.params.spaceId, "organization", "write")) return res.status(403).json({ error: "read_only" });
    next();
  };
}
const audit = (req: Request, action: string, params?: Record<string, unknown>) =>
  auditRepo.record({ userId: req.auth!.user.id, userDisplayName: req.auth!.user.display_name, action, target: req.params.spaceId, params, result: "success" });
const iso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

calendarRouter.get(`${S}/agenda`, guard("read"), async (req, res) => {
  const p = z.object({ from: iso, to: iso }).safeParse(req.query);
  if (!p.success || p.data.from > p.data.to || Date.parse(p.data.to) - Date.parse(p.data.from) > 100 * 86400000) return res.status(400).json({ error: "invalid_input" });
  res.json(await agenda(req.params.spaceId, req.auth!.user.id, p.data.from, p.data.to));
});

calendarRouter.get(`${S}/calendar-accounts`, guard("read"), (req, res) => { res.json({ accounts: listAccounts(req.params.spaceId) }); });

calendarRouter.post(`${S}/calendar-accounts`, guard("write"), async (req, res) => {
  const p = z.object({ name: z.string().min(1).max(80), serverUrl: z.string().url().max(300), username: z.string().min(1).max(200), password: z.string().min(1).max(200) }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  try {
    const r = await addAccount(req.params.spaceId, req.auth!.user.id, p.data);
    clearCalendarCache();
    audit(req, "calendar.account.add", { name: p.data.name }); // never the password
    res.status(201).json(r);
  } catch (e) {
    const m = e instanceof Error ? e.message : "caldav_error";
    res.status(/^(invalid_|url_|forbidden_)/.test(m) ? 400 : m === "caldav_unauthorized" ? 401 : 502).json({ error: m });
  }
});

calendarRouter.post(`${S}/calendar-accounts/:id/refresh`, guard("write"), async (req, res) => {
  const a = accountInSpace(req.params.spaceId, req.params.id);
  if (!a) return res.status(404).json({ error: "not_found" });
  clearCalendarCache();
  const r = await refreshCalendars(a);
  res.status(r.ok ? 200 : 502).json(r);
});

calendarRouter.put(`${S}/calendar-accounts/:id/calendars`, guard("write"), (req, res) => {
  const p = z.object({ enabled: z.array(z.string().max(500)).max(100) }).safeParse(req.body);
  if (!p.success || !accountInSpace(req.params.spaceId, req.params.id)) return res.status(p.success ? 404 : 400).json({ error: p.success ? "not_found" : "invalid_input" });
  setEnabled(req.params.id, p.data.enabled);
  clearCalendarCache();
  audit(req, "calendar.selection");
  res.json({ ok: true });
});

calendarRouter.put(`${S}/calendar-accounts/:id/colors`, guard("write"), (req, res) => {
  const p = z.object({ colors: z.record(z.string().max(500), z.string().regex(/^#[0-9a-fA-F]{6}$/)).refine((o) => Object.keys(o).length <= 100) }).safeParse(req.body);
  if (!p.success || !accountInSpace(req.params.spaceId, req.params.id)) return res.status(p.success ? 404 : 400).json({ error: p.success ? "not_found" : "invalid_input" });
  setColors(req.params.id, p.data.colors);
  clearCalendarCache();
  audit(req, "calendar.colors");
  res.json({ ok: true });
});

calendarRouter.delete(`${S}/calendar-accounts/:id`, guard("write"), (req, res) => {
  if (!removeAccount(req.params.spaceId, req.params.id)) return res.status(404).json({ error: "not_found" });
  clearCalendarCache();
  audit(req, "calendar.account.remove");
  res.json({ ok: true });
});

// ---------- personal notifications and channels (current user only) ----------
export const meRouter = Router();
meRouter.get("/notifications", (req, res) => { res.json({ notifications: listNotifications(req.auth!.user.id) }); });
meRouter.post("/notifications/read", (req, res) => { res.json({ marked: markAllRead(req.auth!.user.id) }); });
meRouter.get("/channels", (req, res) => { res.json({ channels: getChannels(req.auth!.user.id) }); }); // targets are never returned
meRouter.put("/channels/:kind", (req, res) => {
  const kind = z.enum(["discord", "homeassistant"]).safeParse(req.params.kind);
  const p = z.object({ target: z.string().min(2).max(500).nullable(), enabled: z.boolean() }).safeParse(req.body);
  if (!kind.success || !p.success) return res.status(400).json({ error: "invalid_input" });
  if (kind.data === "discord" && p.data.target && !/^https:\/\/(discord(app)?\.com)\/api\/webhooks\//.test(p.data.target)) return res.status(400).json({ error: "invalid_webhook" });
  setChannel(req.auth!.user.id, kind.data, p.data.target, p.data.enabled);
  res.json({ ok: true });
});
meRouter.delete("/channels/:kind", (req, res) => {
  const kind = z.enum(["discord", "homeassistant"]).safeParse(req.params.kind);
  if (!kind.success || !removeChannel(req.auth!.user.id, kind.data)) return res.status(404).json({ error: "not_found" });
  res.json({ ok: true });
});
meRouter.post("/channels/:kind/test", async (req, res) => {
  const kind = z.enum(["discord", "homeassistant"]).safeParse(req.params.kind);
  if (!kind.success) return res.status(400).json({ error: "invalid_input" });
  try { const r = await testChannel(req.auth!.user.id, kind.data); res.status(r.ok ? 200 : 502).json(r); } catch { res.status(404).json({ error: "not_found" }); }
});
