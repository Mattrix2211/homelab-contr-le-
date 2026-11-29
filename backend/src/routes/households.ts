import { Router } from "express";
import { z } from "zod";
import { MODULES } from "../config/modules.js";
import { db } from "../db/client.js";
import { auditRepo, usersRepo } from "../db/repo.js";
import { archiveSpaceData } from "../engines/financeLifecycle.js";
import { usersRepo as _u } from "../db/repo.js";
import {
  addMember, createHousehold, deleteHousehold, householdContents, ownHouseholdNamed, renameHousehold, setMemberRole, transferOwnership, householdsOf, memberLevel, memberRole, moduleEnabled, ownerCount, removeMember,
  setMemberLevel, setModuleEnabled, spacesVisibleTo, type Level,
} from "../engines/households.js";

export const householdsRouter = Router();

function audit(req: any, action: string, target: string, params?: Record<string, unknown>) {
  auditRepo.record({ userId: req.auth.user.id, userDisplayName: req.auth.user.display_name, action, target, params, result: "success" });
}

// Everything the shell needs: my households, the spaces I may see, and the
// modules each household enabled with MY level on them.
householdsRouter.get("/me", (req, res) => {
  const uid = req.auth!.user.id;
  const households = householdsOf(uid).map((h) => ({
    ...h,
    spaces: spacesVisibleTo(uid, h.id).map((s) => ({ id: s.id, kind: s.kind, name: s.name })),
    modules: MODULES.map((m) => ({
      id: m.id, label: m.label, description: m.description, implemented: m.implemented,
      enabled: moduleEnabled(h.id, m.id),
      level: memberLevel(h.id, uid, m.id),
    })),
  }));
  res.json({ households });
});

householdsRouter.post("/", (req, res) => {
  const parsed = z.object({ name: z.string().trim().min(1).max(80) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "invalid_input" });
  const same = ownHouseholdNamed(req.auth!.user.id, parsed.data.name);
  if (same) return res.status(409).json({ error: "household_exists", id: same.id });
  const id = createHousehold(parsed.data.name, req.auth!.user.id);
  audit(req, "household.create", id, { name: parsed.data.name });
  res.status(201).json({ id });
});

function ownerOnly(req: any, res: any): string | null {
  if (memberRole(req.params.id, req.auth.user.id) !== "owner") {
    res.status(memberRole(req.params.id, req.auth.user.id) ? 403 : 404).json({ error: memberRole(req.params.id, req.auth.user.id) ? "owner_required" : "not_found" });
    return null;
  }
  return req.params.id;
}

householdsRouter.patch("/:id", (req, res) => {
  const hid = ownerOnly(req, res); if (!hid) return;
  const parsed = z.object({ name: z.string().trim().min(1).max(80) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "invalid_input" });
  const clash = ownHouseholdNamed(req.auth!.user.id, parsed.data.name, hid);
  if (clash) return res.status(409).json({ error: "household_exists", id: clash.id });
  renameHousehold(hid, parsed.data.name);
  audit(req, "household.rename", hid, { name: parsed.data.name });
  res.json({ ok: true });
});

// Co-owner / regular member. The last owner can never be demoted.
householdsRouter.put("/:id/members/:userId/role", (req, res) => {
  const hid = ownerOnly(req, res); if (!hid) return;
  const parsed = z.object({ role: z.enum(["owner", "member"]) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "invalid_input" });
  const out = setMemberRole(hid, req.params.userId, parsed.data.role);
  if (out.error) return res.status(out.error === "not_found" ? 404 : 400).json({ error: out.error });
  audit(req, "household.member.role", hid, { userId: req.params.userId, role: parsed.data.role });
  res.json({ ok: true });
});

householdsRouter.post("/:id/transfer-ownership", (req, res) => {
  const hid = ownerOnly(req, res); if (!hid) return;
  const parsed = z.object({ userId: z.string().min(1).max(64) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "invalid_input" });
  const out = transferOwnership(hid, req.auth!.user.id, parsed.data.userId);
  if (out.error) return res.status(out.error === "not_found" ? 404 : 400).json({ error: out.error });
  audit(req, "household.transfer", hid, { to: parsed.data.userId });
  res.json({ ok: true });
});

// What would be lost by deleting this household (the UI shows it before the typed confirmation).
householdsRouter.get("/:id/deletion-check", (req, res) => {
  const hid = ownerOnly(req, res); if (!hid) return;
  const c = householdContents(hid);
  res.json({ ...c, deletable: c.members <= 1 && c.enabledModules.length === 0 && Object.keys(c.rows).length === 0 });
});

