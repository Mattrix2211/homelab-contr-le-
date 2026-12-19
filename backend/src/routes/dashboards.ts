import { Router } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { dashboardsRepo, type DashboardRow } from "../db/repo.js";
import { getSnapshot } from "../engines/monitoring.js";
import { CATALOG } from "../engines/dashboards/catalog.js";
import { canUseType, blockedItems } from "../engines/dashboards/access.js";
import { ensureMigrated } from "../engines/dashboards/migrate.js";
import { MAX_DASHBOARDS_PER_USER, TARGETS, emptyConfig, nameSchema, type DashboardConfig } from "../engines/dashboards/model.js";
import { validateConfig } from "../engines/dashboards/validate.js";
import { buildTemplate, templatesFor } from "../engines/dashboards/templates.js";

// Per-user dashboards. Every query is scoped by the signed-in user: someone else's id is a plain 404.
export const dashboardsRouter = Router();
const target = z.enum(TARGETS);

const summary = (r: DashboardRow) => ({ id: r.id, target: r.target, name: r.name, position: r.position, isDefault: r.is_default === 1, version: r.version });
const parseConfig = (r: DashboardRow): DashboardConfig => JSON.parse(r.config);
const detail = (userRow: DashboardRow, user: Express.Request["auth"] & object) => {
  const config = parseConfig(userRow);
  return { dashboard: { ...summary(userRow), config }, blocked: blockedItems(user.user, config.items, getSnapshot()) };
};

dashboardsRouter.get("/catalog", (req, res) => {
  const t = target.safeParse(req.query.target ?? "home");
  if (!t.success) return res.status(400).json({ error: "invalid_input" });
  const p = req.auth!.user;
  res.json({ widgets: CATALOG.filter((e) => e.targets.includes(t.data) && canUseType(p, e)).map((e) => ({ type: e.type, title: e.title, category: e.category, defaultFormat: e.defaultFormat, empty: e.empty })) });
});

dashboardsRouter.get("/templates", (req, res) => {
  const t = target.safeParse(req.query.target ?? "home");
  if (!t.success) return res.status(400).json({ error: "invalid_input" });
  res.json({ templates: templatesFor(req.auth!.user, t.data, getSnapshot()) });
});

dashboardsRouter.get("/", (req, res) => {
  const t = target.safeParse(req.query.target ?? "home");
  if (!t.success) return res.status(400).json({ error: "invalid_input" });
  const uid = req.auth!.user.id;
  ensureMigrated(uid, t.data, req.auth!.user);
  res.json({ dashboards: dashboardsRepo.list(uid, t.data).map(summary), limits: { dashboards: MAX_DASHBOARDS_PER_USER } });
});

