import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import bcrypt from '../backend/node_modules/bcryptjs/index.js';
import { createApp } from '../backend/src/app.js';
import { runMigrations, db } from '../backend/src/db/client.js';
import { usersRepo } from '../backend/src/db/repo.js';
import { addMember, createHousehold, setMemberLevel, setModuleEnabled, spacesVisibleTo } from '../backend/src/engines/households.js';
import { createFinancePool, setFinanceEngineForTests } from '../backend/src/engines/finance/pool.js';
import { groupDuplicates, normalizeAccountName } from '../backend/src/engines/finance/accounts.js';

const ENTRY = resolve('finance-worker/dist/index.js');

describe('duplicate detection (pure)', () => {
  it('groups open accounts whose names match once normalised, ignoring case and spacing', () => {
    const a = (id: string, name: string) => ({ id, name, balance: 0, offbudget: false });
    const g = groupDuplicates([a('1', 'Compte  courant'), a('2', ' compte courant '), a('3', 'Livret A')]);
    expect(g).toHaveLength(1); expect(g[0].accounts.map((x) => x.id)).toEqual(['1', '2']);
    expect(normalizeAccountName('  Livret   A ')).toBe('livret a');
    expect(groupDuplicates([a('1', 'A'), a('2', 'B')])).toEqual([]);
  });
});

