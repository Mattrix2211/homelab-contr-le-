import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import bcrypt from '../backend/node_modules/bcryptjs/index.js';
import http from 'node:http';
import { join } from 'node:path';
process.env.SECRETS_KEYRING_PATH = join(process.env.DB_PATH!, '..', 'keyring.json');
import { createApp } from '../backend/src/app.js';
import { runMigrations } from '../backend/src/db/client.js';
import { usersRepo } from '../backend/src/db/repo.js';
import { env } from '../backend/src/config/env.js';
import { getStats, setProtection, adguardLastError, adguardUrl } from '../backend/src/integrations/adguard.js';

// A stand-in AdGuard Home: HTTP Basic only (as documented), 401 otherwise, records what it receives.
const SECRET_PW = 'Fictional-Pw-é#1';
let server: http.Server; let base = '';
let valid = { user: 'ag-user', pass: SECRET_PW };
const seen: { path: string; auth?: string; cookie?: string }[] = [];
let protection = true;
beforeAll(async () => {
  vi.unstubAllGlobals(); // real fetch against a local server (tests/setup.ts stubs it to fail closed)
  runMigrations();
  usersRepo.create('adm@example.invalid', bcrypt.hashSync('fictional-password', 4), 'admin', 'Adm');
  server = http.createServer((req, res) => {
    seen.push({ path: req.url ?? '', auth: req.headers.authorization, cookie: req.headers.cookie });
    const expected = 'Basic ' + Buffer.from(`${valid.user}:${valid.pass}`, 'utf8').toString('base64');
    if (req.headers.authorization !== expected) { res.statusCode = 401; return res.end('Unauthorized'); }
    const path = (req.url ?? '').replace(/^\/prefix/, '');
    res.setHeader('content-type', 'application/json');
    if (path === '/control/stats') return res.end(JSON.stringify({ num_dns_queries: 200, num_blocked_filtering: 50, top_clients: [{ '192.0.2.10': 120 }] }));
    if (path === '/control/status') return res.end(JSON.stringify({ protection_enabled: protection }));
    if (path === '/control/protection' && req.method === 'POST') { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { protection = JSON.parse(b).enabled; res.setHeader('content-type', 'text/plain; charset=utf-8'); res.end('OK\n'); }); return; } // real AdGuard Home answers plain-text OK
    res.statusCode = 404; res.end('{}');
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as any).port}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));
const set = (o: Partial<typeof env.adguard>) => Object.assign(env.adguard, { enabled: true, baseUrl: base, username: valid.user, password: SECRET_PW }, o);

describe('AdGuard Home connector (HTTP Basic, stateless)', () => {
  it('authenticates with Basic on every request, never with a login call or a session cookie', async () => {
    set({}); seen.length = 0;
    const s = await getStats();
    expect(s).toMatchObject({ numDnsQueries: 200, protectionEnabled: true, blockedPercent: 25 });
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((r) => r.auth?.startsWith('Basic ') && !r.cookie && !r.path.includes('/control/login'))).toBe(true);
  });
  it('sends non-ASCII passwords as UTF-8', async () => {
    set({ password: SECRET_PW }); expect(await getStats()).not.toBeNull();
  });
  it('takes changed credentials into account immediately (no stale session either way)', async () => {
    set({}); expect(await getStats()).not.toBeNull();
    set({ password: 'wrong' });                                   // credentials edited to something wrong -> must fail now
    expect(await getStats()).toBeNull();
    expect(adguardLastError()).toMatch(/401/);
    set({});                                                      // fixed again -> works on the next call
    expect(await getStats()).not.toBeNull(); expect(adguardLastError()).toBeNull();
  });
  it('recovers after the server-side password changes without restarting anything', async () => {
    set({}); expect(await getStats()).not.toBeNull();
    valid = { user: 'ag-user', pass: 'New-Pass-2' };              // password changed in AdGuard Home
    expect(await getStats()).toBeNull(); expect(adguardLastError()).toMatch(/401.*identifiants refusés/);
    set({ password: 'New-Pass-2' });                              // updated in Squale
    expect(await getStats()).not.toBeNull();
    valid = { user: 'ag-user', pass: SECRET_PW };
  });
  it('reports a password without user name instead of silently calling unauthenticated', async () => {
    set({ username: '', password: SECRET_PW });
    expect(await getStats()).toBeNull(); expect(adguardLastError()).toMatch(/utilisateur manquant/);
  });
  it('keeps the base path of a reverse-proxied instance and tolerates a trailing slash', async () => {
    set({ baseUrl: base + '/prefix/' }); seen.length = 0;
    expect(adguardUrl('/control/stats').pathname).toBe('/prefix/control/stats');
    expect(await getStats()).not.toBeNull(); expect(seen[0].path.startsWith('/prefix/control/')).toBe(true);
  });
  it('protection toggle goes through the same authentication', async () => {
    set({}); await setProtection(false); expect(protection).toBe(false); await setProtection(true); expect(protection).toBe(true);
  });
  it('never puts the password or the Basic token in an error message, a log line or the audit trail', async () => {
    const logs: string[] = [];
    const spies = (['log', 'info', 'warn', 'error'] as const).map((m) => vi.spyOn(console, m).mockImplementation((...a) => { logs.push(a.map(String).join(' ')); }));
    set({ password: 'Leak-Check-Pw-9' }); expect(await getStats()).toBeNull();
    set({ baseUrl: 'http://127.0.0.1:1', password: 'Leak-Check-Pw-9' }); expect(await getStats()).toBeNull();
    const all = logs.join('\n') + (adguardLastError() ?? '');
    spies.forEach((s) => s.mockRestore());
    for (const needle of ['Leak-Check-Pw-9', Buffer.from(`${valid.user}:Leak-Check-Pw-9`).toString('base64'), SECRET_PW]) expect(all).not.toContain(needle);
  });
});

describe('AdGuard Home settings from the UI', () => {
  it('trims a pasted user name / URL, replaces credentials at runtime and never returns the password', async () => {
    const app = createApp();
    const l = await request(app).post('/api/auth/login').send({ email: 'adm@example.invalid', password: 'fictional-password' });
    const h = { cookie: l.headers['set-cookie'][0].split(';')[0] as string, csrf: l.body.csrfToken as string };
    const put = (b: unknown) => request(app).put('/api/integrations/adguard').set('Cookie', h.cookie).set('x-csrf-token', h.csrf).send(b);
    const test = () => request(app).post('/api/integrations/adguard/test').set('Cookie', h.cookie).set('x-csrf-token', h.csrf);
    expect((await put({ enabled: true, config: { baseUrl: ` ${base}/\n`, username: 'ag-user \n' }, secrets: { password: 'bad-first' } })).status).toBe(200);
    expect(env.adguard.username).toBe('ag-user'); expect(env.adguard.baseUrl).toBe(`${base}/`.trim());
    expect((await test()).body).toMatchObject({ ok: false });
    expect((await put({ secrets: { password: SECRET_PW } })).status).toBe(200);
    const t = await test(); expect(t.body.ok).toBe(true);                       // fixed credentials work with no restart
    const list = await request(app).get('/api/integrations').set('Cookie', h.cookie);
    const ag = list.body.integrations.find((i: any) => i.id === 'adguard');
    expect(JSON.stringify(list.body)).not.toContain(SECRET_PW);
    expect(ag.fields.find((f: any) => f.key === 'password')).toMatchObject({ secretSet: true, value: null });
  });
});
