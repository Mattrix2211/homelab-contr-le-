import { describe, expect, it, beforeEach } from 'vitest';
import { clearSharedCache, shared } from '../backend/src/engines/sharedCache';

beforeEach(() => clearSharedCache());
describe('shared collector cache', () => {
  it('de-duplicates concurrent calls and serves the cache within the TTL', async () => {
    let calls = 0; const load = async () => { calls++; await new Promise((r) => setTimeout(r, 20)); return { v: calls }; };
    const all = await Promise.all(Array.from({ length: 50 }, () => shared('k', 1000, load)));
    expect(calls).toBe(1); expect(new Set(all.map((x) => x!.v)).size).toBe(1);
    await shared('k', 1000, load); expect(calls).toBe(1);
  });
  it('keys are per resource: another resource is another call', async () => {
    let calls = 0; const load = async () => ++calls;
    await shared('detail:a', 1000, load); await shared('detail:b', 1000, load); expect(calls).toBe(2);
  });
  it('expires, and a failure is remembered only briefly (no hammering, no stale success)', async () => {
    let calls = 0; await shared('e', 5, async () => ++calls); await new Promise((r) => setTimeout(r, 15)); await shared('e', 5, async () => ++calls); expect(calls).toBe(2);
    let f = 0; const bad = async () => { f++; throw new Error('x'); };
    expect(await shared('f', 1000, bad)).toBeNull(); expect(await shared('f', 1000, bad)).toBeNull(); expect(f).toBe(1);
  });
});
