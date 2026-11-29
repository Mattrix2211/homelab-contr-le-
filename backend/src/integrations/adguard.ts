import { env } from "../config/env.js";

// AdGuard Home: HTTP Basic authentication on every request, as documented by AdGuard Home's own API (OpenAPI `basicAuth`).
// Deliberately STATELESS: no session cookie is cached, so changing the user name/password (or restarting AdGuard Home, which
// invalidates its sessions) takes effect on the very next call instead of leaving a stale session behind.
// Credentials are read from `env.adguard` at call time and never appear in an error message or a log line.

let lastError: string | null = null;

export function adguardAvailable(): boolean {
  return env.adguard.enabled && !!env.adguard.baseUrl;
}

export function adguardLastError(): string | null {
  return lastError;
}

// Keeps a base path (AdGuard Home served under a prefix by a reverse proxy): `new URL("/control/x", base)` would drop it.
export function adguardUrl(path: string): URL {
  const base = env.adguard.baseUrl.trim();
  return new URL(`${base.replace(/\/+$/, "")}/${path.replace(/^\/+/, "")}`);
}

function authHeaders(): Record<string, string> {
  const user = env.adguard.username;
  const pass = env.adguard.password;
  if (!user) {
    // No user configured = AdGuard Home without login. A password alone is a configuration error, never silently ignored.
    if (pass) throw new Error("adguard : utilisateur manquant (un mot de passe est enregistré)");
    return {};
  }
  return { Authorization: `Basic ${Buffer.from(`${user}:${pass}`, "utf8").toString("base64")}` };
}

function httpError(status: number): Error {
  if (status === 401) return new Error("adguard http 401 : identifiants refusés par AdGuard Home (vérifier l'utilisateur et le mot de passe)");
  if (status === 429) return new Error("adguard http 429 : trop de tentatives, AdGuard Home bloque temporairement cette adresse");
  return new Error(`adguard http ${status}`);
}

async function ag<T = any>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const headers = { "Content-Type": "application/json", ...authHeaders() };
  let res: Response;
  try {
    res = await fetch(adguardUrl(path), {
      method: init?.method ?? "GET",
      headers,
      body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(5000),
      redirect: "error", // never replay credentials on a redirect
    });
  } catch (err) {
    const cause = (err as { cause?: { code?: string; message?: string } })?.cause;
    throw new Error(`adguard injoignable (${cause?.code ?? cause?.message ?? (err instanceof Error ? err.message : "erreur réseau")})`);
  }
  if (!res.ok) throw httpError(res.status);
  const text = await res.text();
  if (!text) return undefined as T;
  // Mutations answer a plain-text "OK" (not JSON) on a real instance: only parse what announces itself as JSON.
  if (!(res.headers.get("content-type") ?? "").includes("json")) return text as T;
  return JSON.parse(text) as T;
}

export interface AdGuardStats {
  numDnsQueries: number;
  numBlockedFiltering: number;
  blockedPercent: number;
  protectionEnabled: boolean;
  topClients: { name: string; count: number }[];
}

export async function getStats(): Promise<AdGuardStats | null> {
  if (!adguardAvailable()) return null;
  try {
    const [stats, status] = await Promise.all([ag<any>("/control/stats"), ag<any>("/control/status")]);
    lastError = null;
    const topClients = (stats.top_clients ?? []).slice(0, 5).map((entry: Record<string, number>) => {
      const [name, count] = Object.entries(entry)[0] ?? ["unknown", 0];
      return { name, count };
    });
    return {
      numDnsQueries: stats.num_dns_queries ?? 0,
      numBlockedFiltering: stats.num_blocked_filtering ?? 0,
      blockedPercent: stats.num_dns_queries ? (stats.num_blocked_filtering / stats.num_dns_queries) * 100 : 0,
      protectionEnabled: !!status.protection_enabled,
      topClients,
    };
  } catch (err) {
    lastError = err instanceof Error ? err.message : String(err);
    return null;
  }
}

export async function setProtection(enabled: boolean): Promise<void> {
  if (!adguardAvailable()) throw new Error("adguard_unavailable");
  await ag("/control/protection", { method: "POST", body: { enabled, duration: 0 } });
}
