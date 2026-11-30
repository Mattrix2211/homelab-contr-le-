import { describe, expect, it } from 'vitest';
import { overallHealth } from '../frontend/src/lib/health.js';

const base = { criticalAlerts: 0, warnings: 0, restrictedScope: false };
const on = { status: 'online' as const }; const off = { status: 'offline' as const };
const unk = { status: 'unknown' as const }; const deg = { status: 'degraded' as const };

describe('freshness and maintenance in the verdict', () => {
  const op = (confirmed?: boolean) => ({ status: 'online' as const, state: 'operational' as const, confirmed });
  it('online but not verifiably fresh is NOT "tout va bien" (never fully confirmed without freshness)', () => {
    const r = overallHealth({ ...base, hosts: [op(true), op(false)], services: [op(true)] });
    expect(r.kind).toBe('unverified'); expect(r.label).toBe('EN LIGNE · NON CONFIRMÉ'); expect(r.reason).toMatch(/1 élément/);
    expect(overallHealth({ ...base, hosts: [op(true)], services: [op(true), op(undefined)] }).kind).toBe('healthy');   // live queries: confirmed
  });
  it('maintenance is told apart from voluntary stop in the note and does not degrade the verdict', () => {
    const r = overallHealth({ ...base, hosts: [op(true), { status: 'offline', state: 'maintenance' }, { status: 'offline', state: 'stopped' }], services: [op(true)] });
    expect(r.kind).toBe('healthy'); expect(r.note).toMatch(/1 élément\(s\) arrêté\(s\) volontairement · 1 en maintenance/);
  });
});

describe('Cockpit overall health uses the server-presented states', () => {
  const st = (state: any, status: any = 'unknown') => ({ status, state });
  it('voluntary stops do not make the verdict worse, and are told (note), never hidden', () => {
    const r = overallHealth({ ...base, hosts: [st('operational', 'online'), st('stopped', 'offline')], services: [st('operational', 'online')] });
    expect(r.kind).toBe('healthy'); expect(r.note).toMatch(/1 élément/);
  });
  it('when everything is voluntarily stopped there is no live state: incomplete, not healthy', () => {
    expect(overallHealth({ ...base, hosts: [st('stopped', 'offline')], services: [st('stopped', 'offline')] }).kind).toBe('incomplete');
  });
  it('unavailable, not configured and stale resources prevent "tout va bien"; down wins over them', () => {
    for (const s of ['unavailable', 'not_configured', 'stale', 'unknown']) expect(overallHealth({ ...base, hosts: [st('operational', 'online')], services: [st(s)] }).kind).toBe('incomplete');
    expect(overallHealth({ ...base, hosts: [st('down', 'offline'), st('unavailable')], services: [] }).kind).toBe('attention');
  });
});

describe('Cockpit overall health never reports success without data', () => {
  it('a failed collection is an error state, never an empty or healthy one (regression: 502 showed "aucune machine")', () => {
    const r = overallHealth({ ...base, fetchError: true, hosts: [], services: [] });
    expect(r.kind).toBe('error'); expect(r.label).toBe('COLLECTE EN ERREUR'); expect(r.status).toBe('unknown');
    expect(overallHealth({ ...base, fetchError: true, hosts: [on], services: [on] }).kind).toBe('error'); // stale cache must not look healthy either
  });
  it('0 machines / 0 services is never "TOUT VA BIEN" (regression: 0 === 0)', () => {
    const r = overallHealth({ ...base, hosts: [], services: [] });
    expect(r.kind).toBe('empty'); expect(r.label).not.toBe('TOUT VA BIEN'); expect(r.status).toBe('unknown'); expect(r.reason).toBeTruthy();
  });
  it('a restricted viewer with nothing granted sees "accès non accordé", not a green state', () => {
    const r = overallHealth({ ...base, restrictedScope: true, hosts: [], services: [] });
    expect(r.kind).toBe('unauthorized'); expect(r.reason).toMatch(/administrateur/);
  });
  it('all online + fresh + no alert is the only healthy state', () => {
    const now = Date.now();
    const r = overallHealth({ ...base, hosts: [on], services: [on, on], generatedAt: new Date(now - 5_000).toISOString(), now });
    expect(r).toMatchObject({ kind: 'healthy', label: 'TOUT VA BIEN', status: 'online', reason: null });
  });
  it('unknown / unavailable resources are incomplete data, not healthy', () => {
    const r = overallHealth({ ...base, hosts: [on], services: [on, unk] });
    expect(r.kind).toBe('incomplete'); expect(r.reason).toMatch(/1 sur 3/);
  });
  it('stale data is flagged even when every status says online', () => {
    const now = Date.now();
    expect(overallHealth({ ...base, hosts: [on], services: [on], generatedAt: new Date(now - 10 * 60_000).toISOString(), now }).kind).toBe('stale');
  });
  it('a down resource, a critical alert and degraded states take precedence in that order', () => {
    expect(overallHealth({ ...base, hosts: [off], services: [on] }).kind).toBe('attention');
    expect(overallHealth({ ...base, criticalAlerts: 1, hosts: [on], services: [on] }).kind).toBe('attention');
    expect(overallHealth({ ...base, hosts: [deg], services: [on] }).kind).toBe('degraded');
    expect(overallHealth({ ...base, warnings: 2, hosts: [on], services: [on] }).kind).toBe('degraded');
  });
});
