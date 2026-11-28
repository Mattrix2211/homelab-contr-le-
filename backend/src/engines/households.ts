// Households and spaces. Business access rules (never derived from the
// technical role or tech_scope):
//  - private space: its owner only. Nobody else, including technical admins
//    and household owners.
//  - common space: household members, per-module level none|read|write,
//    only for modules the household has enabled.
// Limit: the server administrator can still read the SQLite file (documented
// in docs/v2/13-Menaces.md); this layer governs what the application serves.

import { randomUUID } from "node:crypto";
import { db } from "../db/client.js";
import { MODULES, moduleById } from "../config/modules.js";

export type Level = "none" | "read" | "write";
const RANK: Record<Level, number> = { none: 0, read: 1, write: 2 };

export interface SpaceRow {
  id: string;
  household_id: string;
  kind: "common" | "private";
  owner_user_id: string | null;
  name: string;
}

export function createHousehold(name: string, ownerId: string): string {
  const id = randomUUID();
  db.transaction(() => {
    db.prepare("INSERT INTO households (id, name) VALUES (?, ?)").run(id, name);
    db.prepare("INSERT INTO spaces (id, household_id, kind, owner_user_id, name) VALUES (?, ?, 'common', NULL, 'Espace commun')").run(randomUUID(), id);
    for (const m of MODULES) db.prepare("INSERT INTO household_modules (household_id, module_id, enabled) VALUES (?, ?, 0)").run(id, m.id);
    addMember(id, ownerId, "owner");
  })();
  return id;
}

export function addMember(householdId: string, userId: string, role: "owner" | "member"): void {
  db.transaction(() => {
    db.prepare("INSERT OR IGNORE INTO household_members (household_id, user_id, role) VALUES (?, ?, ?)").run(householdId, userId, role);
    db.prepare("INSERT OR IGNORE INTO spaces (id, household_id, kind, owner_user_id, name) VALUES (?, ?, 'private', ?, 'Espace personnel')").run(randomUUID(), householdId, userId);
    // Default: write on every module (the owner narrows it afterwards).
    for (const m of MODULES) {
      db.prepare("INSERT OR IGNORE INTO member_permissions (household_id, user_id, module_id, level) VALUES (?, ?, ?, 'write')").run(householdId, userId, m.id);
    }
  })();
}

export function removeMember(householdId: string, userId: string): void {
  db.transaction(() => {
    db.prepare("DELETE FROM calendar_accounts WHERE space_id IN (SELECT id FROM spaces WHERE household_id = ? AND owner_user_id = ?)").run(householdId, userId);
    db.prepare("DELETE FROM member_permissions WHERE household_id = ? AND user_id = ?").run(householdId, userId);
    db.prepare("DELETE FROM spaces WHERE household_id = ? AND owner_user_id = ?").run(householdId, userId);
    db.prepare("DELETE FROM household_members WHERE household_id = ? AND user_id = ?").run(householdId, userId);
  })();
}

export function memberRole(householdId: string, userId: string): "owner" | "member" | null {
  const r = db.prepare("SELECT role FROM household_members WHERE household_id = ? AND user_id = ?").get(householdId, userId) as { role: "owner" | "member" } | undefined;
  return r?.role ?? null;
}

export function ownerCount(householdId: string): number {
  return (db.prepare("SELECT COUNT(*) n FROM household_members WHERE household_id = ? AND role = 'owner'").get(householdId) as { n: number }).n;
}

export function householdsOf(userId: string) {
  return db
    .prepare("SELECT h.id, h.name, m.role FROM households h JOIN household_members m ON m.household_id = h.id WHERE m.user_id = ? ORDER BY h.created_at")
    .all(userId) as { id: string; name: string; role: "owner" | "member" }[];
}

export function spacesVisibleTo(userId: string, householdId: string): SpaceRow[] {
  if (!memberRole(householdId, userId)) return [];
  return db
    .prepare("SELECT * FROM spaces WHERE household_id = ? AND (kind = 'common' OR owner_user_id = ?) ORDER BY kind, name")
    .all(householdId, userId) as SpaceRow[];
}

export function moduleEnabled(householdId: string, moduleId: string): boolean {
  const def = moduleById(moduleId);
  if (!def?.implemented) return false;
  const r = db.prepare("SELECT enabled FROM household_modules WHERE household_id = ? AND module_id = ?").get(householdId, moduleId) as { enabled: number } | undefined;
  return r?.enabled === 1;
}

export function setModuleEnabled(householdId: string, moduleId: string, enabled: boolean): boolean {
  const def = moduleById(moduleId);
  if (!def || (enabled && !def.implemented)) return false;
  db.prepare("INSERT INTO household_modules (household_id, module_id, enabled) VALUES (?, ?, ?) ON CONFLICT(household_id, module_id) DO UPDATE SET enabled = excluded.enabled").run(householdId, moduleId, enabled ? 1 : 0);
  return true;
}

export function memberLevel(householdId: string, userId: string, moduleId: string): Level {
  if (!memberRole(householdId, userId)) return "none";
  const r = db.prepare("SELECT level FROM member_permissions WHERE household_id = ? AND user_id = ? AND module_id = ?").get(householdId, userId, moduleId) as { level: Level } | undefined;
  return r?.level ?? "none";
}

export function setMemberLevel(householdId: string, userId: string, moduleId: string, level: Level): void {
  db.prepare("INSERT INTO member_permissions (household_id, user_id, module_id, level) VALUES (?, ?, ?, ?) ON CONFLICT(household_id, user_id, module_id) DO UPDATE SET level = excluded.level").run(householdId, userId, moduleId, level);
}

export function getSpace(spaceId: string): SpaceRow | undefined {
  return db.prepare("SELECT * FROM spaces WHERE id = ?").get(spaceId) as SpaceRow | undefined;
}

// THE business-data access check. Deny by default; the technical role and
// tech_scope are deliberately not parameters.
export function canAccessSpace(userId: string, spaceId: string, moduleId: string, need: "read" | "write"): boolean {
  const space = getSpace(spaceId);
  if (!space) return false;
  if (!moduleEnabled(space.household_id, moduleId)) return false;
  if (space.kind === "private") return space.owner_user_id === userId && !!memberRole(space.household_id, userId);
  return RANK[memberLevel(space.household_id, userId, moduleId)] >= RANK[need];
}

// Idempotent first-run migration for installs that predate households: one
// household, the first admin as owner, every existing user as member. Does
// NOT enable any module (nothing business-wise exists yet to expose).
export function ensureDefaultHousehold(): void {
  const has = (db.prepare("SELECT COUNT(*) n FROM households").get() as { n: number }).n;
  if (has > 0) return;
  const users = db.prepare("SELECT id, role FROM users ORDER BY (role = 'admin') DESC, created_at").all() as { id: string; role: string }[];
  if (users.length === 0) return;
  const hid = createHousehold("Mon foyer", users[0].id);
  for (const u of users.slice(1)) addMember(hid, u.id, "member");
}
