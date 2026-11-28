// Lifecycle of finance data when its owner goes away. Nothing is destroyed
// silently: the space's Actual data directory is moved to <data>/finance-archive
// and recorded in archived_spaces. Permanent deletion is a separate, explicit,
// audited admin action (purge).

import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { db } from "../db/client.js";
import { dataDir } from "./systemBackup.js";
import { financeEngine } from "./finance/pool.js";

const financeDir = (spaceId: string) => join(dataDir(), "finance", spaceId);
const archiveRoot = () => join(dataDir(), "finance-archive");

export function privateSpacesWithData(userId: string): { spaceId: string; householdId: string }[] {
  const rows = db.prepare("SELECT id, household_id FROM spaces WHERE kind = 'private' AND owner_user_id = ?").all(userId) as { id: string; household_id: string }[];
  return rows.filter((r) => existsSync(financeDir(r.id))).map((r) => ({ spaceId: r.id, householdId: r.household_id }));
}

export async function archiveSpaceData(spaceId: string, formerOwner: string, reason: string): Promise<string | null> {
  const src = financeDir(spaceId);
  if (!existsSync(src)) return null;
  await financeEngine().stop(spaceId); // no worker may hold the directory
  mkdirSync(archiveRoot(), { recursive: true });
  const id = randomUUID();
  const dest = join(archiveRoot(), `${spaceId}-${new Date().toISOString().replace(/[:.]/g, "-")}`);
  renameSync(src, dest);
  db.prepare("INSERT INTO archived_spaces (id, space_id, former_owner, reason, path) VALUES (?, ?, ?, ?, ?)").run(id, spaceId, formerOwner, reason, dest);
  return id;
}

export function listArchives() {
  return db
    .prepare("SELECT id, space_id AS spaceId, former_owner AS formerOwner, reason, archived_at AS archivedAt, purged_at AS purgedAt FROM archived_spaces ORDER BY archived_at DESC")
    .all();
}

export function purgeArchive(id: string): boolean {
  const row = db.prepare("SELECT path, purged_at FROM archived_spaces WHERE id = ?").get(id) as { path: string; purged_at: string | null } | undefined;
  if (!row || row.purged_at) return false;
  rmSync(row.path, { recursive: true, force: true });
  db.prepare("UPDATE archived_spaces SET purged_at = datetime('now') WHERE id = ?").run(id);
  return true;
}
