import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import bcrypt from '../backend/node_modules/bcryptjs/index.js';
import { createApp } from '../backend/src/app.js';
import { runMigrations, db } from '../backend/src/db/client.js';
import { usersRepo } from '../backend/src/db/repo.js';
import { addMember, createHousehold, setMemberLevel, setModuleEnabled } from '../backend/src/engines/households.js';
import { expiryOf, expiryStatus, thawDate } from '../backend/src/engines/batch.js';
import { compare, formatQty, scaleForServings, toQty } from '../backend/src/engines/units.js';
import { runReminders } from '../backend/src/engines/reminders.js';
import { MODULES } from '../backend/src/config/modules.js';

describe('units and quantities', () => {
  it('parses FR units, converts inside a dimension and never across dimensions', () => {
    expect(toQty(1.5, 'kg')).toMatchObject({ dimension: 'mass', base: 1500 });
    expect(toQty(25, 'cl')).toMatchObject({ dimension: 'volume', base: 250 });
    expect(toQty(2, 'Cuillères à soupe')).toMatchObject({ dimension: 'volume', base: 30 });
    expect(toQty(3, 'Pièces')).toMatchObject({ dimension: 'count', base: 3 });
    expect(compare(toQty(400, 'g'), toQty(1, 'kg'))).toEqual({ status: 'enough', ratio: 1 });
    expect(compare(toQty(500, 'g'), toQty(250, 'g'))).toEqual({ status: 'partial', ratio: 0.5 });
    expect(compare(toQty(500, 'g'), toQty(0, 'g')).status).toBe('missing');
    expect(compare(toQty(200, 'g'), toQty(1, 'l')).status).toBe('unknown'); // mass vs volume: needs a density
    expect(compare(toQty(2, 'gousse'), toQty(5, 'tranche')).status).toBe('unknown');
    expect(compare(toQty(2, 'gousse'), toQty(5, 'gousses')).status).toBe('unknown'); // different spelling = different unit (explicit, no guessing)
    expect(compare(toQty(2, 'gousse'), toQty(5, 'gousse')).status).toBe('enough');
  });
  it('formats quantities and scales servings', () => {
    expect(formatQty(toQty(1500, 'g')!)).toBe('1,5 kg'); expect(formatQty(toQty(750, 'ml')!)).toBe('750 ml');
    expect(scaleForServings(200, 4, 6)).toBe(300); expect(scaleForServings(200, null, 6)).toBe(200);
  });
});

describe('batch cooking rules', () => {
  it('computes expiry, status and the thaw reminder date', () => {
    expect(expiryOf({ prepared_on: '2026-11-01', location: 'fridge', fridge_days: 3, freezer_days: 90 })).toBe('2026-11-04');
    expect(expiryOf({ prepared_on: '2026-11-01', location: 'freezer', fridge_days: 3, freezer_days: 90 })).toBe('2027-01-30');
    expect(expiryStatus('2026-11-03', 'fridge', '2026-11-04')).toBe('expired');
    expect(expiryStatus('2026-11-05', 'fridge', '2026-11-04')).toBe('soon');
    expect(expiryStatus('2026-11-20', 'fridge', '2026-11-04')).toBe('ok');
    expect(expiryStatus('2026-11-15', 'freezer', '2026-11-04')).toBe('soon'); // freezer: within 14 days
    expect(expiryStatus('2026-12-01', 'freezer', '2026-11-04')).toBe('ok');
    expect(thawDate('2026-12-10')).toBe('2026-12-09');
  });
});

