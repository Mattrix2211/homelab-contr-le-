#!/usr/bin/env node
// Protection de l'AGENT DOCKER contre un VRAI démon Docker, avec des conteneurs jetables (pqx-*, pqfree-*), sans image Squale :
// l'agent réel (agent/dist) tourne sur l'hôte, les « services Squale » sont des conteneurs alpine portant les étiquettes / hôtes / projets Compose réels.
// Ne touche à rien hors du motif pqx-* / pqfree-*. À exécuter sur un hôte de test, jamais sur le Homelab.
//   (cd agent && npm ci && npm run build) && node scripts/qualify/protection-agent-real.mjs
import { createHash, createHmac, randomBytes } from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
const KEY = randomBytes(24).toString("hex"); const PORT = 14199; const URL_ = `http://127.0.0.1:${PORT}`;
const sh = (...a) => execFileSync("docker", a, { encoding: "utf8" }).trim();
const quiet = (...a) => { try { return sh(...a); } catch { return ""; } };
const names = ["pqx-api", "pqx-web", "pqx-bridge", "pqx-labelled", "pqfree-a"];
for (const n of names) quiet("rm", "-f", n);
const IMG = process.env.QA_IMAGE ?? "alpine:3.20";
const run = (name, ...extra) => sh("run", "-d", "--name", name, ...extra, IMG, "sleep", "3600");
// Squale's "stack": custom host name on the backend, same Compose project; the agent's own container carries the role label; one more labelled service lives in another project
run("pqx-api", "--hostname", "nom-hote-personnalise", "--label", "com.docker.compose.project=pqx");
run("pqx-web", "--hostname", "web-perso", "--label", "com.docker.compose.project=pqx");
run("pqx-bridge", "--label", "com.docker.compose.project=pqx", "--label", "com.squale.role=core");
run("pqx-labelled", "--label", "com.squale.role=core");
run("pqfree-a", "--label", "com.docker.compose.project=autre");
let agent, fails = 0, total = 0;
const check = (ok, label, note = "") => { total++; if (!ok) fails++; console.log(`${ok ? "PASS" : "FAIL"}  ${label}${note ? ` -> ${note}` : ""}`); };
const cleanup = () => { try { agent?.kill(); } catch {} for (const n of names) quiet("rm", "-f", n); };
process.on("exit", cleanup);
async function call(method, path, body) {
  const payload = body === undefined ? "" : JSON.stringify(body); const ts = String(Date.now()); const nonce = randomBytes(12).toString("hex");
  const sig = createHmac("sha256", KEY).update([method, path, ts, nonce, createHash("sha256").update(payload).digest("hex")].join("\n")).digest("hex");
  const r = await fetch(new URL(path, URL_), { signal: AbortSignal.timeout(30_000), method, headers: { "x-agent-ts": ts, "x-agent-nonce": nonce, "x-agent-sig": sig, "content-type": "application/json", connection: "close" }, body: payload || undefined });
  return { status: r.status, json: await r.json().catch(() => ({})) };
}
const callRetry = async (...a) => { try { return await call(...a); } catch (e) { console.log("  (agent exitCode:", agent?.exitCode, "signal:", agent?.signalCode, ") retry:", e.cause?.code ?? e.message); return call(...a); } };
const act = (ref, action) => callRetry("POST", `/v1/containers/${encodeURIComponent(ref)}/actions`, { action });
const running = (n) => quiet("inspect", "-f", "{{.State.Running}}", n) === "true";
const startAgent = async (env) => { if (agent) { const gone = new Promise((r) => agent.once("exit", r)); agent.kill(); await gone; } agent = spawn("node", ["agent/dist/index.js"], { env: { ...process.env, AGENT_KEY: KEY, AGENT_PORT: String(PORT), AGENT_ALLOWED_CONTAINERS: "pqx-*,pqfree-*", AGENT_PROTECTED_CONTAINERS: "zz-matches-nothing", ...env }, stdio: process.env.QA_DEBUG ? "inherit" : "ignore" }); };
const ready = async () => { for (let i = 0; i < 40; i++) { try { if ((await fetch(`${URL_}/v1/health`)).ok) return; } catch {} await new Promise((r) => setTimeout(r, 250)); } throw new Error("agent not ready"); };

// the agent "is" pqx-bridge (its own container id comes from the engine, not from any name pattern)
await startAgent({ SQUALE_SELF_CONTAINER: "pqx-bridge" }); await ready();
const full = (n) => sh("inspect", "-f", "{{.Id}}", n);
for (const n of ["pqx-api", "pqx-web", "pqx-bridge", "pqx-labelled"]) for (const ref of [n, full(n), full(n).slice(0, 12)]) for (const a of ["stop", "restart", "pause"]) {
  const r = await act(ref, a); if (r.status !== 403 || r.json.error !== "target_protected") check(false, `${a} ${n} via ${ref.length > 12 ? (ref.length === 64 ? "id complet" : "id") : "nom/id court"} REFUSÉ par l'agent`, JSON.stringify(r));
}
check(["pqx-api", "pqx-web", "pqx-bridge", "pqx-labelled"].every(running), "après 36 tentatives (3 actions × 3 références × 4 conteneurs) tous les services Squale tournent toujours");
const list = (await call("GET", "/v1/containers")).json.containers ?? [];
check(list.find((c) => c.name === "pqx-bridge")?.self === true && !list.find((c) => c.name === "pqx-api")?.self, "l'inventaire marque le conteneur de l'agent (self) et lui seul");
check(list.find((c) => c.name === "pqx-labelled")?.squaleRole === "core" && list.find((c) => c.name === "pqfree-a")?.squaleRole === undefined, "l'étiquette com.squale.role est remontée par l'inventaire");
check((await act("pqfree-a", "restart")).status === 200 && running("pqfree-a"), "un conteneur ordinaire (autre projet, sans étiquette) reste pilotable");
check((await act("pqfree-a", "stop")).status === 200 && !running("pqfree-a") && (await act("pqfree-a", "start")).status === 200 && running("pqfree-a"), "arrêt puis démarrage d'un conteneur jetable ordinaire");
quiet("stop", "pqx-labelled"); check((await act("pqx-labelled", "start")).status === 200 && running("pqx-labelled"), "le démarrage d'un service Squale arrêté n'est jamais bloqué");

// identity cannot be established (own container unknown): conservative, every interrupting action refused; start still possible
await startAgent({ HOSTNAME: "introuvable-0000", SQUALE_SELF_CONTAINER: "n-existe-pas" }); await ready();
const r1 = await act("pqfree-a", "stop"); check(r1.status === 403 && r1.json.error === "identity_unknown" && running("pqfree-a"), "identité de l'agent inconnue : arrêt refusé par précaution, même sur un conteneur ordinaire", JSON.stringify(r1));
quiet("stop", "pqfree-a"); check((await act("pqfree-a", "start")).status === 200 && running("pqfree-a"), "identité inconnue : le démarrage d'un conteneur arrêté reste possible");
cleanup(); console.log(`\nBilan : ${total - fails}/${total} contrôles réussis`); process.exit(fails ? 1 : 0);
