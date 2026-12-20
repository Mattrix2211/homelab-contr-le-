// Docker agent protocol server (L1-D). Deliberately tiny: it exposes a closed
// set of typed operations — never a generic Docker proxy. No create, exec,
// remove, image pull, volume or network operation exists here, so a
// compromised backend cannot escalate through it.
//
// Request authentication (every route except GET /v1/health):
//   x-agent-ts    unix ms, must be within ±30 s
//   x-agent-nonce unique per request; a replay is refused (also gives
//                 double-submit protection for actions)
//   x-agent-sig   hex HMAC-SHA256(key, METHOD \n path+query \n ts \n nonce \n sha256(body))

import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import http from "node:http";

export const ACTIONS = ["start", "stop", "restart", "pause", "unpause"] as const;
export type Action = (typeof ACTIONS)[number];

export interface Resolved {
  id: string;
  name: string;
  /** engine labels of the container (used only to recognise Squale's own containers) */
  labels?: Record<string, string>;
}
/** What the agent knows about its own container; null = it could not be determined right now. */
export interface SelfInfo {
  ids: string[];
  project?: string;
}
/** Label set on Squale's own services by the shipped Compose file: such a container is never interrupted through the agent. */
export const ROLE_LABEL = "com.squale.role";
export const PROJECT_LABEL = "com.docker.compose.project";
export interface Ops {
  list(): Promise<unknown[]>;
  resolve(ref: string): Promise<Resolved | null>;
  logs(id: string, tail: number): Promise<string>;
  action(id: string, action: Action): Promise<void>;
  imageDigest(ref: string, repo: string): Promise<string | null>;
  /** read-only facts about one container (no environment, no command line, no host path) */
  inspect?(id: string): Promise<unknown>;
  /** read-only disk usage estimate of the engine (images, build cache, volumes). NEVER deletes anything. */
  usage?(): Promise<unknown>;
}
export interface AgentConfig {
  key: string;
  allowedActions: Set<Action>;
  /** glob patterns (`*` wildcard) of container names actions may touch */
  allowedNames: string[];
  /** glob patterns never actionable, whatever allowedNames says (the agent itself, the backend...) */
  protectedNames: string[];
  maxSkewMs?: number;
  opTimeoutMs?: number;
  /**
   * Own identity (container id(s) + Compose project). When given, the agent also refuses to interrupt: itself (by id, whatever its name),
   * any container carrying the Squale role label, and every container of its own Compose project; and when it cannot establish its own
   * identity it refuses every interrupting action (conservative) while start/unpause stay possible.
   */
  self?: () => Promise<SelfInfo | null>;
}
export const INTERRUPTING_ACTIONS = new Set<string>(["stop", "restart", "pause"]);

const REF = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/;
const IMAGE_REF = /^[a-zA-Z0-9][a-zA-Z0-9_.:/@-]{0,255}$/;

/** container ids are compared by prefix in either direction (12-char short ids vs 64-char full ids) */
export function matchesId(ids: string[], id: string): boolean {
  return !!id && ids.some((x) => !!x && (x.startsWith(id) || id.startsWith(x)));
}

