import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import Database from '../backend/node_modules/better-sqlite3/lib/index.js';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import bcrypt from '../backend/node_modules/bcryptjs/index.js';

const ENTRY = resolve('finance-worker/dist/index.js');
process.env.FINANCE_WORKER_PATH = ENTRY;
import { createApp } from '../backend/src/app.js';
import { runMigrations, db } from '../backend/src/db/client.js';
import { usersRepo } from '../backend/src/db/repo.js';
import { env } from '../backend/src/config/env.js';
import { addMember, createHousehold, setModuleEnabled, spacesVisibleTo } from '../backend/src/engines/households.js';
import { financeEngine } from '../backend/src/engines/finance/pool.js';
import { createBackup, listBackups, pendingRestore, stageRestore, dataDir, backupPath } from '../backend/src/engines/systemBackup.js';
import { applyPendingRestore } from '../backend/src/bootstrap/restore.js';
import { hooks } from '../backend/src/routes/systemBackups.js';
import { encryptSecret } from '../backend/src/secrets/vault.js';
import { MODULES } from '../backend/src/config/modules.js';

const app = createApp();
const pw = 'fictional-password';
const PASS = 'correct horse battery staple';
const SECRET = 'FICTIONAL-SECRET-VALUE-42';
let admin: { cookie: string; csrf: string };
let aliceId: string; let bobId: string; let hid: string; let alicePriv: string; let name: string;
const as = (w: { cookie: string; csrf: string }) => ({
  get: (p: string) => request(app).get(p).set('Cookie', w.cookie),
  post: (p: string, b?: unknown) => request(app).post(p).set('Cookie', w.cookie).set('x-csrf-token', w.csrf).send(b ?? {}),
  put: (p: string, b?: unknown) => request(app).put(p).set('Cookie', w.cookie).set('x-csrf-token', w.csrf).send(b ?? {}),
  del: (p: string) => request(app).delete(p).set('Cookie', w.cookie).set('x-csrf-token', w.csrf),
});
const skip = !existsSync(ENTRY);

beforeAll(async () => {
  runMigrations();
  MODULES.find((m) => m.id === 'finance')!.implemented = true;
  usersRepo.create('root@bk.invalid', bcrypt.hashSync(pw, 4), 'admin', 'Root', 'all');
  aliceId = usersRepo.create('alice@bk.invalid', bcrypt.hashSync(pw, 4), 'viewer', 'Alice', 'restricted');
  bobId = usersRepo.create('bob@bk.invalid', bcrypt.hashSync(pw, 4), 'viewer', 'Bob', 'restricted');
  hid = createHousehold('F', aliceId); addMember(hid, bobId, 'member'); setModuleEnabled(hid, 'finance', true);
  alicePriv = spacesVisibleTo(aliceId, hid).find((s) => s.kind === 'private')!.id;
  const r = await request(app).post('/api/auth/login').send({ email: 'root@bk.invalid', password: pw });
  admin = { cookie: r.headers['set-cookie'][0].split(';')[0], csrf: r.body.csrfToken };
  if (!skip) await financeEngine().call(alicePriv, 'createAccount', { name: 'Courant Alice', openingBalance: 123456 });
  db.prepare("INSERT INTO app_settings (key, value) VALUES ('demo.secret', ?)").run(encryptSecret(SECRET));
});
afterAll(async () => { if (!skip) await financeEngine().shutdown(); });

