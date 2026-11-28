import { Router } from "express";
import { db } from "../db/client.js";
import { userPreferencesRepo, usersRepo } from "../db/repo.js";
import { MODULES } from "../config/modules.js";
import { householdsOf, moduleEnabled } from "../engines/households.js";
import { readSchedule } from "../engines/backupSchedule.js";
import { getChannels } from "../engines/userNotify.js";
import { describeIntegrations } from "../integrations/settings.js";

export const setupRouter = Router();

// "First steps": computed from REAL state (never a stored tick), per user; each step says where to do it.
setupRouter.get("/checklist", (req, res) => {
  const u = req.auth!.user;
  const mine = householdsOf(u.id);
  const owned = mine.filter((h) => h.role === "owner");
  const items: { id: string; label: string; path: string; done: boolean }[] = [];
  items.push({ id: "password", label: "Changer le mot de passe", path: "/parametres", done: !!usersRepo.findById(u.id)?.password_changed_at });
  if (owned.length > 0) {
    const enabled = owned.reduce((n, h) => n + MODULES.filter((m) => m.implemented && moduleEnabled(h.id, m.id)).length, 0);
    items.push({ id: "modules", label: "Choisir les modules du foyer", path: "/foyer", done: enabled >= 2 });
    const members = owned.reduce((n, h) => n + (db.prepare("SELECT COUNT(*) AS n FROM household_members WHERE household_id = ?").get(h.id) as { n: number }).n, 0);
    items.push({ id: "members", label: "Inviter un membre", path: "/foyer", done: members >= 2 });
  }
  if (u.role === "admin") {
    items.push({ id: "integrations", label: "Connecter une intégration", path: "/administration", done: describeIntegrations().some((i) => i.enabled) });
    items.push({ id: "backup", label: "Planifier les sauvegardes", path: "/administration", done: readSchedule().enabled });
  }
  items.push({ id: "notifications", label: "Recevoir mes rappels", path: "/parametres", done: getChannels(u.id).some((c) => c.enabled) });
  const dismissed = !!userPreferencesRepo.get(u.id)?.setup_dismissed;
  res.json({ items, complete: items.every((i) => i.done), dismissed });
});

setupRouter.post("/dismiss", (req, res) => {
  userPreferencesRepo.setSetupDismissed(req.auth!.user.id, true);
  res.json({ ok: true });
});
