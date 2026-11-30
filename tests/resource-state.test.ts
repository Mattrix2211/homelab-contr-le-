import { describe, expect, it } from 'vitest';
import { deriveState, isDeliberate, isHealthy, raisesIncident } from '../backend/src/engines/health/resourceState.js';
import type { Status, ReasonCode } from '../backend/src/types.js';

describe('presented state of a resource (pure, exhaustive)', () => {
  it('only an online status with fresh data is operational', () => {
    expect(deriveState({ status: 'online' }).state).toBe('operational');
    expect(deriveState({ status: 'online', dataAgeMs: 5_000 }).state).toBe('operational');
    expect(deriveState({ status: 'online', dataAgeMs: 10 * 60_000 }).state).toBe('stale');
  });
  it('every other combination is NOT healthy (nothing unknown is ever rendered as fine)', () => {
    const statuses: Status[] = ['online', 'degraded', 'warning', 'offline', 'unknown'];
    const codes: (ReasonCode | undefined)[] = [undefined, 'not_configured', 'unreachable', 'no_data', 'unconfirmed'];
    for (const status of statuses) for (const reasonCode of codes) for (const expectedStopped of [false, true]) for (const dataAgeMs of [undefined, 999_999]) {
      const s = deriveState({ status, reasonCode, expectedStopped, dataAgeMs });
      if (isHealthy(s.state)) expect(status).toBe('online');
      if (isHealthy(s.state)) expect(dataAgeMs).toBeUndefined();
    }
  });
  it('distinguishes down, degraded, unavailable, not configured and unknown', () => {
    expect(deriveState({ status: 'offline', reason: 'x' })).toMatchObject({ state: 'down' });
    expect(deriveState({ status: 'degraded' }).state).toBe('degraded');
    expect(deriveState({ status: 'warning' }).state).toBe('degraded');
    expect(deriveState({ status: 'unknown', reasonCode: 'not_configured' }).state).toBe('not_configured');
    expect(deriveState({ status: 'unknown', reasonCode: 'unreachable' }).state).toBe('unavailable');   // integration failing: not "down", not "fine"
    expect(deriveState({ status: 'unknown', reasonCode: 'unconfirmed' }).state).toBe('unknown');
    expect(deriveState({ status: 'unknown' }).state).toBe('unknown');
  });
  it('a voluntary stop or maintenance is "stopped", never an incident (regression: TrueNAS switched off on purpose)', () => {
    for (const status of ['offline', 'unknown'] as Status[]) {
      const s = deriveState({ status, expectedStopped: true });
      expect(s.state).toBe('stopped'); expect(raisesIncident(s.state)).toBe(false);
    }
    expect(deriveState({ status: 'offline', expectedStopped: true, maintenance: true }).stateReason).toBe('Maintenance en cours');
    expect(deriveState({ status: 'online', expectedStopped: true }).state).toBe('operational');          // running although marked stopped: told, not hidden
    expect(deriveState({ status: 'online', expectedStopped: true }).stateReason).toMatch(/marqué arrêté/);
  });
  it('online without a verifiable freshness is operational but NOT confirmed (A-17: Prometheus gives no sample time)', () => {
    expect(deriveState({ status: 'online', freshness: 'unverified' })).toMatchObject({ state: 'operational', confirmed: false });
    expect(deriveState({ status: 'online', freshness: 'unverified' }).stateReason).toMatch(/fraîcheur/);
    expect(deriveState({ status: 'online', freshness: 'live' })).toMatchObject({ state: 'operational', confirmed: true });
    expect(deriveState({ status: 'online' }).confirmed).toBe(true);                       // a live query: the measure is the answer
    expect(deriveState({ status: 'online', freshness: 'unverified', dataAgeMs: 999_999 }).state).toBe('stale');   // a known age wins
  });
  it('maintenance (temporary, with a reason) is a distinct state from a voluntary stop, and neither is an incident', () => {
    expect(deriveState({ status: 'offline', expectedStopped: true, maintenance: true, reason: 'Maintenance : mise à jour BIOS' })).toMatchObject({ state: 'maintenance', stateReason: 'Maintenance : mise à jour BIOS' });
    expect(deriveState({ status: 'offline', expectedStopped: true })).toMatchObject({ state: 'stopped', stateReason: 'Arrêt volontaire' });
    expect(isDeliberate('maintenance')).toBe(true); expect(isDeliberate('stopped')).toBe(true); expect(isDeliberate('down')).toBe(false);
    expect(raisesIncident('maintenance')).toBe(false);
  });
  it('an expected-running resource that is down or unavailable stays an incident (unexpected unavailability is never hidden)', () => {
    expect(raisesIncident(deriveState({ status: 'offline', expectedStopped: false }).state)).toBe(true);
    expect(deriveState({ status: 'unknown', reasonCode: 'unreachable', expectedStopped: false }).state).toBe('unavailable');
  });
  it('only down / degraded raise an incident', () => {
    expect(['operational', 'stopped', 'maintenance', 'not_configured', 'unknown', 'unavailable', 'stale'].some((s) => raisesIncident(s as any))).toBe(false);
    expect(raisesIncident('down')).toBe(true); expect(raisesIncident('degraded')).toBe(true);
  });
});
