#!/usr/bin/env node
// Resource cost of Squale on the realistic SYNTHETIC infrastructure: backend CPU / RAM (from /proc) while idle and under a burst of supervision
// requests, latency of the supervision routes, and the number of requests that reached the (simulated) Prometheus / Proxmox / Docker agent —
// to show the shared caches avoid redundant collection. Synthetic data on this container: an order of magnitude, NOT a measure of the real server.
//   node scripts/recette/perf-b305.mjs --out file.json
import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { ADMIN, BASE, api, login } from "./lib-recette.mjs";
const out = process.argv[process.argv.indexOf("--out") + 1];
const pid = execFileSync("pgrep", ["-f", "backend-synthetic-infra"], { encoding: "utf8" }).trim().split("\n").map(Number).sort((a, b) => a - b).pop();
const procs = () => execFileSync("pgrep", ["-f", "backend-synthetic-infra"], { encoding: "utf8" }).trim().split("\n").map(Number);
const rss = () => Math.max(...procs().map((p) => { try { return Number(readFileSync(`/proc/${p}/status`, "utf8").match(/VmRSS:\s+(\d+)/)[1]) / 1024; } catch { return 0; } }));
const cpuTicks = () => procs().reduce((a, p) => { try { const f = readFileSync(`/proc/${p}/stat`, "utf8").split(") ")[1].split(" "); return a + Number(f[11]) + Number(f[12]); } catch { return a; } }, 0);
const HZ = 100; const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stats = async () => (await fetch("http://127.0.0.1:4090/stats")).json();
const admin = await login(ADMIN); const g = async (p) => { const t = performance.now(); const r = await api("GET", p, undefined, admin); return { ms: performance.now() - t, status: r.status }; };
const pct = (a, q) => a.sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * q))];
const res = { note: "Données synthétiques, conteneur de recette partagé : ordre de grandeur uniquement", idle: {}, burst: {}, latency: {}, collectorRequests: {} };
await g("/infra"); await sleep(5000);
const c0 = cpuTicks(), t0 = Date.now(); await sleep(30_000);
res.idle = { seconds: 30, cpuPercentOfOneCore: +(((cpuTicks() - c0) / HZ) / ((Date.now() - t0) / 1000) * 100).toFixed(2), rssMb: +rss().toFixed(0) };
const s0 = await stats(); const c1 = cpuTicks(), t1 = Date.now();
const routes = ["/infra", "/containers/summary", "/containers", "/hosts", "/services", "/events/alerts", "/proxmox/overview", "/infra/lxc-docker/series?period=24h", "/infra/lxc-docker/series?period=7d", "/infra/svc-grafana/series?period=6h", "/containers/usage", "/containers/c-frigate/detail"];
const lat = Object.fromEntries(routes.map((r) => [r, []]));
const N = 25;   // 25 rounds x 12 routes x 4 simulated concurrent viewers = 1200 requests
for (let i = 0; i < N; i++) await Promise.all(Array.from({ length: 4 }, () => Promise.all(routes.map(async (r) => { lat[r].push((await g(r)).ms); }))));
const el = (Date.now() - t1) / 1000;
res.burst = { requests: N * 4 * routes.length, seconds: +el.toFixed(1), cpuPercentOfOneCore: +(((cpuTicks() - c1) / HZ) / el * 100).toFixed(1), rssMb: +rss().toFixed(0) };
res.latency = Object.fromEntries(routes.map((r) => [r, { p50: +pct(lat[r], 0.5).toFixed(1), p95: +pct(lat[r], 0.95).toFixed(1) }]));
const s1 = await stats(); res.collectorRequests = { duringBurst: Object.fromEntries(Object.keys(s1).map((k) => [k, s1[k] - s0[k]])), note: `${N * 4} lectures de chaque route pendant la rafale : les requêtes réellement envoyées aux sources sont mutualisées par les caches partagés` };
writeFileSync(out, JSON.stringify(res, null, 1)); console.log(JSON.stringify(res, null, 1));
