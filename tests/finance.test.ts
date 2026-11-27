import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import bcrypt from '../backend/node_modules/bcryptjs/index.js';
import { createApp } from '../backend/src/app.js';
import { runMigrations } from '../backend/src/db/client.js';
import { usersRepo } from '../backend/src/db/repo.js';
import { addMember, createHousehold, setMemberLevel, setModuleEnabled, spacesVisibleTo } from '../backend/src/engines/households.js';
import { createFinancePool, setFinanceEngineForTests } from '../backend/src/engines/finance/pool.js';
import { mapRows, parseAmountCents, parseCsv, parseDate, type CsvMapping } from '../backend/src/engines/finance/csv.js';

const ENTRY = resolve('finance-worker/dist/index.js');
const MAP: CsvMapping = { dateCol: 0, dateFormat: 'DMY', amountMode: 'single', amountCol: 2, labelCol: 1, decimal: ',', hasHeader: true };

describe('CSV statement parsing', () => {
  it('parses French amounts, dates, quotes and delimiters', () => {
    expect(parseAmountCents('-1 234,56 €', ',')).toBe(-123456);
    expect(parseAmountCents('1.234,50', ',')).toBe(123450);
    expect(parseAmountCents('(12,00)', ',')).toBe(-1200);
    expect(parseAmountCents('12.5', '.')).toBe(1250);
    expect(parseAmountCents('abc', ',')).toBeNull();
    expect(parseDate('03/11/2026', 'DMY')).toBe('2026-11-03');
    expect(parseDate('31/02/2026', 'DMY')).toBeNull();
    const t = parseCsv('﻿Date;Libellé;Montant\r\n03/11/2026;"CB ""Boulangerie"" ; Paris";-4,50\n05/11/2026;Salaire;2 500,00\n');
    expect(t).toHaveLength(3);
    expect(t[1][1]).toBe('CB "Boulangerie" ; Paris');
    const r = mapRows(t, MAP);
    expect(r.errors).toEqual([]);
    expect(r.rows.map((x) => x.amount)).toEqual([-450, 250000]);
  });
  it('supports debit/credit columns, reports bad lines, and numbers identical rows deterministically', () => {
    const m: CsvMapping = { ...MAP, amountMode: 'split', amountCol: undefined, debitCol: 2, creditCol: 3 };
    const t = parseCsv('d;l;debit;credit\n01/11/2026;Café;2,00;\n01/11/2026;Café;2,00;\n02/11/2026;Virement;;100,00\nxx;bad;1;\n');
    const r = mapRows(t, m);
    expect(r.rows.map((x) => x.amount)).toEqual([-200, -200, 10000]);
    expect(new Set(r.rows.map((x) => x.importedId)).size).toBe(3);
    expect(r.errors).toEqual([{ line: 5, reason: 'date_invalid' }]);
    expect(mapRows(t, m).rows.map((x) => x.importedId)).toEqual(r.rows.map((x) => x.importedId));
  });
});

describe.skipIf(!existsSync(ENTRY))('finance engine (real Actual Budget worker, local data dir)', () => {
  const root = mkdtempSync(join(tmpdir(), 'md-finance-'));
  const space = '11111111-1111-4111-8111-111111111111';
  it('creates, persists across restarts, de-duplicates imports and computes budget months', async () => {
    let pool = createFinancePool({ dataRoot: root, entry: ENTRY });
    const { id } = await pool.call(space, 'createAccount', { name: 'Courant', openingBalance: 100000 });
    const groups = await pool.call(space, 'categories');
    const courses = groups.flatMap((g: any) => g.categories).find((c: any) => c.name === 'Courses');
    expect(courses).toBeTruthy();
    await pool.call(space, 'addTransaction', { accountId: id, date: '2026-11-03', amount: -4520, payee: 'Super U', categoryId: courses.id });
    const rows = [{ date: '2026-11-05', amount: 250000, payee: 'Employeur', importedId: 'x1' }, { date: '2026-11-06', amount: -1299, payee: 'Netflix', importedId: 'x2' }];
    expect(await pool.call(space, 'importTransactions', { accountId: id, rows })).toEqual({ added: 2, duplicates: 0, updated: 0 });
    expect(await pool.call(space, 'importTransactions', { accountId: id, rows })).toMatchObject({ added: 0, duplicates: 2 });
    await pool.call(space, 'setBudget', { month: '2026-11', categoryId: courses.id, amount: 30000 });
    const m = await pool.call(space, 'budgetMonth', { month: '2026-11' });
    const cat = m.groups.flatMap((g: any) => g.categories).find((c: any) => c.id === courses.id);
    expect(cat).toMatchObject({ budgeted: 30000, spent: -4520 });
    await expect(pool.call(space, 'budgetMonth', { month: 'bad' })).rejects.toThrow('invalid_month');
    await pool.shutdown();
    pool = createFinancePool({ dataRoot: root, entry: ENTRY }); // restart
    const accounts = await pool.call(space, 'accounts');
    expect(accounts[0]).toMatchObject({ name: 'Courant', balance: 100000 - 4520 + 250000 - 1299 });
    await pool.shutdown();
  });
  it('rejects non-uuid space ids (no path traversal into the data root)', async () => {
    const pool = createFinancePool({ dataRoot: root, entry: ENTRY });
    await expect(pool.call('../../etc', 'ping')).rejects.toThrow('invalid_space');
    await pool.shutdown();
  });
});

