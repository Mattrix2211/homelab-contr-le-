import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { runMigrations } from '../backend/src/db/client.js';
import { runDiagnostics } from '../backend/src/engines/diagnostics.js';
import { env } from '../backend/src/config/env.js';

// A-22: the Docker diagnostic distinguishes agent reachability, authentication, engine availability, containers reported
// and usability in Squale; later stages are skipped (not failed) when an earlier one fails, and the global verdict reflects all checks.
type Mode = 'ok' | 'badkey' | 'stale' | 'engine' | 'empty';
let mode: Mode = 'ok'; let server: http.Server; let port = 0; const saved = { ...(env as any).docker };
beforeAll(async () => {
  runMigrations(); vi.unstubAllGlobals();   // a LOCAL fake agent only: real network stays unreachable
  server = http.createServer((req, res) => {
    const send = (s: number, j: unknown) => { res.statusCode = s; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(j)); };
    if (req.url === '/v1/health') return send(200, { ok: true });
    if (mode === 'badkey') return send(401, { error: 'unauthorized' });
    if (mode === 'stale') return send(401, { error: 'stale_request' });
    if (mode === 'engine') return send(500, { error: 'engine_unreachable' });
    if (mode === 'empty') return send(200, { containers: [] });
    send(200, { containers: [{ id: 'a', name: 'fictif', state: 'running', image: 'x', status: 'Up' }] });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r)); port = (server.address() as AddressInfo).port;
});
afterAll(() => { (env as any).docker = saved; server.close(); });
const run = async (url = `http://127.0.0.1:${port}`) => {
  (env as any).docker = { ...saved, enabled: true, agentUrl: url, agentKey: 'fictive-key' };
  const r = await runDiagnostics(); const by = (id: string) => r.checks.find((c) => c.id === id)!;
  return { r, by };
};

describe('Docker diagnostic chain (A-22)', () => {
  it('agent unreachable: only connectivity fails, the rest is skipped, global = fail', async () => {
    const { r, by } = await run('http://127.0.0.1:1');
    expect(by('docker:connect').status).toBe('fail');
    for (const id of ['docker:auth', 'docker:engine', 'docker:containers', 'docker:usable']) expect(by(id).status).toBe('skipped');
    expect(r.overall).toBe('fail');
  });
  it('wrong key: reachable but authentication fails, engine not judged', async () => {
    mode = 'badkey'; const { by } = await run();
    expect(by('docker:connect').status).toBe('ok'); expect(by('docker:auth').status).toBe('fail');
    expect(by('docker:auth').detail).toMatch(/clé/i); expect(by('docker:engine').status).toBe('skipped');
  });
  it('clock skew is named as such', async () => {
    mode = 'stale'; const { by } = await run(); expect(by('docker:auth').detail).toMatch(/horloge/i);
  });
  it('engine down behind a healthy agent: auth ok, engine fails', async () => {
    mode = 'engine'; const { by } = await run();
    expect(by('docker:auth').status).toBe('ok'); expect(by('docker:engine').status).toBe('fail'); expect(by('docker:containers').status).toBe('skipped');
  });
  it('healthy agent reporting no container: containers check fails, usability not judged', async () => {
    mode = 'empty'; const { by } = await run();
    expect(by('docker:engine').status).toBe('ok'); expect(by('docker:containers').status).toBe('fail'); expect(by('docker:usable').status).toBe('skipped');
  });
  it('agent reports containers: stages ok; usability judged against the collection; overall counts every check', async () => {
    mode = 'ok'; const { r, by } = await run();
    for (const id of ['docker:connect', 'docker:auth', 'docker:engine', 'docker:containers']) expect(by(id).status).toBe('ok');
    expect(['ok', 'fail']).toContain(by('docker:usable').status);            // depends on the monitoring snapshot (not fed in this test)
    expect(r.overall).toBe(r.summary.fail > 0 ? 'fail' : r.summary.warn > 0 ? 'warn' : 'ok');
  });
  it('disabled Docker: every stage says "Désactivé"', async () => {
    (env as any).docker = { ...saved, enabled: false }; const r = await runDiagnostics();
    expect(r.checks.filter((c) => c.id.startsWith('docker:')).every((c) => c.status === 'skipped' && c.detail === 'Désactivé')).toBe(true);
  });
});
