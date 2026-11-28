import { beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import bcrypt from '../backend/node_modules/bcryptjs/index.js';
import { createApp } from '../backend/src/app.js';
import { runMigrations, db } from '../backend/src/db/client.js';
import { usersRepo } from '../backend/src/db/repo.js';
import { addMember, createHousehold, setMemberLevel, setModuleEnabled, spacesVisibleTo } from '../backend/src/engines/households.js';
import { setFinanceEngineForTests } from '../backend/src/engines/finance/pool.js';
import { reconcilePendingFinance, STALE_MS } from '../backend/src/engines/assetFinance.js';
import { assetDues, petSummary, propertySummary, vehicleSummary, type RecordView } from '../backend/src/engines/assets.js';

const app = createApp();
const pw = 'fictional-password';
const mk = (e: string, role: any = 'viewer') => usersRepo.create(e, bcrypt.hashSync(pw, 4), role, e, 'all');
let hid: string; let aliceId: string; let bobId: string; let common: string; let alicePriv: string; let bobPriv: string;
const ses: Record<string, { cookie: string; csrf: string }> = {};
const as = (n: string) => ({
  get: (p: string) => request(app).get('/api/assets' + p).set('Cookie', ses[n].cookie),
  post: (p: string, b?: unknown) => request(app).post('/api/assets' + p).set('Cookie', ses[n].cookie).set('x-csrf-token', ses[n].csrf).send(b ?? {}),
  patch: (p: string, b?: unknown) => request(app).patch('/api/assets' + p).set('Cookie', ses[n].cookie).set('x-csrf-token', ses[n].csrf).send(b ?? {}),
  del: (p: string) => request(app).delete('/api/assets' + p).set('Cookie', ses[n].cookie).set('x-csrf-token', ses[n].csrf),
});
const calls: any[] = [];
let failNext = false;
const fakeFinance = {
  call: vi.fn(async (spaceId: string, op: string, params: any) => { if (failNext) { failNext = false; throw new Error('worker_exited'); } calls.push({ spaceId, op, params }); return { ok: true }; }),
  stop: async () => {}, pause: async () => () => {}, shutdown: async () => {},
};

const R = (kind: string, date: string, extra: Partial<RecordView> = {}): RecordView => ({ id: `${kind}-${date}-${Math.random()}`, assetId: 'a', kind, date, amountCents: null, value: null, note: '', dueDate: null, odometerKm: null, nextKm: null, ref: null, createdAt: date, ...extra });

beforeAll(async () => {
  runMigrations(); setFinanceEngineForTests(fakeFinance as any);
  mk('root@ast.invalid', 'admin'); aliceId = mk('alice@ast.invalid'); bobId = mk('bob@ast.invalid'); mk('eve@ast.invalid', 'admin');
  hid = createHousehold('F', aliceId); addMember(hid, bobId, 'member');
  for (const m of ['vehicles', 'pets', 'finance']) setModuleEnabled(hid, m, true); // « property » reste désactivé au départ
  common = spacesVisibleTo(aliceId, hid).find((s) => s.kind === 'common')!.id;
  alicePriv = spacesVisibleTo(aliceId, hid).find((s) => s.kind === 'private')!.id; bobPriv = spacesVisibleTo(bobId, hid).find((s) => s.kind === 'private')!.id;
  for (const n of ['root', 'alice', 'bob', 'eve']) {
    const r = await request(app).post('/api/auth/login').send({ email: `${n}@ast.invalid`, password: pw });
    ses[n] = { cookie: r.headers['set-cookie'][0].split(';')[0], csrf: r.body.csrfToken };
  }
});

describe('metric maths', () => {
  it('vehicle: full-to-full consumption, cost per km, TCO, yearly cost', () => {
    const recs = [
      R('fuel', '2026-01-10', { value: 40, amountCents: 6400, odometerKm: 10000 }),
      R('fuel', '2026-02-10', { value: 30, amountCents: 4800, odometerKm: 10500 }), // 30 L / 500 km = 6.0
      R('fuel', '2026-03-10', { value: 36, amountCents: 5760, odometerKm: 11100 }), // 36 L / 600 km = 6.0
      R('maintenance', '2026-02-20', { amountCents: 20000, nextKm: 20000 }),
      R('insurance', '2026-01-05', { amountCents: 50000 }),
      R('odometer', '2026-03-20', { value: 11300 }),
    ];
    const s = vehicleSummary({ purchaseCents: 1000000 }, recs, '2026-03-25');
    expect(s.consumptionSeries.map((x) => x.l100)).toEqual([6, 6]);
    expect(s.avgConsumptionL100).toBe(6);
    expect(s.currentKm).toBe(11300);
    expect(s.distanceKm).toBe(1300);
    expect(s.runningCostCents).toBe(6400 + 4800 + 5760 + 20000 + 50000);
    expect(s.costPerKmCents).toBeCloseTo(86960 / 1300, 1);
    expect(s.tcoCents).toBe(86960 + 1000000);
    expect(s.yearlyCostCents).toBe(86960); // moins d'un an observé : pas d'extrapolation
    expect(vehicleSummary({}, recs, '2026-03-25').tcoCents).toBe(86960); // achat exclu s'il n'est pas renseigné
    expect(vehicleSummary({}, [], '2026-03-25')).toMatchObject({ avgConsumptionL100: null, costPerKmCents: null, currentKm: null, yearlyCostCents: null });
  });
  it('vehicle: ignores non-increasing odometer pairs and flags overdue items', () => {
    const s = vehicleSummary({}, [R('fuel', '2026-01-01', { value: 10, odometerKm: 500 }), R('fuel', '2026-01-02', { value: 10, odometerKm: 500 }), R('inspection', '2025-12-01', { dueDate: '2026-02-01' })], '2026-03-01');
    expect(s.consumptionSeries).toEqual([]);
    expect(s.dues[0]).toMatchObject({ kind: 'inspection', overdue: true });
  });
  it('pet: weight series, trend and costs', () => {
    const s = petSummary({ birthDate: '2024-03-01' }, [R('weight', '2026-01-01', { value: 20 }), R('weight', '2026-02-01', { value: 21 }), R('weight', '2026-03-01', { value: 22 }), R('vet', '2026-02-02', { amountCents: 6000 }), R('food', '2026-02-03', { amountCents: 4000 }), R('vaccine', '2026-02-02', { amountCents: 3500, dueDate: '2027-02-02' })], '2026-03-01');
    expect(s.latestKg).toBe(22); expect(s.trend).toBe('up'); expect(s.trendKgPerMonth).toBeGreaterThan(0.9);
    expect(s.vetCents).toBe(9500); expect(s.foodCents).toBe(4000); expect(s.totalCostCents).toBe(13500); expect(s.ageYears).toBe(2);
    expect(petSummary({}, [R('weight', '2026-01-01', { value: 10 }), R('weight', '2026-03-01', { value: 10.05 })], '2026-03-02').trend).toBe('stable');
    expect(petSummary({}, [R('weight', '2026-01-01', { value: 10 })], '2026-03-02').trend).toBeNull();
  });
  it('property: gross yield, net cash flow, works and total cost', () => {
    const recs: RecordView[] = [];
    for (const m of ['2026-01', '2026-02', '2026-03']) recs.push(R('rent', `${m}-05`, { amountCents: 80000 }), R('charges', `${m}-06`, { amountCents: 10000 }), R('loan', `${m}-07`, { amountCents: 50000 }));
    recs.push(R('tax', '2026-02-15', { amountCents: 30000 }), R('works', '2025-11-01', { amountCents: 120000 }));
    const s = propertySummary({ valueCents: 20000000, purchaseCents: 18000000 }, recs, '2026-03-20');
    expect(s.monthsCovered).toBe(3);
    expect(s.rentMonthlyCents).toBe(80000);
    expect(s.grossYield).toBe(0.048); // 12 × 800 € / 200 000 €
    expect(s.windowNetCents).toBe(240000 - 30000 - 150000 - 30000);
    expect(s.netMonthlyCents).toBe(10000);
    expect(s.netYearCents).toBe(120000);
    expect(s.worksCents).toBe(120000);
    expect(s.totalCostCents).toBe(30000 + 150000 + 30000 + 120000);
    expect(propertySummary({}, recs, '2026-03-20').grossYield).toBeNull();
    expect(propertySummary({ purchaseCents: 10000000 }, recs, '2026-03-20').grossYield).toBe(0.096);
  });
});

describe('assets access', () => {
  it('lists only the spaces a user may use for each module; technical admins see none', async () => {
    expect((await as('alice').get('/spaces?kind=vehicle')).body.spaces).toHaveLength(2);
    expect((await as('bob').get('/spaces?kind=pet')).body.spaces).toHaveLength(2);
    expect((await as('alice').get('/spaces?kind=property')).body.spaces).toEqual([]); // module désactivé
    for (const w of ['root', 'eve']) expect((await as(w).get('/spaces?kind=vehicle')).body.spaces).toEqual([]);
    expect((await as('alice').get('/spaces?kind=boat')).status).toBe(400);
  });
  it('private spaces are owner-only (not the household owner, not technical admins)', async () => {
    const id = (await as('bob').post(`/${bobPriv}/assets`, { kind: 'vehicle', name: 'Vélo cargo', data: {} })).body.id;
    expect(id).toBeTruthy();
    for (const who of ['alice', 'root', 'eve']) {
      expect((await as(who).get(`/${bobPriv}/assets?kind=vehicle`)).status).toBe(404);
      expect((await as(who).post(`/${bobPriv}/assets`, { kind: 'vehicle', name: 'x' })).status).toBe(404);
      expect((await as(who).get(`/${bobPriv}/assets/${id}/summary`)).status).toBe(404);
      expect((await as(who).del(`/${bobPriv}/assets/${id}`)).status).toBe(404);
    }
    expect((await as('bob').get(`/${bobPriv}/assets?kind=vehicle`)).body.assets).toHaveLength(1);
    expect((await as('alice').get(`/${alicePriv}/assets?kind=vehicle`)).body.assets).toEqual([]);
  });
  it('the common space follows the per-module level; read-only and none', async () => {
    const id = (await as('alice').post(`/${common}/assets`, { kind: 'vehicle', name: 'Clio', data: { plate: 'AB-123-CD', year: 2019 } })).body.id;
    setMemberLevel(hid, bobId, 'vehicles', 'read');
    expect((await as('bob').get(`/${common}/assets?kind=vehicle`)).body.assets).toHaveLength(1);
    expect((await as('bob').post(`/${common}/assets`, { kind: 'vehicle', name: 'non' })).body.error).toBe('read_only');
    expect((await as('bob').post(`/${common}/assets/${id}/records`, { kind: 'odometer', date: '2026-03-01', value: 1000 })).body.error).toBe('read_only');
    expect((await as('bob').del(`/${common}/assets/${id}`)).body.error).toBe('read_only');
    setMemberLevel(hid, bobId, 'vehicles', 'none');
    expect((await as('bob').get(`/${common}/assets?kind=vehicle`)).status).toBe(404);
    expect((await as('bob').get(`/${common}/assets/${id}/summary`)).status).toBe(404);
    setMemberLevel(hid, bobId, 'vehicles', 'write');
  });
  it('ids cannot be guessed across spaces nor across kinds/modules', async () => {
    const bobAsset = (await as('bob').get(`/${bobPriv}/assets?kind=vehicle`)).body.assets[0].id;
    // asset id of a private space reached through another space id
    expect((await as('alice').get(`/${common}/assets/${bobAsset}/summary`)).status).toBe(404);
    expect((await as('bob').get(`/${common}/assets/${bobAsset}/records`)).status).toBe(404);
    expect((await as('bob').patch(`/${common}/assets/${bobAsset}`, { name: 'hack' })).status).toBe(404);
    expect((await as('bob').post(`/${common}/assets/${bobAsset}/records`, { kind: 'odometer', date: '2026-01-01', value: 5 })).status).toBe(404);
    // same space, another kind-module: bob keeps « pets » but loses « vehicles »
    const car = (await as('alice').get(`/${common}/assets?kind=vehicle`)).body.assets[0].id;
    setMemberLevel(hid, bobId, 'vehicles', 'none');
    expect((await as('bob').get(`/${common}/assets/${car}/summary`)).status).toBe(404);
    expect((await as('bob').get(`/${common}/assets?kind=pet`)).status).toBe(200);
    expect((await as('bob').post(`/${common}/assets/${car}/records`, { kind: 'odometer', date: '2026-01-01', value: 5 })).status).toBe(404);
    setMemberLevel(hid, bobId, 'vehicles', 'write');
    // a record id of one asset cannot be reached through another asset
    const dog = (await as('alice').post(`/${common}/assets`, { kind: 'pet', name: 'Milo', data: { species: 'chien' } })).body.id;
    const rec = (await as('alice').post(`/${common}/assets/${dog}/records`, { kind: 'weight', date: '2026-01-01', value: 20 })).body.id;
    expect((await as('alice').del(`/${common}/assets/${car}/records/${rec}`)).status).toBe(404);
    expect((await as('alice').patch(`/${common}/assets/${car}/records/${rec}`, { note: 'x' })).status).toBe(404);
    // a kind whose module is disabled is closed
    expect((await as('alice').get(`/${common}/assets?kind=property`)).status).toBe(404);
    expect((await as('alice').post(`/${common}/assets`, { kind: 'property', name: 'x' })).status).toBe(404);
  });
});

describe('validation', () => {
  it('validates per-kind data and record kinds', async () => {
    expect((await as('alice').post(`/${common}/assets`, { kind: 'pet', name: 'X', data: {} })).status).toBe(400); // species obligatoire
    expect((await as('alice').post(`/${common}/assets`, { kind: 'vehicle', name: 'X', data: { year: 1500 } })).status).toBe(400);
    expect((await as('alice').post(`/${common}/assets`, { kind: 'vehicle', name: 'X', data: { species: 'chat' } })).status).toBe(400); // champ d'un autre type
    expect((await as('alice').post(`/${common}/assets`, { kind: 'vehicle', name: '  ', data: {} })).status).toBe(400);
    const car = (await as('alice').get(`/${common}/assets?kind=vehicle`)).body.assets[0].id;
    const post = (b: any) => as('alice').post(`/${common}/assets/${car}/records`, b);
    expect((await post({ kind: 'vaccine', date: '2026-01-01' })).body.error).toBe('invalid_record_kind');
    expect((await post({ kind: 'fuel', date: '2026-01-01', value: 30 })).body.error).toBe('amount_required');
    expect((await post({ kind: 'fuel', date: '2026-01-01', amountCents: 100 })).body.error).toBe('value_required');
    expect((await post({ kind: 'odometer', date: '2026-02-30', value: 100 })).status).toBe(400);
    expect((await post({ kind: 'maintenance', date: '2026-01-01', amountCents: -5 })).status).toBe(400);
    expect((await post({ kind: 'maintenance', date: '2026-01-01', amountCents: 1.5 })).status).toBe(400);
    expect((await post({ kind: 'maintenance', date: '2026-01-01', amountCents: 100, bogus: 1 })).status).toBe(400);
    expect((await post({ kind: 'expense', date: '2026-01-01', amountCents: 100, nextKm: 5 })).body.error).toBe('km_not_allowed');
    expect((await post({ kind: 'maintenance', date: '2026-01-01', amountCents: 9900, note: 'Vidange', dueDate: '2027-01-01', nextKm: 30000, odometerKm: 21000 })).status).toBe(201);
    const pet = (await as('alice').get(`/${common}/assets?kind=pet`)).body.assets[0].id;
    expect((await as('alice').post(`/${common}/assets/${pet}/records`, { kind: 'fuel', date: '2026-01-01', value: 1, amountCents: 1 })).body.error).toBe('invalid_record_kind');
    expect((await as('alice').post(`/${common}/assets/${pet}/records`, { kind: 'weight', date: '2026-01-01', value: 20, odometerKm: 3 })).body.error).toBe('km_not_allowed');
  });
  it('summary reflects stored records; archived assets leave the default list; delete cascades', async () => {
    const car = (await as('alice').post(`/${common}/assets`, { kind: 'vehicle', name: 'Zoé', data: { purchaseCents: 900000 } })).body.id;
    const p = (b: any) => as('alice').post(`/${common}/assets/${car}/records`, b);
    await p({ kind: 'fuel', date: '2026-01-01', value: 40, amountCents: 6000, odometerKm: 1000 });
    await p({ kind: 'fuel', date: '2026-02-01', value: 25, amountCents: 3750, odometerKm: 1500 });
    const s = (await as('alice').get(`/${common}/assets/${car}/summary`)).body.summary;
    expect(s).toMatchObject({ kind: 'vehicle', currentKm: 1500, avgConsumptionL100: 5, tcoCents: 909750 });
    expect((await as('alice').get(`/${common}/assets?kind=vehicle`)).body.assets.find((a: any) => a.id === car).summary.currentKm).toBe(1500);
    expect((await as('alice').patch(`/${common}/assets/${car}`, { archived: true })).status).toBe(200);
    expect((await as('alice').get(`/${common}/assets?kind=vehicle`)).body.assets.some((a: any) => a.id === car)).toBe(false);
    expect((await as('alice').get(`/${common}/assets?kind=vehicle&archived=1`)).body.assets.some((a: any) => a.id === car)).toBe(true);
    expect((await as('alice').del(`/${common}/assets/${car}`)).status).toBe(200);
    expect((db.prepare('SELECT COUNT(*) n FROM asset_records WHERE asset_id = ?').get(car) as any).n).toBe(0);
    expect((await as('alice').get(`/${common}/assets/${car}/summary`)).status).toBe(404);
  });
  it('record patch clears a due date (mark as done) and validates the merged record', async () => {
    const pet = (await as('alice').get(`/${common}/assets?kind=pet`)).body.assets[0].id;
    const rec = (await as('alice').post(`/${common}/assets/${pet}/records`, { kind: 'vet', date: '2026-02-01', amountCents: 5000, dueDate: '2026-08-01', note: 'Contrôle' })).body.id;
    expect((await as('alice').patch(`/${common}/assets/${pet}/records/${rec}`, { dueDate: null })).status).toBe(200);
    expect((await as('alice').get(`/${common}/assets/${pet}/records?kind=vet`)).body.records[0].dueDate).toBeNull();
    expect((await as('alice').patch(`/${common}/assets/${pet}/records/${rec}`, { amountCents: -1 })).status).toBe(400);
  });
});

describe('assetDues', () => {
  it('returns due records in range for non-archived assets, scoped by space and optionally by kind', async () => {
    const cat = (await as('alice').post(`/${common}/assets`, { kind: 'pet', name: 'Pepper', data: { species: 'chat' } })).body.id;
    await as('alice').post(`/${common}/assets/${cat}/records`, { kind: 'vaccine', date: '2026-01-01', dueDate: '2030-05-10' });
    await as('alice').post(`/${common}/assets/${cat}/records`, { kind: 'deworming', date: '2026-01-01', dueDate: '2030-07-01' });
    const car = (await as('alice').post(`/${common}/assets`, { kind: 'vehicle', name: 'Clio 2', data: {} })).body.id;
    await as('alice').post(`/${common}/assets/${car}/records`, { kind: 'maintenance', date: '2026-01-01', amountCents: 1000, dueDate: '2030-05-20' });
    const d = assetDues(common, '2030-05-01', '2030-05-31');
    expect(d.map((x) => x.title).sort()).toEqual(['Révision — Clio 2', 'Vaccin — Pepper']);
    expect(d.find((x) => x.assetName === 'Pepper')).toMatchObject({ date: '2030-05-10', kind: 'pet', assetId: cat });
    expect(assetDues(common, '2030-05-01', '2030-05-10').map((x) => x.date)).toEqual(['2030-05-10']); // bornes incluses
    expect(assetDues(common, '2030-05-01', '2030-07-31', ['pet']).map((x) => x.title)).toEqual(['Vaccin — Pepper', 'Vermifuge — Pepper']);
    expect(assetDues(alicePriv, '2030-01-01', '2030-12-31')).toEqual([]); // autre espace
    await as('alice').patch(`/${common}/assets/${cat}`, { archived: true });
    expect(assetDues(common, '2030-05-01', '2030-05-31').map((x) => x.assetName)).toEqual(['Clio 2']);
  });
});

describe('finance link', () => {
  it('posts once with the right sign, stores the marker, and never twice', async () => {
    calls.length = 0;
    const car = (await as('alice').post(`/${common}/assets`, { kind: 'vehicle', name: 'Peugeot', data: {} })).body.id;
    const cid = '11111111-1111-4111-8111-111111111111';
    const body = { clientId: cid, kind: 'maintenance', date: '2026-03-01', amountCents: 12000, note: 'Vidange', postToFinance: { accountId: 'acc1', categoryId: 'cat1' } };
    const r1 = await as('alice').post(`/${common}/assets/${car}/records`, body);
    expect(r1.status).toBe(201); expect(r1.body.finance.status).toBe('posted');
    expect(calls).toEqual([{ spaceId: common, op: 'importTransactions', params: { accountId: 'acc1', rows: [expect.objectContaining({ amount: -12000, date: '2026-03-01', payee: 'Vidange', categoryId: 'cat1', importedId: `md-asset-record:${cid}` })] } }]);
    expect(r1.body.record.ref).toBe('finance:acc1:2026-03-01');
    const r2 = await as('alice').post(`/${common}/assets/${car}/records`, body); // double envoi
    expect(r2.body.duplicate).toBe(true); expect(calls).toHaveLength(1);
    const r3 = await as('alice').post(`/${common}/assets/${car}/records/${cid}/post-finance`, { accountId: 'acc1' });
    expect(r3.body.finance.status).toBe('already'); expect(calls).toHaveLength(1);
    expect((await as('alice').patch(`/${common}/assets/${car}/records/${cid}`, { amountCents: 1 })).body.error).toBe('already_posted');
    // two concurrent attempts on one record: a single transaction
    const rec2 = (await as('alice').post(`/${common}/assets/${car}/records`, { kind: 'expense', date: '2026-03-02', amountCents: 500 })).body.id;
    const both = await Promise.all([1, 2].map(() => as('alice').post(`/${common}/assets/${car}/records/${rec2}/post-finance`, { accountId: 'acc1' })));
    const st = both.map((b) => b.body.finance.status as string);
    expect(st.filter((x) => x === 'posted')).toHaveLength(1);
    expect(calls).toHaveLength(2);
  });
  it('rent is posted as income; a worker failure keeps the record and allows a retry', async () => {
    calls.length = 0;
    setModuleEnabled(hid, 'property', true);
    const house = (await as('alice').post(`/${common}/assets`, { kind: 'property', name: 'Studio', data: { valueCents: 9000000 } })).body.id;
    failNext = true;
    const r = await as('alice').post(`/${common}/assets/${house}/records`, { kind: 'rent', date: '2026-03-05', amountCents: 55000, postToFinance: { accountId: 'acc1' } });
    expect(r.status).toBe(201); expect(r.body.finance.status).toBe('failed'); expect(r.body.record.ref).toBeNull();
    const retry = await as('alice').post(`/${common}/assets/${house}/records/${r.body.id}/post-finance`, { accountId: 'acc1' });
    expect(retry.body.finance.status).toBe('posted');
    expect(calls[0].params.rows[0].amount).toBe(55000);
  });
  it('requires write access on finance; amount required; no record is created when refused', async () => {
    calls.length = 0;
    setMemberLevel(hid, bobId, 'finance', 'read');
    const car = (await as('alice').get(`/${common}/assets?kind=vehicle`)).body.assets[0].id;
    const before = (await as('bob').get(`/${common}/assets/${car}/records`)).body.records.length;
    const r = await as('bob').post(`/${common}/assets/${car}/records`, { kind: 'expense', date: '2026-03-01', amountCents: 900, postToFinance: { accountId: 'acc1' } });
    expect(r.body.error).toBe('finance_forbidden');
    expect((await as('bob').get(`/${common}/assets/${car}/records`)).body.records).toHaveLength(before);
    expect((await as('bob').post(`/${common}/assets/${car}/records`, { kind: 'expense', date: '2026-03-01', amountCents: 900 })).status).toBe(201); // sans publication : permis
    setMemberLevel(hid, bobId, 'finance', 'write');
    expect((await as('bob').post(`/${common}/assets/${car}/records`, { kind: 'odometer', date: '2026-03-01', value: 900, postToFinance: { accountId: 'acc1' } })).status).toBe(400);
    expect(calls).toHaveLength(0);
    setModuleEnabled(hid, 'finance', false);
    expect((await as('alice').post(`/${common}/assets/${car}/records`, { kind: 'expense', date: '2026-03-01', amountCents: 900, postToFinance: { accountId: 'acc1' } })).body.error).toBe('finance_forbidden');
    setModuleEnabled(hid, 'finance', true);
  });
});

describe('due history and renewal', () => {
  it('"done" keeps the date in the history, renews once even on retry, respects read-only and posted records', async () => {
    const id = (await as('alice').post(`/${common}/assets`, { kind: 'vehicle', name: 'Zoé', data: {} })).body.id;
    const rec = await as('alice').post(`/${common}/assets/${id}/records`, { kind: 'insurance', date: '2026-01-10', amountCents: 50000, dueDate: '2026-12-01', renewMonths: 12, note: 'Assurance' });
    expect(rec.status).toBe(201);
    const rid = rec.body.id;
    expect((await as('eve').post(`/${common}/assets/${id}/records/${rid}/complete`, { doneDate: '2026-11-28' })).status).toBe(404); // technical admin: no business access
    const a = await as('alice').post(`/${common}/assets/${id}/records/${rid}/complete`, { doneDate: '2026-11-28' });
    expect(a.status).toBe(200);
    expect(a.body.next).toEqual({ id: `${rid}:renew`, dueDate: '2027-11-28' });
    const again = await as('alice').post(`/${common}/assets/${id}/records/${rid}/complete`, { doneDate: '2026-11-29' }); // double tap / retry
    expect(again.body.alreadyDone).toBe(true);
    const recs = (await as('alice').get(`/${common}/assets/${id}/records`)).body.records as any[];
    expect(recs.filter((r) => r.renewedFrom === rid)).toHaveLength(1); // exactly one renewal
    const done = recs.find((r) => r.id === rid);
    expect(done).toMatchObject({ doneAt: '2026-11-28', dueDate: '2026-12-01' }); // history kept, date NOT erased
    const dues = assetDues(common, '2026-01-01', '2028-12-31');
    expect(dues.filter((d) => d.assetId === id).map((d) => d.date)).toEqual(['2027-11-28']); // only the next occurrence is upcoming
    // a record without a due date cannot be completed
    const plain = await as('alice').post(`/${common}/assets/${id}/records`, { kind: 'odometer', date: '2026-02-01', value: 12000 });
    expect((await as('alice').post(`/${common}/assets/${id}/records/${plain.body.id}/complete`, {})).body.error).toBe('no_due_date');
    // deleting a record already posted to Finances needs an explicit confirmation (the transaction stays)
    db.prepare("UPDATE asset_records SET ref = 'finance:fake' WHERE id = ?").run(rid);
    expect((await as('alice').del(`/${common}/assets/${id}/records/${rid}`)).body.error).toBe('finance_transaction_stays');
    expect((await as('alice').del(`/${common}/assets/${id}/records/${rid}?confirm=1`)).status).toBe(200);
  });
});

describe('finance:pending reconciliation', () => {
  const mkPending = async (note: string) => {
    const car = (await as('alice').post(`/${common}/assets`, { kind: 'vehicle', name: 'Reco', data: {} })).body.id;
    const rec = (await as('alice').post(`/${common}/assets/${car}/records`, { kind: 'expense', date: '2026-04-01', amountCents: 900, note })).body.id;
    const target = { accountId: 'accR', categoryId: null, userId: aliceId, at: Date.now() - STALE_MS - 5000, attempts: 0 };
    db.prepare("UPDATE asset_records SET ref = 'finance:pending', finance_target = ? WHERE id = ?").run(JSON.stringify(target), rec); // as left by a crash mid-post
    return rec as string;
  };
  const refOfRec = (id: string) => (db.prepare('SELECT ref FROM asset_records WHERE id = ?').get(id) as { ref: string | null }).ref;

  it('finishes a stale pending post exactly once, with the same imported id (idempotent), and is a no-op afterwards', async () => {
    const rec = await mkPending('Pneus'); calls.length = 0;
    expect(await reconcilePendingFinance()).toEqual({ checked: 1, posted: 1 });
    expect(refOfRec(rec)).toBe('finance:accR:2026-04-01');
    expect(calls).toHaveLength(1);
    expect(calls[0].params.rows[0].importedId).toBe(`md-asset-record:${rec}`);
    expect(await reconcilePendingFinance()).toEqual({ checked: 0, posted: 0 });
    expect(calls).toHaveLength(1);
  });
  it('leaves a FRESH pending alone (another request may still be running)', async () => {
    const car = (await as('alice').post(`/${common}/assets`, { kind: 'vehicle', name: 'Fresh', data: {} })).body.id;
    const rec = (await as('alice').post(`/${common}/assets/${car}/records`, { kind: 'expense', date: '2026-04-02', amountCents: 100 })).body.id;
    db.prepare("UPDATE asset_records SET ref = 'finance:pending', finance_target = ? WHERE id = ?").run(JSON.stringify({ accountId: 'accR', userId: aliceId, at: Date.now(), attempts: 0 }), rec);
    calls.length = 0;
    expect((await reconcilePendingFinance()).posted).toBe(0);
    expect(refOfRec(rec)).toBe('finance:pending'); expect(calls).toHaveLength(0);
    db.prepare("UPDATE asset_records SET ref = NULL, finance_target = NULL WHERE id = ?").run(rec);
  });
  it('keeps pending and counts attempts when Finances is down, then succeeds later', async () => {
    const rec = await mkPending('Down'); calls.length = 0; failNext = true;
    expect((await reconcilePendingFinance()).posted).toBe(0);
    expect(refOfRec(rec)).toBe('finance:pending');
    expect(JSON.parse((db.prepare('SELECT finance_target FROM asset_records WHERE id = ?').get(rec) as any).finance_target).attempts).toBe(1);
    expect((await reconcilePendingFinance()).posted).toBe(1);
    expect(refOfRec(rec)).toBe('finance:accR:2026-04-01');
  });
  it('abandons (and audits) when the author no longer has finance access: never posts with stale rights', async () => {
    const rec = await mkPending('Revoked'); calls.length = 0;
    setMemberLevel(hid, aliceId, 'finance', 'none');
    expect((await reconcilePendingFinance()).posted).toBe(0);
    expect(refOfRec(rec)).toBeNull(); expect(calls).toHaveLength(0);
    setMemberLevel(hid, aliceId, 'finance', 'write');
  });
});
