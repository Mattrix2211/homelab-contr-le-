import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import bcrypt from '../backend/node_modules/bcryptjs/index.js';
import { createFakeGrocy, createFakeMealie, listen } from '../scripts/demo/fake-food.mjs';
import { createApp } from '../backend/src/app.js';
import { runMigrations } from '../backend/src/db/client.js';
import { usersRepo } from '../backend/src/db/repo.js';
import { env } from '../backend/src/config/env.js';
import { addMember, createHousehold, setModuleEnabled } from '../backend/src/engines/households.js';
import { clearFoodCaches } from '../backend/src/engines/food.js';
import { MODULES } from '../backend/src/config/modules.js';

const grocy = createFakeGrocy(); const mealie = createFakeMealie(); const app = createApp();
let hid: string; let cookie: string; let csrf: string;
const slug = async (name: string) => ((await request(app).get(`/api/food/${hid}/recipes`).set('Cookie', cookie)).body.recipes as any[]).find((r) => r.name === name).slug;
beforeAll(async () => {
  vi.unstubAllGlobals(); runMigrations(); MODULES.find((m) => m.id === 'food')!.implemented = true;
  env.grocy.enabled = true; env.grocy.baseUrl = await listen(grocy.server); env.grocy.apiKey = grocy.apiKey;
  env.mealie.enabled = true; env.mealie.baseUrl = await listen(mealie.server); env.mealie.apiKey = mealie.token;
  const a = usersRepo.create('a@fq.invalid', bcrypt.hashSync('fictional-password', 4), 'viewer', 'a', 'all');
  hid = createHousehold('F', a); setModuleEnabled(hid, 'food', true);
  const r = await request(app).post('/api/auth/login').send({ email: 'a@fq.invalid', password: 'fictional-password' });
  cookie = r.headers['set-cookie'][0].split(';')[0]; csrf = r.body.csrfToken;
});
afterAll(() => { grocy.server.close(); mealie.server.close(); });

describe('recipe availability compares quantities, not just presence', () => {
  it('counts an ingredient as available only when the stock covers the amount (units converted inside a dimension)', async () => {
    clearFoodCaches();
    let r = (await request(app).get(`/api/food/${hid}/recipes/${await slug('Crêpes')}`).set('Cookie', cookie)).body;
    const ing = (n: string) => r.ingredients.find((i: any) => i.name === n);
    expect(ing('Farine')).toMatchObject({ enough: 'enough', need: '250 g', have: '1 kg', inStock: true }); // 250 g needed, 1000 g in stock
    expect(ing('Lait demi-écrémé')).toMatchObject({ enough: 'enough', need: '500 ml' });                      // 50 cl = 500 ml vs 2 l
    expect(ing('Beurre')).toMatchObject({ enough: 'enough' });                                               // 30 g vs 125 g
    // the household uses up most of the butter: 30 g needed, 20 g left -> not available any more, with the numbers explained
    const butter = grocy.state.products.find((p: any) => p.name === 'Beurre').id;
    await request(app).post(`/api/food/${hid}/stock/${butter}/consume`).set('Cookie', cookie).set('x-csrf-token', csrf).send({ amount: 105 });
    clearFoodCaches();
    r = (await request(app).get(`/api/food/${hid}/recipes/${await slug('Crêpes')}`).set('Cookie', cookie)).body;
    expect(ing('Beurre')).toMatchObject({ enough: 'partial', need: '30 g', have: '20 g', inStock: false });
    expect(r.missing).toContain('Beurre');
  });
  it('falls back to presence when units cannot be compared (g vs packs)', async () => {
    const r = (await request(app).get(`/api/food/${hid}/recipes/${await slug('Pâtes à la crème')}`).set('Cookie', cookie)).body;
    expect(r.ingredients.find((i: any) => i.name === 'Pâtes penne')).toMatchObject({ enough: 'unknown', inStock: true });
  });
});
