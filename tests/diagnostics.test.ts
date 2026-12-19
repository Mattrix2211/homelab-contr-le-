import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import bcrypt from '../backend/node_modules/bcryptjs/index.js';
import { createApp } from '../backend/src/app.js';
import { runMigrations } from '../backend/src/db/client.js';
import { usersRepo } from '../backend/src/db/repo.js';
import { anonymize, integrationValues, runDiagnostics, scrub, type Report } from '../backend/src/engines/diagnostics.js';
import { env } from '../backend/src/config/env.js';
import { refreshSnapshot } from '../backend/src/engines/monitoring.js';

process.env.LEGACY_REGISTRY_SEED = "1";   // these tests exercise the migration set (historical ids); a fresh install starts empty (see topology-fresh.test.ts)
const app = createApp(); const pw = 'fictional-password';
const mk = (e: string, role: any, scope: any) => usersRepo.create(e, bcrypt.hashSync(pw, 4), role, e.split('@')[0], scope);
const ses: Record<string, { cookie: string; csrf: string }> = {};
beforeAll(async () => {
  runMigrations(); mk('admin@dg.invalid', 'admin', 'all'); mk('op@dg.invalid', 'operator', 'all'); mk('v@dg.invalid', 'viewer', 'restricted');
  for (const n of ['admin', 'op', 'v']) { const r = await request(app).post('/api/auth/login').send({ email: `${n}@dg.invalid`, password: pw }); ses[n] = { cookie: r.headers['set-cookie'][0].split(';')[0], csrf: r.body.csrfToken }; }
  await refreshSnapshot();
});

describe('diagnostic of the collection chain', () => {
  it('reports integrations, pipeline, authorisation simulation and topology, read-only', async () => {
    const r = await runDiagnostics();
    const by = (id: string) => r.checks.find((c) => c.id === id)!;
    expect(by('int:docker').status).toBe('skipped');                          // disabled in tests: said, not hidden
    expect(['ok', 'warn']).toContain(by('pipe:fresh').status);
    expect(by('auth:none')).toMatchObject({ status: 'ok' });                  // a restricted profile with nothing sees nothing
    expect(by('auth:service')).toMatchObject({ status: 'ok' });               // one service, host without address
    expect(by('topo:integrity').status).toBe('ok');
    expect(r.summary.fail).toBeGreaterThanOrEqual(0); expect(r.counts.nodes).toBeGreaterThan(0);
  });
  it('flags a connected integration that returns no data instead of calling it fine', async () => {
    const r = await runDiagnostics();
    const c = r.checks.find((x) => x.id === 'pipe:content')!;
    expect(c.status).not.toBe('ok');                                          // all integrations disabled: nothing operational → warn/fail, never ok
  });
});

describe('real checks and simulations are told apart', () => {
  it('authorisation checks are marked simulated; integration, collection and topology checks are real', async () => {
    const r = await runDiagnostics();
    expect(r.checks.filter((c) => c.group === 'authorization').every((c) => c.kind === 'simulated')).toBe(true);
    expect(r.checks.filter((c) => c.group !== 'authorization').every((c) => c.kind === 'real')).toBe(true);
  });
});

describe('anonymised export: error messages coming back from third-party services', () => {
  it('removes tokens, auth headers, user names, hosts and configured values, whatever the service wrote', () => {
    Object.assign(env.adguard, { enabled: true, baseUrl: 'http://dns-interne.lan:3001', username: 'svc-squale', password: 'Zq9-pass-W0rd' });
    Object.assign(env.proxmox, { tokenId: 'root@pam!squale', host: 'pve-cave' } as any);
    const msgs = [
      "Proxmox API 401: authentication failure for 'root@pam!squale' at https://pve.home.lan:8006/api2/json/access/ticket",
      'Prometheus http 500: dial tcp 10.0.3.15:9090: connect: connection refused (instance m83.home.lan:9100)',
      'adguard http 401 : identifiants refusés pour svc-squale sur dns-interne.lan:3001 (password=Zq9-pass-W0rd)',
      'Grocy API 401 GROCY-API-KEY: abcdef0123456789abcdef0123456789abcd rejected; Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig',
      'Basic dXNlcjpwYXNzd29yZA== refused; token=abcd1234 api_key: 9f8e7d6c; user admin@example.com; hôte NAS-Salon',
      'agent 403: container nginx-proxy-manager on 192.168.1.24 not in scope',
    ];
    const known = [...integrationValues(), 'NAS-Salon', 'nginx-proxy-manager'];
    for (const m of msgs) {
      const out = scrub(m, known);
      for (const leak of ['root@pam', 'squale', 'pve.home.lan', 'pve-cave', '10.0.3.15', 'm83.home.lan', 'svc-squale', 'Zq9-pass', 'dns-interne', 'abcdef0123', 'eyJhbGci', 'dXNlcjpw', 'abcd1234', '9f8e7d6c', 'admin@example', 'NAS-Salon', 'nginx-proxy', '192.168', '8006', '3001'])
        expect(out, `${leak} in: ${out}`).not.toContain(leak);
    }
    env.adguard.enabled = false;
  });
});

