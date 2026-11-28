import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
// tsdav captures the global fetch when it is first imported: undo the suite-wide 'no outbound fetch' stub BEFORE that import.
vi.hoisted(() => { vi.unstubAllGlobals(); });
import request from 'supertest';
import bcrypt from '../backend/node_modules/bcryptjs/index.js';
import { createFakeCaldav, listen } from '../scripts/demo/fake-caldav.mjs';
import { createApp } from '../backend/src/app.js';
import { runMigrations, db } from '../backend/src/db/client.js';
import { usersRepo } from '../backend/src/db/repo.js';
import { addMember, createHousehold, setMemberLevel, setModuleEnabled, spacesVisibleTo } from '../backend/src/engines/households.js';
import { parseEvents } from '../backend/src/integrations/caldav.js';
import { clearCalendarCache } from '../backend/src/engines/calendar.js';
import { runReminders } from '../backend/src/engines/reminders.js';
import { createTask } from '../backend/src/engines/organization.js';
import { MODULES } from '../backend/src/config/modules.js';

const cal = createFakeCaldav();
const app = createApp();
const pw = 'fictional-password';
const mk = (e: string, role: any = 'viewer') => usersRepo.create(e, bcrypt.hashSync(pw, 4), role, e, 'all');
let url: string; let hid: string; let aliceId: string; let bobId: string; let common: string; let alicePriv: string;
const ses: Record<string, { cookie: string; csrf: string }> = {};
const as = (n: string) => ({
  get: (p: string) => request(app).get('/api' + p).set('Cookie', ses[n].cookie),
  post: (p: string, b?: unknown) => request(app).post('/api' + p).set('Cookie', ses[n].cookie).set('x-csrf-token', ses[n].csrf).send(b ?? {}),
  put: (p: string, b?: unknown) => request(app).put('/api' + p).set('Cookie', ses[n].cookie).set('x-csrf-token', ses[n].csrf).send(b ?? {}),
  del: (p: string) => request(app).delete('/api' + p).set('Cookie', ses[n].cookie).set('x-csrf-token', ses[n].csrf),
});
const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const good = () => ({ name: 'iCloud Alice', serverUrl: url, username: cal.user, password: cal.password });

beforeAll(async () => {
  vi.unstubAllGlobals(); runMigrations();
  MODULES.find((m) => m.id === 'organization')!.implemented = true;
  url = await listen(cal.server);
  mk('root@cal.invalid', 'admin'); aliceId = mk('alice@cal.invalid'); bobId = mk('bob@cal.invalid'); mk('eve@cal.invalid', 'admin');
  hid = createHousehold('F', aliceId); addMember(hid, bobId, 'member'); setModuleEnabled(hid, 'organization', true);
  common = spacesVisibleTo(aliceId, hid).find((s) => s.kind === 'common')!.id; alicePriv = spacesVisibleTo(aliceId, hid).find((s) => s.kind === 'private')!.id;
  for (const n of ['root', 'alice', 'bob', 'eve']) {
    const r = await request(app).post('/api/auth/login').send({ email: `${n}@cal.invalid`, password: pw });
    ses[n] = { cookie: r.headers['set-cookie'][0].split(';')[0], csrf: r.body.csrfToken };
  }
});
afterAll(() => { cal.server.close(); });

describe('ICS parsing', () => {
  it('expands recurrences inside the range, keeps all-day events as dates, ignores garbage', () => {
    const ics = 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:a\r\nSUMMARY:Yoga\r\nDTSTART:20261102T180000Z\r\nDTEND:20261102T190000Z\r\nRRULE:FREQ=WEEKLY;COUNT=6\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nUID:b\r\nSUMMARY:Anniv\r\nDTSTART;VALUE=DATE:20261110\r\nDTEND;VALUE=DATE:20261111\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n';
    const ev = parseEvents(ics, new Date('2026-11-01T00:00:00Z'), new Date('2026-11-30T23:59:59Z'));
    expect(ev.filter((e) => e.title === 'Yoga').map((e) => e.start.slice(0, 10))).toEqual(['2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30']);
    expect(ev.find((e) => e.title === 'Anniv')).toMatchObject({ allDay: true, start: '2026-11-10' });
    expect(parseEvents('not an ics', new Date(), new Date())).toEqual([]);
  });
});