dashboardsRouter.put("/order", (req, res) => {
  const p = z.object({ target, ids: z.array(z.string().max(64)).max(MAX_DASHBOARDS_PER_USER) }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  const uid = req.auth!.user.id;
  const own = dashboardsRepo.list(uid, p.data.target).map((d) => d.id);
  if (p.data.ids.length !== own.length || !own.every((id) => p.data.ids.includes(id))) return res.status(400).json({ error: "invalid_input" });
  dashboardsRepo.reorder(uid, p.data.target, p.data.ids);
  res.json({ ok: true });
});

dashboardsRouter.get("/:id", (req, res) => {
  const row = dashboardsRepo.get(req.auth!.user.id, req.params.id);
  if (!row) return res.status(404).json({ error: "not_found" });
  res.json(detail(row, req.auth!));
});

dashboardsRouter.post("/", (req, res) => {
  const p = z.object({ target, name: nameSchema, copyFrom: z.string().max(64).optional(), template: z.string().max(40).optional() }).refine((v) => !(v.copyFrom && v.template)).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  const uid = req.auth!.user.id;
  ensureMigrated(uid, p.data.target, req.auth!.user);
  if (dashboardsRepo.countForUser(uid) >= MAX_DASHBOARDS_PER_USER) return res.status(409).json({ error: "limit_reached", limit: MAX_DASHBOARDS_PER_USER });
  let config = emptyConfig();
  if (p.data.copyFrom) {
    const src = dashboardsRepo.get(uid, p.data.copyFrom);
    if (!src || src.target !== p.data.target) return res.status(404).json({ error: "not_found" });
    config = parseConfig(src);
  }
  if (p.data.template) {
    const t = buildTemplate(req.auth!.user, p.data.template, p.data.target, getSnapshot());
    if (!t) return res.status(404).json({ error: "not_found" });
    config = t;
  }
  const id = randomUUID();
  dashboardsRepo.insert({ id, userId: uid, target: p.data.target, name: p.data.name, position: dashboardsRepo.countForTarget(uid, p.data.target), isDefault: false, config });
  res.status(201).json(detail(dashboardsRepo.get(uid, id)!, req.auth!));
});

dashboardsRouter.put("/:id", (req, res) => {
  const p = z.object({ version: z.number().int().min(1), name: nameSchema.optional(), config: z.unknown().optional() }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  const user = req.auth!.user;
  const row = dashboardsRepo.get(user.id, req.params.id);
  if (!row) return res.status(404).json({ error: "not_found" });
  let config: DashboardConfig | undefined;
  if (p.data.config !== undefined) {
    const v = validateConfig(user, row.target, p.data.config, getSnapshot(), parseConfig(row));
    if (!v.ok) return res.status(v.err.status).json({ error: v.err.error, ...(v.err.detail ? { detail: v.err.detail } : {}) });
    config = v.config;
  }
  // never an silent overwrite: a stale version (another device saved first) is refused and the client reloads
  if (!dashboardsRepo.update(user.id, row.id, p.data.version, { name: p.data.name, config })) {
    return res.status(409).json({ error: "version_conflict", version: dashboardsRepo.get(user.id, row.id)!.version });
  }
  res.json(detail(dashboardsRepo.get(user.id, row.id)!, req.auth!));
});

dashboardsRouter.post("/:id/duplicate", (req, res) => {
  const uid = req.auth!.user.id;
  const src = dashboardsRepo.get(uid, req.params.id);
  if (!src) return res.status(404).json({ error: "not_found" });
  if (dashboardsRepo.countForUser(uid) >= MAX_DASHBOARDS_PER_USER) return res.status(409).json({ error: "limit_reached", limit: MAX_DASHBOARDS_PER_USER });
  const name = `${src.name} (copie)`.slice(0, 40);
  const id = randomUUID();
  dashboardsRepo.insert({ id, userId: uid, target: src.target, name, position: dashboardsRepo.countForTarget(uid, src.target), isDefault: false, config: parseConfig(src) });
  res.status(201).json(detail(dashboardsRepo.get(uid, id)!, req.auth!));
});

dashboardsRouter.put("/:id/default", (req, res) => {
  const uid = req.auth!.user.id;
  const row = dashboardsRepo.get(uid, req.params.id);
  if (!row) return res.status(404).json({ error: "not_found" });
  dashboardsRepo.setDefault(uid, row.id, row.target);
  res.json({ ok: true });
});

dashboardsRouter.delete("/:id", (req, res) => {
  const uid = req.auth!.user.id;
  const row = dashboardsRepo.get(uid, req.params.id);
  if (!row) return res.status(404).json({ error: "not_found" });
  const siblings = dashboardsRepo.list(uid, row.target).filter((d) => d.id !== row.id);
  if (siblings.length === 0) return res.status(409).json({ error: "last_dashboard" });   // a user always keeps one: the Home never ends up empty-handed
  dashboardsRepo.remove(uid, row.id);
  if (row.is_default === 1) dashboardsRepo.setDefault(uid, siblings[0].id, row.target);
  res.json({ ok: true });
});
