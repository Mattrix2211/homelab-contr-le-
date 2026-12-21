import { beforeAll, describe, it, vi } from 'vitest';
import request from 'supertest';
import bcrypt from '../backend/node_modules/bcryptjs/index.js';
import { createApp } from '../backend/src/app.js';
import { runMigrations } from '../backend/src/db/client.js';
import { usersRepo } from '../backend/src/db/repo.js';
import { createManualNode } from '../backend/src/engines/infra.js';
import { env } from '../backend/src/config/env.js';

// Manual measurement (PERF=1): same file runs on the reference commit and on the new one. Prints JSON, asserts nothing (a perf number is not a pass/fail in CI).
const RUN = process.env.PERF === '1'; const d = RUN ? describe : describe.skip;
const app = createApp(); let cookie = '';
const calls: Record<string, number> = {};
const med = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
d('perf B3-05e', () => {
  beforeAll(async () => {
    vi.stubGlobal('fetch', async (input: URL | string) => { const u = new URL(String(input)); const k = u.hostname + u.pathname; calls[k] = (calls[k] ?? 0) + 1;
      const ok = (b: unknown) => ({ ok: true, status: 200, json: async () => b, text: async () => JSON.stringify(b) });
      if (u.pathname === '/api/v1/targets') return ok({ status: 'success', data: { activeTargets: [] } });
      return ok({ status: 'success', data: { result: [] } }); });
    env.prometheus.enabled = true; env.prometheus.baseUrl = 'http://prometheus.invalid:9090';
    runMigrations(); usersRepo.create('a@perf.invalid', bcrypt.hashSync('fictional-password', 4), 'admin', 'a', 'all');
    const r = await request(app).post('/api/auth/login').send({ email: 'a@perf.invalid', password: 'fictional-password' }); cookie = r.headers['set-cookie'][0].split(';')[0];
  }, 60000);
  for (const n of [15, 150, 600]) it(`${n} resources`, async () => {
    const host = createManualNode({ type: 'device', kind: 'docker-host', name: `h${n}`, meta: { dockerHost: true } });
    for (let i = 0; i < n; i++) createManualNode({ type: 'service', kind: 'container', name: `c${n}-${i}`, parentId: host, meta: { containerNames: [`c${n}-${i}`] } });
    for (const k of Object.keys(calls)) delete calls[k];
    (globalThis as any).gc?.(); const m0 = process.memoryUsage().heapUsed; const cpu0 = process.cpuUsage(); const times: number[] = []; let bytes = 0;
    for (let i = 0; i < 12; i++) { const t = performance.now(); const r = await request(app).get('/api/infra').set('Cookie', cookie); times.push(performance.now() - t); bytes = JSON.stringify(r.body).length; }
    (await import('node:fs')).appendFileSync(process.env.PERF_OUT ?? 'perf-out.jsonl', JSON.stringify({ resources: n, infraMedianMs: Math.round(med(times) * 10) / 10, infraP95Ms: Math.round([...times].sort((a, b) => a - b)[11] * 10) / 10, payloadKB: Math.round(bytes / 102.4) / 10, cpuMsFor12Requests: Math.round((([c]) => (c.user + c.system) / 1000)([process.cpuUsage(cpu0)])), rssMB: Math.round(process.memoryUsage().rss / 1048576), heapDeltaMB: Math.round((process.memoryUsage().heapUsed - m0) / 1048576 * 10) / 10, outboundCallsFor12Requests: { ...calls } }) + '\n');
  }, 120000);
  // every integration down: the answer must stay fast and complete (no waiting on a dead Prometheus on each request)
  it("integrations unreachable (600 resources)", async () => {
    vi.stubGlobal("fetch", async (input: URL | string) => { const u = new URL(String(input)); calls["down:" + u.hostname] = (calls["down:" + u.hostname] ?? 0) + 1; throw new Error("ECONNREFUSED"); });
    const times: number[] = []; let status = 0; const cpu0 = process.cpuUsage();
    for (let i = 0; i < 12; i++) { const t = performance.now(); const r = await request(app).get("/api/infra").set("Cookie", cookie); times.push(performance.now() - t); status = r.status; }
    (await import("node:fs")).appendFileSync(process.env.PERF_OUT ?? "perf-out.jsonl", JSON.stringify({ scenario: "integrations-unreachable", status, infraMedianMs: Math.round(med(times) * 10) / 10, infraP95Ms: Math.round([...times].sort((a, b) => a - b)[11] * 10) / 10, cpuMsFor12Requests: Math.round(((c) => (c.user + c.system) / 1000)(process.cpuUsage(cpu0))), outboundAttempts: { ...calls } }) + "\n");
  }, 120000);
});