describe('calendar accounts', () => {
  it('validates credentials before storing anything; the password is encrypted and never returned', async () => {
    const bad = await as('alice').post(`/org/${alicePriv}/calendar-accounts`, { ...good(), password: 'wrong' });
    expect(bad.status).toBe(401); expect(bad.body.error).toBe('caldav_unauthorized');
    expect((db.prepare('SELECT COUNT(*) n FROM calendar_accounts').get() as any).n).toBe(0);
    expect((await as('alice').post(`/org/${alicePriv}/calendar-accounts`, { ...good(), serverUrl: 'file:///etc/passwd' })).status).toBe(400);
    const ok = await as('alice').post(`/org/${alicePriv}/calendar-accounts`, good());
    expect(ok.status).toBe(201); expect(ok.body.calendars).toBe(2);
    expect(JSON.stringify(db.prepare('SELECT * FROM calendar_accounts').all())).not.toContain(cal.password);
    const list = await as('alice').get(`/org/${alicePriv}/calendar-accounts`);
    expect(JSON.stringify(list.body)).not.toContain(cal.password);
    expect(list.body.accounts[0].calendars.map((c: any) => c.name).sort()).toEqual(['Famille', 'Personnel']);
    expect(JSON.stringify(db.prepare('SELECT * FROM audit_log').all())).not.toContain(cal.password);
  });
  it('a personal calendar is invisible to everyone but its owner; the shared space has its own accounts', async () => {
    for (const who of ['bob', 'root', 'eve']) {
      expect((await as(who).get(`/org/${alicePriv}/calendar-accounts`)).status).toBe(404);
      expect((await as(who).get(`/org/${alicePriv}/agenda?from=${day(0)}&to=${day(10)}`)).status).toBe(404);
    }
    expect((await as('alice').get(`/org/${common}/calendar-accounts`)).body.accounts).toEqual([]);
    setMemberLevel(hid, bobId, 'organization', 'read');
    expect((await as('bob').post(`/org/${common}/calendar-accounts`, good())).body.error).toBe('read_only');
    setMemberLevel(hid, bobId, 'organization', 'write');
  });
});

describe('unified agenda', () => {
  it('merges tasks, milestones and events of the SAME space only', async () => {
    clearCalendarCache();
    createTask(alicePriv, aliceId, { title: 'Tâche perso', dueDate: day(3) });
    createTask(common, aliceId, { title: 'Tâche commune', dueDate: day(3) });
    const pid = (await as('alice').post(`/org/${alicePriv}/projects`, { name: 'Projet perso' })).body.id;
    await as('alice').post(`/org/${alicePriv}/projects/${pid}/milestones`, { title: 'Jalon A', dueDate: day(4) });
    const r = (await as('alice').get(`/org/${alicePriv}/agenda?from=${day(0)}&to=${day(20)}`)).body;
    const titles = r.items.map((i: any) => i.title);
    expect(titles).toEqual(expect.arrayContaining(['Tâche perso', 'Dentiste', 'Anniversaire de Camille', 'Dîner chez les parents', 'Réunion école']));
    expect(titles.some((t: string) => t.startsWith('Jalon A'))).toBe(true);
    expect(titles).not.toContain('Tâche commune'); // another space
    expect(r.items.filter((i: any) => i.title === 'Yoga').length).toBeGreaterThanOrEqual(2); // weekly series expanded
    expect(r.items.find((i: any) => i.title === 'Anniversaire de Camille')).toMatchObject({ allDay: true, source: 'event' });
    expect(r.items.map((i: any) => i.start)).toEqual([...r.items.map((i: any) => i.start)].sort());
    const common_ = (await as('alice').get(`/org/${common}/agenda?from=${day(0)}&to=${day(20)}`)).body.items.map((i: any) => i.title);
    expect(common_).toContain('Tâche commune'); expect(common_).not.toContain('Dentiste');
    expect((await as('alice').get(`/org/${alicePriv}/agenda?from=${day(5)}&to=${day(1)}`)).status).toBe(400);
  });
  it('respects the calendar selection and survives a broken server (errors reported, agenda still served)', async () => {
    const acc = (await as('alice').get(`/org/${alicePriv}/calendar-accounts`)).body.accounts[0];
    const perso = acc.calendars.find((c: any) => c.name === 'Personnel').url;
    await as('alice').put(`/org/${alicePriv}/calendar-accounts/${acc.id}/calendars`, { enabled: [perso] });
    let r = (await as('alice').get(`/org/${alicePriv}/agenda?from=${day(0)}&to=${day(20)}`)).body;
    expect(r.items.some((i: any) => i.title === 'Réunion école')).toBe(false);
    expect(r.items.some((i: any) => i.title === 'Dentiste')).toBe(true);
    clearCalendarCache(); cal.password = 'changed-on-server';
    r = (await as('alice').get(`/org/${alicePriv}/agenda?from=${day(0)}&to=${day(20)}`)).body;
    expect(r.errors[0].error).toBe('caldav_unauthorized');
    expect(r.items.some((i: any) => i.title === 'Tâche perso')).toBe(true);
    expect((await as('alice').get(`/org/${alicePriv}/calendar-accounts`)).body.accounts[0].lastError).toBe('caldav_unauthorized');
    cal.password = 'app-specific-pass'; clearCalendarCache();
  });
  it('deleting a user removes the credentials of their calendar accounts', async () => {
    const id = mk('tmp@cal.invalid'); const h2 = createHousehold('T', id);
    const sp = spacesVisibleTo(id, h2).find((s) => s.kind === 'private')!.id;
    db.prepare("INSERT INTO calendar_accounts (id, space_id, name, server_url, username, secret) VALUES ('x', ?, 'n', 'http://x', 'u', 'enc')").run(sp);
    usersRepo.remove(id);
    expect(db.prepare("SELECT COUNT(*) n FROM calendar_accounts WHERE id = 'x'").get()).toEqual({ n: 0 });
  });
});

