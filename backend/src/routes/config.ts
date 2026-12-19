import { Router, type Request } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { env } from "../config/env.js";
import { requireRole } from "../middleware/auth.js";
import { auditRepo, grantsRepo, sessionsRepo, usersRepo } from "../db/repo.js";
import { emitRevocation } from "../engines/revocation.js";
import { archiveSpaceData, listArchives, privateSpacesWithData, purgeArchive } from "../engines/financeLifecycle.js";

export const configRouter = Router();

// Admin-only, read-only status of which integrations are configured.
// Secrets are never returned - only booleans and non-sensitive metadata.
configRouter.get("/integrations", requireRole("admin"), (_req, res) => {
  res.json({
    docker: { enabled: env.docker.enabled, agentConfigured: !!env.docker.agentUrl && !!env.docker.agentKey },
    prometheus: { enabled: env.prometheus.enabled, baseUrl: env.prometheus.baseUrl ? "configured" : null },
    proxmox: {
      enabled: env.proxmox.enabled,
      baseUrl: env.proxmox.baseUrl ? "configured" : null,
      node: env.proxmox.node,
    },
    homeassistant: { enabled: env.homeassistant.enabled, baseUrl: env.homeassistant.baseUrl ? "configured" : null },
    truenas: { enabled: env.truenas.enabled, baseUrl: env.truenas.baseUrl ? "configured" : null },
    uptimeKuma: { enabled: env.uptimeKuma.enabled, baseUrl: env.uptimeKuma.baseUrl ? "configured" : null },
  });
});

configRouter.get("/users", requireRole("admin"), (_req, res) => {
  const users = usersRepo.list().map((u) => ({
    id: u.id,
    email: u.email,
    role: u.role,
    displayName: u.display_name,
    lastLoginAt: u.last_login_at,
    techScope: u.tech_scope,
    alertsView: u.alerts_view === 1,
    grants: grantsRepo.listForUser(u.id).map((g) => ({ resourceType: g.resource_type, resourceId: g.resource_id, level: g.level })),
  }));
  res.json({ users });
});

const createUserSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(200),
  role: z.enum(["viewer", "operator", "admin"]),
  displayName: z.string().min(1).max(80),
  // Deny by default: a non-admin account created from the UI sees no
  // technical resource until grants are added. Admins are always 'all'.
  techScope: z.enum(["all", "restricted"]).optional(),
});

configRouter.post("/users", requireRole("admin"), (req, res) => {
  const parsed = createUserSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "invalid_input" });
  const { email, password, role, displayName } = parsed.data;

  if (usersRepo.findByEmail(email)) {
    return res.status(409).json({ error: "email_already_exists" });
  }

  const passwordHash = bcrypt.hashSync(password, 12);
  const techScope = role === "admin" ? "all" : (parsed.data.techScope ?? "restricted");
  const id = usersRepo.create(email, passwordHash, role, displayName, techScope);
  audit(req, "user.create", email, { role, techScope });
  res.status(201).json({ id });
});

const setRoleSchema = z.object({ role: z.enum(["viewer", "operator", "admin"]) });

configRouter.patch("/users/:id/role", requireRole("admin"), (req, res) => {
  const parsed = setRoleSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "invalid_input" });

  const target = usersRepo.findById(req.params.id);
  if (!target) return res.status(404).json({ error: "not_found" });

  if (target.role === "admin" && parsed.data.role !== "admin" && usersRepo.countAdmins() <= 1) {
    return res.status(400).json({ error: "cannot_demote_last_admin" });
  }

  usersRepo.setRole(target.id, parsed.data.role);
  if (parsed.data.role === "admin") usersRepo.setTechScope(target.id, "all");
  revokeUser(target.id); // permissions changed: force a fresh login, close live sockets
  audit(req, "user.role", target.email, { from: target.role, to: parsed.data.role });
  res.json({ ok: true });
});

