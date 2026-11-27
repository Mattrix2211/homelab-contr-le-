import { beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import bcrypt from '../backend/node_modules/bcryptjs/index.js';
import { join } from 'node:path';
process.env.SECRETS_KEYRING_PATH = join(process.env.DB_PATH!, '..', 'keyring.json');
import { createApp } from '../backend/src/app.js';
import { runMigrations, db } from '../backend/src/db/client.js';
import { usersRepo } from '../backend/src/db/repo.js';
import { env } from '../backend/src/config/env.js';
import { encryptSecret, decryptSecret, addRotationKey, currentKeyId } from '../backend/src/secrets/vault.js';
import { applyAllIntegrationSettings } from '../backend/src/integrations/settings.js';

const app = createApp();
const pw = 'fictional-password';
const SECRET = 'FICTIONAL-HA-TOKEN-0123456789';
let admin: { cookie: string; csrf: string };
let viewer: { cookie: string; csrf: string };
async function login(email: string) {
  const r = await request(app).post('/api/auth/login').send({ email, password: pw });
  return { cookie: r.headers['set-cookie'][0].split(';')[0] as string, csrf: r.body.csrfToken as string };
}
beforeAll(async () => {
  runMigrations();
  usersRepo.create('adm@example.invalid', bcrypt.hashSync(pw, 4), 'admin', 'Adm');
  usersRepo.create('vw@example.invalid', bcrypt.hashSync(pw, 4), 'viewer', 'Vw');
  admin = await login('adm@example.invalid'); viewer = await login('vw@example.invalid');
});
const put = (id: string, body: unknown, who = admin) => request(app).put(`/api/integrations/${id}`).set('Cookie', who.cookie).set('x-csrf-token', who.csrf).send(body);

describe('secrets vault', () => {
  it('round-trips, detects tampering and keeps old keys readable after rotation', () => {
    const c = encryptSecret('abc');
    expect(c).not.toContain('abc');
    expect(decryptSecret(c)).toBe('abc');
    const parts = c.split(':'); parts[3] = Buffer.from('xxxx').toString('base64');
    expect(() => decryptSecret(parts.join(':'))).toThrow();
    const before = currentKeyId(); const newId = addRotationKey();
    expect(newId).not.toBe(before);
    expect(decryptSecret(c)).toBe('abc'); // old ciphertext still readable
    expect(encryptSecret('abc').startsWith(newId + ':')).toBe(true);
  });
});

describe('integration configuration from the UI', () => {
  it('is admin-only', async () => {
    expect((await request(app).get('/api/integrations').set('Cookie', viewer.cookie)).status).toBe(403);
    expect((await put('homeassistant', { enabled: true }, viewer)).status).toBe(403);
  });
  it('stores secrets encrypted, never returns or audits them, and applies them at runtime', async () => {
    const r = await put('homeassistant', { enabled: true, config: { baseUrl: 'http://ha.example.invalid:8123' }, secrets: { token: SECRET } });
    expect(r.status).toBe(200);
    expect(env.homeassistant.token).toBe(SECRET);
    const raw = JSON.stringify(db.prepare('SELECT * FROM integration_settings').all());
    expect(raw).not.toContain(SECRET);
    const list = await request(app).get('/api/integrations').set('Cookie', admin.cookie);
    expect(JSON.stringify(list.body)).not.toContain(SECRET);
    const ha = list.body.integrations.find((i: any) => i.id === 'homeassistant');
    expect(ha.fields.find((f: any) => f.key === 'token')).toMatchObject({ secretSet: true, value: null });
    expect(ha.fields.find((f: any) => f.key === 'baseUrl').value).toBe('http://ha.example.invalid:8123');
    expect(JSON.stringify(db.prepare('SELECT * FROM audit_log').all())).not.toContain(SECRET);
    // survives a restart: env wiped, settings re-applied from the DB
    env.homeassistant.token = ''; env.homeassistant.enabled = false;
    applyAllIntegrationSettings();
    expect(env.homeassistant.token).toBe(SECRET); expect(env.homeassistant.enabled).toBe(true);
  });
  it('omitting a secret keeps it; empty string clears it', async () => {
    await put('homeassistant', { config: { baseUrl: 'http://ha.example.invalid:8123' } });
    expect(env.homeassistant.token).toBe(SECRET);
    await put('homeassistant', { secrets: { token: '' } });
    expect(env.homeassistant.token).toBe('');
    await put('homeassistant', { secrets: { token: SECRET } });
  });
  it('rejects unsafe URLs and unknown fields', async () => {
    expect((await put('homeassistant', { config: { baseUrl: 'file:///etc/passwd' } })).status).toBe(400);
    expect((await put('homeassistant', { config: { baseUrl: 'http://user:pw@host' } })).status).toBe(400);
    expect((await put('homeassistant', { config: { bogus: 'x' } })).status).toBe(400);
    expect((await put('nope', { enabled: true })).status).toBe(404);
  });
  it('the connection test reflects the real result, not a fake success', async () => {
    const f = vi.fn(); vi.stubGlobal('fetch', f);
    const test = () => request(app).post('/api/integrations/homeassistant/test').set('Cookie', admin.cookie).set('x-csrf-token', admin.csrf);
    f.mockResolvedValueOnce(new Response('{}', { status: 401 }));
    let r = await test(); expect(r.body.ok).toBe(false); expect(r.body.message).toContain('401');
    f.mockResolvedValueOnce(new Response(JSON.stringify({ version: '2026.1' }), { status: 200 }));
    r = await test(); expect(r.body.ok).toBe(true);
    f.mockRejectedValueOnce(new Error('connect ECONNREFUSED'));
    r = await test(); expect(r.body.ok).toBe(false); expect(r.body.message).toContain('ECONNREFUSED');
    const state = (await request(app).get('/api/integrations').set('Cookie', admin.cookie)).body.integrations.find((i: any) => i.id === 'homeassistant');
    expect(state.lastTest.ok).toBe(false);
  });
  it('a disabled or incomplete integration says so instead of testing', async () => {
    let r = await request(app).post('/api/integrations/truenas/test').set('Cookie', admin.cookie).set('x-csrf-token', admin.csrf);
    expect(r.body).toMatchObject({ ok: false }); expect(r.body.message).toContain('désactivée');
    await put('truenas', { enabled: true, config: { baseUrl: 'http://nas.example.invalid' } });
    r = await request(app).post('/api/integrations/truenas/test').set('Cookie', admin.cookie).set('x-csrf-token', admin.csrf);
    expect(r.body.message).toContain('incomplète');
  });
  it('rotation re-encrypts every stored secret and the values still decrypt', async () => {
    const before = (db.prepare("SELECT secrets FROM integration_settings WHERE integration='homeassistant'").get() as any).secrets;
    const r = await request(app).post('/api/integrations/secrets/rotate').set('Cookie', admin.cookie).set('x-csrf-token', admin.csrf);
    expect(r.body.reencrypted).toBeGreaterThan(0);
    const after = (db.prepare("SELECT secrets FROM integration_settings WHERE integration='homeassistant'").get() as any).secrets;
    expect(after).not.toBe(before);
    env.homeassistant.token = ''; applyAllIntegrationSettings();
    expect(env.homeassistant.token).toBe(SECRET);
  });
});
