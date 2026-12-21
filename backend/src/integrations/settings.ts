// Applies UI-managed integration settings (DB + vault) over `env`, and
// exposes the masked view returned to the admin UI.

import { env } from "../config/env.js";
import { db } from "../db/client.js";
import { decryptSecret, encryptSecret, addRotationKey, currentKeyId } from "../secrets/vault.js";
import { INTEGRATIONS, findIntegration, type FieldDef, type IntegrationDef } from "./catalog.js";

interface Row {
  integration: string;
  enabled: number | null;
  config: string;
  secrets: string;
  updated_at: string;
  last_test_at: string | null;
  last_test_ok: number | null;
  last_test_message: string | null;
}

const row = (id: string) => db.prepare("SELECT * FROM integration_settings WHERE integration = ?").get(id) as Row | undefined;
const section = (id: string) => (env as any)[id] as Record<string, unknown>;

export function validateUrl(value: string): string | null {
  try {
    const u = new URL(value);
    if (u.protocol !== "http:" && u.protocol !== "https:") return "invalid_url_scheme";
    if (u.username || u.password) return "url_must_not_contain_credentials";
    return null;
  } catch {
    return "invalid_url";
  }
}

// Text and URL fields are trimmed (a pasted trailing space or newline made a valid user name fail authentication).
// Secrets are never altered.
function coerce(f: FieldDef, v: unknown): unknown {
  return f.kind === "bool" ? v === true : String(v ?? "").trim();
}

export function applyIntegration(def: IntegrationDef): void {
  const r = row(def.id);
  if (!r) return;
  const target = section(def.id);
  if (r.enabled !== null) target.enabled = r.enabled === 1;
  const config = JSON.parse(r.config) as Record<string, unknown>;
  const secrets = JSON.parse(r.secrets) as Record<string, string>;
  for (const f of def.fields) {
    if (f.kind === "secret") {
      if (secrets[f.key]) {
        try {
          target[f.key] = decryptSecret(secrets[f.key]);
        } catch {
          target[f.key] = ""; // unreadable (key lost): integration reports unavailable, never crashes
        }
      }
    } else if (f.key in config) {
      target[f.key] = coerce(f, config[f.key]);
    }
  }
}

export function applyAllIntegrationSettings(): void {
  for (const def of INTEGRATIONS) applyIntegration(def);
}

export interface SaveInput {
  enabled?: boolean;
  config?: Record<string, unknown>;
  // undefined/absent = keep, "" or null = clear, string = replace
  secrets?: Record<string, string | null>;
}

export function saveIntegration(id: string, input: SaveInput, userId: string): { error?: string } {
  const def = findIntegration(id);
  if (!def) return { error: "not_found" };
  const existing = row(id);
  const config = existing ? (JSON.parse(existing.config) as Record<string, unknown>) : {};
  const secrets = existing ? (JSON.parse(existing.secrets) as Record<string, string>) : {};

  for (const [k, v] of Object.entries(input.config ?? {})) {
    const f = def.fields.find((x) => x.key === k && x.kind !== "secret");
    if (!f) return { error: "unknown_field" };
    if (f.kind === "url" && v) {
      const bad = validateUrl(String(v));
      if (bad) return { error: bad };
    }
    config[k] = coerce(f, v);
  }
  for (const [k, v] of Object.entries(input.secrets ?? {})) {
    const f = def.fields.find((x) => x.key === k && x.kind === "secret");
    if (!f) return { error: "unknown_field" };
    if (v === null || v === "") delete secrets[k];
    else secrets[k] = encryptSecret(v);
  }
  db.prepare(
    `INSERT INTO integration_settings (integration, enabled, config, secrets, updated_at, updated_by)
     VALUES (?, ?, ?, ?, datetime('now'), ?)
     ON CONFLICT(integration) DO UPDATE SET
       enabled = COALESCE(excluded.enabled, integration_settings.enabled),
       config = excluded.config, secrets = excluded.secrets,
       updated_at = datetime('now'), updated_by = excluded.updated_by,
       last_test_at = NULL, last_test_ok = NULL, last_test_message = NULL`
  ).run(id, input.enabled === undefined ? null : input.enabled ? 1 : 0, JSON.stringify(config), JSON.stringify(secrets), userId);

  // Clearing a field must also clear it at runtime (env default was the old value).
  const target = section(id);
  for (const f of def.fields) {
    if (f.kind === "secret" && !secrets[f.key] && input.secrets && f.key in input.secrets) target[f.key] = "";
  }
  applyIntegration(def);
  return {};
}

