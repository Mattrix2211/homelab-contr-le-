// B3-05d: dedicated permissions on top of roles. An explicit row wins; otherwise the role default applies.
// Nothing here ever changes a token held by an external system (Proxmox, Docker...): these are Squale-side switches only.
import { db } from "../db/client.js";
import type { Role } from "../db/repo.js";

export const PERMISSIONS = {
  "logs.view": { label: "Consulter les journaux des conteneurs", defaults: { viewer: false, operator: true, admin: true } },
  "proxmox.actions": { label: "Démarrer / éteindre / redémarrer des VM et LXC (Proxmox)", defaults: { viewer: false, operator: false, admin: true } },
} as const;
export type PermissionKey = keyof typeof PERMISSIONS;
export const isPermissionKey = (k: string): k is PermissionKey => k in PERMISSIONS;

export function hasPermission(user: { id: string; role: Role }, key: PermissionKey): boolean {
  const row = db.prepare("SELECT granted FROM user_permissions WHERE user_id = ? AND permission = ?").get(user.id, key) as { granted: number } | undefined;
  return row ? !!row.granted : PERMISSIONS[key].defaults[user.role];
}
export function setPermission(userId: string, key: PermissionKey, granted: boolean, by: string) {
  db.prepare(`INSERT INTO user_permissions (user_id, permission, granted, updated_by, updated_at) VALUES (?, ?, ?, ?, datetime('now'))
    ON CONFLICT(user_id, permission) DO UPDATE SET granted = excluded.granted, updated_by = excluded.updated_by, updated_at = excluded.updated_at`).run(userId, key, granted ? 1 : 0, by);
}
export function permissionsOf(user: { id: string; role: Role }): Record<PermissionKey, boolean> {
  return { "logs.view": hasPermission(user, "logs.view"), "proxmox.actions": hasPermission(user, "proxmox.actions") };
}

/** Proxmox VM/LXC actions are OFF until an administrator switches them on (and even then need the dedicated permission). */
export function getSetting(key: string, fallback = ""): string { return (db.prepare("SELECT value FROM admin_settings WHERE key = ?").get(key) as { value: string } | undefined)?.value ?? fallback; }
export function setSetting(key: string, value: string, by: string) {
  db.prepare(`INSERT INTO admin_settings (key, value, updated_by, updated_at) VALUES (?, ?, ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at`).run(key, value, by);
}
export const proxmoxActionsEnabled = () => getSetting("proxmox.actions.enabled", "0") === "1";
