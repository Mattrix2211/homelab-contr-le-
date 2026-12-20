// Docker access goes ONLY through the isolated docker-agent (see /agent): the
// backend holds no Docker socket. Requests are HMAC-signed (key = secret
// `env.docker.agentKey`, editable in the UI vault) with a timestamp and a
// single-use nonce; the agent exposes a closed set of operations.

import { createHash, createHmac, randomBytes } from "node:crypto";
import { env } from "../config/env.js";
import type { ContainerInfo } from "../types.js";

let lastError: string | null = null;

export function dockerAvailable(): boolean {
  return env.docker.enabled && !!env.docker.agentUrl && !!env.docker.agentKey;
}

export function dockerLastError(): string | null {
  return lastError;
}

async function signedFetch(method: "GET" | "POST", path: string, body?: unknown, timeoutMs = 15_000): Promise<{ status: number; json: any }> {
  const payload = body === undefined ? "" : JSON.stringify(body);
  const ts = String(Date.now());
  const nonce = randomBytes(16).toString("hex");
  const sig = createHmac("sha256", env.docker.agentKey)
    .update([method, path, ts, nonce, createHash("sha256").update(payload).digest("hex")].join("\n"))
    .digest("hex");
  const res = await fetch(new URL(path, env.docker.agentUrl), {
    method,
    headers: { "x-agent-ts": ts, "x-agent-nonce": nonce, "x-agent-sig": sig, "content-type": "application/json" },
    body: payload || undefined,
    signal: AbortSignal.timeout(timeoutMs),
    redirect: "error",
  });
  return { status: res.status, json: (await res.json().catch(() => ({}))) as any };
}

async function agent<T>(method: "GET" | "POST", path: string, body?: unknown, timeoutMs = 15_000): Promise<T> {
  const { status, json } = await signedFetch(method, path, body, timeoutMs);
  if (status < 200 || status >= 300) throw new Error(json.error ? `agent_${json.error}` : `agent_http_${status}`);
  return json as T;
}

