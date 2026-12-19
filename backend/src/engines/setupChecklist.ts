// "First steps": computed from REAL state (never a stored tick), per user; each step says where to do it.
import { db } from "../db/client.js";
import { userPreferencesRepo, usersRepo } from "../db/repo.js";
import { MODULES } from "../config/modules.js";
import { householdsOf, moduleEnabled } from "./households.js";
import { readSchedule } from "./backupSchedule.js";
import { getChannels } from "./userNotify.js";
import { describeIntegrations } from "../integrations/settings.js";
import type { Principal } from "./authz.js";

export interface SetupItem { id: string; label: string; path: string; done: boolean }
export function setupChecklist(u: Principal): { items: SetupItem[]; complete: boolean; dismissed: boolean } {
  const mine = householdsOf(u.id);
  const owned = mine.filter((h) => h.role === "owner");
  const items: SetupItem[] = [];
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
  return { items, complete: items.every((i) => i.done), dismissed };
}
/** True while the "Premiers pas" card still has something to say for this user. */
export const setupPending = (u: Principal) => { const c = setupChecklist(u); return !c.complete && !c.dismissed; };
