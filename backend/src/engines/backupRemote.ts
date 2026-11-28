// Off-server copy of backups to a WebDAV target (NAS, Nextcloud…). The archive is ALREADY encrypted with the backup
// passphrase before it leaves the server; the WebDAV password is stored encrypted in the vault and never returned.
import { createReadStream, statSync } from "node:fs";
import { Readable } from "node:stream";
import { db } from "../db/client.js";
import { decryptSecret, encryptSecret } from "../secrets/vault.js";
import { backupPath, isSafeName } from "./systemBackup.js";

const get = (k: string) => (db.prepare("SELECT value FROM app_settings WHERE key = ?").get(k) as { value: string } | undefined)?.value;
const set = (k: string, v: string) => db.prepare("INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(k, v);

export interface RemoteSettings { enabled: boolean; url: string; username: string; passwordSet: boolean; last: { at: string; ok: boolean; message: string } | null }
export function readRemote(): RemoteSettings {
  const last = get("backup.remote.last");
  return { enabled: get("backup.remote.enabled") === "1", url: get("backup.remote.url") ?? "", username: get("backup.remote.user") ?? "", passwordSet: !!get("backup.remote.pass"), last: last ? JSON.parse(last) : null };
}
export function validateRemoteUrl(u: string): string | null {
  try { const x = new URL(u); if (x.protocol !== "https:" && x.protocol !== "http:") return "invalid_url_scheme"; if (x.username || x.password) return "url_must_not_contain_credentials"; return null; } catch { return "invalid_url"; }
}
export function saveRemote(i: { enabled: boolean; url: string; username: string; password?: string }) {
  set("backup.remote.enabled", i.enabled ? "1" : "0"); set("backup.remote.url", i.url.replace(/\/+$/, "")); set("backup.remote.user", i.username);
  if (i.password) set("backup.remote.pass", encryptSecret(i.password));
}
const record = (ok: boolean, message: string) => { set("backup.remote.last", JSON.stringify({ at: new Date().toISOString(), ok, message })); return { ok, message }; };
const auth = () => `Basic ${Buffer.from(`${get("backup.remote.user") ?? ""}:${get("backup.remote.pass") ? decryptSecret(get("backup.remote.pass")!) : ""}`).toString("base64")}`;

async function put(path: string, body: Readable | string, length: number) {
  const res = await fetch(`${get("backup.remote.url")}/${path}`, {
    method: "PUT", headers: { authorization: auth(), "content-type": "application/octet-stream", "content-length": String(length) },
    body: typeof body === "string" ? body : (Readable.toWeb(body) as ReadableStream), duplex: "half", signal: AbortSignal.timeout(30 * 60_000), redirect: "error",
  } as RequestInit);
  if (res.status === 401 || res.status === 403) throw new Error("remote_unauthorized");
  if (!res.ok) throw new Error(`remote_http_${res.status}`);
}

// Sends one archive; the outcome (success OR failure) is recorded and returned — a failed copy is never reported as done.
export async function sendToRemote(name: string): Promise<{ ok: boolean; message: string }> {
  const cfg = readRemote();
  if (!cfg.enabled || !cfg.url) return { ok: false, message: "remote_disabled" };
  if (!isSafeName(name)) return { ok: false, message: "not_found" };
  try {
    await put(name, createReadStream(backupPath(name)), statSync(backupPath(name)).size);
    return record(true, `${name} envoyé`);
  } catch (e) {
    return record(false, e instanceof Error ? e.message : "remote_failed");
  }
}

export async function testRemote(): Promise<{ ok: boolean; message: string }> {
  try {
    await put(".md-connection-test", "ok", 2);
    await fetch(`${get("backup.remote.url")}/.md-connection-test`, { method: "DELETE", headers: { authorization: auth() }, signal: AbortSignal.timeout(15_000) }).catch(() => undefined);
    return record(true, "connexion et écriture vérifiées");
  } catch (e) {
    return record(false, e instanceof Error ? e.message : "remote_failed");
  }
}
