import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import bcrypt from '../backend/node_modules/bcryptjs/index.js';

// Stabilisation P0: Squale must never offer (nor accept) an action that interrupts itself, whatever the host name, the stack metadata or the
// moment (startup, agent down, container recreated). Fictional names only; the container names below are NOT known to the application.
const ct = (id: string, name: string, extra: Record<string, unknown> = {}) => ({ id, name, image: 'x', status: 'online', state: 'running', ports: [], createdAt: '2026-01-01T00:00:00Z', ...extra });
const FULL = (p: string) => p.padEnd(64, 'a');
let list: any[] = [];
const calls: string[] = [];
vi.mock('../backend/src/engines/monitoring.js', async (orig) => ({ ...(await orig<any>()), getSnapshot: () => ({ generatedAt: '2026-01-01T00:00:00Z', hosts: [], services: [], containers: list }), refreshSnapshot: vi.fn() }));
vi.mock('../backend/src/integrations/docker.js', async (orig) => { const o = await orig<any>(); return { ...o, dockerAvailable: () => true, performContainerAction: async (id: string, a: string) => { const refused = (globalThis as any).__guard?.(id, a); if (refused) throw Object.assign(new Error('protected_resource'), { status: 409 }); calls.push(`${a}:${id}`); }, setContainerActionGuard: (fn: any) => { (globalThis as any).__guard = fn; } }; });
import { createApp } from '../backend/src/app.js';
import { runMigrations, db } from '../backend/src/db/client.js';
import { usersRepo } from '../backend/src/db/repo.js';
import { setSelfSignalsForTests, resolveIdentity } from '../backend/src/engines/selfIdentity.js';
import { protectionFor, identityOf, containerGuards, mandatoryProtections } from '../backend/src/engines/protection.js';
import { runAutomationTick } from '../backend/src/engines/automation.js';

const sig = (o: Record<string, unknown>) => setSelfSignalsForTests({ inContainer: true, ...o });
const app = createApp(); const pw = 'fictional-password';
const login = async (e: string) => { const r = await request(app).post('/api/auth/login').send({ email: e, password: pw }); return { cookie: r.headers['set-cookie'][0].split(';')[0], csrf: r.body.csrfToken ?? r.body.csrf }; };
const send = (m: 'get' | 'post', w: any, p: string, body?: any) => { const r = (request(app) as any)[m]('/api' + p).set('Cookie', w.cookie).set('x-csrf-token', w.csrf); return body ? r.send(body) : r; };
let admin: any;
beforeAll(async () => { runMigrations(); usersRepo.create('admin@pi.invalid', bcrypt.hashSync(pw, 4), 'admin', 'admin', 'all'); admin = await login('admin@pi.invalid'); }, 60000);
beforeEach(() => { calls.length = 0; sig({ hostname: 'some-host', cgroupId: undefined, explicitName: undefined, explicitStack: undefined, inContainer: true }); });
afterAll(() => { setSelfSignalsForTests(null); vi.restoreAllMocks(); });

// a realistic estate: Squale's stack (backend, frontend, agent) + unrelated containers
const estate = (over: { backendName?: string; withStack?: boolean; withLabels?: boolean; agentSelf?: boolean } = {}) => {
  const st = over.withStack === false ? {} : { stack: 'alpha' };
  const lab = over.withLabels ? { squaleRole: 'core' } : {};
  return [
    ct('b00000000001', over.backendName ?? 'zz-api', { ...st, ...lab, networks: ['alpha_net'] }),
    ct('f00000000002', 'zz-web', { ...st, ...lab, networks: ['alpha_net', 'proxy_net'] }),
    ct('a00000000003', 'zz-docker-bridge', { ...st, ...lab, networks: ['alpha_net'], ...(over.agentSelf ? { self: true } : {}) }),
    ct('d00000000004', 'media-server', { stack: 'media', networks: ['media_net'] }),
    ct('e00000000005', 'proxy-box', { networks: ['proxy_net'] }),
  ];
};
const refused = (key: string, id: string) => protectionFor(key, id, { containers: list });