describe.skipIf(!existsSync(ENTRY))('finance accounts: double submit, rename, close, safe deletion (real Actual Budget worker)', () => {
  const root = mkdtempSync(join(tmpdir(), 'sq-finance-acc-'));
  const pool = createFinancePool({ dataRoot: root, entry: ENTRY });
  const app = createApp();
  const pw = 'fictional-password';
  let hid: string; let aliceId: string; let bobId: string;
  const ses: Record<string, { cookie: string; csrf: string }> = {};
  const call = (who: string, m: 'get' | 'post' | 'patch' | 'delete', p: string, b?: unknown, h: Record<string, string> = {}) => {
    let r = (request(app) as any)[m]('/api/finance' + p).set('Cookie', ses[who].cookie).set('x-csrf-token', ses[who].csrf);
    for (const [k, v] of Object.entries(h)) r = r.set(k, v);
    return m === 'get' ? r : r.send(b ?? {});
  };
  let space: string; let other: string;
  beforeAll(async () => {
    runMigrations(); setFinanceEngineForTests(pool);
    aliceId = usersRepo.create('alice@acc.invalid', bcrypt.hashSync(pw, 4), 'viewer', 'alice', 'all');
    bobId = usersRepo.create('bob@acc.invalid', bcrypt.hashSync(pw, 4), 'viewer', 'bob', 'all');
    hid = createHousehold('Acc', aliceId); addMember(hid, bobId, 'member'); setModuleEnabled(hid, 'finance', true);
    for (const n of ['alice', 'bob']) {
      const r = await request(app).post('/api/auth/login').send({ email: `${n}@acc.invalid`, password: pw });
      ses[n] = { cookie: r.headers['set-cookie'][0].split(';')[0], csrf: r.body.csrfToken };
    }
    space = spacesVisibleTo(aliceId, hid).find((s) => s.kind === 'private')!.id;
    other = spacesVisibleTo(bobId, hid).find((s) => s.kind === 'private')!.id;
  });
  afterAll(async () => { await pool.shutdown(); setFinanceEngineForTests(null); });
  const list = async (closed = false) => (await call('alice', 'get', `/${space}/accounts${closed ? '?closed=1' : ''}`)).body.accounts as any[];

  it('six concurrent identical submissions create exactly one account (regression: double click)', async () => {
    const rs = await Promise.all(Array.from({ length: 6 }, () => call('alice', 'post', `/${space}/accounts`, { name: 'Compte courant', openingBalance: 100000 })));
    expect(rs.filter((r) => r.status === 201)).toHaveLength(1);
    expect(rs.filter((r) => r.status === 409).every((r) => r.body.error === 'account_exists' && !!r.body.accountId)).toBe(true);
    const accs = await list();
    expect(accs).toHaveLength(1); expect(accs[0].balance).toBe(100000);          // the opening balance was counted once
  });
  it('an Idempotency-Key replays the first result (also in parallel) and creates nothing twice', async () => {
    const h = { 'Idempotency-Key': 'k-livret-1' };
    const rs = await Promise.all([1, 2, 3].map(() => call('alice', 'post', `/${space}/accounts`, { name: 'Livret A', openingBalance: 5000 }, h)));
    expect(new Set(rs.map((r) => r.status))).toEqual(new Set([201])); expect(new Set(rs.map((r) => r.body.id)).size).toBe(1);
    const again = await call('alice', 'post', `/${space}/accounts`, { name: 'Livret A', openingBalance: 5000 }, h);
    expect(again.status).toBe(201); expect(again.body.id).toBe(rs[0].body.id);
    expect((await list()).filter((a) => a.name === 'Livret A')).toHaveLength(1);
    expect(db.prepare('SELECT COUNT(*) n FROM finance_ops WHERE space_id = ?').get(space)).toMatchObject({ n: 1 });
  });
  it('refuses a same-name account whatever its case or spacing', async () => {
    const r = await call('alice', 'post', `/${space}/accounts`, { name: '  compte COURANT ' });
    expect(r.status).toBe(409); expect(r.body.error).toBe('account_exists');
  });
  it('renames an account, refuses a clash, and audits it', async () => {
    const [cc, livret] = [(await list()).find((a) => a.name === 'Compte courant'), (await list()).find((a) => a.name === 'Livret A')];
    expect((await call('alice', 'patch', `/${space}/accounts/${livret.id}`, { name: 'Compte courant' })).status).toBe(409);
    expect((await call('alice', 'patch', `/${space}/accounts/${cc.id}`, { name: 'Courant principal' })).status).toBe(200);
    expect((await list()).map((a) => a.name).sort()).toEqual(['Courant principal', 'Livret A']);
    expect(db.prepare("SELECT COUNT(*) n FROM audit_log WHERE action = 'finance.account.update'").get()).toMatchObject({ n: 1 });
  });
  it('closing keeps the history; a balance must be transferred; closed accounts are hidden unless asked; reopening works', async () => {
    const accs = await list(); const livret = accs.find((a) => a.name === 'Livret A'); const main = accs.find((a) => a.name === 'Courant principal');
    expect((await call('alice', 'post', `/${space}/accounts/${livret.id}/close`, {})).status).toBe(400);          // 50 € must go somewhere
    expect((await call('alice', 'post', `/${space}/accounts/${livret.id}/close`, { transferAccountId: main.id })).status).toBe(200);
    expect((await list()).map((a) => a.name)).toEqual(['Courant principal']);
    expect((await list(true)).find((a) => a.id === livret.id)).toMatchObject({ closed: true, balance: 0 });
    expect((await list()).find((a) => a.id === main.id).balance).toBe(105000);                                      // moved, not lost
    expect((await call('alice', 'post', `/${space}/accounts/${livret.id}/reopen`, {})).status).toBe(200);
    expect((await list()).map((a) => a.name).sort()).toEqual(['Courant principal', 'Livret A']);
  });
  it('permanent deletion: typed confirmation, only an account created by mistake, never with operations', async () => {
    const created = await call('alice', 'post', `/${space}/accounts`, { name: 'Créé par erreur', openingBalance: 0 });
    const id = created.body.id;
    expect((await call('alice', 'delete', `/${space}/accounts/${id}`, {})).status).toBe(400);                       // confirmation required
    expect((await call('alice', 'delete', `/${space}/accounts/${id}`, { confirmName: 'autre' })).body.error).toBe('confirmation_mismatch');
    const main = (await list()).find((a) => a.name === 'Courant principal');
    await call('alice', 'post', `/${space}/transactions`, { accountId: main.id, date: '2026-11-02', amount: -1200, payee: 'Boulangerie' });
    const refused = await call('alice', 'delete', `/${space}/accounts/${main.id}`, { confirmName: 'Courant principal' });
    expect(refused.status).toBe(409); expect(refused.body.error).toBe('account_has_transactions');
    expect((await list()).some((a) => a.id === main.id)).toBe(true);
    expect((await call('alice', 'delete', `/${space}/accounts/${id}`, { confirmName: 'Créé par erreur' })).status).toBe(200);
    expect((await list(true)).some((a) => a.id === id)).toBe(false);
    expect(db.prepare("SELECT COUNT(*) n FROM audit_log WHERE action = 'finance.account.delete'").get()).toMatchObject({ n: 1 });
  });
  it('refuses to delete an account referenced by a savings goal or a loan', async () => {
    const acc = (await list()).find((a) => a.name === 'Livret A');
    db.prepare("INSERT INTO finance_goals (id, space_id, kind, name, data) VALUES ('g1', ?, 'savings', 'Vacances', ?)").run(space, JSON.stringify({ targetCents: 100000, accountId: acc.id }));
    const r = await call('alice', 'delete', `/${space}/accounts/${acc.id}`, { confirmName: 'Livret A' });
    expect(r.status).toBe(409); expect(r.body.error).toBe('account_linked'); expect(r.body.links[0]).toMatch(/Vacances/);
    db.prepare("DELETE FROM finance_goals WHERE id = 'g1'").run();
  });
  it('the duplicate report is available and empty when nothing is duplicated', async () => {
    const r = await call('alice', 'get', `/${space}/accounts/duplicates`);
    expect(r.status).toBe(200); expect(r.body.duplicates).toEqual([]);
  });
  it('another member can neither see nor change a private space, and a read-only member cannot write', async () => {
    const acc = (await list())[0];
    expect((await call('bob', 'patch', `/${space}/accounts/${acc.id}`, { name: 'Pirate' })).status).toBe(404);
    expect((await call('bob', 'delete', `/${space}/accounts/${acc.id}`, { confirmName: acc.name })).status).toBe(404);
    expect((await call('bob', 'get', `/${other}/accounts/duplicates`)).status).toBe(200);
    const common = spacesVisibleTo(aliceId, hid).find((s) => s.kind === 'common')!.id;
    setMemberLevel(hid, bobId, 'finance', 'read');
    expect((await call('bob', 'post', `/${common}/accounts`, { name: 'Non' })).body.error).toBe('read_only');
    setMemberLevel(hid, bobId, 'finance', 'write');
  });
});
