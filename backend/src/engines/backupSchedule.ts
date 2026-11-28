import { db } from "../db/client.js";
import { auditRepo } from "../db/repo.js";
import { decryptSecret, encryptSecret } from "../secrets/vault.js";
import { createBackup, enforceRetention, listBackups } from "./systemBackup.js";
import { readRemote, sendToRemote } from "./backupRemote.js";

export interface BackupSchedule {
  enabled: boolean;
  everyHours: number;
  keep: number;
  passphraseSet: boolean;
}

const get = (k: string) => (db.prepare("SELECT value FROM app_settings WHERE key = ?").get(k) as { value: string } | undefined)?.value;
const set = (k: string, v: string) => db.prepare("INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(k, v);

export function readSchedule(): BackupSchedule {
  return {
    enabled: get("backup.enabled") === "1",
    everyHours: Number(get("backup.everyHours") ?? 24),
    keep: Number(get("backup.keep") ?? 7),
    passphraseSet: !!get("backup.passphrase"),
  };
}

// The passphrase is stored in the vault so unattended backups work. That is a
// documented trade-off: anyone holding both the data disk and its keyring can
// decrypt these scheduled archives; manual backups never store the passphrase.
export function saveSchedule(s: { enabled: boolean; everyHours: number; keep: number; passphrase?: string }) {
  set("backup.enabled", s.enabled ? "1" : "0");
  set("backup.everyHours", String(s.everyHours));
  set("backup.keep", String(s.keep));
  if (s.passphrase) set("backup.passphrase", encryptSecret(s.passphrase));
}

export async function runScheduledBackup(): Promise<string | null> {
  const s = readSchedule();
  const enc = get("backup.passphrase");
  if (!s.enabled || !enc) return null;
  const last = listBackups()[0];
  if (last && Date.now() - new Date(last.createdAt).getTime() < s.everyHours * 3600_000) return null;
  try {
    const r = await createBackup(decryptSecret(enc));
    enforceRetention(s.keep);
    if (readRemote().enabled) await sendToRemote(r.name);
    auditRepo.record({ userId: null, userDisplayName: "Sauvegarde planifiée", action: "system.backup", target: r.name, result: "success" });
    return r.name;
  } catch (err) {
    auditRepo.record({ userId: null, userDisplayName: "Sauvegarde planifiée", action: "system.backup", target: "scheduled", result: "error", error: err instanceof Error ? err.message : "failed" });
    return null;
  }
}

export function startBackupLoop(): NodeJS.Timeout {
  const t = setInterval(() => void runScheduledBackup(), 15 * 60_000);
  t.unref();
  return t;
}

// A restored database may contain sessions that were revoked after the backup
// was taken: end every session so everybody signs in again.
export function afterRestoreHousekeeping() {
  if (process.env.MD_RESTORED !== "1") return;
  db.prepare("DELETE FROM sessions").run();
  auditRepo.record({ userId: null, userDisplayName: "système", action: "system.restore.applied", target: "database", result: "success" });
}
