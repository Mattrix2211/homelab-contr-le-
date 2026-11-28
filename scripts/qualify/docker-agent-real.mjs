#!/usr/bin/env node
// Qualification du docker-agent contre un VRAI démon Docker (le protocole est celui de backend/src/integrations/docker.ts).
//
// Préparation (n'importe quel hôte avec Docker) :
//   docker run -d --name qa-agent-a   busybox:1.36 sh -c 'while true; do echo tick-a; sleep 1; done'
//   docker run -d --name qa-agent-b   busybox:1.36 sh -c 'while true; do echo tick-b; sleep 1; done'
//   docker run -d --name qa-agent-backend busybox:1.36 sleep 100000     # cible « protégée » (motif *backend*)
//   docker run -d --name qa-outside   busybox:1.36 sleep 100000         # hors AGENT_ALLOWED_CONTAINERS
//   (cd agent && npm ci && npm run build)
//   AGENT_KEY=<32+ caractères> AGENT_ALLOWED_CONTAINERS='qa-agent-*' DOCKER_SOCKET_PATH=/var/run/docker.sock AGENT_PORT=4100 node agent/dist/index.js
// Exécution :
//   AGENT_URL=http://127.0.0.1:4100 AGENT_KEY=<même clé> node scripts/qualify/docker-agent-real.mjs
// Variables optionnelles : QA_A, QA_B, QA_PROTECTED, QA_OUTSIDE (noms ci-dessus par défaut), QA_IMAGE=busybox:1.36, QA_IMAGE_REPO=busybox.
// Le script ne parle qu'au protocole de l'agent (fetch + HMAC), jamais au socket Docker. La clé n'est jamais affichée.
// NB : le digest d'image n'est non nul que pour une image tirée d'un registre (RepoDigests) ; null est signalé sinon.

import { createHash, createHmac, randomBytes } from "node:crypto";

const URL_ = process.env.AGENT_URL;
const KEY = process.env.AGENT_KEY ?? "";
if (!URL_ || KEY.length < 32) {
  console.error("AGENT_URL et AGENT_KEY (32+ caractères) requis");
  process.exit(2);
}
const A = process.env.QA_A ?? "qa-agent-a";
const B = process.env.QA_B ?? "qa-agent-b";
const PROT = process.env.QA_PROTECTED ?? "qa-agent-backend";
const OUT = process.env.QA_OUTSIDE ?? "qa-outside";
const IMAGE = process.env.QA_IMAGE ?? "busybox:1.36";
const REPO = process.env.QA_IMAGE_REPO ?? "busybox";