describe('batch cooking API', () => {
  const app = createApp(); const pw = 'fictional-password';
  const mk = (e: string) => usersRepo.create(e, bcrypt.hashSync(pw, 4), 'viewer', e, 'all');
  let hid: string; let bobId: string; const ses: Record<string, { cookie: string; csrf: string }> = {};
  const as = (n: string) => ({
    get: (p: string) => request(app).get(`/api/food/${hid}/batch${p}`).set('Cookie', ses[n].cookie),
    post: (p: string, b?: unknown, key?: string) => { const r = request(app).post(`/api/food/${hid}/batch${p}`).set('Cookie', ses[n].cookie).set('x-csrf-token', ses[n].csrf); if (key) r.set('Idempotency-Key', key); return r.send(b ?? {}); },
    del: (p: string) => request(app).delete(`/api/food/${hid}/batch${p}`).set('Cookie', ses[n].cookie).set('x-csrf-token', ses[n].csrf),
  });
  const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
  beforeAll(async () => {
    runMigrations(); MODULES.find((m) => m.id === 'food')!.implemented = true; MODULES.find((m) => m.id === 'organization')!.implemented = true;
    const a = mk('alice@bc.invalid'); bobId = mk('bob@bc.invalid'); mk('eve@bc.invalid');
    hid = createHousehold('F', a); addMember(hid, bobId, 'member'); setModuleEnabled(hid, 'food', true); setModuleEnabled(hid, 'organization', true);
    for (const n of ['alice', 'bob', 'eve']) { const r = await request(app).post('/api/auth/login').send({ email: `${n}@bc.invalid`, password: pw }); ses[n] = { cookie: r.headers['set-cookie'][0].split(';')[0], csrf: r.body.csrfToken }; }
  });
  it('merges identical preparations, takes the OLDEST first, refuses to go below zero, and is idempotent', async () => {
    await as('alice').post('', { name: 'Chili con carne', location: 'freezer', count: 4, preparedOn: day(-30) });
    await as('alice').post('', { name: 'Chili con carne', location: 'freezer', count: 2, preparedOn: day(-30) }); // same line: merged
    await as('alice').post('', { name: 'Chili con carne', location: 'fridge', count: 3, preparedOn: day(-1) });
    expect((await as('alice').get('')).body.batches.filter((b: any) => b.name === 'Chili con carne')).toHaveLength(2);
    expect((await as('alice').post('/take', { name: 'Chili con carne', count: 1 }, 'k1')).status).toBe(200);
    expect((await as('alice').post('/take', { name: 'Chili con carne', count: 1 }, 'k1')).status).toBe(200); // retried request: no second dish taken
    const list = (await as('alice').get('')).body.batches as any[];
    expect(list.find((b) => b.location === 'freezer').count).toBe(5); // the oldest line (freezer, 30 days ago) was used first
    expect(list.find((b) => b.location === 'fridge').count).toBe(3);
    expect((await as('alice').post('/take', { name: 'Chili con carne', count: 50 })).status).toBe(409);
    expect((await as('alice').get('')).body.batches.find((b: any) => b.location === 'freezer').count).toBe(5); // refused = untouched
    expect(db.prepare("SELECT COUNT(*) n FROM food_movements WHERE ref = 'batch'").get()).toMatchObject({ n: 4 });
  });
  it('is household-private and honours module levels', async () => {
    expect((await as('eve').get('')).status).toBe(404);
    setMemberLevel(hid, bobId, 'food', 'read');
    expect((await as('bob').get('')).status).toBe(200);
    expect((await as('bob').post('/take', { name: 'Chili con carne' })).body.error).toBe('read_only');
    setMemberLevel(hid, bobId, 'food', 'write');
  });
  it('reminds the household when a fridge dish is about to expire (once)', async () => {
    await as('alice').post('', { name: 'Soupe de légumes', location: 'fridge', count: 2, preparedOn: day(-2) }); // expires tomorrow
    db.prepare('DELETE FROM reminder_log').run(); db.prepare('DELETE FROM user_notifications').run();
    await runReminders(); await runReminders();
    const n = (db.prepare("SELECT title FROM user_notifications WHERE title LIKE '%Soupe de légumes%'").all() as any[]);
    expect(n.length).toBe(2); // Alice and Bob, once each
    expect((db.prepare("SELECT COUNT(*) n FROM user_notifications WHERE title LIKE '%Chili%'").get() as any).n).toBe(0); // not due yet
  });
});