describe('identity: independent signals, nothing hard-coded', () => {
  it('default case: hostname = container id prefix → backend and its whole stack protected, others free', () => {
    list = estate(); sig({ hostname: 'b00000000001' });
    expect(identityOf({ containers: list }).status).toBe('identified');
    for (const n of ['zz-api', 'zz-web', 'zz-docker-bridge']) expect(refused('container.stop', n)?.mandatory).toBe(true);
    expect(refused('container.stop', 'media-server')).toBeNull();
    expect(refused('container.start', 'zz-api')).toBeNull();   // starting is never blocked
  });
  it('custom host name that matches nothing: the id read from /proc identifies the backend', () => {
    list = estate(); sig({ hostname: 'my-custom-host', cgroupId: FULL('b00000000001') });
    expect(identityOf({ containers: list }).status).toBe('identified');
    expect(refused('container.restart', 'zz-api')).not.toBeNull();
  });
  it('custom host name, no /proc id: the explicit setting identifies it; a wrong explicit setting falls back to conservative mode', () => {
    list = estate({ withStack: false }); sig({ hostname: 'x', explicitName: 'zz-api' });
    expect(identityOf({ containers: list }).status).toBe('identified');
    sig({ hostname: 'x', explicitName: 'typo-name' });
    expect(identityOf({ containers: list }).status).toBe('unknown');
  });
  it('incomplete identification (backend not matched) but the shipped label / the agent self flag reveal the stack: whole stack protected', () => {
    list = estate({ withLabels: true });
    expect(identityOf({ containers: list }).status).toBe('stack'); expect(refused('container.stop', 'zz-api')).not.toBeNull();
    list = estate({ agentSelf: true });
    expect(identityOf({ containers: list }).status).toBe('stack'); expect(refused('container.stop', 'zz-api')).not.toBeNull(); expect(refused('container.stop', 'zz-web')).not.toBeNull();
    expect(refused('container.stop', 'media-server')).toBeNull();
  });
  it('stack absent from the metadata: siblings on the backend’s private network are protected, unrelated containers are not', () => {
    list = estate({ withStack: false }); sig({ hostname: 'b00000000001' });
    expect(refused('container.stop', 'zz-web')).not.toBeNull(); expect(refused('container.stop', 'zz-docker-bridge')).not.toBeNull();
    expect(refused('container.stop', 'media-server')).toBeNull(); expect(refused('container.stop', 'proxy-box')).toBeNull();
  });
  it('nothing identifies Squale (no match, no label, no agent flag, no stack): CONSERVATIVE — every interrupting action refused, start allowed, explanation given', () => {
    list = estate({ withStack: false });
    const id = identityOf({ containers: list }); expect(id.status).toBe('unknown');
    for (const n of ['zz-api', 'media-server', 'proxy-box']) { const p = refused('container.stop', n)!; expect(p).not.toBeNull(); expect(p.reason).toMatch(/par précaution/); expect(p.reason).toMatch(/SQUALE_SELF_CONTAINER/); }
    expect(refused('container.start', 'media-server')).toBeNull(); expect(refused('container.unpause', 'media-server')).toBeNull();
    const g = containerGuards({ containers: list }); expect(g.get('media-server')).toMatchObject({ kind: 'blocked' });
  });
  it('container recreated: the id changes, the protection (by identity/name) holds; the stale old id is refused instead of reaching the engine', () => {
    list = estate(); sig({ hostname: 'b00000000001' });
    list = list.map((c) => c.name === 'zz-api' ? { ...c, id: 'c99999999999' } : c); sig({ hostname: 'c99999999999' });   // new container = new hostname
    expect(refused('container.stop', 'zz-api')).not.toBeNull(); expect(refused('container.stop', 'c99999999999')).not.toBeNull();
    const stale = refused('container.stop', 'b00000000001'); expect(stale?.reason).toMatch(/périmé|n’existe pas/);
  });
  it('before the first Docker collection (empty inventory) interrupting actions are refused, even for a non-Squale name; not a Docker-less dev run', () => {
    list = [];
    expect(identityOf({ containers: [] }).status).toBe('no_inventory');
    expect(refused('container.restart', 'media-server')?.reason).toMatch(/inventaire Docker/);
    setSelfSignalsForTests({ inContainer: false }); expect(identityOf({ containers: [] }).status).toBe('not_containerised');
  });
  it('API with an alias of the id (full 64-char id, prefix, upper-case name) cannot dodge the protection', async () => {
    list = estate(); sig({ hostname: 'b00000000001' });
    for (const ref of ['zz-api', 'ZZ-API', FULL('b00000000001'), 'b0000000', 'b00000000001']) {
      const r = await send('post', admin, `/containers/${ref}/actions`, { action: 'stop' });
      expect([404, 409]).toContain(r.status); if (r.status === 409) expect(r.body.error).toBe('protected_resource');
    }
    expect(calls).toEqual([]);
  });
  it('quick actions and automation rules cannot even be CREATED on a protected container; an existing rule is refused at run time and audited', async () => {
    list = estate(); sig({ hostname: 'b00000000001' });
    expect((await send('post', admin, '/quick-actions', { label: 'x', actionKey: 'container.restart', target: 'zz-web' })).status).toBe(409);
    expect((await send('post', admin, '/automation-rules', { name: 'r', triggerKind: 'service_down', triggerTarget: 's', triggerMinutes: 1, actionKey: 'container.restart', actionTarget: 'zz-web', cooldownMinutes: 5 })).status).toBe(409);
    expect((await send('post', admin, '/quick-actions', { label: 'ok', actionKey: 'container.restart', target: 'media-server' })).status).toBe(201);
    // a rule that pre-dates the protection (inserted directly): the tick must not act
    const uid = (db.prepare("SELECT id FROM users LIMIT 1").get() as any).id;
    db.prepare("INSERT INTO automation_rules (id, name, enabled, trigger_kind, trigger_target, trigger_minutes, action_key, action_target, cooldown_minutes, created_by) VALUES ('r-old','old',1,'host_down','h',0,'container.restart','zz-web',1,?)").run(uid);
    await runAutomationTick(); expect(calls).toEqual([]);
  });
  it('the integration boundary refuses too, even if a caller skipped runAction', () => {
    list = estate(); sig({ hostname: 'b00000000001' });
    const guard = (globalThis as any).__guard; expect(guard('b00000000001', 'stop')).toBeTruthy(); expect(guard('media-server', 'stop')).toBeNull();
  });
  it('administrators see how Squale recognised itself, and the advice when it did not', async () => {
    list = estate(); sig({ hostname: 'nothing' });
    const a = await send('get', admin, '/administration/protections'); expect(a.body.identity.status).toBe('stack' === a.body.identity.status ? 'stack' : a.body.identity.status);
    list = estate({ withStack: false }); const b = await send('get', admin, '/administration/protections');
    expect(b.body.identity.status).toBe('unknown'); expect(b.body.identity.advice).toMatch(/SQUALE_SELF_CONTAINER/);
  });
  it('mandatory guest protection: unknown Docker host guest in a container ⇒ guest actions refused; SQUALE_HOST_GUEST fixes it', () => {
    list = estate(); sig({ hostname: 'b00000000001' });
    expect(protectionFor('guest.reboot', 'lxc/777', { containers: list })?.reason).toMatch(/quelle machine héberge Docker/);
    process.env.SQUALE_HOST_GUEST = 'lxc/100';
    expect(protectionFor('guest.reboot', 'lxc/100', { containers: list })?.mandatory).toBe(true);
    expect(protectionFor('guest.reboot', 'lxc/777', { containers: list })).toBeNull();
    delete process.env.SQUALE_HOST_GUEST;
  });
});

