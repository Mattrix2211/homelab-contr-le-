import { afterAll, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createFinancePool } from '../backend/src/engines/finance/pool.js';
import { monthlyPayment, savingsProgress, summarizeLoan } from '../backend/src/engines/finance/loan.js';

const ENTRY = resolve('finance-worker/dist/index.js');

describe('loan and savings maths', () => {
  it('computes the annuity, total cost and remaining capital', () => {
    expect(monthlyPayment(20000000, 3.6, 240)).toBe(117022); // 200 000 € at 3.6 % over 20 years ≈ 1 170,22 €
    expect(monthlyPayment(120000, 0, 12)).toBe(10000);
    const s = summarizeLoan({ principalCents: 1200000, annualRatePct: 0, months: 12, startDate: '2026-01-15' }, new Date('2026-06-20T00:00:00Z'));
    expect(s).toMatchObject({ monthlyPaymentCents: 100000, totalInterestCents: 0, paymentsDone: 6, remainingCents: 600000, endDate: '2026-12-15' });
    const l = summarizeLoan({ principalCents: 20000000, annualRatePct: 3.6, months: 240, startDate: '2026-01-01' }, new Date('2026-01-01T00:00:00Z'));
    expect(l.totalCostCents).toBeGreaterThan(l.monthlyPaymentCents * 239);
    expect(Math.abs(l.totalCostCents - l.monthlyPaymentCents * 240)).toBeLessThan(500); // rounding drift stays tiny
  });
  it('computes savings progress and the monthly effort', () => {
    expect(savingsProgress({ targetCents: 1000000, currentCents: 250000, deadline: '2027-06-10' }, new Date('2026-12-05T00:00:00Z'))).toEqual({ pct: 25, missingCents: 750000, monthlyNeededCents: 125000 });
    expect(savingsProgress({ targetCents: 100, currentCents: 500, deadline: null }).pct).toBe(100);
  });
});

