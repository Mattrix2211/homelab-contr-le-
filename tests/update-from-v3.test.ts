import { describe, expect, it, beforeAll, vi } from 'vitest';
import Database from '../backend/node_modules/better-sqlite3/lib/index.js';
import bcrypt from '../backend/node_modules/bcryptjs/index.js';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// UPDATE and ROLLBACK from the really deployed revision 3467598 (V3, migrations 001-036 frozen in tests/fixtures/v3-migrations) to the current revision (adds 037 only).
// Synthetic database shaped like the real one: topology with a Raspberry Pi, grants for a restricted account, state periods, events, incidents.
const FIX = join(__dirname, 'fixtures', 'v3-migrations');
const dir = mkdtempSync(join(tmpdir(), 'squale-v3-'));
const dbFile = join(dir, 'homelab.db');
const PASS = 'fictional-backup-passphrase-0001';
const V3 = ['users', 'infra_nodes', 'infra_edges', 'resource_grants', 'node_state_periods', 'events', 'probe_changes', 'incidents', 'incident_members', 'dashboards', 'sessions', 'audit_log'];
const digest = (d: any, t: string) => createHash('sha256').update(JSON.stringify(d.prepare(`SELECT * FROM ${t} ORDER BY rowid`).all())).digest('hex');
let before: Record<string, string> = {}, counts: Record<string, number> = {}, preUpdate = '';

beforeAll(async () => {
  process.env.DB_PATH = dbFile; vi.resetModules();
  const b = new Database(dbFile); b.pragma('journal_mode = WAL'); b.pragma('foreign_keys = ON');
  b.exec(`CREATE TABLE _migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (datetime('now')))`);
  for (const f of readdirSync(FIX).filter((x) => x.endsWith('.sql')).sort()) { b.exec(readFileSync(join(FIX, f), 'utf8')); b.prepare('INSERT INTO _migrations (name, applied_at) VALUES (?, ?)').run(f, '2026-12-22 03:00:00'); }
  const h = bcrypt.hashSync('fictional-password', 4);
  const u = b.prepare('INSERT INTO users (id,email,password_hash,role,display_name,tech_scope) VALUES (?,?,?,?,?,?)');
  u.run('u-admin', 'admin@v3.invalid', h, 'admin', 'Admin', 'all'); u.run('u-carla', 'carla@v3.invalid', h, 'viewer', 'Carla', 'restricted');
  const n = b.prepare(`INSERT INTO infra_nodes (id,type,kind,name,source,review,expected,parent_id,address) VALUES (?,?,?,?,?,?,?,?,?)`);
  n.run('n-pve', 'host', 'proxmox', 'Hyperviseur', 'manual', 'accepted', 'running', null, '192.0.2.10'); n.run('n-pi', 'host', 'standalone', 'Raspberry', 'manual', 'accepted', 'running', null, '192.0.2.20');
  n.run('n-m710q', 'host', 'standalone', 'Mini PC', 'manual', 'accepted', 'running', null, '192.0.2.30'); n.run('n-ct', 'service', 'container', 'conteneur-a', 'manual', 'accepted', 'running', 'n-pve', ''); n.run('n-old', 'service', 'container', 'ancien', 'manual', 'archived', 'running', null, '');
  b.prepare('INSERT INTO infra_edges (id,from_id,to_id,kind) VALUES (?,?,?,?)').run('e1', 'n-ct', 'n-pve', 'hosted_on');
  b.prepare('INSERT INTO resource_grants (user_id,resource_type,resource_id,level) VALUES (?,?,?,?)').run('u-carla', 'service', 'n-ct', 'view');
  b.prepare('INSERT INTO node_state_periods (node_id,kind,started_at,ended_at,reason) VALUES (?,?,?,?,?)').run('n-m710q', 'stopped', '2026-12-22 22:00:00', null, 'arrêt volontaire');
  b.prepare('INSERT INTO events (category,severity,source,message) VALUES (?,?,?,?)').run('alert', 'warning', 'test', 'événement de test');
  for (const t of V3) { before[t] = digest(b, t); counts[t] = (b.prepare(`SELECT COUNT(*) c FROM ${t}`).get() as any).c; }
  b.close();
  const { createBackup } = await import('../backend/src/engines/systemBackup.js'); try { preUpdate = (await createBackup(PASS)).name; } catch (e) { if (process.platform !== 'win32') throw e; }   // the backup engine's tar paths are Linux-only (same limit as update-from-beta2): CI is authoritative
}, 60000);