describe('reminders and personal notifications', () => {
  it('notifies once per stage and recipient (idempotent), privately for private spaces', async () => {
    db.prepare('DELETE FROM user_notifications').run(); db.prepare('DELETE FROM reminder_log').run(); db.prepare('DELETE FROM org_tasks').run();
    createTask(alicePriv, aliceId, { title: 'Cadeau secret', dueDate: day(2), remindDays: 3 });
    createTask(common, aliceId, { title: 'Courses', dueDate: day(1), remindDays: 2 });
    createTask(common, aliceId, { title: 'Pour Bob', dueDate: day(0), assigneeId: bobId });
    createTask(common, aliceId, { title: 'Trop tôt', dueDate: day(30), remindDays: 2 });
    createTask(common, aliceId, { title: 'En retard', dueDate: day(-2) });
    const first = await runReminders();
    const again = await runReminders();
    expect(again.sent).toBe(0); expect(first.sent).toBeGreaterThan(0);
    const mine = (await as('alice').get('/me/notifications')).body.notifications.map((n: any) => n.title);
    const bobs = (await as('bob').get('/me/notifications')).body.notifications.map((n: any) => n.title);
    expect(mine).toEqual(expect.arrayContaining(['Bientôt : Cadeau secret', 'Bientôt : Courses', 'En retard : En retard']));
    expect(bobs.join('|')).not.toContain('Cadeau secret'); // private reminder never reaches another member
    expect(bobs).toEqual(expect.arrayContaining(['Aujourd’hui : Pour Bob', 'Bientôt : Courses']));
    expect(mine.join('|')).not.toContain('Pour Bob'); // assigned to Bob only
    expect([...mine, ...bobs].join('|')).not.toContain('Trop tôt');
    expect((await as('eve').get('/me/notifications')).body.notifications).toEqual([]);
    expect((await as('alice').post('/me/notifications/read')).body.marked).toBeGreaterThan(0);
    expect((await as('alice').get('/me/notifications')).body.notifications.every((n: any) => n.readAt)).toBe(true);
  });
  it('delivers through the user\'s own channel and reports real failures; targets are never exposed', async () => {
    const f = vi.fn(); vi.stubGlobal('fetch', f);
    const hook = 'https://discord.com/api/webhooks/123/secret-token';
    expect((await as('alice').put('/me/channels/discord', { target: 'https://evil.example/x', enabled: true })).status).toBe(400);
    expect((await as('alice').put('/me/channels/discord', { target: hook, enabled: true })).status).toBe(200);
    expect(JSON.stringify((await as('alice').get('/me/channels')).body)).not.toContain('secret-token');
    expect(JSON.stringify(db.prepare('SELECT * FROM user_channels').all())).not.toContain('secret-token');
    f.mockResolvedValueOnce(new Response(null, { status: 204 }));
    expect((await as('alice').post('/me/channels/discord/test')).body.ok).toBe(true);
    f.mockResolvedValueOnce(new Response(null, { status: 404 }));
    const bad = await as('alice').post('/me/channels/discord/test');
    expect(bad.status).toBe(502); expect(bad.body.error).toBe('discord_http_404');
    expect((await as('alice').get('/me/channels')).body.channels[0].lastTestOk).toBe(false);
    expect((await as('bob').post('/me/channels/discord/test')).status).toBe(404); // another user's channel is not reachable
    db.prepare('DELETE FROM reminder_log').run();
    createTask(alicePriv, aliceId, { title: 'Rappel Discord', dueDate: day(0) });
    f.mockResolvedValue(new Response(null, { status: 500 }));
    const r = await runReminders();
    expect(r.failed).toBeGreaterThan(0); // a failed delivery is counted, not hidden
    expect(f.mock.calls.some((c) => String(c[0]).includes('discord.com'))).toBe(true);
    vi.unstubAllGlobals();
  });
});
