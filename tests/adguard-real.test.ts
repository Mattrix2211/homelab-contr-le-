// Qualification against a REAL AdGuard Home (not a mock). Opt-in: set ADGUARD_REAL_URL / ADGUARD_REAL_USER / ADGUARD_REAL_PASS
// (CI job `adguard` starts the official image/binary with a fictional account). Skipped everywhere else.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { env } from '../backend/src/config/env.js';
import { getStats, setProtection, adguardLastError } from '../backend/src/integrations/adguard.js';

const URL_ = process.env.ADGUARD_REAL_URL; const USER = process.env.ADGUARD_REAL_USER ?? ''; const PASS = process.env.ADGUARD_REAL_PASS ?? '';
const set = (o: Partial<typeof env.adguard> = {}) => Object.assign(env.adguard, { enabled: true, baseUrl: URL_!, username: USER, password: PASS }, o);
describe.skipIf(!URL_)('AdGuard Home connector against a real instance', () => {
  beforeAll(() => { vi.unstubAllGlobals(); });
  afterAll(async () => { set(); await setProtection(true).catch(() => {}); });
  it('reads statistics and status with HTTP Basic', async () => {
    set(); const s = await getStats();
    expect(adguardLastError()).toBeNull(); expect(s).not.toBeNull();
    expect(typeof s!.numDnsQueries).toBe('number'); expect(typeof s!.protectionEnabled).toBe('boolean');
  });
  it('refuses missing and wrong credentials with an explicit 401 message', async () => {
    set({ username: '', password: '' }); expect(await getStats()).toBeNull(); expect(adguardLastError()).toMatch(/401/);
    set({ password: PASS + 'x' }); expect(await getStats()).toBeNull(); expect(adguardLastError()).toMatch(/401.*identifiants refusés/);
    expect(adguardLastError()).not.toContain(PASS);
  });
  it('recovers as soon as the credentials are corrected (no stale session)', async () => {
    set({ password: 'wrong' }); expect(await getStats()).toBeNull();
    set(); expect(await getStats()).not.toBeNull();
  });
  it('toggles protection on the real instance and restores it', async () => {
    set(); const before = (await getStats())!.protectionEnabled;
    await setProtection(!before); expect((await getStats())!.protectionEnabled).toBe(!before);
    await setProtection(before); expect((await getStats())!.protectionEnabled).toBe(before);
  });
  it('supports a user name and password with special / non-ASCII characters (as configured on the instance)', async () => {
    set(); expect(await getStats()).not.toBeNull();
  });
});