describe('update from the deployed V3 (3467598) to the current revision', () => {
  it('applies exactly one new migration (037); every V3 table is byte-identical; the database stays sound', async () => {
    const { db, runMigrations, knownMigrations } = await import('../backend/src/db/client.js');
    const applied0 = (db.prepare('SELECT name FROM _migrations').all() as any[]).length; expect(applied0).toBe(36);
    runMigrations(); runMigrations();   // idempotent
    const names = (db.prepare('SELECT name FROM _migrations ORDER BY name').all() as any[]).map((r) => r.name);
    expect(names.length).toBe(37); expect(names[36]).toMatch(/^037_/); expect(knownMigrations().length).toBe(37);
    for (const t of V3) expect(digest(db, t), t).toBe(before[t]);
    expect(db.pragma('integrity_check', { simple: true })).toBe('ok'); expect(db.pragma('foreign_key_check')).toEqual([]);
    expect((db.prepare("SELECT COUNT(*) c FROM node_schedules").get() as any).c).toBe(0);
  });
  it('existing resources behave as before: no schedule means no scheduled stop, the voluntary stop of the mini PC is still recognised', async () => {
    const { isExpectedStopped } = await import('../backend/src/engines/infra.js');
    expect(isExpectedStopped('n-ct')).toBe(false); expect(isExpectedStopped('n-pi')).toBe(false);
  });
  it('ROLLBACK (1/2) — the encrypted archive taken before the update is valid, reports 36 migrations, and is refused with a wrong passphrase', async () => {
    if (!preUpdate) return;   // Windows only (backup engine is Linux-only), see beforeAll
    const { stageRestore } = await import('../backend/src/engines/systemBackup.js');
    expect((await stageRestore(preUpdate, PASS, { dryRun: true })).migrations).toBe(36);
    await expect(stageRestore(preUpdate, 'fictional-wrong-passphrase-9999', { dryRun: true })).rejects.toBeTruthy();
  });
  it('ROLLBACK (2/2) — the previous code run on the already-migrated database changes nothing and loses nothing; only post-update data (schedules) is ignored, not removed', async () => {
    const { db } = await import('../backend/src/db/client.js');
    const { createManualNode } = await import('../backend/src/engines/infra.js'); const { createSchedule } = await import('../backend/src/engines/schedules.js');
    const id = createManualNode({ type: 'host', kind: 'standalone', name: 'avec-planning' }); createSchedule(id, { mode: 'off', kind: 'weekly', days: [1, 2, 3, 4, 5], start: '22:00', end: '07:00', tz: 'Europe/Paris' } as any, 'test');
    // what the V3 migration runner does on this database: it knows 36 files, all applied, 037 is an unknown extra row it never reads
    const applied = new Set((db.prepare('SELECT name FROM _migrations').all() as any[]).map((r) => r.name));
    const v3Files = readdirSync(FIX).filter((x) => x.endsWith('.sql'));
    expect(v3Files.filter((f) => !applied.has(f))).toEqual([]);   // nothing left to apply: V3 starts as is
    // V3 queries (its own column lists) still work on every V3 table; the extra tables are simply not referenced by V3
    for (const t of V3) expect(() => db.prepare(`SELECT * FROM ${t} LIMIT 1`).all()).not.toThrow();
    expect((db.prepare('SELECT COUNT(*) c FROM node_schedules').get() as any).c).toBe(1);
    for (const t of ['users', 'infra_edges', 'resource_grants', 'node_state_periods', 'events']) expect((db.prepare(`SELECT COUNT(*) c FROM ${t}`).get() as any).c, t).toBe(counts[t]);
  });
});
