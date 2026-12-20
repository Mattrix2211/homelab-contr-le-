// B3-05d: centralised administration. Everything mutating here is admin-only and audited; actions on resources still go through engines/actions.ts.
// Deliberately absent: volume/container deletion, purge, arbitrary terminal, any new direct Docker-socket access, any change of an external token.
import { Router } from "express";
import { z } from "zod";
import { auditRepo, usersRepo } from "../db/repo.js";
import { db } from "../db/client.js";
import { requireRole } from "../middleware/auth.js";
import { requireFullTech } from "../engines/authz.js";
import { PERMISSIONS, isPermissionKey, permissionsOf, proxmoxActionsEnabled, setPermission, setSetting } from "../engines/permissions.js";
import { addCustomProtection, allProtections, identityView, removeCustomProtection } from "../engines/protection.js";
import { listNodes } from "../engines/infra.js";
import { getSnapshot } from "../engines/monitoring.js";

export const administrationRouter = Router();
const audit = (req: any, action: string, target: string, params?: Record<string, unknown>) =>
  auditRepo.record({ userId: req.auth.user.id, userDisplayName: req.auth.user.display_name, action, target, params, result: "success" });

// What the signed-in account may do (the UI hides what it cannot do; the server enforces it anyway).
administrationRouter.get("/me", (req, res) => {
  const u = req.auth!.user;
  res.json({ permissions: permissionsOf(u), proxmoxActionsEnabled: proxmoxActionsEnabled() });
});

// Protected resources, read-only, for any full-technical account (so action buttons can explain why they are disabled).
administrationRouter.get("/protections", requireFullTech, (_req, res) => {
  res.json({ protections: allProtections(), identity: identityView() });
});

administrationRouter.get("/overview", requireRole("admin"), (_req, res) => {
  const snap = getSnapshot();
  const users = usersRepo.list().map((u) => ({ id: u.id, name: u.display_name, role: u.role, permissions: permissionsOf(u) }));
  const now = Date.now();
  const maintenance = listNodes({ includeInactive: true }).filter((n) => n.maintenanceUntil && Date.parse(n.maintenanceUntil) > now)
    .map((n) => ({ id: n.id, name: n.name, kind: n.kind, until: n.maintenanceUntil, reason: n.maintenanceReason }));
  const voluntary = listNodes().filter((n) => n.expected === "stopped").map((n) => ({ id: n.id, name: n.name, kind: n.kind }));
  res.json({
    permissions: Object.entries(PERMISSIONS).map(([key, v]) => ({ key, label: v.label, defaults: v.defaults })),
    users, protections: allProtections(), identity: identityView(), maintenance, voluntary,
    settings: { proxmoxActionsEnabled: proxmoxActionsEnabled() },
    containers: snap.containers.map((c) => ({ id: c.id, name: c.name })).sort((a, b) => a.name.localeCompare(b.name)),
  });
});

administrationRouter.put("/permissions", requireRole("admin"), (req, res) => {
  const p = z.object({ userId: z.string().min(1), permission: z.string(), granted: z.boolean() }).safeParse(req.body);
  if (!p.success || !isPermissionKey(p.data.permission)) return res.status(400).json({ error: "invalid_input" });
  const target = usersRepo.findById(p.data.userId); if (!target) return res.status(404).json({ error: "not_found" });
  setPermission(target.id, p.data.permission, p.data.granted, req.auth!.user.display_name);
  audit(req, "admin.permission.set", target.id, { permission: p.data.permission, granted: p.data.granted });
  res.json({ ok: true, permissions: permissionsOf(target) });
});

administrationRouter.put("/settings", requireRole("admin"), (req, res) => {
  const p = z.object({ proxmoxActionsEnabled: z.boolean() }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  setSetting("proxmox.actions.enabled", p.data.proxmoxActionsEnabled ? "1" : "0", req.auth!.user.display_name);
  audit(req, "admin.setting.set", "proxmox.actions.enabled", { value: p.data.proxmoxActionsEnabled });
  res.json({ ok: true, proxmoxActionsEnabled: proxmoxActionsEnabled() });
});

administrationRouter.post("/protections", requireRole("admin"), (req, res) => {
  const p = z.object({ kind: z.enum(["container", "guest"]), ref: z.string().trim().min(1).max(120), reason: z.string().trim().max(200).default("") }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  if (p.data.kind === "guest" && !/^(qemu|lxc)\/\d+$/.test(p.data.ref)) return res.status(400).json({ error: "invalid_guest_ref" });
  if (allProtections().some((x) => x.kind === p.data.kind && x.ref.toLowerCase() === p.data.ref.toLowerCase())) return res.status(409).json({ error: "already_protected" });
  const r = addCustomProtection(p.data.kind, p.data.ref, p.data.reason, req.auth!.user.display_name);
  if (r === "exists") return res.status(409).json({ error: "already_protected" });
  audit(req, "admin.protection.add", p.data.ref, { kind: p.data.kind });
  res.status(201).json({ protection: r });
});

// Only admin-defined protections can be removed. Mandatory ones are computed and have no storage row: there is nothing to delete, by construction.
administrationRouter.delete("/protections/:id", requireRole("admin"), (req, res) => {
  if (req.params.id.startsWith("m:")) return res.status(403).json({ error: "mandatory_protection" });
  if (!removeCustomProtection(req.params.id)) return res.status(404).json({ error: "not_found" });
  audit(req, "admin.protection.remove", req.params.id);
  res.json({ ok: true });
});

// Configuration-change history: the audit trail filtered to what changes the infrastructure model, the protections, the permissions and the actions on resources.
// Parameters are never returned (they may hold free text); the action, the target, who and the outcome are enough to answer "what changed, when, by whom".
administrationRouter.get("/changes", requireRole("admin"), (req, res) => {
  const limit = Math.max(1, Math.min(Number(req.query.limit) || 100, 300));
  const rows = db.prepare(`SELECT id, created_at, user_display_name, action, target, result, error FROM audit_log
    WHERE action LIKE 'infra.%' OR action LIKE 'admin.%' OR action LIKE 'container.%' OR action LIKE 'guest.%' OR action LIKE 'incident.%' OR action LIKE 'config.%'
    ORDER BY created_at DESC LIMIT ?`).all(limit) as { id: string; created_at: string; user_display_name: string; action: string; target: string; result: string; error: string | null }[];
  res.json({ changes: rows.map((r) => ({ id: r.id, at: r.created_at, by: r.user_display_name, action: r.action, target: r.target, result: r.result, error: r.error })) });
});
