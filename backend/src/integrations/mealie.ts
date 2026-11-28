// Mealie REST API (Bearer API token). Recipes and the meal plan live here. Targets the v2 household
// meal-plan route; older v1 instances (/api/groups/mealplans) are tried as a fallback.
import { env } from "../config/env.js";

let lastError: string | null = null;
export const mealieAvailable = () => env.mealie.enabled && !!env.mealie.baseUrl && !!env.mealie.apiKey;
export const mealieLastError = () => lastError;

export async function mealie<T = any>(method: "GET" | "POST" | "DELETE", path: string, body?: unknown): Promise<T> {
  if (!mealieAvailable()) throw new Error("mealie_unavailable");
  try {
    const res = await fetch(new URL(path, env.mealie.baseUrl), {
      method,
      headers: { authorization: `Bearer ${env.mealie.apiKey}`, "content-type": "application/json", accept: "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
      redirect: "error",
    });
    const text = await res.text();
    const data = text ? JSON.parse(text) : null;
    if (!res.ok) throw Object.assign(new Error(`mealie_http_${res.status}`), { status: res.status });
    lastError = null;
    return data as T;
  } catch (err) {
    lastError = err instanceof Error ? err.message : String(err);
    throw err;
  }
}

export async function mealPlanPath(): Promise<string> {
  try {
    await mealie("GET", "/api/households/mealplans?perPage=1");
    return "/api/households/mealplans";
  } catch (e: any) {
    if (e?.status === 404) return "/api/groups/mealplans";
    throw e;
  }
}