describe('anonymised export', () => {
  it('scrubs addresses, URLs, hostnames, e-mails, tokens and known names', () => {
    const raw = 'Connexion à http://192.168.1.23:8006 impossible (hôte pve1.home.lan, 10.0.0.5, jeton abcdefghijklmnopqrstuvwxyz0123456789ABCD, user@example.com) pour Raspberry Pi';
    const out = scrub(raw, ['Raspberry Pi']);
    for (const leak of ['192.168', '8006', 'pve1', 'home.lan', '10.0.0.5', 'abcdefghijkl', 'user@example', 'Raspberry']) expect(out).not.toContain(leak);
    expect(out).toContain('<url>'); expect(out).toContain('<name>');
  });
  it('anonymize() keeps counts, states and timings but no name or address of the topology', () => {
    const report: Report = { generatedAt: '2026-01-01T00:00:00Z', version: 'x', summary: { ok: 1, warn: 0, fail: 1, skipped: 0 }, counts: { hosts: 3 }, states: { operational: 1 },
      checks: [{ id: 'int:adguard', group: 'integration', label: 'AdGuard Home', status: 'fail', detail: 'adguard http 401 sur http://192.168.1.24:3001', durationMs: 12 }] };
    const out = JSON.stringify(anonymize(report, ['M83', 'Raspberry Pi']));
    for (const leak of ['M83', 'Raspberry', '192.168', 'm710q', 'rpi"', 'TrueNAS Scale']) expect(out).not.toContain(leak);
    expect(out).toContain('"status":"fail"'); expect(out).toContain('durationMs');
  });
});

describe('diagnostic API', () => {
  it('is admin-only (operator and restricted viewer refused)', async () => {
    for (const who of ['op', 'v']) {
      expect((await request(app).get('/api/diagnostics').set('Cookie', ses[who].cookie)).status).toBe(403);
      expect((await request(app).post('/api/diagnostics/run').set('Cookie', ses[who].cookie).set('x-csrf-token', ses[who].csrf).send({})).status).toBe(403);
      expect((await request(app).get('/api/diagnostics/export').set('Cookie', ses[who].cookie)).status).toBe(403);
    }
  });
  it('an administrator runs it, caches within 5 s, and exports an anonymised attachment', async () => {
    const run = await request(app).post('/api/diagnostics/run').set('Cookie', ses.admin.cookie).set('x-csrf-token', ses.admin.csrf).send({});
    expect(run.status).toBe(200); expect(run.body.report.checks.length).toBeGreaterThan(5); expect(run.body.cached).toBe(false);
    expect((await request(app).post('/api/diagnostics/run').set('Cookie', ses.admin.cookie).set('x-csrf-token', ses.admin.csrf).send({})).body.cached).toBe(true);
    const ex = await request(app).get('/api/diagnostics/export').set('Cookie', ses.admin.cookie);
    expect(ex.status).toBe(200); expect(ex.headers['content-disposition']).toMatch(/attachment; filename="squale-diagnostic-/);
    const text = JSON.stringify(ex.body);
    for (const leak of ['Raspberry Pi', 'M83', 'M710q', '192.168', 'admin@dg.invalid']) expect(text).not.toContain(leak);
    expect(ex.body.resources.length).toBeGreaterThan(0);
  });
});