let fails = 0, total = 0;
function check(ok, label, note = "") {
  total++;
  if (!ok) fails++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${note ? `\n        -> ${note}` : ""}`);
}

// Reproduit EXACTEMENT backend/src/integrations/docker.ts (agent()).
async function call(method, path, body, over = {}) {
  const payload = body === undefined ? "" : JSON.stringify(body);
  const ts = over.ts ?? String(Date.now());
  const nonce = over.nonce ?? randomBytes(16).toString("hex");
  const key = over.key ?? KEY;
  const sig = createHmac("sha256", key).update([method, path, ts, nonce, createHash("sha256").update(payload).digest("hex")].join("\n")).digest("hex");
  const res = await fetch(new URL(path, URL_), {
    method,
    headers: { "x-agent-ts": ts, "x-agent-nonce": nonce, "x-agent-sig": sig, "content-type": "application/json" },
    body: payload || undefined,
    signal: AbortSignal.timeout(40_000),
    redirect: "error",
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json, nonce, ts };
}
const act = (name, action) => call("POST", `/v1/containers/${encodeURIComponent(name)}/actions`, { action });
const list = async () => (await call("GET", "/v1/containers")).json.containers ?? [];
const find = async (name) => (await list()).find((c) => c.name === name);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// --- santé & authentification ---
const h = await fetch(new URL("/v1/health", URL_));
check(h.status === 200, "GET /v1/health sans signature", `status ${h.status}`);
let r = await call("GET", "/v1/containers", undefined, { key: "x".repeat(40) });
check(r.status === 401 && r.json.error === "unauthorized", "mauvaise clé HMAC -> 401 unauthorized", `${r.status} ${JSON.stringify(r.json)}`);
r = await call("GET", "/v1/containers", undefined, { ts: String(Date.now() - 120_000) });
check(r.status === 401 && r.json.error === "stale_request", "horodatage périmé (-120 s) -> 401 stale_request", `${r.status} ${JSON.stringify(r.json)}`);
const nonce = randomBytes(16).toString("hex");
const r1 = await call("GET", "/v1/containers", undefined, { nonce });
const r2 = await call("GET", "/v1/containers", undefined, { nonce });
check(r1.status === 200 && r2.status === 409 && r2.json.error === "replay", "rejeu du même nonce -> 409 replay", `1er ${r1.status}, 2e ${r2.status} ${JSON.stringify(r2.json)}`);
// rejeu d'une ACTION : ne doit pas s'exécuter deux fois
{
  const n = randomBytes(16).toString("hex");
  const p = `/v1/containers/${A}/actions`;
  const x1 = await call("POST", p, { action: "pause" }, { nonce: n });
  const x2 = await call("POST", p, { action: "pause" }, { nonce: n });
  check(x1.status === 200 && x2.status === 409, "rejeu d'une action (même nonce) refusé", `${x1.status} / ${x2.status}`);
  await act(A, "unpause");
}

// --- liste réelle ---
const all = await list();
const ca = all.find((c) => c.name === A), cb = all.find((c) => c.name === B);
check(!!ca && !!cb, `GET /v1/containers contient ${A} et ${B}`, `${all.length} conteneurs`);
if (ca) {
  const shapeOk = typeof ca.id === "string" && ca.id.length === 12 && typeof ca.name === "string" && typeof ca.image === "string" &&
    ["online", "degraded", "warning", "offline", "unknown"].includes(ca.status) && typeof ca.state === "string" &&
    Array.isArray(ca.ports) && !Number.isNaN(Date.parse(ca.createdAt));
  check(shapeOk, "forme ContainerInfo (id 12 car., status Status, ports[], createdAt ISO)", JSON.stringify(ca));
  check(ca.state === "running" && ca.status === "online" && typeof ca.uptimeSeconds === "number", "conteneur en marche -> online + uptimeSeconds", `${ca.state}/${ca.status}/${ca.uptimeSeconds}`);
  check(ca.cpuPercent === undefined || typeof ca.cpuPercent === "number", "cpuPercent absent ou numérique", `cpuPercent=${ca.cpuPercent} ramMb=${ca.ramMb} (information : stats cgroup selon l'hôte)`);
}

// --- logs ---
r = await call("GET", `/v1/containers/${A}/logs?tail=5`);
check(r.status === 200 && typeof r.json.logs === "string" && /tick-a/.test(r.json.logs) && !/[\u0000-\u0008]/.test(r.json.logs), "logs : démultiplexage correct (pas d'en-têtes binaires)", `${r.status} ${JSON.stringify(r.json.logs).slice(0, 120)}`);
const nLines = (r.json.logs ?? "").split("\n").filter(Boolean).length;
check(nLines <= 5, "logs : tail=5 respecté", `${nLines} lignes`);
r = await call("GET", `/v1/containers/inconnu-${Date.now()}/logs`);
check(r.status === 404, "logs d'un conteneur inexistant -> 404", `${r.status}`);
r = await call("GET", `/v1/containers/${encodeURIComponent("../etc")}/logs`);
check(r.status === 400 || r.status === 404, "cible invalide (../etc) refusée", `${r.status} ${JSON.stringify(r.json)}`);

// --- cycle d'actions sur A ---
await act(A, "start").catch(() => {});
r = await act(A, "pause"); await sleep(500);
check(r.status === 200 && (await find(A))?.state === "paused", "pause -> état Docker 'paused' (status warning)", `${r.status} état=${(await find(A))?.state}/${(await find(A))?.status}`);
r = await act(A, "unpause"); await sleep(500);
check(r.status === 200 && (await find(A))?.state === "running", "unpause -> running", `${r.status} état=${(await find(A))?.state}`);
r = await act(A, "restart"); await sleep(1500);
const up = (await find(A))?.uptimeSeconds;
check(r.status === 200 && (await find(A))?.state === "running", "restart -> running", `${r.status} uptime=${up}s`);
r = await act(A, "stop"); await sleep(500);
check(r.status === 200 && (await find(A))?.state === "exited" && (await find(A))?.status === "offline", "stop -> exited / offline", `${r.status} état=${(await find(A))?.state}/${(await find(A))?.status}`);
r = await act(A, "start"); await sleep(1000);
check(r.status === 200 && (await find(A))?.state === "running", "start -> running", `${r.status} état=${(await find(A))?.state}`);
r = await act(A, "unpause");
check(r.status >= 400, "unpause d'un conteneur non pausé -> erreur remontée (pas de 200 silencieux)", `${r.status} ${JSON.stringify(r.json)}`);
r = await act(B, "restart");
check(r.status === 200, "restart sur la 2e cible", `${r.status}`);

// --- digest d'image ---
r = await call("GET", `/v1/images/digest?${new URLSearchParams({ ref: IMAGE, repo: REPO })}`);
check(r.status === 200 && (r.json.digest === null || /^sha256:[0-9a-f]{64}$/.test(r.json.digest)), "digest d'image : sha256:<64 hex> (ou null si image non issue d'un registre)", `${r.status} ${JSON.stringify(r.json)}`);
check(r.json.digest !== null, "digest d'image non nul pour une image tirée d'un registre", String(r.json.digest));
r = await call("GET", `/v1/images/digest?${new URLSearchParams({ ref: "inconnue:0", repo: "inconnue" })}`);
check(r.status === 200 && r.json.digest === null, "digest d'une image absente -> null", JSON.stringify(r.json));
r = await call("GET", `/v1/images/digest?${new URLSearchParams({ ref: "a b;rm", repo: REPO })}`);
check(r.status === 400, "digest : référence invalide -> 400", `${r.status}`);

// --- refus ---
r = await act(PROT, "stop");
const stillRunning = (await find(PROT))?.state === "running";
check(r.status === 403 && r.json.error === "target_protected" && stillRunning, `cible protégée (${PROT}) -> 403 target_protected, toujours en marche`, `${r.status} ${JSON.stringify(r.json)} running=${stillRunning}`);
r = await act(OUT, "stop");
const outRunning = (await find(OUT))?.state === "running";
check(r.status === 403 && r.json.error === "target_not_allowed" && outRunning, `cible hors liste (${OUT}) -> 403 target_not_allowed (nécessite AGENT_ALLOWED_CONTAINERS='qa-agent-*')`, `${r.status} ${JSON.stringify(r.json)} running=${outRunning}`);
for (const bad of ["kill", "rm", "exec", ""]) {
  r = await act(A, bad);
  check(r.status === 403 && r.json.error === "action_not_allowed", `action interdite '${bad}' -> 403 action_not_allowed`, `${r.status} ${JSON.stringify(r.json)}`);
}
r = await call("POST", `/v1/containers/${A}`, { action: "stop" });
check(r.status === 404, "aucune route de création/suppression (POST /v1/containers/<id>) -> 404", `${r.status}`);
r = await call("POST", "/v1/containers", { Image: "busybox" });
check(r.status === 404, "aucune route de création (POST /v1/containers) -> 404", `${r.status}`);
r = await call("GET", "/v1/containers/" + A + "/logs?tail=999999");
check(r.status === 200, "tail borné côté agent (999999 accepté, plafonné à 1000)", `${r.status}`);

console.log(`\n${total - fails}/${total} PASS${fails ? ` — ${fails} FAIL` : ""}`);
process.exit(fails ? 1 : 0);
