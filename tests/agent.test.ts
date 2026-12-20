import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { createAgentServer, sign, type Ops } from '../agent/src/server.js';

const KEY = 'k'.repeat(40);
const containers = [
  { id: 'a1', name: 'portainer' },
  { id: 'b2', name: 'prod-docker-agent-1' },
  { id: 'c3', name: 'master-backend-1' },
];
const ops = {
  list: vi.fn(async () => containers),
  resolve: vi.fn(async (ref: string) => containers.find((c) => c.id === ref || c.name === ref) ?? null),
  logs: vi.fn(async () => 'line'),
  action: vi.fn(async () => undefined),
  imageDigest: vi.fn(async () => 'sha256:abc'),
} satisfies Ops;

async function start(cfg: Partial<Parameters<typeof createAgentServer>[1]> = {}) {
  const server = createAgentServer(ops, {
    key: KEY, allowedActions: new Set(['start', 'stop', 'restart', 'pause', 'unpause']),
    allowedNames: ['*'], protectedNames: ['*docker-agent*', '*backend*'], ...cfg,
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  return { server, port: (server.address() as AddressInfo).port };
}
let nonceN = 0;
async function call(port: number, method: string, path: string, body?: unknown, over: { key?: string; ts?: string; nonce?: string; skipAuth?: boolean } = {}) {
  const payload = body === undefined ? '' : JSON.stringify(body);
  const ts = over.ts ?? String(Date.now()); const nonce = over.nonce ?? `n${++nonceN}`;
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (!over.skipAuth) Object.assign(headers, { 'x-agent-ts': ts, 'x-agent-nonce': nonce, 'x-agent-sig': sign(over.key ?? KEY, method, path, ts, nonce, payload) });
  const r = await fetch(`http://127.0.0.1:${port}${path}`, { method, headers, body: payload || undefined });
  return { status: r.status, json: (await r.json()) as any };
}
beforeAll(() => { vi.unstubAllGlobals(); }); // loopback only: the agent runs on 127.0.0.1
beforeEach(() => { vi.clearAllMocks(); });

describe('docker agent protocol', () => {
  it('health is open, everything else needs a valid signature', async () => {
    const { server, port } = await start();
    expect((await call(port, 'GET', '/v1/health', undefined, { skipAuth: true })).status).toBe(200);
    expect((await call(port, 'GET', '/v1/containers', undefined, { skipAuth: true })).status).toBe(401);
    expect((await call(port, 'GET', '/v1/containers', undefined, { key: 'x'.repeat(40) })).status).toBe(401);
    expect((await call(port, 'GET', '/v1/containers')).status).toBe(200);
    server.close();
  });
  it('refuses stale timestamps and replayed nonces (double submit)', async () => {
    const { server, port } = await start();
    expect((await call(port, 'GET', '/v1/containers', undefined, { ts: String(Date.now() - 120_000) })).json.error).toBe('stale_request');
    const body = { action: 'restart' };
    expect((await call(port, 'POST', '/v1/containers/a1/actions', body, { nonce: 'same' })).status).toBe(200);
    expect((await call(port, 'POST', '/v1/containers/a1/actions', body, { nonce: 'same' })).status).toBe(409);
    expect(ops.action).toHaveBeenCalledTimes(1);
    server.close();
  });
  it('a signature does not transfer to another path or body', async () => {
    const { server, port } = await start();
    const ts = String(Date.now());
    const sig = sign(KEY, 'POST', '/v1/containers/a1/actions', ts, 'z1', JSON.stringify({ action: 'start' }));
    const r = await fetch(`http://127.0.0.1:${port}/v1/containers/a1/actions`, { method: 'POST', body: JSON.stringify({ action: 'stop' }), headers: { 'x-agent-ts': ts, 'x-agent-nonce': 'z1', 'x-agent-sig': sig } });
    expect(r.status).toBe(401); expect(ops.action).not.toHaveBeenCalled();
    server.close();
  });
  it('refuses protected targets (agent, backend), disallowed actions and unknown/ill-formed ids', async () => {
    const { server, port } = await start({ allowedActions: new Set(['restart', 'start']) });
    expect((await call(port, 'POST', '/v1/containers/b2/actions', { action: 'stop' })).json.error).toBe('action_not_allowed');
    expect((await call(port, 'POST', '/v1/containers/b2/actions', { action: 'restart' })).json.error).toBe('target_protected');
    expect((await call(port, 'POST', '/v1/containers/c3/actions', { action: 'restart' })).json.error).toBe('target_protected');
    expect((await call(port, 'POST', '/v1/containers/a1/actions', { action: 'rm' })).json.error).toBe('action_not_allowed');
    expect((await call(port, 'POST', '/v1/containers/a1/actions', { action: 'exec' })).status).toBe(403);
    expect((await call(port, 'POST', '/v1/containers/missing/actions', { action: 'restart' })).status).toBe(404);
    expect((await call(port, 'POST', '/v1/containers/..%2F..%2Fetc/actions', { action: 'restart' })).status).toBe(400);
    expect(ops.action).not.toHaveBeenCalled();
    expect((await call(port, 'POST', '/v1/containers/a1/actions', { action: 'restart' })).status).toBe(200);
    expect(ops.action).toHaveBeenCalledWith('a1', 'restart');
    server.close();
  });
  it('honours an explicit container allowlist', async () => {
    const { server, port } = await start({ allowedNames: ['portainer'] });
    expect((await call(port, 'POST', '/v1/containers/a1/actions', { action: 'restart' })).status).toBe(200);
    server.close();
    const s2 = await start({ allowedNames: ['adguard'] });
    expect((await call(s2.port, 'POST', '/v1/containers/a1/actions', { action: 'restart' })).json.error).toBe('target_not_allowed');
    s2.server.close();
  });
  it('exposes no generic docker surface and bounds log size and operation time', async () => {
    const { server, port } = await start({ opTimeoutMs: 50 });
    for (const [m, p] of [['POST', '/v1/containers/create'], ['POST', '/v1/exec'], ['DELETE', '/v1/containers/a1'], ['GET', '/containers/json']] as const) {
      expect((await call(port, m, p, m === 'POST' ? {} : undefined)).status).toBe(404);
    }
    await call(port, 'GET', '/v1/containers/a1/logs?tail=999999');
    expect(ops.logs).toHaveBeenCalledWith('a1', 1000);
    ops.action.mockImplementationOnce(() => new Promise(() => undefined));
    expect((await call(port, 'POST', '/v1/containers/a1/actions', { action: 'restart' })).status).toBe(504);
    server.close();
  });
});

describe('agent self-protection (stabilisation P0)', () => {
  const rich = [
    { id: 'aaaaaaaaaaaa', name: 'x-bridge', labels: { 'com.docker.compose.project': 'alpha' } },      // the agent itself (custom name)
    { id: 'bbbbbbbbbbbb', name: 'x-core', labels: { 'com.docker.compose.project': 'alpha' } },        // same stack
    { id: 'cccccccccccc', name: 'x-labelled', labels: { 'com.squale.role': 'core' } },                // role label, other stack
    { id: 'dddddddddddd', name: 'x-free', labels: { 'com.docker.compose.project': 'other' } },
  ];
  const richOps = { ...ops, list: vi.fn(async () => rich), resolve: vi.fn(async (ref: string) => rich.find((c) => c.id === ref || c.id.startsWith(ref) || c.name === ref) ?? null) };
  const startRich = async (self: () => Promise<any>) => {
    const server = createAgentServer(richOps as any, { key: KEY, allowedActions: new Set(['start', 'stop', 'restart', 'pause', 'unpause']), allowedNames: ['x-*'], protectedNames: [], self });
    server.listen(0, '127.0.0.1'); await once(server, 'listening'); return { server, port: (server.address() as AddressInfo).port };
  };
  it('refuses to interrupt itself (even by 64-char id), its Compose project and any role-labelled container; leaves others and start alone', async () => {
    const { server, port } = await startRich(async () => ({ ids: ['aaaaaaaaaaaa'], project: 'alpha' }));
    for (const t of ['x-bridge', 'aaaaaaaaaaaa', 'x-core', 'x-labelled']) for (const a of ['stop', 'restart', 'pause']) expect((await call(port, 'POST', `/v1/containers/${t}/actions`, { action: a })).json.error).toBe('target_protected');
    expect((await call(port, 'POST', '/v1/containers/x-core/actions', { action: 'start' })).status).toBe(200);
    expect((await call(port, 'POST', '/v1/containers/x-free/actions', { action: 'restart' })).status).toBe(200);
    server.close();
  });
  it('marks its own container in the inventory so the backend can recognise it', async () => {
    const { server, port } = await startRich(async () => ({ ids: ['aaaaaaaaaaaa'], project: 'alpha' }));
    const l = (await call(port, 'GET', '/v1/containers')).json.containers; expect(l.find((c: any) => c.name === 'x-bridge').self).toBe(true); expect(l.find((c: any) => c.name === 'x-free').self).toBeUndefined();
    server.close();
  });
  it('cannot establish its own identity ⇒ refuses every interrupting action (conservative) but still starts', async () => {
    const { server, port } = await startRich(async () => null);
    expect((await call(port, 'POST', '/v1/containers/x-free/actions', { action: 'stop' })).json.error).toBe('identity_unknown');
    expect((await call(port, 'POST', '/v1/containers/x-free/actions', { action: 'start' })).status).toBe(200);
    server.close();
  });
});
