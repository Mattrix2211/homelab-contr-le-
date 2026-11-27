import { readdirSync } from 'node:fs';
import { expect, it } from 'vitest';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import Database from '../backend/node_modules/better-sqlite3/lib/index.js';
import { db, runMigrations } from '../backend/src/db/client.js';
import { usersRepo } from '../backend/src/db/repo.js';
it('applies every migration once and enforces transactions and foreign keys', () => {
 runMigrations(); runMigrations();
 expect(db.prepare('SELECT count(*) n FROM _migrations').get()).toEqual({n:readdirSync('backend/src/db/migrations').filter(f=>f.endsWith('.sql')).length});
 expect(db.prepare('PRAGMA table_info(user_preferences)').all().some((r:any)=>r.name==='display_settings')).toBe(true);
 expect(()=>db.prepare('INSERT INTO user_preferences(user_id) VALUES (?)').run('missing')).toThrow();
 expect(()=>db.transaction(()=>{usersRepo.create('rollback@example.invalid','fake','viewer','rollback');throw new Error('abort');})()).toThrow('abort');
 expect(usersRepo.findByEmail('rollback@example.invalid')).toBeUndefined();
});
it('backs up a live WAL database, persists across processes and restores its snapshot', async () => {
 usersRepo.create('backup@example.invalid','fake','viewer','Before');
 const backup=join(process.env.DB_PATH!,'..','backup.db');
 await db.backup(backup);
 db.prepare("UPDATE users SET display_name='After' WHERE email='backup@example.invalid'").run();
 const child=spawnSync(process.execPath,['--input-type=module','-e',`import Database from './backend/node_modules/better-sqlite3/lib/index.js'; const db=new Database(process.argv[1]); console.log(db.prepare("SELECT display_name FROM users WHERE email='backup@example.invalid'").get().display_name); db.close();`,process.env.DB_PATH!],{encoding:'utf8'});
 expect(child.status).toBe(0); expect(child.stdout.trim()).toBe('After');
 const restored=new Database(backup);
 try {
 expect(restored.pragma('integrity_check',{simple:true})).toBe('ok'); expect(restored.pragma('foreign_key_check')).toEqual([]);
 expect(restored.prepare("SELECT display_name FROM users WHERE email='backup@example.invalid'").get()).toEqual({display_name:'Before'});
 } finally {restored.close();}
});
it('deletes a user that owns preferences (historical FK defect fixed in L1-B)', () => {
 const id=usersRepo.create('historical@example.invalid','fake','viewer','Historical');
 db.prepare('INSERT INTO user_preferences(user_id) VALUES (?)').run(id);
 expect(()=>usersRepo.remove(id)).not.toThrow();
 expect(usersRepo.findById(id)).toBeUndefined();
 expect(db.prepare('SELECT count(*) n FROM user_preferences WHERE user_id=?').get(id)).toEqual({n:0});
});
