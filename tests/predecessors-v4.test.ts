import { describe, expect, it } from 'vitest';
import { predecessorsOf, type PredInput } from '../backend/src/engines/lifecycle.js';

const c = (name: string, state: string, createdAt: string, extra: Partial<PredInput> = {}): PredInput => ({ name, state, createdAt, image: 'img/app:1', ...extra });

describe('predecessorsOf — a stopped leftover taken over by a running container', () => {
  it('docker rename + run (AdGuard): the stopped "-old" is a predecessor of the running one', () => {
    const m = predecessorsOf([c('adguardhome', 'running', '2026-12-22T22:11:57Z'), c('adguardhome-old', 'exited', '2026-04-11T10:00:00Z')]);
    expect([...m]).toEqual([['adguardhome-old', 'adguardhome']]);
  });
  it('a RUNNING container named "…-old-old" with no sibling is never touched (Frigate)', () => {
    expect(predecessorsOf([c('frigate-old-old', 'running', '2026-11-09T21:58:00Z')]).size).toBe(0);
  });
  it('a stopped "-old" whose base is NOT running stays a real stopped container', () => {
    expect(predecessorsOf([c('frigate-old', 'exited', '2026-01-01T00:00:00Z'), c('frigate-old-old', 'running', '2026-11-09T21:58:00Z')]).size).toBe(0);
  });
  it('the suffix alone proves nothing: a different image, or an older "running" one, is not a replacement', () => {
    expect(predecessorsOf([c('app', 'running', '2026-12-01T00:00:00Z', { image: 'other/app:2' }), c('app-old', 'exited', '2026-01-01T00:00:00Z')]).size).toBe(0);
    expect(predecessorsOf([c('app', 'running', '2026-01-01T00:00:00Z'), c('app-old', 'exited', '2026-12-01T00:00:00Z')]).size).toBe(0);
  });
  it('same Compose project + service, recreated under another name', () => {
    const lab = { stack: 'monitoring', composeService: 'prometheus' };
    const m = predecessorsOf([c('monitoring-prometheus-1', 'exited', '2026-04-11T00:00:00Z', lab), c('prometheus', 'running', '2026-12-21T00:00:00Z', lab)]);
    expect(m.get('monitoring-prometheus-1')).toBe('prometheus');
  });
  it('a stopped replica of a SCALED service is a failure, not a predecessor', () => {
    const lab = { stack: 'web', composeService: 'api' };
    expect(predecessorsOf([c('web-api-1', 'running', '2026-12-20T00:00:00Z', lab), c('web-api-2', 'exited', '2026-12-19T00:00:00Z', lab)]).size).toBe(0);
  });
  it('a restarting, paused or running container is never a predecessor', () => {
    expect(predecessorsOf([c('a', 'running', '2026-12-22T00:00:00Z'), c('a-old', 'restarting', '2026-01-01T00:00:00Z'), c('a-bak', 'paused', '2026-01-01T00:00:00Z')]).size).toBe(0);
  });
});

import { findContainer } from '../backend/src/engines/monitoring.js';
describe('findContainer — a service is never answered by its stopped leftover', () => {
  const mk = (name: string, state: string, replacedBy?: string) => ({ id: name, name, image: 'x', status: state === 'running' ? 'online' : 'offline', state, ports: [], createdAt: '2026-01-01T00:00:00Z', replacedBy }) as never;
  it('exact name wins over a substring match listed earlier', () => {
    const list = [mk('adguardhome-old', 'exited', 'adguardhome'), mk('adguardhome', 'running')];
    expect(findContainer(list, ['adguardhome'])?.name).toBe('adguardhome');
  });
  it('a configured fragment still matches (compose-style names), preferring the running one', () => {
    const list = [mk('stack-grafana-1-old', 'exited', 'stack-grafana-1'), mk('stack-grafana-1', 'running')];
    expect(findContainer(list, ['grafana'])?.name).toBe('stack-grafana-1');
  });
  it('when only a stopped container matches, it is still returned (a real stop is a real stop)', () => {
    expect(findContainer([mk('grafana', 'exited')], ['grafana'])?.state).toBe('exited');
  });
});
