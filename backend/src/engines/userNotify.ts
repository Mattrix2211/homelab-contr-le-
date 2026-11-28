// Personal notifications: in-app list + the user's OWN channels (Discord webhook / Home Assistant notify service).
// Nothing here ever uses the shared, admin-configured alert channels, so a private reminder cannot leak to the household.
import { randomUUID } from "node:crypto";
import { db } from "../db/client.js";
import { decryptSecret, encryptSecret } from "../secrets/vault.js";
import { callService } from "../integrations/homeassistant.js";

export function notify(userId: string, n: { title: string; body?: string; link?: string }) {
  db.prepare("INSERT INTO user_notifications (id, user_id, title, body, link) VALUES (?, ?, ?, ?, ?)").run(randomUUID(), userId, n.title, n.body ?? "", n.link ?? null);
}
export const listNotifications = (userId: string, limit = 30) =>
  db.prepare("SELECT id, title, body, link, created_at AS createdAt, read_at AS readAt FROM user_notifications WHERE user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?").all(userId, limit);
export const markAllRead = (userId: string) => db.prepare("UPDATE user_notifications SET read_at = datetime('now') WHERE user_id = ? AND read_at IS NULL").run(userId).changes;

export type ChannelKind = "discord" | "homeassistant";
export function getChannels(userId: string) {
  return (db.prepare("SELECT kind, enabled, last_test_at AS lastTestAt, last_test_ok AS lastTestOk FROM user_channels WHERE user_id = ?").all(userId) as any[]).map((c) => ({ ...c, enabled: !!c.enabled, lastTestOk: c.lastTestOk === null ? null : !!c.lastTestOk }));
}
export function setChannel(userId: string, kind: ChannelKind, target: string | null, enabled: boolean) {
  if (target === null) {
    db.prepare("UPDATE user_channels SET enabled = ? WHERE user_id = ? AND kind = ?").run(enabled ? 1 : 0, userId, kind);
    return;
  }
  db.prepare("INSERT INTO user_channels (user_id, kind, target, enabled) VALUES (?, ?, ?, ?) ON CONFLICT(user_id, kind) DO UPDATE SET target = excluded.target, enabled = excluded.enabled, last_test_at = NULL, last_test_ok = NULL")
    .run(userId, kind, encryptSecret(target), enabled ? 1 : 0);
}
export const removeChannel = (userId: string, kind: ChannelKind) => db.prepare("DELETE FROM user_channels WHERE user_id = ? AND kind = ?").run(userId, kind).changes > 0;

async function send(kind: ChannelKind, target: string, title: string, body: string) {
  if (kind === "discord") {
    const res = await fetch(target, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ content: `**${title}**${body ? `\n${body}` : ""}` }), signal: AbortSignal.timeout(6000), redirect: "error" });
    if (!res.ok) throw new Error(`discord_http_${res.status}`);
  } else {
    await callService("notify", target, { title, message: body || title });
  }
}

// Real delivery result: a failure is returned/recorded, never reported as success.
export async function deliver(userId: string, title: string, body: string): Promise<{ kind: ChannelKind; ok: boolean; error?: string }[]> {
  const rows = db.prepare("SELECT kind, target FROM user_channels WHERE user_id = ? AND enabled = 1").all(userId) as { kind: ChannelKind; target: string }[];
  const out: { kind: ChannelKind; ok: boolean; error?: string }[] = [];
  for (const r of rows) {
    try { await send(r.kind, decryptSecret(r.target), title, body); out.push({ kind: r.kind, ok: true }); }
    catch (e) { out.push({ kind: r.kind, ok: false, error: e instanceof Error ? e.message : "failed" }); }
  }
  return out;
}

export async function testChannel(userId: string, kind: ChannelKind) {
  const row = db.prepare("SELECT target FROM user_channels WHERE user_id = ? AND kind = ?").get(userId, kind) as { target: string } | undefined;
  if (!row) throw new Error("not_found");
  let ok = true, error: string | undefined;
  try { await send(kind, decryptSecret(row.target), "Master Dashboard", "Notification de test : tout fonctionne."); }
  catch (e) { ok = false; error = e instanceof Error ? e.message : "failed"; }
  db.prepare("UPDATE user_channels SET last_test_at = datetime('now'), last_test_ok = ? WHERE user_id = ? AND kind = ?").run(ok ? 1 : 0, userId, kind);
  return { ok, error };
}