// Staged read-only probe for the diagnostics: each stage answers ONE question, later stages are skipped when an earlier one fails.
//   connectivity  can the agent be reached at all (unauthenticated /v1/health)?
//   auth          does it accept our signed request (key, clock)?
//   engine        does it answer the container listing (Docker engine behind the agent)?
//   containers    how many containers does it report (agent scope included)?
export type ProbeStage = "ok" | "fail" | "skipped";
export interface DockerProbe { connectivity: { status: ProbeStage; detail: string }; auth: { status: ProbeStage; detail: string }; engine: { status: ProbeStage; detail: string }; containers: { status: ProbeStage; count: number; detail: string } }
export async function probeDocker(): Promise<DockerProbe> {
  const skipped = (detail: string) => ({ status: "skipped" as ProbeStage, detail });
  const out: DockerProbe = { connectivity: skipped(""), auth: skipped(""), engine: skipped(""), containers: { status: "skipped", count: 0, detail: "" } };
  const reason = "Non vérifié : l'étape précédente a échoué";
  try {
    const res = await fetch(new URL("/v1/health", env.docker.agentUrl), { signal: AbortSignal.timeout(5000), redirect: "error" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    out.connectivity = { status: "ok", detail: "L'agent répond" };
  } catch (e) {
    out.connectivity = { status: "fail", detail: `Agent injoignable (${e instanceof Error ? e.message : "erreur réseau"})` };
    out.auth = skipped(reason); out.engine = skipped(reason); out.containers = { status: "skipped", count: 0, detail: reason };
    return out;
  }
  let r: { status: number; json: any };
  try { r = await signedFetch("GET", "/v1/containers", undefined, 30_000); }
  catch (e) {
    out.auth = skipped(reason); out.engine = { status: "fail", detail: `Pas de réponse à la liste des conteneurs (${e instanceof Error ? e.message : "erreur"})` };
    out.containers = { status: "skipped", count: 0, detail: reason };
    return out;
  }
  if (r.status === 401 || r.status === 409) {
    const code = String(r.json?.error ?? "unauthorized");
    out.auth = { status: "fail", detail: code === "stale_request" ? "Requête rejetée : horloges désynchronisées entre Squale et l'agent" : code === "replay" ? "Requête rejetée (rejeu)" : "Clé de l'agent refusée : vérifier la clé secrète des deux côtés" };
    out.engine = skipped(reason); out.containers = { status: "skipped", count: 0, detail: reason };
    return out;
  }
  out.auth = { status: "ok", detail: "Requête signée acceptée" };
  if (r.status < 200 || r.status >= 300) {
    out.engine = { status: "fail", detail: `Le moteur Docker n'a pas répondu via l'agent (${r.json?.error ?? `HTTP ${r.status}`})` };
    out.containers = { status: "skipped", count: 0, detail: reason };
    return out;
  }
  out.engine = { status: "ok", detail: "Le moteur Docker répond via l'agent" };
  const n = Array.isArray(r.json?.containers) ? r.json.containers.length : 0;
  out.containers = { status: n > 0 ? "ok" : "fail", count: n, detail: n > 0 ? `${n} conteneur(s) remonté(s) par l'agent` : "Aucun conteneur remonté : périmètre de l'agent vide ou moteur sans conteneur" };
  return out;
}

export async function listContainers(): Promise<ContainerInfo[]> {
  if (!dockerAvailable()) return [];
  try {
    const out = await agent<{ containers: ContainerInfo[] }>("GET", "/v1/containers", undefined, 30_000);
    lastError = null;
    return out.containers;
  } catch (err) {
    lastError = err instanceof Error ? err.message : String(err);
    return [];
  }
}

export async function getContainerLogs(id: string, tail = 200): Promise<string> {
  if (!dockerAvailable()) throw new Error("docker_unavailable");
  const out = await agent<{ logs: string }>("GET", `/v1/containers/${encodeURIComponent(id)}/logs?tail=${Math.floor(tail)}`);
  return out.logs;
}

export interface ContainerDetail {
  restartCount: number; restartPolicy: string; startedAt: string | null; finishedAt: string | null; exitCode: number | null; oomKilled: boolean;
  health: { status: string; failingStreak: number; lastCheckAt: string | null } | null; image: string; imageId: string;
  memoryLimitMb: number | null; cpuLimitCores: number | null;
  mounts: { type: string; name: string | null; destination: string; rw: boolean }[]; networks: { name: string; ip: string | null }[]; ports: string[];
}
export async function getContainerDetail(id: string): Promise<ContainerDetail | null> {
  if (!dockerAvailable()) return null;
  try { return (await agent<{ detail: ContainerDetail }>("GET", `/v1/containers/${encodeURIComponent(id)}/inspect`)).detail; }
  catch (err) { lastError = err instanceof Error ? err.message : String(err); return null; }
}
export interface DockerUsage {
  images: { count: number; sizeBytes: number; unusedCount: number; reclaimableBytes: number; unused: { id: string; tags: string[]; sizeBytes: number }[] };
  buildCache: { count: number; sizeBytes: number; reclaimableBytes: number };
  volumes: { count: number; sizeBytes: number; unusedCount: number; reclaimableBytes: number };
  measuredAt: string;
}
export async function getDockerUsage(): Promise<DockerUsage | null> {
  if (!dockerAvailable()) return null;
  try { return (await agent<{ usage: DockerUsage }>("GET", "/v1/usage", undefined, 30_000)).usage; }
  catch (err) { lastError = err instanceof Error ? err.message : String(err); return null; }
}

export type ContainerAction = "start" | "stop" | "restart" | "pause" | "unpause";

/** Registered by engines/actions.ts: a last check on the real call, independent of the route/automation/quick-action that got here. */
let containerGuard: ((id: string, action: ContainerAction) => string | null) | null = null;
export function setContainerActionGuard(fn: typeof containerGuard) { containerGuard = fn; }

export async function performContainerAction(id: string, action: ContainerAction): Promise<void> {
  if (!dockerAvailable()) throw new Error("docker_unavailable");
  const refused = containerGuard?.(id, action);
  if (refused) throw Object.assign(new Error("protected_resource"), { status: 409 });
  await agent("POST", `/v1/containers/${encodeURIComponent(id)}/actions`, { action });
}

export async function getLocalImageDigest(imageRef: string, repo: string): Promise<string | null> {
  if (!dockerAvailable()) return null;
  try {
    const q = new URLSearchParams({ ref: imageRef, repo });
    const out = await agent<{ digest: string | null }>("GET", `/v1/images/digest?${q}`);
    return out.digest;
  } catch {
    return null;
  }
}
