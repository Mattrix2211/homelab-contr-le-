import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import bcrypt from '../backend/node_modules/bcryptjs/index.js';
import { createApp } from '../backend/src/app.js';
import { runMigrations } from '../backend/src/db/client.js';
import { auditRepo, usersRepo } from '../backend/src/db/repo.js';
import { ensureDefaultHousehold } from '../backend/src/engines/households.js';

const app = createApp();
const pw = 'fictional-password';
async function login(email: string, password = pw) {
  const r = await request(app).post('/api/auth/login').send({ email, password });
  return { status: r.status, cookie: (r.headers['set-cookie']?.[0] ?? '').split(';')[0] as string, csrf: r.body.csrfToken as string };
}
const api = (who: { cookie: string; csrf: string }) => ({
  get: (p: string) => request(app).get('/api' + p).set('Cookie', who.cookie),
  post: (p: string, b?: unknown) => request(app).post('/api' + p).set('Cookie', who.cookie).set('x-csrf-token', who.csrf).send(b ?? {}),
});
beforeAll(() => {
  runMigrations();
  usersRepo.create('pw-root@example.invalid', bcrypt.hashSync(pw, 4), 'admin', 'Root', 'all');
  usersRepo.create('pw-viewer@example.invalid', bcrypt.hashSync(pw, 4), 'viewer', 'Viewer', 'all');
  ensureDefaultHousehold();
});

describe('own password change', () => {
  it('needs the current password, a strong new one, and ends every OTHER session', async () => {
    const a1 = await login('pw-viewer@example.invalid');
    const a2 = await login('pw-viewer@example.invalid'); // a second device
    expect((await api(a1).post('/auth/password', { current: 'wrong-password-xx', next: 'a-brand-new-long-password' })).status).toBe(400);
    expect((await api(a1).post('/auth/password', { current: pw, next: 'short' })).status).toBe(400);
    expect((await api(a1).post('/auth/password', { current: pw, next: pw })).status).toBe(400);
    const ok = await api(a1).post('/auth/password', { current: pw, next: 'a-brand-new-long-password' });
    expect(ok.status).toBe(200);
    expect(ok.body.otherSessionsEnded).toBeGreaterThanOrEqual(1);
    expect((await api(a1).get('/auth/me')).status).toBe(200); // the session that changed it survives
    expect((await api(a2).get('/auth/me')).status).toBe(401); // the other device is signed out
    expect((await login('pw-viewer@example.invalid', pw)).status).toBe(401); // old password is dead
    expect((await login('pw-viewer@example.invalid', 'a-brand-new-long-password')).status).toBe(200);
    const audit = auditRepo.list(50).filter((e) => e.action === 'auth.password');
    expect(audit.some((e) => e.result === 'success')).toBe(true);
    expect(JSON.stringify(audit)).not.toContain('a-brand-new-long-password'); // never logged
  });
  it('requires a session and CSRF', async () => {
    expect((await request(app).post('/api/auth/password').send({ current: pw, next: 'another-long-password-1' })).status).toBe(401);
    const w = await login('pw-root@example.invalid');
    const noCsrf = await request(app).post('/api/auth/password').set('Cookie', w.cookie).send({ current: pw, next: 'another-long-password-1' });
    expect([401, 403]).toContain(noCsrf.status);
  });
});

describe('first-steps checklist', () => {
  it('reflects real state and can be dismissed per user', async () => {
    const root = await login('pw-root@example.invalid');
    const c1 = (await api(root).get('/setup/checklist')).body;
    expect(c1.items.find((i: { id: string }) => i.id === 'password').done).toBe(false);
    expect(c1.items.some((i: { id: string }) => i.id === 'integrations')).toBe(true); // admin-only steps
    expect(c1.complete).toBe(false);
    expect((await api(root).post('/auth/password', { current: pw, next: 'root-new-long-password-9' })).status).toBe(200);
    const c2 = (await api(root).get('/setup/checklist')).body;
    expect(c2.items.find((i: { id: string }) => i.id === 'password').done).toBe(true);
    const viewer = await login('pw-viewer@example.invalid', 'a-brand-new-long-password');
    const v = (await api(viewer).get('/setup/checklist')).body;
    expect(v.items.some((i: { id: string }) => i.id === 'integrations' || i.id === 'backup')).toBe(false); // viewer never sees admin steps
    expect(v.dismissed).toBe(false);
    expect((await api(viewer).post('/setup/dismiss')).status).toBe(200);
    expect((await api(viewer).get('/setup/checklist')).body.dismissed).toBe(true);
    expect((await api(root).get('/setup/checklist')).body.dismissed).toBe(false); // per user
  });
});
