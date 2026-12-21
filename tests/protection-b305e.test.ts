import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { runMigrations, db } from '../backend/src/db/client.js';
import { setSelfSignalsForTests } from '../backend/src/engines/selfIdentity.js';
import { addCustomProtection, blanketReason, identityOf, canonName, imageRepo, mandatoryProtections, protectionFor, allProtections } from '../backend/src/engines/protection.js';

// B3-05e lot 1 — a key service is recognised by several independent signals (name, Compose service, image repository), so renaming or
// recreating its container neither removes its protection nor invents protections for containers that do not exist. Synthetic names only.
const ct = (id: string, name: string, extra: Record<string, unknown> = {}) => ({ id, name, image: 'x/y:1', status: 'online', state: 'running', ports: [], createdAt: '2026-01-01T00:00:00Z', ...extra });
const base = [
  ct('b00000000001', 'zz-api', { stack: 'alpha', squaleRole: 'core' }),
  ct('d00000000004', 'media-server', { image: 'media/server:2' }),
];
const names = (snap: any) => mandatoryProtections(snap).filter((p) => p.kind === 'container').map((p) => p.ref);
beforeAll(() => { runMigrations(); });
beforeEach(() => { setSelfSignalsForTests({ inContainer: true, hostname: 'some-host', cgroupId: undefined, explicitName: undefined, explicitStack: undefined }); });
afterAll(() => { setSelfSignalsForTests(null); });

describe('lot 1: identity helpers', () => {
  it('canonName drops the Compose recreation prefix; imageRepo drops registry, tag and digest', () => {
    expect(canonName('24d04b3ddbec_Proxy')).toBe('proxy');
    expect(imageRepo('ghcr.io/jc21/nginx-proxy-manager:2.11')).toBe('jc21/nginx-proxy-manager');
    expect(imageRepo('jc21/nginx-proxy-manager@sha256:abcd')).toBe('jc21/nginx-proxy-manager');
    expect(imageRepo('sha256:abcdef')).toBe('');
  });
});

describe('lot 1: protections survive renaming and recreation, and never list phantoms', () => {
  it('no phantom alias: only containers present in the inventory are protected', () => {
    const snap = { containers: [...base, ct('c1', 'edge', { image: 'jc21/nginx-proxy-manager:latest' })] };
    const n = names(snap);
    expect(n).toContain('edge');
    expect(n).not.toContain('adguard'); expect(n).not.toContain('nginx-proxy-manager'); expect(n).not.toContain('npm');
  });
  it('the proxy is found by its image when it is renamed, and by its Compose-recreation name', () => {
    expect(names({ containers: [...base, ct('c1', 'whatever-name', { image: 'docker.io/jc21/nginx-proxy-manager:2.12' })] })).toContain('whatever-name');
    expect(names({ containers: [...base, ct('c2', 'a1b2c3d4e5f6_npm', { image: 'other:1' })] })).toContain('a1b2c3d4e5f6_npm');
  });
  it('DNS is protected by image after renaming + a new container id; an unrelated container stays unprotected', () => {
    const before = { containers: [...base, ct('c1', 'adguardhome', { image: 'adguard/adguardhome:v0.107' })] };
    const after = { containers: [...base, ct('c9', 'dns-new', { image: 'adguard/adguardhome:v0.108' })] };
    expect(protectionFor('container.stop', 'adguardhome', before)).not.toBeNull();
    expect(protectionFor('container.stop', 'dns-new', after)?.mandatory).toBe(true);
    expect(protectionFor('container.stop', 'c9', after)).not.toBeNull();            // targeted by (short) id after recreation
    expect(protectionFor('container.stop', 'media-server', after)).toBeNull();
  });
  it('an administrator protection follows the container when it is renamed or recreated', () => {
    const before = { containers: [...base, ct('m1', 'my-app', { image: 'me/app:1', composeService: 'app' })] };
    expect(addCustomProtection('container', 'my-app', 'test', 'admin', before)).toMatchObject({ ref: 'my-app' });
    const renamed = { containers: [...base, ct('m2', 'renamed-app', { image: 'me/app:2', composeService: 'app' })] };
    expect(protectionFor('container.stop', 'renamed-app', renamed)).not.toBeNull();
    expect(allProtections(renamed).find((p) => p.ref === 'renamed-app')?.reason).toMatch(/reconnu/);
    expect(protectionFor('container.stop', 'media-server', renamed)).toBeNull();
    db.prepare("DELETE FROM protected_resources").run();
  });
  it('a protection stored before this change (no signature) keeps working by name', () => {
    db.prepare("INSERT INTO protected_resources (id, kind, ref, reason, created_by) VALUES ('old1', 'container', 'legacy-box', '', 'x')").run();
    const snap = { containers: [...base, ct('l1', 'legacy-box')] };
    expect(protectionFor('container.stop', 'legacy-box', snap)).not.toBeNull();
    db.prepare("DELETE FROM protected_resources").run();
  });
});

describe("v3: host change, disappearance and rediscovery, temporary loss of the inventory", () => {
  const mine = (id: string, extra: Record<string, unknown> = {}) => ct(id, "my-app", { image: "me/app:1", composeService: "app", ...extra });
  it("the protection follows the container to another Docker host (same Compose service and image)", () => {
    expect(addCustomProtection("container", "my-app", "test", "admin", { containers: [...base, mine("m1")] })).toMatchObject({ ref: "my-app" });
    const moved = { containers: [...base, mine("m9", { hostId: "other-docker-host", stack: "beta" })] };
    expect(protectionFor("container.stop", "my-app", moved)).not.toBeNull();
    expect(protectionFor("container.stop", "media-server", moved)).toBeNull();
    db.prepare("DELETE FROM protected_resources").run();
  });
  it("deleted then rediscovered: the stored protection is still there, and no phantom protection exists while it is absent", () => {
    addCustomProtection("container", "my-app", "test", "admin", { containers: [...base, mine("m1")] });
    const gone = { containers: [...base] };
    expect(allProtections(gone).filter((p) => p.ref === "my-app")).toHaveLength(1);                 // the administrator's choice is data: it is kept, never silently dropped
    expect(mandatoryProtections(gone).some((p) => p.ref === "my-app")).toBe(false);
    const back = { containers: [...base, mine("m2")] };                                              // recreated: new id
    expect(protectionFor("container.restart", "my-app", back)).not.toBeNull();
    db.prepare("DELETE FROM protected_resources").run();
  });
  it("temporary loss of the integration (empty inventory): nothing interrupting is allowed, a stored protection still answers", () => {
    addCustomProtection("container", "my-app", "test", "admin", { containers: [...base, mine("m1")] });
    const lost = { containers: [] as ReturnType<typeof ct>[] };
    expect(protectionFor("container.stop", "my-app", lost)).not.toBeNull();
    expect(identityOf(lost).status).toBe("no_inventory");                                            // conservative mode: Squale cannot tell which container it is
    expect(blanketReason(identityOf(lost))).toMatch(/aucun arrêt ni redémarrage/);
    db.prepare("DELETE FROM protected_resources").run();
  });
});
