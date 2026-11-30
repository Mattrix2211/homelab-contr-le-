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
    expect((await call('alice', 'delete', `/${space}/accounts/${id}`, { confirmName: 'Créé par erreur' })).status).toBe(400); // the reviewed amount is required too
    expect((await call('alice', 'delete', `/${space}/accounts/${id}`, { confirmName: 'autre', startingCents: 0 })).body.error).toBe('confirmation_mismatch');
    const main = (await list()).find((a) => a.name === 'Courant principal');
    await call('alice', 'post', `/${space}/transactions`, { accountId: main.id, date: '2026-11-02', amount: -1200, payee: 'Boulangerie' });
    const refused = await call('alice', 'delete', `/${space}/accounts/${main.id}`, { confirmName: 'Courant principal', startingCents: 105000 });
    expect(refused.status).toBe(409); expect(refused.body.error).toBe('account_has_transactions');
    expect((await list()).some((a) => a.id === main.id)).toBe(true);
    expect((await call('alice', 'delete', `/${space}/accounts/${id}`, { confirmName: 'Créé par erreur', startingCents: 0 })).status).toBe(200);
    expect((await list(true)).some((a) => a.id === id)).toBe(false);
    expect(db.prepare("SELECT COUNT(*) n FROM audit_log WHERE action = 'finance.account.delete'").get()).toMatchObject({ n: 1 });
  });
  it('refuses to delete an account referenced by a savings goal or a loan', async () => {
    const acc = (await list()).find((a) => a.name === 'Livret A');
    db.prepare("INSERT INTO finance_goals (id, space_id, kind, name, data) VALUES ('g1', ?, 'savings', 'Vacances', ?)").run(space, JSON.stringify({ targetCents: 100000, accountId: acc.id }));
    const r = await call('alice', 'delete', `/${space}/accounts/${acc.id}`, { confirmName: 'Livret A', startingCents: 0 });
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
    expect((await call('bob', 'delete', `/${space}/accounts/${acc.id}`, { confirmName: acc.name, startingCents: 0 })).status).toBe(404);
    expect((await call('bob', 'get', `/${other}/accounts/duplicates`)).status).toBe(200);
    const common = spacesVisibleTo(aliceId, hid).find((s) => s.kind === 'common')!.id;
    setMemberLevel(hid, bobId, 'finance', 'read');
    expect((await call('bob', 'post', `/${common}/accounts`, { name: 'Non' })).body.error).toBe('read_only');
    setMemberLevel(hid, bobId, 'finance', 'write');
  });

  // PO scenario (real installation): a current account duplicated by mistake, both holding the same starting balance of 2 011,86 EUR.
  describe('duplicated starting balance (created by mistake)', () => {
    const AMOUNT = 201186;
    let keep: string; let dup: string; let sp: string;
    beforeAll(async () => {
      sp = spacesVisibleTo(bobId, hid).find((s) => s.kind === 'private')!.id;
      keep = (await call('bob', 'post', `/${sp}/accounts`, { name: 'Compte courant', openingBalance: AMOUNT })).body.id;
      // a legacy duplicate (created before the server guard existed): only reachable through the engine, never through the API
      dup = ((await pool.call(sp, 'createAccount', { name: 'Compte courant', openingBalance: AMOUNT, allowDuplicate: true })) as { id: string }).id;
    });
    const accounts = async () => (await call('bob', 'get', `/${sp}/accounts`)).body.accounts as any[];
    it('the duplicate is detected, and the review classifies its single entry as a STARTING BALANCE, not an operation', async () => {
      expect((await accounts()).filter((a) => a.name === 'Compte courant')).toHaveLength(2);
      const d = await call('bob', 'get', `/${sp}/accounts/duplicates`);
      expect(d.body.duplicates).toHaveLength(1); expect(d.body.duplicates[0].accounts.map((a: any) => a.usage.userTransactions)).toEqual([0, 0]);
      const r = (await call('bob', 'get', `/${sp}/accounts/${dup}/review`)).body;
      expect(r).toMatchObject({ eligible: true, operations: 0, startingCents: AMOUNT, links: [], schedules: 0 });
      expect(r.entries).toHaveLength(1); expect(r.entries[0]).toMatchObject({ kind: 'starting', amount: AMOUNT });
      // consequence on the balances, shown BEFORE any action: 2 x 2 011,86 -> 1 x 2 011,86
      expect(r.budgetTotalBefore).toBe(2 * AMOUNT); expect(r.budgetTotalAfter).toBe(AMOUNT);
    });
    it('refuses without the exact name, or with an amount that is not the reviewed one; nothing is deleted', async () => {
      expect((await call('bob', 'delete', `/${sp}/accounts/${dup}`, { confirmName: 'Compte', startingCents: AMOUNT })).body.error).toBe('confirmation_mismatch');
      const wrong = await call('bob', 'delete', `/${sp}/accounts/${dup}`, { confirmName: 'Compte courant', startingCents: AMOUNT - 1 });
      expect(wrong.status).toBe(409); expect(wrong.body.error).toBe('account_changed');
      expect((await accounts()).filter((a) => a.name === 'Compte courant')).toHaveLength(2);
    });
    it('a real transaction on an account makes it ineligible: never deleted automatically', async () => {
      await call('bob', 'post', `/${sp}/transactions`, { accountId: keep, date: '2026-11-03', amount: -1500, payee: 'Boulangerie' });
      const r = (await call('bob', 'get', `/${sp}/accounts/${keep}/review`)).body;
      expect(r.eligible).toBe(false); expect(r.operations).toBe(1); expect(r.reasons.join(' ')).toMatch(/opération/);
      const del = await call('bob', 'delete', `/${sp}/accounts/${keep}`, { confirmName: 'Compte courant', startingCents: AMOUNT });
      expect(del.status).toBe(409); expect(del.body.error).toBe('account_has_transactions');
      await call('bob', 'delete', `/${sp}/transactions/none`, {}); // no-op route guard check (unknown id must not break anything)
    });
    it('with explicit confirmation the duplicate is removed WITHOUT any transfer: one account of 2 011,86 EUR remains', async () => {
      const keepBefore = (await accounts()).find((a) => a.id === keep).balance;
      const ok = await call('bob', 'delete', `/${sp}/accounts/${dup}`, { confirmName: 'Compte courant', startingCents: AMOUNT });
      expect(ok.status).toBe(200); expect(ok.body.removedStartingCents).toBe(AMOUNT);
      const left = (await accounts()).filter((a) => a.name === 'Compte courant');
      expect(left).toHaveLength(1); expect(left[0].id).toBe(keep);
      expect(left[0].balance).toBe(keepBefore);                                   // untouched: no artificial transfer in
      const tx = (await call('bob', 'get', `/${sp}/transactions?accountId=${keep}&from=2026-01-01&to=2026-12-31`)).body.transactions as any[];
      expect(tx.some((t) => t.transfer)).toBe(false);                             // and no transfer entry anywhere
      expect((await call('bob', 'get', `/${sp}/accounts/duplicates`)).body.duplicates).toEqual([]);
      const row = db.prepare("SELECT params FROM audit_log WHERE action = 'finance.account.delete' ORDER BY rowid DESC LIMIT 1").get() as { params: string };
      expect(JSON.parse(row.params)).toMatchObject({ name: 'Compte courant', removedStartingCents: AMOUNT, balanceBeforeCents: AMOUNT });
    });
  });
});