describe.skipIf(!existsSync(ENTRY))('finance indicators, rules, schedules and import safety (real engine)', () => {
  const pool = createFinancePool({ dataRoot: mkdtempSync(join(tmpdir(), 'md-fin2-')), entry: ENTRY });
  const sp = '22222222-2222-4222-8222-222222222222';
  afterAll(() => pool.shutdown());
  const nov = (d: number) => `2026-11-${String(d).padStart(2, '0')}`;
  let cur = ''; let livret = ''; let courses = ''; let abo = '';

  it('keeps starting balances, transfers, savings and uncategorised spending out of the wrong buckets', async () => {
    cur = (await pool.call(sp, 'createAccount', { name: 'Courant', openingBalance: 100000 })).id; // opening balance dated today (not in the analysed months' income)
    livret = (await pool.call(sp, 'createAccount', { name: 'Livret A', openingBalance: 50000, offbudget: true })).id;
    const savingsAccount = (await pool.call(sp, 'createAccount', { name: 'Compte joint', openingBalance: 0 })).id;
    const groups = await pool.call(sp, 'categories');
    const all = groups.flatMap((g: any) => g.categories);
    courses = all.find((c: any) => c.name === 'Courses').id; abo = all.find((c: any) => c.name === 'Abonnements').id;
    await pool.call(sp, 'addTransaction', { accountId: cur, date: nov(2), amount: 250000, payee: 'Employeur' });
    await pool.call(sp, 'addTransaction', { accountId: cur, date: nov(3), amount: -8000, payee: 'Super U', categoryId: courses });
    await pool.call(sp, 'addTransaction', { accountId: cur, date: nov(4), amount: -3000, payee: 'Inconnu' }); // uncategorised
    await pool.call(sp, 'addTransfer', { fromAccountId: cur, toAccountId: livret, date: nov(5), amount: 20000 }); // saving
    await pool.call(sp, 'addTransfer', { fromAccountId: cur, toAccountId: savingsAccount, date: nov(6), amount: 15000 }); // budget <-> budget
    const st = await pool.call(sp, 'stats', { months: 1, endMonth: '2026-11' });
    expect(st.months[0]).toMatchObject({ income: 250000, expenses: 11000, expensesUncategorized: 3000, savings: 20000, transfers: 15000 });
    expect(st.categories).toEqual(expect.arrayContaining([{ name: 'Courses', amount: 8000 }, { name: 'Non catégorisé', amount: 3000 }]));
    // starting balances are reported apart, never as income
    const today = new Date().toISOString().slice(0, 7);
    const st2 = await pool.call(sp, 'stats', { months: 1, endMonth: today });
    expect(st2.months[0].startingBalances).toBeGreaterThanOrEqual(100000);
    if (today !== '2026-11') expect(st2.months[0].income).toBe(0);
  });

  it('edits and categorises transactions, then deletes one', async () => {
    const tx = (await pool.call(sp, 'transactions', { accountId: cur, from: nov(1), to: nov(30) })) as any[];
    const unknown = tx.find((t) => t.payee === 'Inconnu');
    await pool.call(sp, 'updateTransaction', { id: unknown.id, patch: { categoryId: courses, payee: 'Marché', notes: 'corrigé', amount: -3500 } });
    const after = ((await pool.call(sp, 'transactions', { accountId: cur, from: nov(1), to: nov(30) })) as any[]).find((t) => t.id === unknown.id);
    expect(after).toMatchObject({ payee: 'Marché', category: courses, amount: -3500, notes: 'corrigé' });
    await pool.call(sp, 'deleteTransaction', { id: unknown.id });
    expect(((await pool.call(sp, 'transactions', { accountId: cur, from: nov(1), to: nov(30) })) as any[]).some((t) => t.id === unknown.id)).toBe(false);
    await expect(pool.call(sp, 'updateTransaction', { id: unknown.id, patch: { date: 'bad' } })).rejects.toThrow('invalid_date');
  });

  it('applies rules to new imports automatically and to existing uncategorised transactions on demand', async () => {
    await pool.call(sp, 'createRule', { contains: 'CARREFOUR', categoryId: courses });
    await expect(pool.call(sp, 'createRule', { contains: 'x', categoryId: courses })).rejects.toThrow('invalid_rule');
    await pool.call(sp, 'importTransactions', { accountId: cur, rows: [{ date: nov(8), amount: -4200, payee: 'CARREFOUR MARKET', importedId: 'r1' }] });
    await pool.call(sp, 'addTransaction', { accountId: cur, date: nov(9), amount: -900, payee: 'MONOPRIX' });
    await pool.call(sp, 'createRule', { contains: 'MONOPRIX', categoryId: courses });
    const applied = await pool.call(sp, 'applyRules');
    expect(applied.updated).toBeGreaterThanOrEqual(1);
    const tx = (await pool.call(sp, 'transactions', { accountId: cur, from: nov(1), to: nov(30) })) as any[];
    expect(tx.find((t) => t.payee.toLowerCase().includes('carrefour')).category).toBe(courses);
    expect(tx.find((t) => t.payee === 'MONOPRIX').category).toBe(courses);
    const rules = await pool.call(sp, 'rules');
    expect(rules).toHaveLength(2);
    await pool.call(sp, 'deleteRule', { id: rules[0].id });
    expect(await pool.call(sp, 'rules')).toHaveLength(1);
  });

  it('lists recurring schedules and forecasts the balance from them', async () => {
    const next = new Date(); next.setUTCDate(next.getUTCDate() + 3);
    const start = next.toISOString().slice(0, 10);
    await pool.call(sp, 'createSchedule', { name: 'Netflix', accountId: cur, amount: -1299, start, frequency: 'monthly', interval: 1 });
    await pool.call(sp, 'createSchedule', { name: 'Salaire', accountId: cur, amount: 250000, start, frequency: 'monthly', interval: 1 });
    await expect(pool.call(sp, 'createSchedule', { name: 'x', accountId: cur, amount: 1, start: 'bad', frequency: 'monthly' })).rejects.toThrow('invalid_date');
    const list = await pool.call(sp, 'schedules');
    expect(list.map((s: any) => s.name).sort()).toEqual(['Netflix', 'Salaire']);
    const f = await pool.call(sp, 'forecast', { months: 3 });
    expect(f.series).toHaveLength(4);
    const first = f.series[0].balance, last = f.series[3].balance;
    expect(last - first).toBeGreaterThan(2 * (250000 - 1299) - 1); // two further monthly cycles after the first window
    expect(f.upcoming[0]).toMatchObject({ date: start });
    await pool.call(sp, 'deleteSchedule', { id: list[0].id });
    expect(await pool.call(sp, 'schedules')).toHaveLength(1);
  });

  it('imports are atomic (bad row = nothing written) and idempotent, even when submitted concurrently', async () => {
    const rows = [1, 2, 3].map((i) => ({ date: nov(10 + i), amount: -100 * i, payee: `Shop ${i}`, importedId: `c${i}` }));
    await expect(pool.call(sp, 'importTransactions', { accountId: cur, rows: [...rows, { date: 'nope', amount: -1, payee: 'x', importedId: 'bad' }] })).rejects.toThrow('invalid_date');
    await expect(pool.call(sp, 'importTransactions', { accountId: cur, rows: [{ ...rows[0], amount: 1.5 }] })).rejects.toThrow('invalid_amount');
    const count = async () => ((await pool.call(sp, 'transactions', { accountId: cur, from: nov(11), to: nov(13) })) as any[]).filter((t) => t.payee.startsWith('Shop')).length;
    expect(await count()).toBe(0);
    const results = await Promise.all([pool.call(sp, 'importTransactions', { accountId: cur, rows }), pool.call(sp, 'importTransactions', { accountId: cur, rows })]);
    expect(results.map((r: any) => r.added).sort()).toEqual([0, 3]);
    expect(await count()).toBe(3);
  });
});
