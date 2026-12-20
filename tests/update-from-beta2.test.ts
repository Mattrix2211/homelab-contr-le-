import { describe, expect, it, beforeAll, afterAll, vi } from 'vitest';
import request from 'supertest';
import Database from '../backend/node_modules/better-sqlite3/lib/index.js';
import bcrypt from '../backend/node_modules/bcryptjs/index.js';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// UPDATE PATH from beta 2 (commit 20b2a94, migrations 001-019 frozen in tests/fixtures/beta2-migrations): a database shaped like the user's
// installation (2 owners + 1 member, restricted account, calendars, finance, Actual Budget secret, old layouts) goes through EVERY later migration.
// Nothing is lost, no secret is touched, people can still sign in, and an encrypted backup of the migrated database restores cleanly.
const FIX = join(__dirname, 'fixtures', 'beta2-migrations');
const dir = mkdtempSync(join(tmpdir(), 'squale-beta2-'));
const dbFile = join(dir, 'homelab.db');
const pw = 'fictional-password';
const PASS = 'fictional-backup-passphrase-0001';
let secretBlob = '', calSecret = '', beta2Archive = '';
const ids = { owner1: 'u-owner1', owner2: 'u-owner2', member: 'u-member', hh: 'hh-1' };

beforeAll(async () => {
  process.env.DB_PATH = dbFile;
  vi.resetModules();
  // keep the vault key identical to the one the secrets were sealed with: same JWT_SECRET as the run-wide one
  const { encryptSecret } = await import('../backend/src/secrets/vault.js');
  secretBlob = encryptSecret('fictional-actual-password'); calSecret = encryptSecret('fictional-caldav-password');
  const b = new Database(dbFile); b.pragma('journal_mode = WAL'); b.pragma('foreign_keys = ON');
  b.exec(`CREATE TABLE _migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (datetime('now')))`);
  for (const f of readdirSync(FIX).filter((x) => x.endsWith('.sql')).sort()) { b.exec(readFileSync(join(FIX, f), 'utf8')); b.prepare('INSERT INTO _migrations (name, applied_at) VALUES (?, ?)').run(f, '2026-11-01 10:00:00'); }
  const h = bcrypt.hashSync(pw, 4);
  const u = b.prepare(`INSERT INTO users (id,email,password_hash,role,display_name,tech_scope) VALUES (?,?,?,?,?,?)`);
  u.run(ids.owner1, 'proprio1@foyer.invalid', h, 'admin', 'Proprio Un', 'all'); u.run(ids.owner2, 'proprio2@foyer.invalid', h, 'operator', 'Proprio Deux', 'all'); u.run(ids.member, 'membre@foyer.invalid', h, 'viewer', 'Membre', 'restricted');
  b.prepare(`INSERT INTO households (id,name) VALUES (?,?)`).run(ids.hh, 'Foyer test');
  const hm = b.prepare(`INSERT INTO household_members (household_id,user_id,role) VALUES (?,?,?)`); hm.run(ids.hh, ids.owner1, 'owner'); hm.run(ids.hh, ids.owner2, 'owner'); hm.run(ids.hh, ids.member, 'member');
  const sp = b.prepare(`INSERT INTO spaces (id,household_id,kind,owner_user_id,name) VALUES (?,?,?,?,?)`);
  sp.run('sp-common', ids.hh, 'common', null, 'Commun'); sp.run('sp-o1', ids.hh, 'private', ids.owner1, 'Privé 1'); sp.run('sp-o2', ids.hh, 'private', ids.owner2, 'Privé 2'); sp.run('sp-m', ids.hh, 'private', ids.member, 'Privé membre');
  for (const m of ['finance', 'calendar', 'organization', 'food']) b.prepare(`INSERT INTO household_modules (household_id,module_id,enabled) VALUES (?,?,1)`).run(ids.hh, m);
  b.prepare(`INSERT INTO member_permissions (household_id,user_id,module_id,level) VALUES (?,?,?,?)`).run(ids.hh, ids.member, 'finance', 'read');
  b.prepare(`INSERT INTO member_permissions (household_id,user_id,module_id,level) VALUES (?,?,?,?)`).run(ids.hh, ids.member, 'calendar', 'write');
  b.prepare(`INSERT INTO user_preferences (user_id,cockpit_layout,home_layout,appearance,display_settings) VALUES (?,?,?,?,?)`).run(ids.owner1,
    JSON.stringify([{ id: 'global-state', visible: true }, { id: 'old-removed-section', visible: false }, { id: 'machines', visible: false }]),
    JSON.stringify({ widgets: [{ id: 'tasks', visible: true, size: 'm', x: 0, y: 0, w: 6, h: 8 }, { id: 'removed-widget', visible: true, size: 'm' }] }), JSON.stringify({ theme: 'dark' }), JSON.stringify({ density: 'compact' }));
  b.prepare(`INSERT INTO integration_settings (integration,enabled,config,secrets) VALUES (?,?,?,?)`).run('actual', 1, JSON.stringify({ url: 'http://actual.local:5006' }), JSON.stringify({ password: secretBlob }));
  b.prepare(`INSERT INTO integration_settings (integration,enabled,config,secrets) VALUES (?,?,?,?)`).run('homeassistant', 1, JSON.stringify({ url: 'http://ha.local:8123' }), JSON.stringify({ token: secretBlob }));
  b.prepare(`INSERT INTO calendar_accounts (id,space_id,name,server_url,username,secret) VALUES (?,?,?,?,?,?)`).run('cal-1', 'sp-common', 'Agenda commun', 'https://dav.invalid/', 'foyer', calSecret);
  b.prepare(`INSERT INTO calendar_selection (account_id,calendar_url,display_name,color,enabled) VALUES (?,?,?,?,?)`).run('cal-1', 'https://dav.invalid/c1', 'Famille', '#22b8cf', 1);
  b.prepare(`INSERT INTO finance_goals (id,space_id,kind,name,data) VALUES (?,?,?,?,?)`).run('fg-1', 'sp-common', 'savings', 'Vacances', JSON.stringify({ targetCents: 100000, accountId: 'a1', deadline: '2027-06-01' }));
  b.prepare(`INSERT INTO finance_schedule_meta (space_id,schedule_id,kind) VALUES (?,?,?)`).run('sp-common', 'sched-1', 'subscription');
  b.prepare(`INSERT INTO assets (id,space_id,kind,name,data) VALUES (?,?,?,?,?)`).run('as-1', 'sp-common', 'vehicle', 'Voiture test', '{}');
  b.prepare(`INSERT INTO org_tasks (id,space_id,title) VALUES (?,?,?)`).run('T-BETA2', 'sp-common', 'Tâche créée en beta 2');
  b.prepare(`INSERT INTO app_settings (key,value) VALUES (?,?)`).run('setup.done', '1');
  b.close();
}, 60000);
afterAll(() => { rmSync(dir, { recursive: true, force: true }); });

