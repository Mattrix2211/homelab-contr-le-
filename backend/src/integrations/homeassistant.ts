import { env } from "../config/env.js";

let lastError: string | null = null;

export function homeAssistantAvailable(): boolean {
  return env.homeassistant.enabled && !!env.homeassistant.baseUrl && !!env.homeassistant.token;
}

export function homeAssistantLastError(): string | null {
  return lastError;
}

export interface HomeAssistantStatus {
  version: string;
  online: boolean;
}

export async function getStatus(): Promise<HomeAssistantStatus | null> {
  if (!homeAssistantAvailable()) return null;
  try {
    const res = await fetch(new URL("/api/config", env.homeassistant.baseUrl), {
      headers: { Authorization: `Bearer ${env.homeassistant.token}` },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) throw new Error(`home assistant http ${res.status}`);
    const data = (await res.json()) as any;
    lastError = null;
    return { version: data.version, online: true };
  } catch (err) {
    lastError = err instanceof Error ? err.message : String(err);
    return null;
  }
}

export interface EntitiesSummary {
  totalEntities: number;
  unavailableCount: number;
  unavailableEntities: { entityId: string; friendlyName: string }[];
}

export async function getEntitiesSummary(): Promise<EntitiesSummary | null> {
  if (!homeAssistantAvailable()) return null;
  try {
    const res = await fetch(new URL("/api/states", env.homeassistant.baseUrl), {
      headers: { Authorization: `Bearer ${env.homeassistant.token}` },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) throw new Error(`home assistant http ${res.status}`);
    const states = (await res.json()) as any[];
    lastError = null;
    const unavailable = states.filter((s) => s.state === "unavailable" || s.state === "unknown");
    return {
      totalEntities: states.length,
      unavailableCount: unavailable.length,
      unavailableEntities: unavailable.slice(0, 25).map((s) => ({
        entityId: s.entity_id,
        friendlyName: s.attributes?.friendly_name ?? s.entity_id,
      })),
    };
  } catch (err) {
    lastError = err instanceof Error ? err.message : String(err);
    return null;
  }
}

export async function callService(domain: string, service: string, data: Record<string, unknown> = {}) {
  if (!homeAssistantAvailable()) throw new Error("home_assistant_unavailable");
  const res = await fetch(new URL(`/api/services/${domain}/${service}`, env.homeassistant.baseUrl), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.homeassistant.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`home assistant http ${res.status}`);
}

// Typed Home Assistant REST call for user-facing code (Maison & énergie): unlike the monitoring helpers above,
// it throws so a route can answer 503 (not configured / unreachable) instead of showing invented values.
// Tested against the simulator scripts/demo/fake-ha.mjs only, NOT against a real Home Assistant.
export async function ha<T = unknown>(method: "GET" | "POST", path: string, body?: unknown, timeoutMs = 8000): Promise<T> {
  if (!homeAssistantAvailable()) throw new Error("home_assistant_unavailable");
  let res: Response;
  try {
    res = await fetch(new URL(path, env.homeassistant.baseUrl), {
      method,
      headers: { Authorization: `Bearer ${env.homeassistant.token}`, "Content-Type": "application/json", Accept: "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
      redirect: "error",
    });
  } catch (err) {
    lastError = err instanceof Error ? err.message : String(err);
    throw new Error("home_assistant_unreachable");
  }
  if (!res.ok) {
    lastError = `home assistant http ${res.status}`;
    throw new Error(`home_assistant_http_${res.status}`);
  }
  lastError = null;
  const text = await res.text();
  try {
    return (text ? JSON.parse(text) : null) as T;
  } catch {
    throw new Error("home_assistant_bad_response");
  }
}