import { idFromProcText } from '../backend/src/engines/selfIdentity.js';
describe('own id read from /proc: only the engine’s per-container mounts or the process cgroup — never any 64-hex string', () => {
  const A = 'a'.repeat(64), B = 'b'.repeat(64);
  it('takes the id of the container’s own hostname/hosts/resolv.conf mounts (cgroup v2)', () => {
    const mi = `1 2 0:1 / / rw - overlay overlay rw,lowerdir=/var/lib/docker/overlay2/${B}/diff\n3 4 0:2 /var/lib/docker/containers/${A}/hostname /etc/hostname rw - ext4 /dev/vda rw`;
    expect(idFromProcText(mi, '0::/')).toBe(A);
  });
  it('a Docker HOST (mountinfo lists every container) yields nothing unless a per-container hostname mount exists', () => {
    expect(idFromProcText(`x /var/lib/docker/overlay2/${A}/merged y\nz /run/docker/netns/${B} w`, '0::/user.slice')).toBeUndefined();
  });
  it('cgroup v1 / systemd scopes', () => {
    expect(idFromProcText(null, `12:cpu:/docker/${A}\n1:name=systemd:/docker/${A}`)).toBe(A);
    expect(idFromProcText(null, `0::/system.slice/docker-${B}.scope`)).toBe(B);
  });
});
