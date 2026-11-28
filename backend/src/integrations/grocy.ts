// Grocy REST API (https://demo.grocy.info/api, header GROCY-API-KEY). Stock and the shopping list live
// here and ONLY here. Calls throw typed errors: callers are user actions that must report failure,
// monitoring-style callers use grocyAvailable()/grocyLastError().
import { env } from "../config/env.js";

let lastError: string | null = null;
export const grocyAvailable = () => env.grocy.enabled && !!env.grocy.baseUrl && !!env.grocy.apiKey;
export const grocyLastError = () => lastError;

export async function grocy<T = any>(method: "GET" | "POST" | "PUT" | "DELETE", path: string, body?: unknown): Promise<T> {
  if (!grocyAvailable()) throw new Error("grocy_unavailable");
  try {
    const res = await fetch(new URL(path, env.grocy.baseUrl), {
      method,
      headers: { "GROCY-API-KEY": env.grocy.apiKey, "content-type": "application/json", accept: "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
      redirect: "error",
    });
    const text = await res.text();
    const data = text ? JSON.parse(text) : null;
    if (!res.ok) throw new Error(`grocy_http_${res.status}${data?.error_message ? `:${String(data.error_message).slice(0, 120)}` : ""}`);
    lastError = null;
    return data as T;
  } catch (err) {
    lastError = err instanceof Error ? err.message : String(err);
    throw err;
  }
}
