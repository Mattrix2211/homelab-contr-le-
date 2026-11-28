import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import bcrypt from '../backend/node_modules/bcryptjs/index.js';
import { createFakeMealie, listen } from '../scripts/demo/fake-food.mjs';
import { createApp } from '../backend/src/app.js';
import { runMigrations } from '../backend/src/db/client.js';
import { usersRepo } from '../backend/src/db/repo.js';
import { env } from '../backend/src/config/env.js';
import { addMember, createHousehold, setMemberLevel, setModuleEnabled, spacesVisibleTo } from '../backend/src/engines/households.js';
import { MODULES } from '../backend/src/config/modules.js';

const mealie = createFakeMealie(); const app = createApp(); const pw = 'fictional-password';
const ses: Record<string, { cookie: string; csrf: string }> = {}; let hid: string; let common: string; let priv: string; let bobId: string;
const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const get = (n: string, p: string) => request(app).get('/api' + p).set('Cookie', ses[n].cookie);
beforeAll(async () => {
  vi.unstubAllGlobals(); runMigrations();
  for (const id of ['food', 'organization']) MODULES.find((m) => m.id === id)!.implemented = true;
  env.mealie.enabled = true; env.mealie.baseUrl = await listen(mealie.server); env.mealie.apiKey = mealie.token;
  const a = usersRepo.create('a@am.invalid', bcrypt.hashSync(pw, 4), 'viewer', 'a', 'all'); bobId = usersRepo.create('b@am.invalid', bcrypt.hashSync(pw, 4), 'viewer', 'b', 'all');
  hid = createHousehold('F', a); addMember(hid, bobId, 'member'); setModuleEnabled(hid, 'food', true); setModuleEnabled(hid, 'organization', true);
  common = spacesVisibleTo(a, hid).find((s) => s.kind === 'common')!.id; priv = spacesVisibleTo(a, hid).find((s) => s.kind === 'private')!.id;
  for (const n of ['a', 'b']) { const r = await request(app).post('/api/auth/login').send({ email: `${n}@am.invalid`, password: pw }); ses[n] = { cookie: r.headers['set-cookie'][0].split(';')[0], csrf: r.body.csrfToken }; }
  const recipe = mealie.state.recipes[0];
  mealie.state.plan.push({ id: 1, date: day(2), entryType: 'dinner', title: '', recipeId: recipe.id, recipe: { id: recipe.id, slug: recipe.slug, name: recipe.name } });
});
afterAll(() => mealie.server.close());

describe('meal plan in the unified agenda', () => {
  it('shows planned meals in the common space to members who can read food — never in private spaces', async () => {
    const titles = async (n: string, sp: string) => ((await get(n, `/org/${sp}/agenda?from=${day(0)}&to=${day(10)}`)).body.items as any[]).filter((i) => i.source === 'meal').map((i) => i.title);
    expect(await titles('a', common)).toEqual(['Dîner · Pâtes à la crème']);
    expect(await titles('a', priv)).toEqual([]);
    setMemberLevel(hid, bobId, 'food', 'none');
    expect(await titles('b', common)).toEqual([]); // no access to the food module -> no meals
    setMemberLevel(hid, bobId, 'food', 'write');
    expect(await titles('b', common)).toHaveLength(1);
  });
  it('stores calendar display preferences per user (validated) and recolours calendars only with write access', async () => {
    const prefs = { view: 'month', firstDay: 'monday', weekNumbers: true, engine: 'pro', sourceColors: { task: '#ff8800' }, hidden: [] };
    expect((await request(app).put('/api/preferences/calendar').set('Cookie', ses.a.cookie).set('x-csrf-token', ses.a.csrf).send(prefs)).status).toBe(200);
    expect((await get('a', '/preferences/calendar')).body.prefs).toEqual(prefs);
    expect((await get('b', '/preferences/calendar')).body.prefs).toBeNull();
    expect((await request(app).put('/api/preferences/calendar').set('Cookie', ses.a.cookie).set('x-csrf-token', ses.a.csrf).send({ ...prefs, view: 'weird' })).status).toBe(400);
    expect((await request(app).put('/api/preferences/calendar').set('Cookie', ses.a.cookie).set('x-csrf-token', ses.a.csrf).send({ ...prefs, sourceColors: { task: 'red' } })).status).toBe(400);
  });
});
