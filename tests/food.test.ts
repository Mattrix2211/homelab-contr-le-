import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import bcrypt from '../backend/node_modules/bcryptjs/index.js';
import { createFakeGrocy, createFakeMealie, listen } from '../scripts/demo/fake-food.mjs';
import { createApp } from '../backend/src/app.js';
import { runMigrations, db } from '../backend/src/db/client.js';
import { usersRepo } from '../backend/src/db/repo.js';
import { env } from '../backend/src/config/env.js';
import { addMember, createHousehold, setMemberLevel, setModuleEnabled } from '../backend/src/engines/households.js';
import { clearFoodCaches } from '../backend/src/engines/food.js';
import { MODULES } from '../backend/src/config/modules.js';

const grocy = createFakeGrocy(); const mealie = createFakeMealie();
const app = createApp();
const pw = 'fictional-password';
const mk = (e: string, role: any = 'viewer') => usersRepo.create(e, bcrypt.hashSync(pw, 4), role, e, 'all');
let hid: string; let aliceId: string; let bobId: string;
const ses: Record<string, { cookie: string; csrf: string }> = {};
const as = (n: string) => {
  const h = (r: request.Test) => r.set('Cookie', ses[n].cookie).set('x-csrf-token', ses[n].csrf);
  const p = (x: string) => `/api/food/${hid}${x}`;
  return {
    get: (x: string) => h(request(app).get(p(x))),
    post: (x: string, b?: unknown, key?: string) => { const r = h(request(app).post(p(x))); if (key) r.set('Idempotency-Key', key); return r.send(b ?? {}); },
    put: (x: string, b?: unknown) => h(request(app).put(p(x))).send(b ?? {}),
    del: (x: string) => h(request(app).delete(p(x))),
  };
};
const g = grocy.state;
const pid = (name: string) => g.products.find((p: any) => p.name === name).id as number;
const amountOf = (name: string) => g.stock.filter((e: any) => e.product_id === pid(name)).reduce((t: number, e: any) => t + e.amount, 0);
const movementCount = () => (db.prepare('SELECT COUNT(*) n FROM food_movements').get() as any).n as number;

beforeAll(async () => {
  vi.unstubAllGlobals(); runMigrations();
  MODULES.find((m) => m.id === 'food')!.implemented = true;
  env.grocy.enabled = true; env.grocy.baseUrl = await listen(grocy.server); env.grocy.apiKey = grocy.apiKey;
  env.mealie.enabled = true; env.mealie.baseUrl = await listen(mealie.server); env.mealie.apiKey = mealie.token;
  mk('root@food.invalid', 'admin'); aliceId = mk('alice@food.invalid'); bobId = mk('bob@food.invalid'); mk('eve@food.invalid', 'admin');
  hid = createHousehold('F', aliceId); addMember(hid, bobId, 'member'); setModuleEnabled(hid, 'food', true);
  for (const n of ['root', 'alice', 'bob', 'eve']) {
    const r = await request(app).post('/api/auth/login').send({ email: `${n}@food.invalid`, password: pw });
    ses[n] = { cookie: r.headers['set-cookie'][0].split(';')[0], csrf: r.body.csrfToken };
  }
});
afterAll(() => { grocy.server.close(); mealie.server.close(); });

describe('food access control', () => {
  it('only household members with a level on the module can use it; technical admins and outsiders cannot', async () => {
    expect((await as('alice').get('/stock')).status).toBe(200);
    expect((await as('eve').get('/stock')).status).toBe(404);
    expect((await as('root').get('/stock')).status).toBe(404);
    setMemberLevel(hid, bobId, 'food', 'read');
    expect((await as('bob').get('/stock')).status).toBe(200);
    expect((await as('bob').post(`/stock/${pid('Œufs')}/consume`, { amount: 1 })).body.error).toBe('read_only');
    setMemberLevel(hid, bobId, 'food', 'none');
    expect((await as('bob').get('/stock')).status).toBe(404);
    setMemberLevel(hid, bobId, 'food', 'write');
    expect(amountOf('Œufs')).toBe(8);
  });
  it('only one household may bind the single Grocy/Mealie instance', async () => {
    const other = createHousehold('Autre', mk('zed@food.invalid'));
    const r = await request(app).post('/api/auth/login').send({ email: 'zed@food.invalid', password: pw });
    const res = await request(app).put(`/api/households/${other}/modules/food`).set('Cookie', r.headers['set-cookie'][0].split(';')[0]).set('x-csrf-token', r.body.csrfToken).send({ enabled: true });
    expect(res.status).toBe(409); expect(res.body.error).toBe('food_engine_in_use');
  });
});

