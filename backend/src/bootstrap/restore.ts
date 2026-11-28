// Applies a staged restore BEFORE the database is opened (this module must be
// the first import of index.ts). Staging is done by engines/systemBackup.ts
// after the archive was decrypted and verified; the swap needs a restart so
// that no live SQLite handle or Actual worker is holding the files.
// The previous state is kept in <data>/pre-restore-<timestamp>/ for rollback.

import { existsSync, mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";

export function dataDirOf(dbPath: string) {
  return dirname(dbPath);
}

export function keyringPathFor(dbPath: string) {
  return process.env.SECRETS_KEYRING_PATH ?? join(dataDirOf(dbPath), "secrets.keyring.json");
}

export function applyPendingRestore(dbPath: string): { applied: boolean; previous?: string } {
  const dir = dataDirOf(dbPath);
  const staged = join(dir, "restore-pending");
  if (!existsSync(join(staged, "READY"))) return { applied: false };

  const previous = join(dir, `pre-restore-${new Date().toISOString().replace(/[:.]/g, "-")}`);
  mkdirSync(previous, { recursive: true });
  const keyring = keyringPathFor(dbPath);
  const move = (from: string, to: string) => existsSync(from) && renameSync(from, to);

  for (const suffix of ["", "-wal", "-shm"]) move(dbPath + suffix, join(previous, `app.db${suffix}`));
  move(join(dir, "finance"), join(previous, "finance"));
  move(join(dir, "finance-archive"), join(previous, "finance-archive"));
  move(keyring, join(previous, "secrets.keyring.json"));

  renameSync(join(staged, "app.db"), dbPath);
  if (existsSync(join(staged, "finance"))) renameSync(join(staged, "finance"), join(dir, "finance"));
  else mkdirSync(join(dir, "finance"), { recursive: true });
  if (existsSync(join(staged, "finance-archive"))) renameSync(join(staged, "finance-archive"), join(dir, "finance-archive"));
  if (existsSync(join(staged, "secrets.keyring.json"))) renameSync(join(staged, "secrets.keyring.json"), keyring);
  rmSync(staged, { recursive: true, force: true });
  process.env.MD_RESTORED = "1";
  console.log(`[restore] applied staged restore; previous state kept in ${previous}`);
  return { applied: true, previous };
}

export function listPreRestore(dbPath: string): string[] {
  const dir = dataDirOf(dbPath);
  return existsSync(dir) ? readdirSync(dir).filter((n) => n.startsWith("pre-restore-")) : [];
}