describe.skipIf(skip)('system backup and restore', () => {
  it('creates an encrypted archive that contains neither plaintext data nor secrets', async () => {
    const r = await as(admin).post('/api/system-backups', { passphrase: PASS });
    expect(r.status).toBe(201); name = r.body.name;
    const raw = readFileSync(backupPath(name));
    expect(raw.subarray(0, 6).toString()).toBe('MDBK1\n');
    expect(raw.includes(Buffer.from('SQLite format'))).toBe(false);
    expect(raw.includes(Buffer.from('Courant Alice'))).toBe(false);
    expect(listBackups().map((b) => b.name)).toContain(name);
    expect((await as(admin).post('/api/system-backups', { passphrase: 'short' })).status).toBe(400);
  });
  it('is admin-only', async () => {
    const r = await request(app).post('/api/auth/login').send({ email: 'alice@bk.invalid', password: pw });
    const alice = { cookie: r.headers['set-cookie'][0].split(';')[0], csrf: r.body.csrfToken };
    expect((await as(alice).get('/api/system-backups')).status).toBe(403); // restricted scope blocks the module entirely
  });
  it('refuses a wrong passphrase, a tampered archive and path tricks, without staging anything', async () => {
    await expect(stageRestore(name, 'wrong passphrase here')).rejects.toThrow('bad_passphrase_or_corrupted');
    const bad = `md-2020-01-01T00-00-00.000Z.mdbak`;
    const buf = Buffer.from(readFileSync(backupPath(name))); buf[buf.length - 40] ^= 0xff;
    writeFileSync(backupPath(bad), buf);
    await expect(stageRestore(bad, PASS)).rejects.toThrow('bad_passphrase_or_corrupted');
    await expect(stageRestore('../../etc/passwd', PASS)).rejects.toThrow('not_found');
    expect(pendingRestore()).toBe(false);
    expect((await as(admin).get('/api/system-backups/..%2F..%2Fx/download')).status).toBe(404);
  });
  it('verify (dry run) runs every check and stages nothing', async () => {
    const ok = await stageRestore(name, PASS, { dryRun: true });
    expect(ok.migrations).toBeGreaterThan(0);
    expect(pendingRestore()).toBe(false);
    await expect(stageRestore(name, 'wrong passphrase here', { dryRun: true })).rejects.toThrow('bad_passphrase_or_corrupted');
    expect(pendingRestore()).toBe(false);
  });
  it('stages a verified restore, applies it at boot, keeps the previous state, and restores data + keyring', async () => {
    // state change AFTER the backup: the user and the finance account must come back with the restore
    await financeEngine().call(alicePriv, 'createAccount', { name: 'Ajouté après', openingBalance: 1 });
    const staged = await as(admin).post(`/api/system-backups/${name}/stage-restore`, { passphrase: PASS });
    expect(staged.status).toBe(200); expect(staged.body.spaces).toBe(1);
    expect(pendingRestore()).toBe(true);
    // Simulate the next boot in an isolated copy of the data directory
    const sim = mkdtempSync(join(tmpdir(), 'md-sim-'));
    const simDb = join(sim, 'app.db');
    await db.backup(simDb);
    cpSync(join(dataDir(), 'finance'), join(sim, 'finance'), { recursive: true });
    cpSync(join(dataDir(), 'restore-pending'), join(sim, 'restore-pending'), { recursive: true });
    const keyringBefore = join(dirname(env.dbPath), 'secrets.keyring.json');
    if (existsSync(keyringBefore)) writeFileSync(join(sim, 'secrets.keyring.json'), 'CURRENT-KEYRING');
    process.env.SECRETS_KEYRING_PATH = join(sim, 'secrets.keyring.json');
    const out = applyPendingRestore(simDb);
    delete process.env.SECRETS_KEYRING_PATH;
    expect(out.applied).toBe(true);
    expect(existsSync(join(sim, 'restore-pending'))).toBe(false);
    expect(readdirSync(out.previous!)).toEqual(expect.arrayContaining(['app.db', 'finance']));
    const restored = new Database(simDb, { readonly: true });
    expect(restored.pragma('integrity_check', { simple: true })).toBe('ok');
    expect(restored.prepare("SELECT value FROM app_settings WHERE key='demo.secret'").get()).toBeTruthy();
    restored.close();
    expect(existsSync(join(sim, 'finance', alicePriv))).toBe(true);
    // the keyring travelled with the backup (not the 'CURRENT-KEYRING' placeholder)
    expect(readFileSync(join(sim, 'secrets.keyring.json'), 'utf8')).not.toBe('CURRENT-KEYRING');
    // restart endpoint only works with a pending restore and goes through the hook
    const exit = vi.spyOn(hooks, 'exit').mockImplementation(() => undefined);
    expect((await as(admin).post('/api/system-backups/restart')).status).toBe(200);
    await new Promise((r) => setTimeout(r, 700));
    expect(exit).toHaveBeenCalled();
    expect((await as(admin).del('/api/system-backups/restore/pending')).status).toBe(200);
    expect(pendingRestore()).toBe(false);
    expect((await as(admin).post('/api/system-backups/restart')).status).toBe(409);
  });
  it('audits backup operations without the passphrase', () => {
    const rows = JSON.stringify(db.prepare("SELECT * FROM audit_log WHERE action LIKE 'system.%'").all());
    expect(rows).toContain('system.backup'); expect(rows).not.toContain(PASS);
  });
});

