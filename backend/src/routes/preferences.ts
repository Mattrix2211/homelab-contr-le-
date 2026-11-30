import { Router } from "express";
import { z } from "zod";
import { userPreferencesRepo } from "../db/repo.js";

export const preferencesRouter = Router();

preferencesRouter.get("/cockpit-layout", (req, res) => {
  if (!req.auth) return res.status(401).json({ error: "unauthenticated" });
  const prefs = userPreferencesRepo.get(req.auth.user.id);
  res.json({ layout: prefs?.cockpit_layout ? JSON.parse(prefs.cockpit_layout) : null });
});

const layoutSchema = z.object({
  layout: z.array(z.object({ id: z.string(), visible: z.boolean() })),
});

preferencesRouter.post("/cockpit-layout", (req, res) => {
  if (!req.auth) return res.status(401).json({ error: "unauthenticated" });
  const parsed = layoutSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "invalid_input" });
  userPreferencesRepo.setCockpitLayout(req.auth.user.id, parsed.data.layout);
  res.json({ ok: true });
});

// Display settings edited on the Paramètres page. `criticalServiceIds: null`
// means "use the built-in default list"; ids are only validated as strings so
// that a service removed from the registry later doesn't invalidate the row.
const displaySchema = z
  .object({
    criticalServiceIds: z.array(z.string().max(64)).max(100).nullable(),
    hiddenHostIds: z.array(z.string().max(64)).max(50),
    loadWarn: z.number().int().min(1).max(100),
    loadCrit: z.number().int().min(1).max(100),
  })
  .refine((v) => v.loadWarn < v.loadCrit, { message: "loadWarn doit être inférieur à loadCrit" });

preferencesRouter.get("/display", (req, res) => {
  if (!req.auth) return res.status(401).json({ error: "unauthenticated" });
  const prefs = userPreferencesRepo.get(req.auth.user.id);
  res.json({ settings: prefs?.display_settings ? JSON.parse(prefs.display_settings) : null });
});

preferencesRouter.post("/display", (req, res) => {
  if (!req.auth) return res.status(401).json({ error: "unauthenticated" });
  const parsed = displaySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "invalid_input" });
  userPreferencesRepo.setDisplaySettings(req.auth.user.id, parsed.data);
  res.json({ ok: true });
});

preferencesRouter.get("/notifications-last-seen", (req, res) => {
  if (!req.auth) return res.status(401).json({ error: "unauthenticated" });
  const prefs = userPreferencesRepo.get(req.auth.user.id);
  res.json({ lastSeenAt: prefs?.notifications_last_seen_at ?? null });
});

preferencesRouter.post("/notifications-seen", (req, res) => {
  if (!req.auth) return res.status(401).json({ error: "unauthenticated" });
  userPreferencesRepo.markNotificationsSeen(req.auth.user.id);
  res.json({ ok: true });
});

const appearanceSchema = z.object({
  theme: z.enum(["system", "light", "dark"]),
  accent: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  density: z.enum(["comfortable", "compact"]),
  navHidden: z.array(z.string().max(40)).max(40),
  navOrder: z.array(z.string().max(40)).max(40),
  mobileNav: z.array(z.string().max(40)).max(3).optional(),
  // UI preference only (which household the pages default to); it grants nothing: every request is still checked by canAccessSpace
  activeHousehold: z.string().max(60).optional(),
});

preferencesRouter.get("/appearance", (req, res) => {
  const prefs = userPreferencesRepo.get(req.auth!.user.id);
  res.json({ appearance: prefs?.appearance ? JSON.parse(prefs.appearance) : null });
});

preferencesRouter.put("/appearance", (req, res) => {
  const parsed = appearanceSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "invalid_input" });
  userPreferencesRepo.setAppearance(req.auth!.user.id, parsed.data);
  res.json({ ok: true });
});

// Space the user last chose in each module (personal / common / future consolidated "global"): a UI convenience, per user and per module.
// It grants nothing: the server still authorises every request with canAccessSpace.
const spaceChoiceSchema = z.record(z.string().regex(/^[a-z][a-z0-9-]{0,29}$/), z.enum(["private", "common", "global"])).refine((v) => Object.keys(v).length <= 30);
preferencesRouter.get("/space-choice", (req, res) => {
  const prefs = userPreferencesRepo.get(req.auth!.user.id);
  res.json({ choice: prefs?.space_choice ? JSON.parse(prefs.space_choice) : {} });
});
preferencesRouter.put("/space-choice", (req, res) => {
  const parsed = spaceChoiceSchema.safeParse(req.body?.choice);
  if (!parsed.success) return res.status(400).json({ error: "invalid_input" });
  const prev = userPreferencesRepo.get(req.auth!.user.id);
  const merged = { ...(prev?.space_choice ? JSON.parse(prev.space_choice) : {}), ...parsed.data };   // one module at a time never erases the others
  userPreferencesRepo.setSpaceChoice(req.auth!.user.id, merged);
  res.json({ ok: true, choice: merged });
});

// Home dashboard: ordered widget list. Widget ids are opaque strings so that
// a widget removed later does not invalidate saved layouts.
const homeLayoutSchema = z.object({
  widgets: z
    .array(
      z.object({
        id: z.string().min(1).max(40),
        visible: z.boolean(),
        size: z.enum(["s", "m", "l"]),
        x: z.number().int().min(0).max(11).optional(),
        y: z.number().int().min(0).max(500).optional(),
        w: z.number().int().min(1).max(12).optional(),
        h: z.number().int().min(1).max(40).optional(),
      })
    )
    .max(40),
  mobileOrder: z.array(z.string().max(40)).max(40).optional(),
});

preferencesRouter.get("/home-layout", (req, res) => {
  const prefs = userPreferencesRepo.get(req.auth!.user.id);
  res.json({ layout: prefs?.home_layout ? JSON.parse(prefs.home_layout) : null });
});

preferencesRouter.put("/home-layout", (req, res) => {
  const parsed = homeLayoutSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "invalid_input" });
  userPreferencesRepo.setHomeLayout(req.auth!.user.id, parsed.data);
  res.json({ ok: true });
});

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const calendarPrefsSchema = z.object({
  view: z.enum(["list", "column", "grid", "month"]),
  firstDay: z.enum(["monday", "sunday", "system"]),
  weekNumbers: z.boolean(),
  engine: z.enum(["pro", "classic"]),
  sourceColors: z.record(z.string().max(40), hex).default({}),
  hidden: z.array(z.string().max(300)).max(100).default([]),
});
preferencesRouter.get("/calendar", (req, res) => {
  const prefs = userPreferencesRepo.get(req.auth!.user.id);
  res.json({ prefs: prefs?.calendar_prefs ? JSON.parse(prefs.calendar_prefs) : null });
});
preferencesRouter.put("/calendar", (req, res) => {
  const p = calendarPrefsSchema.safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  userPreferencesRepo.setCalendarPrefs(req.auth!.user.id, p.data);
  res.json({ ok: true });
});
