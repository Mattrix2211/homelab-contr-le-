import { beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import bcrypt from '../backend/node_modules/bcryptjs/index.js';
vi.mock('../backend/src/engines/monitoring.js', () => ({
 getSnapshot: () => ({ generatedAt: '2026-01-01T00:00:00Z', hosts: [{ id: 'fixture-host', name: 'Fictif', status: 'online' }], services: [], containers: [], alerts: [] }),
 refreshSnapshot: vi.fn()
}));
vi.mock('../backend/src/integrations/docker.js', () => ({
 getContainerLogs: vi.fn(async () => 'fictional log'),
 performContainerAction: vi.fn(async () => undefined),
 listContainers: vi.fn(async () => [])
}));
import { createApp } from '../backend/src/app.js';
import { runMigrations, db } from '../backend/src/db/client.js';
import { usersRepo } from '../backend/src/db/repo.js';
import { performContainerAction } from '../backend/src/integrations/docker.js';
const app = createApp();
let cookie: string; let csrf: string;
beforeAll(async () => {
 runMigrations();
 usersRepo.create('viewer@example.invalid', bcrypt.hashSync('fictional-password', 4), 'viewer', 'Fictif');
 const login = await request(app).post('/api/auth/login').send({ email: 'viewer@example.invalid', password: 'fictional-password' });
 expect(login.status).toBe(200); cookie = login.headers['set-cookie'][0].split(';')[0]; csrf = login.body.csrfToken;
});
describe('HTTP authentication and contracts', () => {
 it('health is public and has a stable contract', async () => {
  const r = await request(app).get('/api/health'); expect(r.status).toBe(200); expect(r.body.ok).toBe(true); expect(r.body.service).toBe('homelab-control-center-backend');
 });
 it.each(['/hosts','/services','/containers','/config','/preferences/display','/events','/search'])('protects %s anonymously', async (route) => {
  const r = await request(app).get('/api'+route); expect(r.status).toBe(401); expect(r.body).toEqual({error:'unauthenticated'});
 });
 it('rejects malformed and incorrect credentials', async () => {
  expect((await request(app).post('/api/auth/login').send({email:'bad'})).status).toBe(400);
  const r = await request(app).post('/api/auth/login').send({email:'viewer@example.invalid',password:'wrong'});
  expect(r.status).toBe(401); expect(r.body.error).toBe('invalid_credentials');
 });
 it('returns a safe profile and rejects a tampered cookie', async () => {
  const r=await request(app).get('/api/auth/me').set('Cookie',cookie); expect(r.status).toBe(200); expect(r.body.user.role).toBe('viewer'); expect(r.body.user.password_hash).toBeUndefined();
  expect((await request(app).get('/api/auth/me').set('Cookie','hcc_session=invalid')).status).toBe(401);
 });
 it('serves the simulated host and handles missing resources', async () => {
  const r=await request(app).get('/api/hosts').set('Cookie',cookie); expect(r.body.hosts[0].id).toBe('fixture-host');
  expect((await request(app).get('/api/hosts/missing').set('Cookie',cookie)).status).toBe(404);
  expect((await request(app).get('/api/not-a-route')).body).toEqual({error:'not_found'});
 });
 it('enforces CSRF, validates and persists display preferences', async () => {
  expect((await request(app).post('/api/preferences/display').set('Cookie',cookie).send({})).status).toBe(403);
  expect((await request(app).post('/api/preferences/display').set('Cookie',cookie).set('x-csrf-token',csrf).send({})).status).toBe(400);
  const settings={criticalServiceIds:null,hiddenHostIds:[],loadWarn:70,loadCrit:90};
  expect((await request(app).post('/api/preferences/display').set('Cookie',cookie).set('x-csrf-token',csrf).send(settings)).status).toBe(200);
  expect((await request(app).get('/api/preferences/display').set('Cookie',cookie)).body.settings).toEqual(settings);
 });
 it('denies viewer infrastructure actions before connector invocation', async () => {
  const r=await request(app).post('/api/containers/fixture/actions').set('Cookie',cookie).set('x-csrf-token',csrf).send({action:'restart'});
  expect(r.status).toBe(403); expect(performContainerAction).not.toHaveBeenCalled();
 });
 it('allows an operator action only through the simulated connector and records it', async () => {
  usersRepo.create('operator@example.invalid',bcrypt.hashSync('fictional-password',4),'operator','Operator');
  const login=await request(app).post('/api/auth/login').send({email:'operator@example.invalid',password:'fictional-password'});
  const r=await request(app).post('/api/containers/fixture/actions').set('Cookie',login.headers['set-cookie'][0].split(';')[0]).set('x-csrf-token',login.body.csrfToken).send({action:'restart'});
  expect(r.status).toBe(200); expect(performContainerAction).toHaveBeenCalledWith('fixture','restart');
  expect(db.prepare("SELECT count(*) n FROM audit_log WHERE action='container.restart' AND result='success'").get()).toEqual({n:1});
 });
 it('keeps per-user preferences distinct', async () => {
  const login=await request(app).post('/api/auth/login').send({email:'operator@example.invalid',password:'fictional-password'});
  const r=await request(app).get('/api/preferences/display').set('Cookie',login.headers['set-cookie'][0].split(';')[0]);
  expect(r.body.settings).toBeNull();
 });
 it('normalizes malformed JSON to a 400 error response', async () => {
  const r=await request(app).post('/api/auth/login').set('Content-Type','application/json').send('{');
  expect(r.status).toBe(400); expect(typeof r.body.error).toBe('string');
 });
 it('revokes the session on logout', async () => {
  expect((await request(app).post('/api/auth/logout').set('Cookie',cookie).set('x-csrf-token',csrf)).status).toBe(200);
  expect((await request(app).get('/api/auth/me').set('Cookie',cookie)).status).toBe(401);
 });
 it('rejects an expired database session', async () => {
  const login=await request(app).post('/api/auth/login').send({email:'viewer@example.invalid',password:'fictional-password'});
  db.prepare("UPDATE sessions SET expires_at = '2000-01-01T00:00:00Z'").run();
  expect((await request(app).get('/api/auth/me').set('Cookie',login.headers['set-cookie'][0].split(';')[0])).status).toBe(401);
 });
});