describe('stock and movements without double counting', () => {
  it('classifies stock (overdue, due soon, out, low, ok)', async () => {
    const items = (await as('alice').get('/stock')).body.items as any[];
    const st = (n: string) => items.find((i) => i.name === n).status;
    expect(st('Fromage râpé')).toBe('overdue'); expect(st('Lait demi-écrémé')).toBe('due_soon');
    expect(st('Crème fraîche')).toBe('out'); expect(st('Œufs')).toBe('ok'); expect(st('Beurre')).toBe('low');
    expect(items[0].status).toBe('overdue'); // most urgent first
  });
  it('consume/add update Grocy once and are logged; an Idempotency-Key makes retries and double clicks no-ops', async () => {
    const before = movementCount();
    expect((await as('alice').post(`/stock/${pid('Œufs')}/consume`, { amount: 2 }, 'k-consume-1')).status).toBe(200);
    expect((await as('alice').post(`/stock/${pid('Œufs')}/consume`, { amount: 2 }, 'k-consume-1')).status).toBe(200); // retry
    await Promise.all([1, 2, 3].map(() => as('alice').post(`/stock/${pid('Œufs')}/consume`, { amount: 1 }, 'k-consume-2'))); // concurrent double clicks
    expect(amountOf('Œufs')).toBe(8 - 2 - 1);
    expect(movementCount()).toBe(before + 2);
    expect((await as('alice').post(`/stock/${pid('Œufs')}/consume`, { amount: 999 })).status).toBe(502); // Grocy refuses: surfaced, not swallowed
    expect(amountOf('Œufs')).toBe(5);
    await as('alice').post(`/stock/${pid('Œufs')}/add`, { amount: 6, bestBefore: '2027-01-01' }, 'k-add-1');
    expect(amountOf('Œufs')).toBe(11);
    expect((await as('alice').get('/movements')).body.movements.map((m: any) => m.kind)).toEqual(expect.arrayContaining(['add', 'consume']));
  });
});

describe('shopping list: Grocy is the single source of truth', () => {
  it('never lists a product twice; add-missing is idempotent', async () => {
    const a = await as('alice').post('/shopping', { productId: pid('Crème fraîche'), amount: 2 });
    const b = await as('alice').post('/shopping', { productId: pid('Crème fraîche'), amount: 2 });
    expect(b.body).toMatchObject({ id: a.body.id, alreadyListed: true });
    expect((await as('alice').post('/shopping', { note: 'Papier toilette', amount: 1 })).status).toBe(201);
    expect((await as('alice').post('/shopping', { note: ' papier  TOILETTE ', amount: 1 })).body.alreadyListed).toBe(true);
    const first = (await as('alice').post('/shopping/add-missing')).body;
    expect(first.added).toBeGreaterThan(0);
    expect((await as('alice').post('/shopping/add-missing')).body.added).toBe(0);
    expect(g.shopping.filter((r: any) => r.product_id === pid('Crème fraîche'))).toHaveLength(1);
  });
  it('receipt: stock is added once per line, even when the request is replayed or interrupted', async () => {
    const list = (await as('alice').get('/shopping')).body.items as any[];
    const creme = list.find((i) => i.productId === pid('Crème fraîche'));
    const before = amountOf('Crème fraîche');
    const body = { receiptId: 'receipt-0001', lines: [{ itemId: creme.id, amount: 2, bestBefore: '2027-02-01' }] };
    expect((await as('alice').post('/shopping/receive', body)).body).toMatchObject({ received: 1, failed: [] });
    expect((await as('alice').post('/shopping/receive', body)).body).toMatchObject({ received: 0, skipped: 1 }); // replay
    expect(amountOf('Crème fraîche')).toBe(before + 2);
    expect(g.shopping.some((r: any) => r.id === creme.id)).toBe(false);
    // crash between "stock added" and "row removed": a retry must only finish the second step
    const yaourt = (await as('alice').post('/shopping', { productId: pid('Yaourts nature'), amount: 4 })).body.id;
    db.prepare("INSERT INTO food_ops (key, household_id, state, result) VALUES (?, ?, 'stocked', '{}')").run(`${hid}:recv:receipt-0002:${yaourt}`, hid);
    const y0 = amountOf('Yaourts nature');
    expect((await as('alice').post('/shopping/receive', { receiptId: 'receipt-0002', lines: [{ itemId: yaourt }] })).body.received).toBe(1);
    expect(amountOf('Yaourts nature')).toBe(y0);
    expect(g.shopping.some((r: any) => r.id === yaourt)).toBe(false);
  });
});

