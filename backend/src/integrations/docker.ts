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

async function agent<T>(method: "GET" | "POST", path: string, body?: unknown, timeoutMs = 15_000): Promise<T> {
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
  const json = (await res.json().catch(() => ({}))) as any;
  if (!res.ok) throw new Error(json.error ? `agent_${json.error}` : `agent_http_${res.status}`);
  return json as T;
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

export type ContainerAction = "start" | "stop" | "restart" | "pause" | "unpause";

export async function performContainerAction(id: string, action: ContainerAction): Promise<void> {
  if (!dockerAvailable()) throw new Error("docker_unavailable");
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
