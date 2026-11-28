// Consistent system backups: SQLite (online snapshot via the SQLite backup API),
// every space's Actual Budget data directory (workers are stopped while it is
// copied) and the secrets keyring. Packaged as tar.gz and encrypted as a whole
// with a passphrase (scrypt + AES-256-GCM), so one file can be stored anywhere
// without exposing the secrets whose key travels inside it.
//
// Restore is two-phase: stageRestore() decrypts, verifies hashes, SQLite
// integrity and schema compatibility, then parks the files in
// <data>/restore-pending; the swap itself happens at next boot
// (bootstrap/restore.ts) with the old state kept in pre-restore-<ts>/.

import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from "node:crypto";
import {
  closeSync, copyFileSync, cpSync, createReadStream, createWriteStream, existsSync, fstatSync, mkdirSync, mkdtempSync,
  openSync, readdirSync, readFileSync, readSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync,
} from "node:fs";
import { dirname, join, relative } from "node:path";
import { pipeline } from "node:stream/promises";
import Database from "better-sqlite3";
import * as tar from "tar";
import { env } from "../config/env.js";
import { db, knownMigrations } from "../db/client.js";
import { keyringPathFor } from "../bootstrap/restore.js";
import { financeEngine } from "./finance/pool.js";

const MAGIC = Buffer.from("MDBK1\n");
const FORMAT = 1;
export const dataDir = () => dirname(env.dbPath);
export const backupDir = () => join(dataDir(), "system-backups");
const SAFE_NAME = /^md-[0-9T:\-.Z]+\.mdbak$/;

export interface Manifest {
  format: number;
  createdAt: string;
  migrations: string[];
  files: Record<string, string>; // relative path -> sha256
  keyring: "file" | "env";
}

const sha = (file: string) => createHash("sha256").update(readFileSync(file)).digest("hex");
function* walk(dir: string, base = dir): Generator<string> {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* walk(p, base);
    else yield relative(base, p);
  }
}

const kdf = (pass: string, salt: Buffer) => scryptSync(pass, salt, 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 128 * 1024 * 1024 });

async function encryptFile(src: string, dest: string, pass: string) {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", kdf(pass, salt), iv);
  const out = createWriteStream(dest);
  out.write(Buffer.concat([MAGIC, salt, iv]));
  await pipeline(createReadStream(src), cipher, out, { end: false });
  out.end(cipher.getAuthTag());
  await new Promise<void>((r, j) => { out.on("finish", () => r()); out.on("error", j); });
}