// Only an EMPTY household can be removed: no other member, no enabled module, no data in any of its spaces.
householdsRouter.delete("/:id", (req, res) => {
  const hid = ownerOnly(req, res); if (!hid) return;
  const parsed = z.object({ confirmName: z.string().min(1).max(80) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "confirmation_required" });
  const h = householdsOf(req.auth!.user.id).find((x) => x.id === hid)!;
  if (h.name.trim() !== parsed.data.confirmName.trim()) return res.status(400).json({ error: "confirmation_mismatch" });
  const c = householdContents(hid);
  if (c.members > 1 || c.enabledModules.length > 0 || Object.keys(c.rows).length > 0) return res.status(409).json({ error: "household_not_empty", ...c });
  deleteHousehold(hid);
  audit(req, "household.delete", hid, { name: h.name });
  res.json({ ok: true });
});

householdsRouter.get("/:id/members", (req, res) => {
  const role = memberRole(req.params.id, req.auth!.user.id);
  if (!role) return res.status(404).json({ error: "not_found" });
  const rows = db.prepare("SELECT u.id, u.display_name, u.email, m.role FROM household_members m JOIN users u ON u.id = m.user_id WHERE m.household_id = ? ORDER BY m.joined_at").all(req.params.id) as any[];
  res.json({
    members: rows.map((r) => ({
      id: r.id, displayName: r.display_name, role: r.role,
      // e-mail and per-module levels are for owners (and the person themself) only
      email: role === "owner" || r.id === req.auth!.user.id ? r.email : undefined,
      permissions: role === "owner" || r.id === req.auth!.user.id
        ? Object.fromEntries(MODULES.map((m) => [m.id, memberLevel(req.params.id, r.id, m.id)])) : undefined,
    })),
  });
});

householdsRouter.post("/:id/members", (req, res) => {
  const hid = ownerOnly(req, res); if (!hid) return;
  const parsed = z.object({ email: z.string().email() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "invalid_input" });
  const user = usersRepo.findByEmail(parsed.data.email);
  if (!user) return res.status(404).json({ error: "user_not_found" });
  if (memberRole(hid, user.id)) return res.status(409).json({ error: "already_member" });
  addMember(hid, user.id, "member");
  audit(req, "household.member.add", hid, { user: user.email });
  res.status(201).json({ ok: true });
});

householdsRouter.delete("/:id/members/:userId", async (req, res) => {
  const hid = ownerOnly(req, res); if (!hid) return;
  const target = memberRole(hid, req.params.userId);
  if (!target) return res.status(404).json({ error: "not_found" });
  if (target === "owner" && ownerCount(hid) <= 1) return res.status(400).json({ error: "cannot_remove_last_owner" });
  // The member's private space disappears from this household: archive its finance data instead of leaving it orphaned or deleting it.
  const priv = (db.prepare("SELECT id FROM spaces WHERE household_id = ? AND kind = 'private' AND owner_user_id = ?").get(hid, req.params.userId) as { id: string } | undefined)?.id;
  const archived = priv ? await archiveSpaceData(priv, _u.findById(req.params.userId)?.email ?? req.params.userId, "member_removed") : null;
  removeMember(hid, req.params.userId);
  audit(req, "household.member.remove", hid, { userId: req.params.userId, financeArchived: !!archived });
  res.json({ ok: true, financeArchived: !!archived });
});

householdsRouter.put("/:id/members/:userId/permissions", (req, res) => {
  const hid = ownerOnly(req, res); if (!hid) return;
  const parsed = z.object({ moduleId: z.string(), level: z.enum(["none", "read", "write"]) }).safeParse(req.body);
  if (!parsed.success || !MODULES.some((m) => m.id === parsed.data.moduleId)) return res.status(400).json({ error: "invalid_input" });
  if (!memberRole(hid, req.params.userId)) return res.status(404).json({ error: "not_found" });
  setMemberLevel(hid, req.params.userId, parsed.data.moduleId, parsed.data.level as Level);
  audit(req, "household.permission", hid, { userId: req.params.userId, ...parsed.data });
  res.json({ ok: true });
});

householdsRouter.put("/:id/modules/:moduleId", (req, res) => {
  const hid = ownerOnly(req, res); if (!hid) return;
  const parsed = z.object({ enabled: z.boolean() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "invalid_input" });
  // Grocy/Mealie are single instances configured once: only one household may use the food module.
  if (req.params.moduleId === "food" && parsed.data.enabled) {
    const other = db.prepare("SELECT household_id FROM household_modules WHERE module_id = 'food' AND enabled = 1 AND household_id != ?").get(hid);
    if (other) return res.status(409).json({ error: "food_engine_in_use" });
  }
  // Home Assistant is a single global instance: same rule for the home module.
  if (req.params.moduleId === "home" && parsed.data.enabled) {
    const other = db.prepare("SELECT household_id FROM household_modules WHERE module_id = 'home' AND enabled = 1 AND household_id != ?").get(hid);
    if (other) return res.status(409).json({ error: "home_engine_in_use" });
  }
  if (!setModuleEnabled(hid, req.params.moduleId, parsed.data.enabled)) return res.status(400).json({ error: "module_unavailable" });
  audit(req, "household.module", hid, { moduleId: req.params.moduleId, enabled: parsed.data.enabled });
  res.json({ ok: true });
});