describe.skipIf(!existsSync(ENTRY))('finance API authorization on private/common spaces', () => {
  const root = mkdtempSync(join(tmpdir(), 'md-finance-api-'));
  const pool = createFinancePool({ dataRoot: root, entry: ENTRY });
  const app = createApp();
  const pw = 'fictional-password';
  const mk = (e: string, role: any = 'viewer') => usersRepo.create(e, bcrypt.hashSync(pw, 4), role, e, 'all');
  let hid: string; let aliceId: string; let bobId: string;
  const ses: Record<string, { cookie: string; csrf: string }> = {};
  const as = (n: string) => ({
    get: (p: string) => request(app).get('/api/finance' + p).set('Cookie', ses[n].cookie),
    post: (p: string, b?: unknown) => request(app).post('/api/finance' + p).set('Cookie', ses[n].cookie).set('x-csrf-token', ses[n].csrf).send(b ?? {}),
    put: (p: string, b?: unknown) => request(app).put('/api/finance' + p).set('Cookie', ses[n].cookie).set('x-csrf-token', ses[n].csrf).send(b ?? {}),
  });
  const space = (uid: string, kind: string) => spacesVisibleTo(uid, hid).find((s) => s.kind === kind)!.id;
  beforeAll(async () => {
    runMigrations(); setFinanceEngineForTests(pool);
    mk('root@fin.invalid', 'admin'); aliceId = mk('alice@fin.invalid'); bobId = mk('bob@fin.invalid'); mk('eve@fin.invalid', 'admin');
    hid = createHousehold('F', aliceId); addMember(hid, bobId, 'member'); setModuleEnabled(hid, 'finance', true);
    for (const n of ['root', 'alice', 'bob', 'eve']) {
      const r = await request(app).post('/api/auth/login').send({ email: `${n}@fin.invalid`, password: pw });
      ses[n] = { cookie: r.headers['set-cookie'][0].split(';')[0], csrf: r.body.csrfToken };
    }
  });
  afterAll(async () => { await pool.shutdown(); setFinanceEngineForTests(null); });

  it('lists only spaces the caller may use', async () => {
    expect((await as('alice').get('/spaces')).body.spaces).toHaveLength(2);
    expect((await as('eve').get('/spaces')).body.spaces).toEqual([]); // technical admin, no household
    expect((await as('root').get('/spaces')).body.spaces).toEqual([]);
  });
  it('a private space is invisible to everyone else, including admins and the household owner', async () => {
    const bobPriv = space(bobId, 'private');
    for (const who of ['alice', 'root', 'eve']) {
      expect((await as(who).get(`/${bobPriv}/accounts`)).status).toBe(404);
      expect((await as(who).post(`/${bobPriv}/accounts`, { name: 'x' })).status).toBe(404);
    }
    expect((await as('bob').post(`/${bobPriv}/accounts`, { name: 'Perso', openingBalance: 5000 })).status).toBe(201);
    expect((await as('bob').get(`/${bobPriv}/accounts`)).body.accounts[0]).toMatchObject({ name: 'Perso', balance: 5000 });
  });
  it('spaces never share data; common space honours read/write levels', async () => {
    const common = space(aliceId, 'common');
    expect((await as('alice').get(`/${common}/accounts`)).body.accounts).toEqual([]); // bob's private account is not here
    expect((await as('alice').post(`/${common}/accounts`, { name: 'Joint', openingBalance: 100000 })).status).toBe(201);
    expect((await as('bob').get(`/${common}/accounts`)).body.accounts).toHaveLength(1);
    setMemberLevel(hid, bobId, 'finance', 'read');
    expect((await as('bob').get(`/${common}/accounts`)).status).toBe(200);
    expect((await as('bob').post(`/${common}/accounts`, { name: 'Nope' })).body.error).toBe('read_only');
    setMemberLevel(hid, bobId, 'finance', 'none');
    expect((await as('bob').get(`/${common}/accounts`)).status).toBe(404);
    setMemberLevel(hid, bobId, 'finance', 'write');
  });
  it('imports a CSV end to end, refuses files with bad rows without importing anything, and is idempotent', async () => {
    const common = space(aliceId, 'common');
    const acc = (await as('alice').get(`/${common}/accounts`)).body.accounts[0].id;
    const csv = 'Date;Libellé;Montant\n01/11/2026;Loyer;-750,00\n02/11/2026;Salaire;2 000,00\n';
    const prev = await as('bob').post(`/${common}/import/preview`, { csv, mapping: MAP });
    expect(prev.body.parsed).toMatchObject({ ok: 2, errorCount: 0 });
    expect((await as('alice').post(`/${common}/import`, { accountId: acc, csv: csv + 'zz;Cassé;1\n', mapping: MAP })).status).toBe(422);
    expect((await as('alice').get(`/${common}/transactions?accountId=${acc}&from=2000-01-01&to=2100-01-01`)).body.transactions).toHaveLength(1); // only the opening balance
    expect((await as('alice').post(`/${common}/import`, { accountId: acc, csv, mapping: MAP })).body).toMatchObject({ added: 2, duplicates: 0 });
    expect((await as('alice').post(`/${common}/import`, { accountId: acc, csv, mapping: MAP })).body).toMatchObject({ added: 0, duplicates: 2 });
    const bal = (await as('bob').get(`/${common}/accounts`)).body.accounts[0].balance;
    expect(bal).toBe(100000 - 75000 + 200000);
  });
  it('validates inputs', async () => {
    const common = space(aliceId, 'common');
    expect((await as('alice').get(`/${common}/budget/2026-13`)).status).toBe(400);
    expect((await as('alice').post(`/${common}/transactions`, { accountId: 'a', date: 'x', amount: 1.5 })).status).toBe(400);
    expect((await as('alice').get(`/not-a-uuid/accounts`)).status).toBe(404);
  });
});