async function decryptFile(src: string, dest: string, pass: string) {
  const fd = openSync(src, "r");
  try {
    const size = fstatSync(fd).size;
    const header = Buffer.alloc(MAGIC.length + 28);
    if (size < header.length + 16) throw new Error("backup_invalid");
    readSync(fd, header, 0, header.length, 0);
    if (!header.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error("backup_invalid");
    const tag = Buffer.alloc(16);
    readSync(fd, tag, 0, 16, size - 16);
    const salt = header.subarray(MAGIC.length, MAGIC.length + 16);
    const iv = header.subarray(MAGIC.length + 16);
    const decipher = createDecipheriv("aes-256-gcm", kdf(pass, salt), iv);
    decipher.setAuthTag(tag);
    try {
      await pipeline(createReadStream(src, { start: header.length, end: size - 17 }), decipher, createWriteStream(dest));
    } catch {
      throw new Error("bad_passphrase_or_corrupted");
    }
  } finally {
    closeSync(fd);
  }
}

export async function createBackup(passphrase: string): Promise<{ name: string; size: number }> {
  if (passphrase.length < 12) throw new Error("passphrase_too_short");
  mkdirSync(backupDir(), { recursive: true });
  const work = mkdtempSync(join(dataDir(), "tmp-backup-"));
  const release = await financeEngine().pause(); // no worker writes while its directory is copied
  try {
    await db.backup(join(work, "app.db")); // consistent online snapshot, WAL included
    const finance = join(dataDir(), "finance");
    if (existsSync(finance)) cpSync(finance, join(work, "finance"), { recursive: true });
    // finance data of removed users/members, archived instead of deleted: it is persistent data too
    const archive = join(dataDir(), "finance-archive");
    if (existsSync(archive)) cpSync(archive, join(work, "finance-archive"), { recursive: true });
    const keyring = keyringPathFor(env.dbPath);
    const hasKeyring = existsSync(keyring);
    if (hasKeyring) copyFileSync(keyring, join(work, "secrets.keyring.json"));
  } finally {
    release();
  }
  try {
    const files: Record<string, string> = {};
    for (const f of walk(work)) files[f] = sha(join(work, f));
    const manifest: Manifest = {
      format: FORMAT, createdAt: new Date().toISOString(),
      migrations: (db.prepare("SELECT name FROM _migrations ORDER BY name").all() as { name: string }[]).map((r) => r.name),
      files, keyring: existsSync(join(work, "secrets.keyring.json")) ? "file" : "env",
    };
    writeFileSync(join(work, "manifest.json"), JSON.stringify(manifest, null, 2));
    const tgz = join(work, "..", `${work.split("/").pop()}.tgz`);
    await tar.c({ gzip: true, cwd: work, file: tgz }, ["."]);
    const name = `md-${manifest.createdAt.replace(/:/g, "-")}.mdbak`;
    await encryptFile(tgz, join(backupDir(), name), passphrase);
    unlinkSync(tgz);
    return { name, size: statSync(join(backupDir(), name)).size };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

export function listBackups() {
  if (!existsSync(backupDir())) return [];
  return readdirSync(backupDir()).filter((n) => SAFE_NAME.test(n)).sort().reverse().map((name) => {
    const st = statSync(join(backupDir(), name));
    return { name, size: st.size, createdAt: st.mtime.toISOString() };
  });
}

export const isSafeName = (n: string) => SAFE_NAME.test(n);
export const backupPath = (n: string) => join(backupDir(), n);

export function pendingRestore(): boolean {
  return existsSync(join(dataDir(), "restore-pending", "READY"));
}

export interface StageResult {
  createdAt: string;
  spaces: number;
  migrations: number;
}

/** dryRun: run EVERY check (decrypt, hashes, no extra files, integrity, FK, schema compatibility, keyring) and stage nothing. */
export async function stageRestore(name: string, passphrase: string, opts: { dryRun?: boolean } = {}): Promise<StageResult> {
  if (!SAFE_NAME.test(name) || !existsSync(backupPath(name))) throw new Error("not_found");
  const tmp = mkdtempSync(join(dataDir(), "tmp-restore-"));
  try {
    const tgz = join(tmp, "a.tgz");
    await decryptFile(backupPath(name), tgz, passphrase);
    const x = join(tmp, "x");
    mkdirSync(x);
    // tar filter: refuse anything that is not a plain file/dir inside the archive root
    await tar.x({ file: tgz, cwd: x, filter: (p, entry) => !("type" in entry) || ["File", "Directory"].includes((entry as any).type) });
    const manifest = JSON.parse(readFileSync(join(x, "manifest.json"), "utf8")) as Manifest;
    if (manifest.format !== FORMAT) throw new Error("backup_format_unsupported");
    for (const [rel, hash] of Object.entries(manifest.files)) {
      if (rel.includes("..") || !existsSync(join(x, rel)) || sha(join(x, rel)) !== hash) throw new Error("backup_hash_mismatch");
    }
    for (const f of walk(x)) if (f !== "manifest.json" && !(f in manifest.files)) throw new Error("backup_unexpected_file");
    const snap = new Database(join(x, "app.db"), { readonly: true });
    try {
      if (snap.pragma("integrity_check", { simple: true }) !== "ok") throw new Error("backup_db_corrupt");
      if ((snap.pragma("foreign_key_check") as unknown[]).length > 0) throw new Error("backup_db_fk_violation");
      const known = new Set(knownMigrations());
      if ((snap.prepare("SELECT name FROM _migrations").all() as { name: string }[]).some((m) => !known.has(m.name))) {
        throw new Error("backup_from_newer_version");
      }
    } finally {
      snap.close();
    }
    if (manifest.keyring === "file" && !existsSync(join(x, "secrets.keyring.json"))) throw new Error("backup_keyring_missing");
    if (opts.dryRun) return { createdAt: manifest.createdAt, spaces: existsSync(join(x, "finance")) ? readdirSync(join(x, "finance")).length : 0, migrations: manifest.migrations.length };
    const staged = join(dataDir(), "restore-pending");
    rmSync(staged, { recursive: true, force: true });
    renameSync(x, staged);
    writeFileSync(join(staged, "READY"), manifest.createdAt);
    const spaces = existsSync(join(staged, "finance")) ? readdirSync(join(staged, "finance")).length : 0;
    return { createdAt: manifest.createdAt, spaces, migrations: manifest.migrations.length };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

export function cancelStagedRestore() {
  rmSync(join(dataDir(), "restore-pending"), { recursive: true, force: true });
}

export function enforceRetention(keep: number) {
  for (const b of listBackups().slice(Math.max(1, keep))) unlinkSync(backupPath(b.name));
}
