import { createDockerOps } from "./dockerOps.js";
import { ACTIONS, createAgentServer, type Action } from "./server.js";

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
const own = process.env.HOSTNAME; // container id: the agent never acts on itself

const server = createAgentServer(createDockerOps(process.env.DOCKER_SOCKET_PATH ?? "/var/run/docker.sock"), {
  key,
  allowedActions: new Set(list(process.env.AGENT_ALLOWED_ACTIONS, ACTIONS.join(",")).filter((a): a is Action => (ACTIONS as readonly string[]).includes(a))),
  allowedNames: scope,
  protectedNames: [...list(process.env.AGENT_PROTECTED_CONTAINERS, "*docker-agent*,*backend*"), ...(own ? [own] : [])],
});
server.listen(Number(process.env.AGENT_PORT ?? 4100), "0.0.0.0", () => console.log("[agent] listening"));
process.on("SIGTERM", () => server.close(() => process.exit(0)));
