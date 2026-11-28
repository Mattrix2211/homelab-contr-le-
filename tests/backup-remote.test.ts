import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import http from 'node:http';
import request from 'supertest';
import bcrypt from '../backend/node_modules/bcryptjs/index.js';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { createApp } from '../backend/src/app.js';
import { runMigrations, db } from '../backend/src/db/client.js';
import { usersRepo } from '../backend/src/db/repo.js';
import { backupPath } from '../backend/src/engines/systemBackup.js';

const received: { method: string; url: string; auth: string; body: Buffer }[] = [];
let mode: 'ok' | 'full' = 'ok';
const dav = http.createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    received.push({ method: req.method!, url: req.url!, auth: req.headers.authorization ?? '', body: Buffer.concat(chunks) });
    if (req.headers.authorization !== `Basic ${Buffer.from('nas:nas-secret-pass').toString('base64')}`) { res.writeHead(401); return res.end(); }
    if (mode === 'full' && req.method === 'PUT' && !req.url!.includes('connection-test')) { res.writeHead(507); return res.end(); }
    res.writeHead(req.method === 'PUT' ? 201 : 204); res.end();
  });
});
const app = createApp(); const pw = 'fictional-password';
let admin: { cookie: string; csrf: string }; let base: string;
const api = (m: 'get' | 'post' | 'put', p: string, b?: unknown) => (request(app) as any)[m]('/api/system-backups' + p).set('Cookie', admin.cookie).set('x-csrf-token', admin.csrf).send(b);

beforeAll(async () => {
  vi.unstubAllGlobals(); runMigrations();
  dav.listen(0, '127.0.0.1'); await once(dav, 'listening'); base = `http://127.0.0.1:${(dav.address() as AddressInfo).port}/backups`;
  usersRepo.create('root@br.invalid', bcrypt.hashSync(pw, 4), 'admin', 'Root', 'all');
  const r = await request(app).post('/api/auth/login').send({ email: 'root@br.invalid', password: pw });
  admin = { cookie: r.headers['set-cookie'][0].split(';')[0], csrf: r.body.csrfToken };
});
afterAll(() => { dav.close(); });

describe('off-server backups (WebDAV)', () => {
  it('validates the target, tests it for real and never exposes the password', async () => {
    expect((await api('put', '/remote', { enabled: true, url: 'file:///x', username: 'nas', password: 'x' })).status).toBe(400);
    expect((await api('put', '/remote', { enabled: true, url: base, username: 'nas', password: 'wrong' })).status).toBe(200);
    const bad = await api('post', '/remote/test');
    expect(bad.status).toBe(502); expect(bad.body.message).toBe('remote_unauthorized');
    await api('put', '/remote', { enabled: true, url: base, username: 'nas', password: 'nas-secret-pass' });
    expect((await api('post', '/remote/test')).body.ok).toBe(true);
    const cfg = (await api('get', '')).body.remote;
    expect(cfg).toMatchObject({ enabled: true, username: 'nas', passwordSet: true, last: { ok: true } });
    expect(JSON.stringify(cfg)).not.toContain('nas-secret-pass');
    expect(JSON.stringify(db.prepare('SELECT * FROM app_settings').all())).not.toContain('nas-secret-pass');
    expect(JSON.stringify(db.prepare('SELECT * FROM audit_log').all())).not.toContain('nas-secret-pass');
  });
  it('copies the (already encrypted) archive after each backup and reports a failed copy honestly', async () => {
    received.length = 0;
    const ok = await api('post', '', { passphrase: 'correct horse battery staple' });
    expect(ok.status).toBe(201); expect(ok.body.remote.ok).toBe(true);
    const put = received.find((r) => r.method === 'PUT' && r.url.includes(ok.body.name))!;
    expect(put.body.subarray(0, 6).toString()).toBe('MDBK1\n'); // encrypted archive, not a raw database
    expect(put.body.length).toBe(ok.body.size);
    mode = 'full';
    const failed = await api('post', '', { passphrase: 'correct horse battery staple' });
    expect(failed.status).toBe(201); // the local backup exists…
    expect(failed.body.remote).toMatchObject({ ok: false, message: 'remote_http_507' }); // …and the failed off-server copy is NOT hidden
    expect((await api('get', '')).body.remote.last).toMatchObject({ ok: false });
    mode = 'ok';
    const again = await api('post', `/${failed.body.name}/send-remote`);
    expect(again.body.ok).toBe(true);
    expect((await api('post', '/..%2Fx/send-remote')).status).toBe(404);
    expect(backupPath(failed.body.name)).toBeTruthy();
  });
});