describe('scanner', () => {
  it('finds known barcodes, reports unknown ones and creates a product with its barcode', async () => {
    expect((await as('alice').get('/barcode/3017620422003')).body).toMatchObject({ found: true, name: 'Pâtes penne' });
    expect((await as('alice').get('/barcode/9999999999999')).body).toEqual({ found: false });
    expect((await as('alice').get('/barcode/%3Cscript%3E')).status).toBe(400);
    const c = await as('alice').post('/products', { name: 'Biscottes', barcode: '3175680011480', min: 1 });
    expect(c.status).toBe(201);
    expect((await as('alice').get('/barcode/3175680011480')).body).toMatchObject({ found: true, name: 'Biscottes', stockAmount: 0 });
  });
});

describe('recipes, suggestions and the meal plan', () => {
  it('ranks recipes by what the stock covers and lets the household map unknown ingredients', async () => {
    clearFoodCaches();
    const s = (await as('alice').get('/recipes/suggestions')).body.suggestions as any[];
    const by = (n: string) => s.find((r) => r.name === n);
    expect(by('Omelette au fromage')).toMatchObject({ covered: 3, total: 3 });
    expect(by('Risotto aux poireaux').covered).toBe(1); // only the crème fraîche is mapped and stocked
    expect(s[0].covered / s[0].total).toBeGreaterThanOrEqual(s[s.length - 1].covered / s[s.length - 1].total);
    expect((await as('alice').get('/mapping/unmapped')).body.ingredients).toEqual(expect.arrayContaining(['Riz arborio', 'Poireaux']));
    await as('alice').put('/mapping', { ingredient: 'Riz arborio', productId: pid('Riz basmati') });
    expect((await as('alice').get('/recipes/risotto-aux-poireaux')).body.covered).toBe(2);
  });
  it('plans meals and turns the missing ingredients into shopping lines exactly once', async () => {
    const start = '2026-12-01', end = '2026-12-07';
    const recipes = (await as('alice').get('/recipes')).body.recipes as any[];
    const risotto = recipes.find((r) => r.name === 'Risotto aux poireaux'); const gratin = recipes.find((r) => r.name === 'Gratin de pâtes tomate');
    const e1 = await as('alice').post('/plan', { date: '2026-12-02', entryType: 'dinner', recipeId: risotto.id }, 'plan-1');
    await as('alice').post('/plan', { date: '2026-12-02', entryType: 'dinner', recipeId: risotto.id }, 'plan-1'); // double click
    await as('alice').post('/plan', { date: '2026-12-03', entryType: 'dinner', recipeId: gratin.id });
    const plan = (await as('alice').get(`/plan?start=${start}&end=${end}`)).body.entries as any[];
    expect(plan).toHaveLength(2); expect(e1.status).toBe(201);
    const r1 = (await as('alice').post('/plan/to-shopping', { start, end })).body;
    expect(r1.recipes).toBe(2); expect(r1.added).toBeGreaterThan(0);
    const r2 = (await as('alice').post('/plan/to-shopping', { start, end })).body;
    expect(r2.added).toBe(0); expect(r2.alreadyListed).toBe(r1.added + r1.alreadyListed);
    const notes = g.shopping.filter((r: any) => !r.product_id).map((r: any) => r.note);
    expect(notes).toContain('Poireaux');
    expect(new Set(notes).size).toBe(notes.length);
    await as('alice').del(`/plan/${plan[0].id}`);
    expect(((await as('alice').get(`/plan?start=${start}&end=${end}`)).body.entries as any[])).toHaveLength(1);
  });
});

describe('engine availability', () => {
  it('reports 503 when an engine is not configured, instead of faking data', async () => {
    env.grocy.apiKey = '';
    expect((await as('alice').get('/stock')).status).toBe(503);
    env.grocy.apiKey = grocy.apiKey;
    env.mealie.enabled = false;
    expect((await as('alice').get('/recipes')).status).toBe(503);
    env.mealie.enabled = true;
  });
  it('surfaces a wrong API key as an error', async () => {
    env.grocy.apiKey = 'wrong';
    expect((await as('alice').get('/stock')).status).toBe(502);
    env.grocy.apiKey = grocy.apiKey;
  });
});