describe.skipIf(skip)('finance data lifecycle when a user or member goes away', () => {
  it('refuses to delete a user owning finance data until the admin chooses archive or purge', async () => {
    expect(existsSync(join(dataDir(), 'finance', alicePriv))).toBe(true);
    const r = await as(admin).del(`/api/config/users/${aliceId}`);
    expect(r.status).toBe(409); expect(r.body).toEqual({ error: 'owns_private_data', spaces: 1 });
    expect(usersRepo.findById(aliceId)).toBeDefined();
  });
  it('archive keeps the data recoverable on disk and in the registry; purge needs explicit confirmation', async () => {
    const r = await as(admin).del(`/api/config/users/${aliceId}?finance=archive`);
    expect(r.status).toBe(200); expect(r.body).toMatchObject({ archived: 1, purged: 0 });
    expect(usersRepo.findById(aliceId)).toBeUndefined();
    expect(existsSync(join(dataDir(), 'finance', alicePriv))).toBe(false);
    const list = (await as(admin).get('/api/config/finance-archives')).body.archives;
    expect(list).toHaveLength(1);
    expect(existsSync(join(dataDir(), 'finance-archive'))).toBe(true);
    expect(readdirSync(join(dataDir(), 'finance-archive'))).toHaveLength(1);
    expect((await as(admin).del(`/api/config/finance-archives/${list[0].id}`)).status).toBe(400);
    expect((await as(admin).del(`/api/config/finance-archives/${list[0].id}?confirm=PURGE`)).status).toBe(200);
    expect(readdirSync(join(dataDir(), 'finance-archive'))).toHaveLength(0);
    expect((await as(admin).del(`/api/config/finance-archives/${list[0].id}?confirm=PURGE`)).status).toBe(404);
  });
  it('removing a household member archives their private finance data instead of orphaning it', async () => {
    const ownerId = usersRepo.create('own@bk.invalid', bcrypt.hashSync(pw, 4), 'viewer', 'Own', 'restricted');
    const h2 = createHousehold('G', ownerId); addMember(h2, bobId, 'member');
    const bobPriv = spacesVisibleTo(bobId, h2).find((s) => s.kind === 'private')!.id;
    await financeEngine().call(bobPriv, 'createAccount', { name: 'Bob', openingBalance: 5 });
    const r0 = await request(app).post('/api/auth/login').send({ email: 'own@bk.invalid', password: pw });
    const owner = { cookie: r0.headers['set-cookie'][0].split(';')[0], csrf: r0.body.csrfToken };
    const r = await as(owner).del(`/api/households/${h2}/members/${bobId}`);
    expect(r.body).toEqual({ ok: true, financeArchived: true });
    expect(existsSync(join(dataDir(), 'finance', bobPriv))).toBe(false);
    expect(readdirSync(join(dataDir(), 'finance-archive'))).toHaveLength(1);
  });
});

describe.skipIf(skip)('every persistent store is covered by backup and restore', () => {
  it('captures ALL SQLite tables (new tables are covered automatically) and archived finance data', async () => {
    // an archived space so that finance-archive/ exists and must travel with the backup
    const arch = join(dataDir(), 'finance-archive', 'sample-archive');
    const { mkdirSync: mk, writeFileSync: wf } = await import('node:fs');
    mk(arch, { recursive: true }); wf(join(arch, 'marker.txt'), 'archived finance data');
    const r = await as(admin).post('/api/system-backups', { passphrase: PASS });
    expect(r.status).toBe(201);
    const staged = await as(admin).post(`/api/system-backups/${r.body.name}/stage-restore`, { passphrase: PASS });
    expect(staged.status).toBe(200);
    const snap = new Database(join(dataDir(), 'restore-pending', 'app.db'), { readonly: true });
    try {
      const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[]).map((t) => t.name);
      expect(tables.length).toBeGreaterThan(30);
      for (const t of tables) {
        const live = (db.prepare(`SELECT COUNT(*) n FROM "${t}"`).get() as { n: number }).n;
        const copy = (snap.prepare(`SELECT COUNT(*) n FROM "${t}"`).get() as { n: number }).n;
        // sessions may differ by the login done while staging; everything else must match row for row
        if (t !== 'sessions' && t !== 'audit_log') expect({ t, n: copy }).toEqual({ t, n: live });
      }
    } finally { snap.close(); }
    expect(readFileSync(join(dataDir(), 'restore-pending', 'finance-archive', 'sample-archive', 'marker.txt'), 'utf8')).toBe('archived finance data');
    expect(existsSync(join(dataDir(), 'restore-pending', 'secrets.keyring.json'))).toBe(true);
    await as(admin).del('/api/system-backups/restore/pending');
  });
});