function glob(pattern: string, value: string): boolean {
  const re = new RegExp("^" + pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") + "$", "i");
  return re.test(value);
}

export function sign(key: string, method: string, path: string, ts: string, nonce: string, body: string): string {
  const bodyHash = createHash("sha256").update(body).digest("hex");
  return createHmac("sha256", key).update([method, path, ts, nonce, bodyHash].join("\n")).digest("hex");
}

export function createAgentServer(ops: Ops, cfg: AgentConfig): http.Server {
  const seen = new Map<string, number>(); // nonce -> expiry
  const maxSkew = cfg.maxSkewMs ?? 30_000;
  const opTimeout = cfg.opTimeoutMs ?? 20_000;

  function sweep(now: number) {
    for (const [n, exp] of seen) if (exp < now) seen.delete(n);
  }

  function authenticate(req: http.IncomingMessage, body: string): string | null {
    const ts = String(req.headers["x-agent-ts"] ?? "");
    const nonce = String(req.headers["x-agent-nonce"] ?? "");
    const sig = String(req.headers["x-agent-sig"] ?? "");
    if (!ts || !nonce || !sig || nonce.length > 100) return "unauthorized";
    const now = Date.now();
    if (!Number.isFinite(Number(ts)) || Math.abs(now - Number(ts)) > maxSkew) return "stale_request";
    const expected = sign(cfg.key, req.method ?? "", req.url ?? "", ts, nonce, body);
    const a = Buffer.from(expected);
    const b = Buffer.from(sig);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return "unauthorized";
    sweep(now);
    if (seen.has(nonce)) return "replay";
    seen.set(nonce, now + 2 * maxSkew);
    return null;
  }

  const withTimeout = <T>(p: Promise<T>) =>
    Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error("agent_timeout")), opTimeout).unref())]);

  async function route(req: http.IncomingMessage, body: string): Promise<{ status: number; json: unknown }> {
    const url = new URL(req.url ?? "/", "http://agent");
    const method = req.method ?? "GET";

    if (method === "GET" && url.pathname === "/v1/health") return { status: 200, json: { ok: true } };

    const denied = authenticate(req, body);
    if (denied) return { status: denied === "replay" ? 409 : 401, json: { error: denied } };

    if (method === "GET" && url.pathname === "/v1/containers") {
      const listed = (await withTimeout(ops.list())) as any[];
      const me = cfg.self ? await withTimeout(cfg.self()).catch(() => null) : null;
      // `self` lets the backend recognise the agent's own container whatever the hostname / metadata situation is
      return { status: 200, json: { containers: me ? listed.map((c) => (matchesId(me.ids, String(c?.id ?? "")) ? { ...c, self: true } : c)) : listed } };
    }

    let m = url.pathname.match(/^\/v1\/containers\/([^/]+)\/logs$/);
    if (method === "GET" && m) {
      if (!REF.test(m[1])) return { status: 400, json: { error: "invalid_target" } };
      const tail = Math.max(1, Math.min(1000, Number(url.searchParams.get("tail") ?? 200) || 200));
      const target = await ops.resolve(m[1]);
      if (!target) return { status: 404, json: { error: "not_found" } };
      return { status: 200, json: { logs: await withTimeout(ops.logs(target.id, tail)) } };
    }

    m = url.pathname.match(/^\/v1\/containers\/([^/]+)\/actions$/);
    if (method === "POST" && m) {
      if (!REF.test(m[1])) return { status: 400, json: { error: "invalid_target" } };
      let action: unknown;
      try {
        action = JSON.parse(body || "{}").action;
      } catch {
        return { status: 400, json: { error: "invalid_input" } };
      }
      if (typeof action !== "string" || !(ACTIONS as readonly string[]).includes(action) || !cfg.allowedActions.has(action as Action)) {
        return { status: 403, json: { error: "action_not_allowed" } };
      }
      const target = await ops.resolve(m[1]);
      if (!target) return { status: 404, json: { error: "not_found" } };
      if (cfg.protectedNames.some((p) => glob(p, target.name))) return { status: 403, json: { error: "target_protected" } };
      if (INTERRUPTING_ACTIONS.has(action) && cfg.self) {
        const me = await withTimeout(cfg.self()).catch(() => null);
        if (!me) return { status: 403, json: { error: "identity_unknown" } };
        const project = target.labels?.[PROJECT_LABEL];
        if (matchesId(me.ids, target.id) || target.labels?.[ROLE_LABEL] || (me.project && project === me.project)) return { status: 403, json: { error: "target_protected" } };
      }
      if (!cfg.allowedNames.some((p) => glob(p, target.name))) return { status: 403, json: { error: "target_not_allowed" } };
      await withTimeout(ops.action(target.id, action as Action));
      return { status: 200, json: { ok: true } };
    }

    m = url.pathname.match(/^\/v1\/containers\/([^/]+)\/inspect$/);
    if (method === "GET" && m) {
      if (!REF.test(m[1])) return { status: 400, json: { error: "invalid_target" } };
      if (!ops.inspect) return { status: 404, json: { error: "not_supported" } };
      const target = await ops.resolve(m[1]);
      if (!target) return { status: 404, json: { error: "not_found" } };
      return { status: 200, json: { detail: await withTimeout(ops.inspect(target.id)) } };
    }
    if (method === "GET" && url.pathname === "/v1/usage") {
      if (!ops.usage) return { status: 404, json: { error: "not_supported" } };
      return { status: 200, json: { usage: await withTimeout(ops.usage()) } };
    }

    if (method === "GET" && url.pathname === "/v1/images/digest") {
      const ref = url.searchParams.get("ref") ?? "";
      const repo = url.searchParams.get("repo") ?? "";
      if (!IMAGE_REF.test(ref) || !IMAGE_REF.test(repo)) return { status: 400, json: { error: "invalid_input" } };
      return { status: 200, json: { digest: await withTimeout(ops.imageDigest(ref, repo)) } };
    }

    return { status: 404, json: { error: "not_found" } };
  }

  return http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > 4096) req.destroy(); // no legitimate request is larger
      else chunks.push(c);
    });
    req.on("end", async () => {
      const body = Buffer.concat(chunks).toString("utf8");
      try {
        const out = await route(req, body);
        res.writeHead(out.status, { "content-type": "application/json" }).end(JSON.stringify(out.json));
      } catch (err) {
        const message = err instanceof Error ? err.message : "agent_error";
        res.writeHead(message === "agent_timeout" ? 504 : 502, { "content-type": "application/json" }).end(JSON.stringify({ error: message }));
      }
    });
  });
}