export async function testIntegration(id: string) {
  const def = findIntegration(id);
  if (!def) return null;
  const start = Date.now();
  let result;
  const t = section(id);
  const missing = def.fields.filter((f) => f.required && !t[f.key]).map((f) => f.label);
  try {
    // Never report success (or a vague failure) for something that cannot run.
    if (!t.enabled) result = { ok: false, message: "Intégration désactivée" };
    else if (missing.length) result = { ok: false, message: `Configuration incomplète : ${missing.join(", ")}` };
    else result = await def.test();
  } catch (err) {
    result = { ok: false, message: err instanceof Error ? err.message : "test_failed" };
  }
  const message = `${result.message} (${Date.now() - start} ms)`;
  db.prepare(
    `INSERT INTO integration_settings (integration, config, secrets, last_test_at, last_test_ok, last_test_message)
     VALUES (?, '{}', '{}', datetime('now'), ?, ?)
     ON CONFLICT(integration) DO UPDATE SET last_test_at = datetime('now'), last_test_ok = excluded.last_test_ok, last_test_message = excluded.last_test_message`
  ).run(id, result.ok ? 1 : 0, message);
  return { ok: result.ok, message };
}

// Masked, secret-free description for the admin UI.
export function describeIntegrations() {
  return INTEGRATIONS.map((def) => {
    const r = row(def.id);
    const secrets = r ? (JSON.parse(r.secrets) as Record<string, string>) : {};
    const t = section(def.id);
    return {
      id: def.id,
      label: def.label,
      description: def.description,
      enabled: !!t.enabled,
      source: r ? "ui" : "env",
      fields: def.fields.map((f) => ({
        key: f.key, label: f.label, kind: f.kind, required: !!f.required, help: f.help ?? null, ...(f.options ? { options: f.options } : {}),
        value: f.kind === "secret" ? null : (t[f.key] ?? (f.kind === "bool" ? false : "")),
        secretSet: f.kind === "secret" ? !!t[f.key] : undefined,
      })),
      lastTest: r?.last_test_at ? { at: r.last_test_at, ok: r.last_test_ok === 1, message: r.last_test_message } : null,
    };
  });
}

// Re-encrypts every stored secret with a fresh key; old keys remain in the
// keyring so older database backups stay restorable.
export function rotateSecrets(): { keyId: string; reencrypted: number } {
  const rows = db.prepare("SELECT integration, secrets FROM integration_settings").all() as { integration: string; secrets: string }[];
  const plain = rows.map((r) => ({ id: r.integration, s: Object.fromEntries(Object.entries(JSON.parse(r.secrets) as Record<string, string>).map(([k, v]) => [k, decryptSecret(v)])) }));
  const keyId = addRotationKey();
  let n = 0;
  const tx = db.transaction(() => {
    for (const p of plain) {
      const enc = Object.fromEntries(Object.entries(p.s).map(([k, v]) => [k, encryptSecret(v)]));
      n += Object.keys(enc).length;
      db.prepare("UPDATE integration_settings SET secrets = ? WHERE integration = ?").run(JSON.stringify(enc), p.id);
    }
  });
  tx();
  return { keyId, reencrypted: n };
}

export { currentKeyId };