configRouter.delete("/users/:id", requireRole("admin"), async (req, res) => {
  if (!req.auth) return res.status(401).json({ error: "unauthenticated" });
  if (req.params.id === req.auth.user.id) {
    return res.status(400).json({ error: "cannot_delete_self" });
  }

  const target = usersRepo.findById(req.params.id);
  if (!target) return res.status(404).json({ error: "not_found" });

  if (target.role === "admin" && usersRepo.countAdmins() <= 1) {
    return res.status(400).json({ error: "cannot_delete_last_admin" });
  }

  // Finance data in the user's private spaces is never dropped silently: the
  // admin must choose to archive it (recoverable) or purge it (irreversible).
  const owned = privateSpacesWithData(target.id);
  const choice = req.query.finance;
  if (owned.length > 0 && choice !== "archive" && choice !== "purge") {
    return res.status(409).json({ error: "owns_private_data", spaces: owned.length });
  }
  let purged = 0;
  for (const s of owned) {
    const id = await archiveSpaceData(s.spaceId, target.email, "user_deleted");
    if (id && choice === "purge") {
      purgeArchive(id);
      purged++;
    }
  }
  usersRepo.remove(target.id);
  emitRevocation({ userId: target.id });
  audit(req, "user.delete", target.email, { financeSpaces: owned.length, finance: owned.length ? choice : undefined, purged });
  res.json({ ok: true, archived: owned.length - purged, purged });
});

const scopeSchema = z.object({
  techScope: z.enum(["all", "restricted"]),
  alertsView: z.boolean().optional(),
  grants: z
    .array(
      z.object({
        resourceType: z.enum(["host", "service", "container"]),
        resourceId: z.string().min(1).max(200),
        level: z.enum(["view", "operate"]),
      })
    )
    .max(500),
});

configRouter.put("/users/:id/scope", requireRole("admin"), (req, res) => {
  const parsed = scopeSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "invalid_input" });
  const target = usersRepo.findById(req.params.id);
  if (!target) return res.status(404).json({ error: "not_found" });
  if (target.role === "admin" && parsed.data.techScope !== "all") {
    return res.status(400).json({ error: "admin_scope_must_be_all" });
  }
  usersRepo.setTechScope(target.id, parsed.data.techScope);
  grantsRepo.replaceForUser(target.id, parsed.data.grants);
  if (parsed.data.alertsView !== undefined) usersRepo.setAlertsView(target.id, parsed.data.techScope === "restricted" && parsed.data.alertsView);
  // Live sockets recompute their view on the next push; closing them here
  // makes the change effective immediately.
  emitRevocation({ userId: target.id });
  audit(req, "user.scope", target.email, { techScope: parsed.data.techScope, grants: parsed.data.grants.length, alertsView: parsed.data.alertsView });
  res.json({ ok: true });
});

configRouter.post("/users/:id/revoke-sessions", requireRole("admin"), (req, res) => {
  const target = usersRepo.findById(req.params.id);
  if (!target) return res.status(404).json({ error: "not_found" });
  const revoked = revokeUser(target.id);
  audit(req, "user.revoke-sessions", target.email, { revoked });
  res.json({ ok: true, revoked });
});

function revokeUser(userId: string): number {
  const n = sessionsRepo.deleteByUser(userId);
  emitRevocation({ userId });
  return n;
}

function audit(req: Request, action: string, target: string, params?: Record<string, unknown>) {
  auditRepo.record({
    userId: req.auth?.user.id ?? null,
    userDisplayName: req.auth?.user.display_name ?? "system",
    action,
    target,
    params,
    result: "success",
  });
}

configRouter.get("/finance-archives", requireRole("admin"), (_req, res) => {
  res.json({ archives: listArchives() });
});

// Irreversible: requires the explicit confirmation word.
configRouter.delete("/finance-archives/:id", requireRole("admin"), (req, res) => {
  if (req.query.confirm !== "PURGE") return res.status(400).json({ error: "confirmation_required" });
  if (!purgeArchive(req.params.id)) return res.status(404).json({ error: "not_found" });
  audit(req, "finance.archive.purge", req.params.id);
  res.json({ ok: true });
});
