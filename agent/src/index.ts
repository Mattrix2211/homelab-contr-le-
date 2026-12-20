import fs from "node:fs";
import { createDockerOps } from "./dockerOps.js";
import { ACTIONS, PROJECT_LABEL, createAgentServer, type Action, type SelfInfo } from "./server.js";

const key = process.env.AGENT_KEY ?? "";
if (key.length < 32) {
  console.error("[agent] AGENT_KEY (min 32 chars) is required");
  process.exit(1);
}
const list = (v: string | undefined, d: string) => (v ?? d).split(",").map((s) => s.trim()).filter(Boolean);
// No implicit "everything": the operator must name the containers the agent may act on (e.g. "myapp-*,media-*").
const scope = list(process.env.AGENT_ALLOWED_CONTAINERS, "");
if (scope.length === 0 || scope.includes("*")) {
  console.error("[agent] AGENT_ALLOWED_CONTAINERS must list explicit container name patterns (a bare \"*\" is refused)");
  process.exit(1);
}
const own = process.env.HOSTNAME; // container id: the agent never acts on itself (the `self` identity above also covers a custom hostname)

const ops = createDockerOps(process.env.DOCKER_SOCKET_PATH ?? "/var/run/docker.sock");

// Own identity: the hostname AND the id found in the cgroup / mountinfo files (so a custom `hostname:` does not hide the container).
function ownCandidates(): string[] {
  const out = new Set<string>();
  if (process.env.HOSTNAME) out.add(process.env.HOSTNAME);
  if (process.env.SQUALE_SELF_CONTAINER) out.add(process.env.SQUALE_SELF_CONTAINER);
  // ONLY the engine's own per-container mounts / this process's cgroup path, first match: never any 64-hex string (a Docker host lists every container)
  const read = (f: string) => { try { return fs.readFileSync(f, "utf8"); } catch { return ""; } };
  const m = read("/proc/self/mountinfo").match(/\/containers\/([0-9a-f]{64})\/(?:hostname|hosts|resolv\.conf)/) ?? read("/proc/self/cgroup").match(/(?:docker[-/]|cri-containerd-|libpod-|crio-)([0-9a-f]{64})/);
  if (m) out.add(m[1]);
  return [...out];
}
let selfCache: { at: number; info: SelfInfo | null } | null = null;
async function self(): Promise<SelfInfo | null> {
  if (selfCache && selfCache.info && Date.now() - selfCache.at < 30_000) return selfCache.info;   // a failure is never cached: retried on the next call
  const ids = new Set<string>(); let project: string | undefined;
  for (const c of ownCandidates()) {
    const r = await ops.resolve(c).catch(() => null);
    if (r) { ids.add(r.id); ids.add(r.id.slice(0, 12)); project = project ?? r.labels?.[PROJECT_LABEL]; }
  }
  const info = ids.size ? { ids: [...ids], project } : null;
  selfCache = { at: Date.now(), info };
  return info;
}

const server = createAgentServer(ops, {
  self,
  key,
  allowedActions: new Set(list(process.env.AGENT_ALLOWED_ACTIONS, ACTIONS.join(",")).filter((a): a is Action => (ACTIONS as readonly string[]).includes(a))),
  allowedNames: scope,
  protectedNames: [...list(process.env.AGENT_PROTECTED_CONTAINERS, "*docker-agent*,*backend*"), ...(own ? [own] : [])],
});
server.listen(Number(process.env.AGENT_PORT ?? 4100), "0.0.0.0", () => console.log("[agent] listening"));
process.on("SIGTERM", () => server.close(() => process.exit(0)));