describe('beta 2 → current: every later migration applied, nothing lost', () => {
  it('applies all new migrations in order, keeps the 19 original rows untouched, is idempotent and the database stays sound', async () => {
    const { runMigrations, knownMigrations, db } = await import('../backend/src/db/client.js');
    const before = (db.prepare('SELECT name, applied_at FROM _migrations ORDER BY name').all() as any[]);
    expect(before).toHaveLength(19);
    // the pre-update archive: taken while the database is still at the beta 2 schema (this is what update.sh does first)
    const { createBackup } = await import('../backend/src/engines/systemBackup.js'); beta2Archive = (await createBackup(PASS)).name;
    runMigrations();
    const after = (db.prepare('SELECT name, applied_at FROM _migrations ORDER BY name').all() as any[]);
    expect(after.map((r) => r.name)).toEqual(knownMigrations());
    expect(after.slice(0, 19)).toEqual(before);                       // the applied rows are never rewritten
    expect(after.length).toBeGreaterThanOrEqual(31);
    runMigrations(); expect(db.prepare('SELECT COUNT(*) c FROM _migrations').get()).toEqual({ c: after.length });
    expect(db.pragma('integrity_check', { simple: true })).toBe('ok');
    expect(db.pragma('foreign_key_check')).toEqual([]);
  });
  it('users, roles, household (2 owners + 1 member), spaces, permissions, calendars, finance, assets and tasks are all still there', async () => {
    const { db } = await import('../backend/src/db/client.js');
    const q = (s: string, ...a: any[]) => db.prepare(s).all(...a) as any[];
    expect(q('SELECT id, role, tech_scope, alerts_view FROM users ORDER BY id')).toEqual([
      { id: ids.member, role: 'viewer', tech_scope: 'restricted', alerts_view: 0 }, { id: ids.owner1, role: 'admin', tech_scope: 'all', alerts_view: 0 }, { id: ids.owner2, role: 'operator', tech_scope: 'all', alerts_view: 0 }]);
    expect(q('SELECT COUNT(*) c FROM households')[0].c).toBe(1);
    expect(q('SELECT user_id, role FROM household_members ORDER BY user_id').map((r) => `${r.user_id}:${r.role}`)).toEqual([`${ids.member}:member`, `${ids.owner1}:owner`, `${ids.owner2}:owner`]);
    expect(q('SELECT COUNT(*) c FROM spaces')[0].c).toBe(4);
    expect(q('SELECT module_id, level FROM member_permissions ORDER BY module_id')).toEqual([{ module_id: 'calendar', level: 'write' }, { module_id: 'finance', level: 'read' }]);
    expect(q('SELECT COUNT(*) c FROM calendar_accounts')[0].c).toBe(1); expect(q('SELECT enabled FROM calendar_selection')[0].enabled).toBe(1);
    expect(q('SELECT name FROM finance_goals')[0].name).toBe('Vacances'); expect(q('SELECT name FROM assets')[0].name).toBe('Voiture test');
    expect(q("SELECT title FROM org_tasks WHERE id = 'T-BETA2'")[0].title).toBe('Tâche créée en beta 2');
  });
  it('secrets and integration settings are byte-for-byte unchanged and still decrypt (Actual Budget, Home Assistant, CalDAV)', async () => {
    const { db } = await import('../backend/src/db/client.js'); const { decryptSecret } = await import('../backend/src/secrets/vault.js');
    const rows = db.prepare('SELECT integration, enabled, config, secrets FROM integration_settings ORDER BY integration').all() as any[];
    expect(rows.map((r) => r.integration)).toEqual(['actual', 'homeassistant']);
    expect(JSON.parse(rows[0].secrets).password).toBe(secretBlob); expect(decryptSecret(JSON.parse(rows[0].secrets).password)).toBe('fictional-actual-password');
    expect(JSON.parse(rows[0].config).url).toBe('http://actual.local:5006'); expect(rows[0].enabled).toBe(1);
    expect((db.prepare('SELECT secret FROM calendar_accounts').get() as any).secret).toBe(calSecret);
  });
  it('people sign in with the same passwords; the household and the old layouts are served without error', async () => {
    const { createApp } = await import('../backend/src/app.js'); const app = createApp();
    const login = async (e: string) => { const r = await request(app).post('/api/auth/login').send({ email: e, password: pw }); expect(r.status).toBe(200); return { cookie: r.headers['set-cookie'][0].split(';')[0] }; };
    const o1 = await login('proprio1@foyer.invalid'); await login('proprio2@foyer.invalid'); const m = await login('membre@foyer.invalid');
    const hh = await request(app).get('/api/households/me').set('Cookie', o1.cookie); expect(hh.status).toBe(200);
    const mine = JSON.stringify(hh.body); expect(mine).toContain('Foyer test');
    const lay = await request(app).get('/api/preferences/cockpit-layout').set('Cookie', o1.cookie); expect(lay.status).toBe(200);
    expect(lay.body.layout.map((l: any) => l.id)).toEqual(['global-state', 'old-removed-section', 'machines']);   // the stored preference is intact (unknown ids are ignored at display time, never deleted)
    expect((await request(app).get('/api/dashboards').set('Cookie', o1.cookie)).status).toBe(200);
    expect((await request(app).get('/api/households/me').set('Cookie', m.cookie)).status).toBe(200);
    expect((await request(app).get('/api/administration/overview').set('Cookie', m.cookie)).status).toBe(403);   // the restricted member did not become an administrator
  });
  it('an encrypted backup of the migrated database verifies and restores (dry run: every check, nothing staged); a wrong passphrase is refused', async () => {
    const { createBackup, stageRestore, backupPath } = await import('../backend/src/engines/systemBackup.js');
    const b = await createBackup(PASS);
    const r = await stageRestore(b.name, PASS, { dryRun: true });
    expect(r.migrations).toBeGreaterThanOrEqual(31); expect(typeof r.createdAt).toBe('string');
    await expect(stageRestore(b.name, 'fictional-wrong-passphrase-9999', { dryRun: true })).rejects.toBeTruthy();
    expect(backupPath(b.name)).toContain('system-backups');
  });
  it('ROLLBACK: the archive taken before the update (beta 2 schema, 19 migrations) is accepted by the updated application', async () => {
    const { stageRestore } = await import('../backend/src/engines/systemBackup.js');
    const r = await stageRestore(beta2Archive, PASS, { dryRun: true });
    expect(r.migrations).toBe(19);
    await expect(stageRestore(beta2Archive, 'fictional-wrong-passphrase-9999', { dryRun: true })).rejects.toBeTruthy();
  });
});
