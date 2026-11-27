// Encrypted secret storage (L1-C). AES-256-GCM, versioned keys.
//
// Keys live OUTSIDE the SQLite file (a DB backup alone must not reveal
// secrets): env SECRETS_KEY (base64, 32 bytes) if set, else a key file next to
// the database, created 0600 on first use. The key file is a JSON keyring so
// old ciphertexts stay readable after rotation:
//   { "current": "k2", "keys": { "k1": "<b64>", "k2": "<b64>" } }
// Ciphertext format: "<keyId>:<iv b64>:<tag b64>:<data b64>".
// Losing the keyring = losing the secrets (re-enter them in the UI); the
// backup runbook must save the keyring separately from the DB.

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { env } from "../config/env.js";

interface Keyring {
  current: string;
  keys: Record<string, string>;
}

let ring: Keyring | null = null;

function keyFilePath(): string {
  return process.env.SECRETS_KEYRING_PATH ?? join(dirname(env.dbPath), "secrets.keyring.json");
}

function loadRing(): Keyring {
  if (ring) return ring;
  const envKey = process.env.SECRETS_KEY;
  if (envKey) {
    if (Buffer.from(envKey, "base64").length !== 32) throw new Error("SECRETS_KEY must be 32 bytes, base64-encoded");
    ring = { current: "env", keys: { env: envKey } };
    return ring;
  }
  const path = keyFilePath();
  if (existsSync(path)) {
    ring = JSON.parse(readFileSync(path, "utf8")) as Keyring;
  } else {
    mkdirSync(dirname(path), { recursive: true });
    ring = { current: "k1", keys: { k1: randomBytes(32).toString("base64") } };
    persist();
  }
  return ring;
}

function persist() {
  const path = keyFilePath();
  writeFileSync(path, JSON.stringify(ring), { mode: 0o600 });
  try {
    chmodSync(path, 0o600);
  } catch {
    /* best effort on exotic filesystems */
  }
}

export function currentKeyId(): string {
  return loadRing().current;
}

export function encryptSecret(plain: string): string {
  const r = loadRing();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", Buffer.from(r.keys[r.current], "base64"), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [r.current, iv.toString("base64"), cipher.getAuthTag().toString("base64"), data.toString("base64")].join(":");
}

export function decryptSecret(blob: string): string {
  const [id, iv, tag, data] = blob.split(":");
  const key = loadRing().keys[id];
  if (!key || !iv || !tag || !data) throw new Error("secret_key_unavailable");
  const d = createDecipheriv("aes-256-gcm", Buffer.from(key, "base64"), Buffer.from(iv, "base64"));
  d.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([d.update(Buffer.from(data, "base64")), d.final()]).toString("utf8");
}

// Adds a fresh key and makes it current. Caller re-encrypts stored secrets
// (see integrations/settings.ts rotateAll); old keys stay for old backups.
export function addRotationKey(): string {
  if (process.env.SECRETS_KEY) throw new Error("rotation_unsupported_with_env_key");
  const r = loadRing();
  const id = `k${Object.keys(r.keys).length + 1}`;
  r.keys[id] = randomBytes(32).toString("base64");
  r.current = id;
  persist();
  return id;
}

// Test hook.
export function resetVaultForTests() {
  ring = null;
}
